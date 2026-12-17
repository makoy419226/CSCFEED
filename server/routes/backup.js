import bcrypt from "bcryptjs";
import express from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import rateLimit from "express-rate-limit";
import { eq } from "drizzle-orm";
import { pipeline } from "node:stream/promises";
import { authCredentials } from "../../src/db/schema.js";
import { asyncRoute, HttpError } from "../errors.js";
import { requireIdentity, requireSuperUser } from "../identity.js";
import {
  cleanupBackupDirectory,
  createBackupJsonStream,
  createBackupPayload,
  extractBackupJson,
  getBackupTableMetadata,
  replaceDatabaseData,
  replaceStoredFiles,
  validateBackupPayload,
} from "../backup.js";

const maximumBackupBytes = Number(process.env.MAX_BACKUP_BYTES || 5 * 1024 ** 3);
const restoreLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
});

const restoreUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, path.resolve(process.env.UPLOAD_DIR || "storage/reports", ".incoming")),
    filename: (_req, _file, callback) => callback(null, `restore-${randomUUID()}.upload`),
  }),
  limits: { fileSize: maximumBackupBytes, files: 1, fields: 1, fieldSize: 256 },
});

export function createBackupRouter({ db, client, storageRoot }) {
  const router = express.Router();

  router.get("/download", requireIdentity(db), requireSuperUser, asyncRoute(async (req, res, next) => {
    if (!client) throw new HttpError(503, "Backup is unavailable because the database connection is missing.");

    const connection = await client.connect();
    let transactionOpen = false;
    let finalized = false;
    const finish = async (commit) => {
      if (finalized) return;
      finalized = true;
      try {
        if (transactionOpen) await connection.query(commit ? "COMMIT" : "ROLLBACK");
      } catch (error) {
        console.error("Could not finalize the backup database snapshot:", error);
        if (!res.destroyed) res.destroy(error);
      } finally {
        connection.release();
      }
    };

    try {
      const { payload, files } = await createBackupPayload(connection, storageRoot);
      transactionOpen = true;
      res.status(200);
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="cscfeed-backup-${new Date().toISOString().slice(0, 10)}.json"`);
      res.setHeader("X-Content-Type-Options", "nosniff");
      await pipeline(createBackupJsonStream(payload, files), res);
      await finish(true);
    } catch (error) {
      await finish(false);
      if (res.headersSent) res.destroy(error);
      else next(error);
    }
  }));

  router.post(
    "/restore",
    restoreLimiter,
    requireIdentity(db),
    requireSuperUser,
    restoreUpload.single("backup"),
    asyncRoute(async (req, res) => {
      let stagingDirectory;
      let connection;
      let rollbackFiles = null;
      let transactionOpen = false;
      let restoreCommitted = false;
      let cleanupFailed = false;
      let preserveRecoveryFiles = false;
      try {
        if (!client) throw new HttpError(503, "Restore is unavailable because the database connection is missing.");
        if (!req.file) throw new HttpError(400, "Choose a CSC Feed JSON backup file to restore.");
        if (typeof req.body.backupPassword !== "string" || !req.body.backupPassword) {
          throw new HttpError(400, "Enter your current Super Admin password to restore a backup.");
        }
        if (Buffer.byteLength(req.body.backupPassword, "utf8") > 72) {
          throw new HttpError(400, "The Super Admin password must be no more than 72 bytes.");
        }

        const [credential] = await db.select({ passwordHash: authCredentials.passwordHash })
          .from(authCredentials)
          .where(eq(authCredentials.accountId, req.identity.id))
          .limit(1);
        if (!credential || !(await bcrypt.compare(req.body.backupPassword, credential.passwordHash))) {
          throw new HttpError(401, "Current Super Admin password is incorrect.");
        }

        stagingDirectory = path.join(path.dirname(req.file.path), `restore-${randomUUID()}`);
        await mkdir(stagingDirectory, { recursive: false });
        const { payload, extractedFiles } = await extractBackupJson(req.file.path, stagingDirectory);
        const metadata = await getBackupTableMetadata(client);
        validateBackupPayload(payload, metadata, extractedFiles);

        connection = await client.connect();
        await connection.query("BEGIN");
        transactionOpen = true;
        await connection.query("SELECT set_config('cscfeed.allow_login_activity_restore', 'on', true)");
        const currentTables = await getBackupTableMetadata(connection);
        validateBackupPayload(payload, currentTables, extractedFiles);
        await replaceDatabaseData(connection, currentTables, payload);
        rollbackFiles = await replaceStoredFiles(storageRoot, stagingDirectory);
        await connection.query("COMMIT");
        transactionOpen = false;
        restoreCommitted = true;
        rollbackFiles = null;
        connection.release();
        connection = null;

      } catch (error) {
        if (transactionOpen && connection) await connection.query("ROLLBACK").catch(() => {});
        if (rollbackFiles) {
          try {
            await rollbackFiles();
          } catch (rollbackError) {
            preserveRecoveryFiles = Boolean(rollbackError.preserveBackupFiles);
            throw rollbackError;
          }
        }
        preserveRecoveryFiles = Boolean(error.preserveBackupFiles);
        throw error;
      } finally {
        if (connection) connection.release();
        if (stagingDirectory && !preserveRecoveryFiles) {
          try {
            await cleanupBackupDirectory(stagingDirectory);
          } catch (error) {
            cleanupFailed = true;
            console.error("Could not remove temporary backup restore files:", error);
          }
        } else if (preserveRecoveryFiles) {
          console.error("Temporary restore recovery files were retained at:", stagingDirectory);
        }
        if (req.file) {
          try {
            await rm(req.file.path, { force: true });
          } catch (error) {
            cleanupFailed = true;
            console.error("Could not remove the uploaded JSON backup file:", error);
          }
        }
      }
      return res.json({
        success: true,
        message: cleanupFailed && restoreCommitted
          ? "Backup restored, but temporary files could not be removed; contact your system administrator."
          : "Backup restored. Sign in again because all existing sessions have been revoked.",
      });
    }),
  );

  return router;
}
