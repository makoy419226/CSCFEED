import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import test from "node:test";
import {
  createBackupJsonStream,
  extractBackupJson,
  validateBackupPayload,
} from "./backup.js";

const metadata = [
  {
    name: "accounts",
    columns: [
      { name: "id" },
      { name: "account_role" },
      { name: "active" },
    ],
  },
  {
    name: "auth_credentials",
    columns: [
      { name: "account_id" },
      { name: "password_hash" },
    ],
  },
  {
    name: "auth_sessions",
    columns: [{ name: "token_hash" }],
  },
];

function validPayload() {
  return {
    format: "cscfeed-backup",
    version: 1,
    tables: {
      accounts: [{ id: "1", account_role: "super_admin", active: true }],
      auth_credentials: [{ account_id: "1", password_hash: "hash" }],
    },
    files: [],
  };
}

test("backup validation requires every table and an active Super Admin credential", () => {
  const payload = validPayload();
  assert.doesNotThrow(() => validateBackupPayload(payload, metadata, new Map()));

  const incomplete = validPayload();
  delete incomplete.tables.accounts;
  assert.throws(() => validateBackupPayload(incomplete, metadata, new Map()), /schema does not match/);

  const noSuperAdmin = validPayload();
  noSuperAdmin.tables.accounts[0].active = false;
  assert.throws(() => validateBackupPayload(noSuperAdmin, metadata, new Map()), /active Super Admin/);
});

test("JSON backups preserve file contents and reject a mismatched file manifest", async () => {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "cscfeed-backup-test-"));
  const storageKey = randomUUID();
  const originalContents = Buffer.alloc((3 * 1024 * 1024) + 15, 7);
  const sourcePath = path.join(temporaryDirectory, `${storageKey}.data`);
  const backupPath = path.join(temporaryDirectory, "backup.json");
  const extractionDirectory = path.join(temporaryDirectory, "extracted");
  await mkdir(extractionDirectory);
  await writeFile(sourcePath, originalContents);

  try {
    const payload = validPayload();
    payload.files.push({ storageKey, sizeBytes: originalContents.length });
    const backupStream = createBackupJsonStream(payload, [{ storageKey, sizeBytes: originalContents.length, filePath: sourcePath }]);
    await pipeline(backupStream, createWriteStream(backupPath));
    const { payload: restoredPayload, extractedFiles } = await extractBackupJson(backupPath, extractionDirectory);

    validateBackupPayload(restoredPayload, metadata, extractedFiles);
    assert.deepEqual(await readFile(path.join(extractionDirectory, `${storageKey}.data`)), originalContents);
    const backupJson = await readFile(backupPath, "utf8");
    assert.match(backupJson, /^\{"metadata":\{/);
    assert.match(backupJson, /"chunkCount":2/);

    const badManifest = { ...restoredPayload, files: [] };
    assert.throws(() => validateBackupPayload(badManifest, metadata, extractedFiles), /manifest/);
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
});

