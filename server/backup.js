import { appendFile, mkdir, open, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { createReadStream } from "node:fs";
import chain from "stream-chain";
import { parser } from "stream-json";
import { pick } from "stream-json/filters/pick.js";
import { streamArray } from "stream-json/streamers/stream-array.js";
import { streamValues } from "stream-json/streamers/stream-values.js";
import { HttpError } from "./errors.js";

const backupFormat = "cscfeed-backup";
const backupVersion = 1;
const sessionTable = "auth_sessions";
const maximumDatabaseEntryBytes = 256 * 1024 * 1024;
const maximumBackupBytes = Number(process.env.MAX_BACKUP_BYTES || 5 * 1024 ** 3);
const fileChunkBytes = 3 * 1024 * 1024;

if (!Number.isSafeInteger(maximumBackupBytes) || maximumBackupBytes <= 0) {
  throw new Error("MAX_BACKUP_BYTES must be a positive safe integer.");
}

function quoteIdentifier(identifier) {
  return `"${identifier.replace(/"/g, '""')}"`;
}

export async function getBackupTableMetadata(client) {
  const { rows } = await client.query(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = 'cscfeed'
        AND table_type = 'BASE TABLE'
      ORDER BY table_name`,
  );
  const metadata = [];

  for (const { table_name: name } of rows) {
    const result = await client.query(
      `SELECT column_name, is_identity
         FROM information_schema.columns
        WHERE table_schema = 'cscfeed' AND table_name = $1
        ORDER BY ordinal_position`,
      [name],
    );
    metadata.push({
      name,
      columns: result.rows.map(({ column_name, is_identity }) => ({
        name: column_name,
        identity: is_identity === "YES",
      })),
    });
  }

  return metadata;
}

export async function createBackupPayload(client, storageRoot) {
  const tables = await getBackupTableMetadata(client);
  const rowsByTable = {};
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
  try {
    const tableList = tables
      .filter(({ name }) => name !== sessionTable)
      .map((table) => `cscfeed.${quoteIdentifier(table.name)}`)
      .join(", ");
    if (tableList) await client.query(`LOCK TABLE ${tableList} IN SHARE MODE`);

    for (const table of tables) {
      if (table.name === sessionTable) continue;
      const orderBy = table.columns.some(({ name }) => name === "id") ? " ORDER BY id" : "";
      const result = await client.query(
        `SELECT * FROM cscfeed.${quoteIdentifier(table.name)}${orderBy}`,
      );
      rowsByTable[table.name] = result.rows;
    }

    const names = await readdir(storageRoot);
    const fileNames = names.filter((name) => /^[\da-f-]{36}\.data$/i.test(name)).sort();
    const files = [];
    for (const fileName of fileNames) {
      const filePath = backupFileName(storageRoot, fileName.slice(0, -5));
      const fileStat = await stat(filePath);
      if (!fileStat.isFile()) continue;
      files.push({ storageKey: fileName.slice(0, -5), sizeBytes: fileStat.size, filePath });
    }
    const availableFiles = new Set(files.map(({ storageKey }) => storageKey));
    const referencedFiles = [
      ...(rowsByTable.reports || []).map((report) => report.storage_key),
      ...(rowsByTable.report_files || []).map((file) => file.storage_key),
    ];
    if (referencedFiles.some((storageKey) => !availableFiles.has(storageKey))) {
      throw new HttpError(500, "A database record references a missing uploaded file; the backup was not created.");
    }

    return {
      payload: {
        format: backupFormat,
        version: backupVersion,
        createdAt: new Date().toISOString(),
        tables: rowsByTable,
        files: files.map(({ storageKey, sizeBytes }) => ({ storageKey, sizeBytes })),
      },
      files,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

function getChunkCount(sizeBytes) {
  return Math.max(1, Math.ceil(sizeBytes / fileChunkBytes));
}

export function createBackupJsonStream(payload, files) {
  async function* serializeBackup() {
    const metadata = {
      format: payload.format,
      version: payload.version,
      createdAt: payload.createdAt,
      tables: payload.tables,
      files: payload.files,
    };
    const serializedMetadata = JSON.stringify(metadata);
    if (Buffer.byteLength(serializedMetadata, "utf8") > maximumDatabaseEntryBytes) {
      throw new HttpError(413, "The backup database data is too large to include in a JSON backup.");
    }
    const estimatedSize = Buffer.byteLength(`{"metadata":${serializedMetadata},"files":[]}`, "utf8")
      + files.reduce((total, file) => {
        const chunkCount = getChunkCount(file.sizeBytes);
        const chunkMetadataBytes = Buffer.byteLength(JSON.stringify({
          storageKey: file.storageKey,
          sizeBytes: file.sizeBytes,
          chunkIndex: chunkCount - 1,
          chunkCount,
          data: "",
        }), "utf8");
        return total + Math.ceil(file.sizeBytes / 3) * 4 + chunkCount * chunkMetadataBytes;
      }, 0);
    if (estimatedSize > maximumBackupBytes) {
      throw new HttpError(413, "The JSON backup exceeds the configured backup limit.");
    }

    yield `{"metadata":${serializedMetadata},"files":[`;
    let firstChunk = true;
    for (const file of files) {
      const chunkCount = getChunkCount(file.sizeBytes);
      const handle = await open(file.filePath, "r");
      try {
        for (let chunkIndex = 0; chunkIndex < chunkCount; chunkIndex += 1) {
          const offset = chunkIndex * fileChunkBytes;
          const chunkLength = Math.min(fileChunkBytes, file.sizeBytes - offset);
          const buffer = Buffer.alloc(chunkLength);
          if (chunkLength > 0) {
            const { bytesRead } = await handle.read(buffer, 0, chunkLength, offset);
            if (bytesRead !== chunkLength) {
              throw new HttpError(500, "An uploaded file changed while the backup was being created.");
            }
          }
          const chunk = {
            storageKey: file.storageKey,
            sizeBytes: file.sizeBytes,
            chunkIndex,
            chunkCount,
            data: buffer.toString("base64"),
          };
          yield `${firstChunk ? "" : ","}${JSON.stringify(chunk)}`;
          firstChunk = false;
        }
      } finally {
        await handle.close();
      }
    }
    yield "]}";
  }

  return Readable.from(serializeBackup());
}

export async function extractBackupJson(backupPath, stagingDirectory) {
  const metadataValues = [];
  await pipeline(
    chain([
      createReadStream(backupPath),
      parser(),
      pick({ filter: "metadata" }),
      streamValues(),
    ]),
    async function* collectMetadata(source) {
      for await (const item of source) metadataValues.push(item.value);
    },
  );
  const payload = metadataValues[0];
  if (metadataValues.length !== 1 || !payload
    || Buffer.byteLength(JSON.stringify(payload), "utf8") > maximumDatabaseEntryBytes) {
    throw new HttpError(413, "The backup database data is invalid or too large.");
  }

  const extractedFiles = new Map();
  const fileProgress = new Map();
  await pipeline(
    chain([
      createReadStream(backupPath),
      parser(),
      pick({ filter: "files" }),
      streamArray(),
    ]),
    async function* extractChunks(source) {
      for await (const { value: chunk } of source) {
        const { storageKey, sizeBytes, chunkIndex, chunkCount, data } = chunk || {};
        if (!/^[\da-f-]{36}$/i.test(storageKey)
          || !Number.isSafeInteger(sizeBytes) || sizeBytes < 0
          || sizeBytes > maximumBackupBytes
          || !Number.isSafeInteger(chunkIndex) || !Number.isSafeInteger(chunkCount)
          || chunkCount !== getChunkCount(sizeBytes) || chunkIndex < 0 || chunkIndex >= chunkCount
          || typeof data !== "string") {
          throw new HttpError(400, "The backup contains an invalid file chunk.");
        }
        let progress = fileProgress.get(storageKey);
        if (!progress) {
          if (chunkIndex !== 0 || extractedFiles.has(storageKey)) {
            throw new HttpError(400, "The backup contains duplicate or out-of-order file chunks.");
          }
          progress = { sizeBytes, chunkCount, nextChunkIndex: 0 };
          fileProgress.set(storageKey, progress);
        }
        if (progress.sizeBytes !== sizeBytes || progress.chunkCount !== chunkCount
          || progress.nextChunkIndex !== chunkIndex) {
          throw new HttpError(400, "The backup contains incomplete or out-of-order file chunks.");
        }

        const buffer = Buffer.from(data, "base64");
        const expectedBytes = Math.min(fileChunkBytes, sizeBytes - chunkIndex * fileChunkBytes);
        if (buffer.toString("base64") !== data || buffer.length !== expectedBytes) {
          throw new HttpError(400, "The backup contains an invalid or damaged file chunk.");
        }
        await appendFile(path.join(stagingDirectory, `${storageKey}.data`), buffer, {
          flag: chunkIndex === 0 ? "wx" : "a",
        });
        progress.nextChunkIndex += 1;
        if (progress.nextChunkIndex === chunkCount) {
          extractedFiles.set(storageKey, { sizeBytes });
        }
      }
    },
  );

  if ([...fileProgress.values()].some(({ nextChunkIndex, chunkCount }) => nextChunkIndex !== chunkCount)) {
    throw new HttpError(400, "The backup contains incomplete file data.");
  }
  return { payload, extractedFiles };
}

export function validateBackupPayload(payload, metadata, extractedFiles) {
  if (!payload || payload.format !== backupFormat || payload.version !== backupVersion
    || !payload.tables || typeof payload.tables !== "object" || Array.isArray(payload.tables)
    || !Array.isArray(payload.files)) {
    throw new HttpError(400, "This is not a supported CSC Feed backup.");
  }

  const expectedTables = metadata.map(({ name }) => name).filter((name) => name !== sessionTable).sort();
  const tableNames = Object.keys(payload.tables).sort();
  if (expectedTables.length !== tableNames.length
    || expectedTables.some((name, index) => name !== tableNames[index])) {
    throw new HttpError(400, "The backup database schema does not match this application.");
  }

  for (const table of metadata) {
    if (table.name === sessionTable) continue;
    const rows = payload.tables[table.name];
    if (!Array.isArray(rows)) throw new HttpError(400, "The backup contains invalid table data.");
    const allowedColumns = new Set(table.columns.map(({ name }) => name));
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)
        || Object.keys(row).some((column) => !allowedColumns.has(column))
        || table.columns.some(({ name }) => !Object.hasOwn(row, name))) {
        throw new HttpError(400, "The backup contains invalid table data.");
      }
    }
  }

  const accounts = payload.tables.accounts;
  const credentials = payload.tables.auth_credentials;
  const activeSuperUsers = accounts.filter((account) => account.account_role === "super_admin" && account.active);
  if (!activeSuperUsers.length
    || !activeSuperUsers.some((account) => credentials.some((credential) => String(credential.account_id) === String(account.id)))) {
    throw new HttpError(400, "The backup must contain an active Super Admin account with sign-in credentials.");
  }

  const listedFiles = new Map();
  for (const file of payload.files) {
    if (!file || !/^[\da-f-]{36}$/i.test(file.storageKey)
      || !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 0
      || listedFiles.has(file.storageKey)) {
      throw new HttpError(400, "The backup contains an invalid file manifest.");
    }
    listedFiles.set(file.storageKey, file.sizeBytes);
  }

  const referencedFiles = [
    ...(payload.tables.reports || []).map((report) => report.storage_key),
    ...(payload.tables.report_files || []).map((file) => file.storage_key),
  ];
  if (referencedFiles.some((storageKey) => !listedFiles.has(storageKey))) {
    throw new HttpError(400, "The backup is missing a file referenced by its database records.");
  }

  if (listedFiles.size !== extractedFiles.size) {
    throw new HttpError(400, "The backup file manifest does not match its stored files.");
  }
  for (const [storageKey, sizeBytes] of listedFiles) {
    if (extractedFiles.get(storageKey)?.sizeBytes !== sizeBytes) {
      throw new HttpError(400, "A file in the backup is incomplete or damaged.");
    }
  }
}

function getTableRowsInRestoreOrder(metadata) {
  const priority = new Map([
    ["accounts", 0],
    ["projects", 1],
    ["account_project_assignments", 2],
    ["auth_credentials", 2],
    ["employee_devices", 2],
    ["reports", 3],
    ["report_files", 4],
    ["manpower_transfers", 5],
    ["employee_login_activity", 6],
  ]);
  return metadata
    .filter(({ name }) => name !== sessionTable)
    .sort((left, right) => (priority.get(left.name) ?? 100) - (priority.get(right.name) ?? 100));
}

export async function replaceDatabaseData(client, metadata, payload) {
  const supportedTables = new Set([
    "accounts",
    "account_project_assignments",
    "auth_credentials",
    "auth_sessions",
    "employee_devices",
    "employee_login_activity",
    "manpower_transfers",
    "projects",
    "report_files",
    "reports",
  ]);
  if (metadata.length !== supportedTables.size
    || metadata.some(({ name }) => !supportedTables.has(name))) {
    throw new HttpError(400, "The backup database schema is not supported by this application version.");
  }

  await client.query('UPDATE cscfeed."accounts" SET project_id = NULL');
  await client.query('UPDATE cscfeed."projects" SET manager_id = NULL, created_by = NULL');
  const deleteOrder = [
    "employee_login_activity",
    "report_files",
    "reports",
    "account_project_assignments",
    "manpower_transfers",
    sessionTable,
    "employee_devices",
    "auth_credentials",
    "projects",
    "accounts",
  ];
  const availableTables = new Set(metadata.map(({ name }) => name));
  for (const name of deleteOrder) {
    if (availableTables.has(name)) {
      await client.query(`DELETE FROM cscfeed.${quoteIdentifier(name)}`);
    }
  }

  for (const table of getTableRowsInRestoreOrder(metadata)) {
    for (const row of payload.tables[table.name]) {
      const deferredColumns = table.name === "accounts" ? new Set(["project_id"]) : new Set();
      const columns = table.columns.filter(({ name }) => Object.hasOwn(row, name));
      const names = columns.map(({ name }) => quoteIdentifier(name)).join(", ");
      const placeholders = columns.map((_, index) => `$${index + 1}`).join(", ");
      const identityClause = columns.some(({ identity }) => identity) ? " OVERRIDING SYSTEM VALUE" : "";
      const values = columns.map(({ name }) => deferredColumns.has(name) ? null : row[name]);
      await client.query(
        `INSERT INTO cscfeed.${quoteIdentifier(table.name)} (${names})${identityClause} VALUES (${placeholders})`,
        values,
      );
    }
  }

  for (const row of payload.tables.accounts) {
    if (row.project_id === null || row.project_id === undefined) continue;
    await client.query(
      'UPDATE cscfeed."accounts" SET project_id = $1 WHERE id = $2',
      [row.project_id, row.id],
    );
  }

  for (const table of metadata) {
    const identityColumn = table.columns.find(({ identity }) => identity);
    if (!identityColumn) continue;
    const tableName = `cscfeed.${table.name}`;
    const columnName = quoteIdentifier(identityColumn.name);
    await client.query(
      `SELECT setval(
         pg_get_serial_sequence($1, $2),
         COALESCE(MAX(${columnName}), 1),
         MAX(${columnName}) IS NOT NULL
       ) FROM cscfeed.${quoteIdentifier(table.name)}`,
      [tableName, identityColumn.name],
    );
  }
}

export async function replaceStoredFiles(storageRoot, stagingDirectory) {
  const oldFilesDirectory = path.join(stagingDirectory, "previous-files");
  const newFileNames = await readdir(stagingDirectory);
  const existingNames = (await readdir(storageRoot)).filter((name) => /^[\da-f-]{36}\.data$/i.test(name));
  const movedOldFiles = [];
  const installedNewFiles = [];
  await mkdir(oldFilesDirectory, { recursive: true });

  try {
    for (const name of existingNames) {
      const source = path.join(storageRoot, name);
      const destination = path.join(oldFilesDirectory, name);
      await rename(source, destination);
      movedOldFiles.push(name);
    }
    for (const name of newFileNames.filter((entry) => /^[\da-f-]{36}\.data$/i.test(entry))) {
      const source = path.join(stagingDirectory, name);
      await rename(source, path.join(storageRoot, name));
      installedNewFiles.push(name);
    }
  } catch (error) {
    let rollbackFailed = false;
    for (const name of installedNewFiles) {
      try {
        await rm(path.join(storageRoot, name), { force: true });
      } catch {
        rollbackFailed = true;
      }
    }
    for (const name of movedOldFiles) {
      try {
        await rename(path.join(oldFilesDirectory, name), path.join(storageRoot, name));
      } catch {
        rollbackFailed = true;
      }
    }
    if (rollbackFailed) {
      const recoveryError = new HttpError(500, "File restore failed and automatic rollback was incomplete; recovery copies were retained on the server.");
      recoveryError.preserveBackupFiles = true;
      console.error("Stored-file rollback was incomplete; recovery copies remain at:", oldFilesDirectory);
      console.error("Stored-file restore error:", error);
      throw recoveryError;
    }
    throw error;
  }

  return async () => {
    let rollbackFailed = false;
    for (const name of installedNewFiles) {
      try {
        await rm(path.join(storageRoot, name), { force: true });
      } catch {
        rollbackFailed = true;
      }
    }
    for (const name of movedOldFiles) {
      try {
        await rename(path.join(oldFilesDirectory, name), path.join(storageRoot, name));
      } catch {
        rollbackFailed = true;
      }
    }
    if (rollbackFailed) {
      const error = new HttpError(500, "File restore rollback was incomplete; recovery copies were retained on the server.");
      error.preserveBackupFiles = true;
      console.error("Stored-file rollback was incomplete; recovery copies remain at:", oldFilesDirectory);
      throw error;
    }
  };
}

export async function cleanupBackupDirectory(directory) {
  await rm(directory, { recursive: true, force: true });
}

export function backupFileName(storageRoot, storageKey) {
  if (!/^[\da-f-]{36}$/i.test(storageKey)) {
    throw new HttpError(400, "The backup contains an invalid stored file key.");
  }
  return path.join(storageRoot, `${storageKey}.data`);
}
