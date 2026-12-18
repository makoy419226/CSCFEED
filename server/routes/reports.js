import express from "express";
import PDFDocument from "pdfkit";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { access } from "node:fs/promises";
import yazl from "yazl";
import {
  asc,
  and,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import {
  accounts,
  projects,
  reportCommentNotifications,
  reportComments,
  reportCommentReactions,
  reportFiles,
  reports,
} from "../../src/db/schema.js";
import { reportCommentReactionEmojis } from "../../src/comment-reactions.js";
import { asyncRoute, HttpError } from "../errors.js";
import {
  canManageProjectReports,
  canEditProjectReports,
  hasAdminAccess,
  requireAdmin,
  requireIdentity,
  requireProjectManager,
  requireProjectReportManager,
  requireSuperUser,
  superUserRole,
} from "../identity.js";
import { assertReportTransition } from "../domain/report-workflow.js";
import {
  commitUpload,
  formatFileSize,
  getStoredFilePath,
  removeLocalFile,
  reportUpload,
} from "../storage/local.js";
import { isSupportedReportFile, sanitizeUploadFileName } from "../report-files.js";
import {
  idParamsSchema,
  projectIdParamsSchema,
  punchIdParamsSchema,
  reportBulkDeleteSchema,
  reportCommentSchema,
  reportCommentReactionParamsSchema,
  reportCommentReactionSchema,
  reportEditSchema,
  reportFileParamsSchema,
  reportFormSchema,
  reportQuerySchema,
} from "../schemas.js";
import { validate } from "../validation.js";

const concordLogoPath = fileURLToPath(new URL("../../public/concord-header-mark.png", import.meta.url));

function toAttachment(file) {
  const fileExtension = path.extname(file.fileName).slice(1).toUpperCase();
  return {
    id: file.id === null || file.id === undefined ? null : String(file.id),
    fileName: file.fileName,
    fileSize: formatFileSize(Number(file.fileSizeBytes)),
    fileSizeBytes: Number(file.fileSizeBytes),
    type: fileExtension || "FILE",
  };
}

function toReport(row, attachments = []) {
  const files = attachments.length
    ? attachments.map(toAttachment)
    : [toAttachment({ ...row, id: null })];
  return {
    id: String(row.id),
    projectId: String(row.projectId),
    projectName: row.projectName,
    title: row.title,
    description: row.description,
    user: row.uploaderName,
    designation: row.uploaderDesignation,
    date: row.reportDate,
    createdAt: row.createdAt,
    fileName: files[0].fileName,
    fileSize: files[0].fileSize,
    fileSizeBytes: files[0].fileSizeBytes,
    type: files[0].type,
    files,
  };
}

function createReportPdf(report, attachments) {
  return new Promise((resolve, reject) => {
    const recordedAt = report.createdAt
      ? new Intl.DateTimeFormat("en-US", { timeStyle: "medium", hour12: true }).format(new Date(report.createdAt))
      : "Time unavailable";
    const document = new PDFDocument({
      size: "A4",
      margin: 54,
      info: {
        Title: report.title,
        Author: report.uploaderName,
        Subject: "CSC Feed report summary",
      },
    });
    const chunks = [];
    document.on("data", (chunk) => chunks.push(chunk));
    document.once("end", () => resolve(Buffer.concat(chunks)));
    document.once("error", reject);

    const headerTop = document.page.margins.top;
    const logoSize = 58;
    document.image(concordLogoPath, (document.page.width - logoSize) / 2, headerTop, {
      fit: [logoSize, logoSize],
    });
    document.fillColor("#354258").font("Helvetica-Bold").fontSize(9)
      .text("CONCORD STARS CONTRACTING L.L.C.", document.page.margins.left, headerTop + logoSize + 6, {
        align: "center",
        width: document.page.width - document.page.margins.left - document.page.margins.right,
      });
    document.y = headerTop + logoSize + 29;
    document.x = document.page.margins.left;
    document.fillColor("#202b3d").font("Helvetica").fontSize(22).text(report.title);
    document.moveDown(0.8);

    const columns = [
      { label: "REPORT ID", value: String(report.id), width: 45 },
      { label: "PROJECT NAME", value: report.projectName, width: 80 },
      { label: "TITLE", value: report.title, width: 75 },
      { label: "DESCRIPTION", value: report.description || "No description provided.", width: 130 },
      { label: "DATE OF REPORT", value: report.reportDate, width: 72 },
      { label: "TIME RECORDED", value: recordedAt, width: 85 },
    ];
    const tableX = document.x;
    const padding = 5;
    const headerHeight = 28;
    const rowHeight = Math.max(...columns.map((column) => {
      document.font("Helvetica").fontSize(8);
      return document.heightOfString(column.value, {
        width: column.width - padding * 2,
        lineGap: 2,
      }) + padding * 2;
    }));
    let tableY = document.y;

    const drawCell = (x, y, width, height, text, isHeader) => {
      document.rect(x, y, width, height)
        .fillAndStroke(isHeader ? "#edf3f9" : "#ffffff", "#d5dde7");
      document.fillColor(isHeader ? "#354258" : "#455369")
        .font(isHeader ? "Helvetica-Bold" : "Helvetica")
        .fontSize(isHeader ? 7 : 8)
        .text(text, x + padding, y + padding, {
          width: width - padding * 2,
          lineGap: 2,
        });
    };

    if (tableY + headerHeight + rowHeight > document.page.height - document.page.margins.bottom) {
      document.addPage();
      tableY = document.y;
    }

    let columnX = tableX;
    for (const column of columns) {
      drawCell(columnX, tableY, column.width, headerHeight, column.label, true);
      drawCell(columnX, tableY + headerHeight, column.width, rowHeight, column.value, false);
      columnX += column.width;
    }
    document.y = tableY + headerHeight + rowHeight + 24;
    document.x = document.page.margins.left;
    document.fillColor("#536177").font("Helvetica").fontSize(10)
      .text(`Uploaded by: ${report.uploaderName}${report.uploaderDesignation ? ` · ${report.uploaderDesignation}` : ""}`);
    document.moveDown(1);
    document.fillColor("#202b3d").fontSize(13).text("Evidence");
    document.moveDown(0.35);
    document.fillColor("#455369").fontSize(10)
      .text(`${attachments.length} file${attachments.length === 1 ? "" : "s"} included in the evidence folder.`);
    document.end();
  });
}

function packageFileName(title, reportId) {
  const safeTitle = title.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+/, "").slice(0, 80) || "report";
  return `${safeTitle}-${reportId}-package.zip`;
}

function projectArchiveFileName(projectName) {
  const safeName = projectName.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+/, "").slice(0, 80) || "project";
  return `${safeName}-reports.zip`;
}

function reportDateRangeFileName(fileName, fromDate, toDate) {
  if (!fromDate && !toDate) return fileName;
  const dateRange = `${fromDate || "beginning"}-to-${toDate || "present"}`;
  return fileName.replace(/\.zip$/i, `-${dateRange}.zip`);
}

function projectArchiveFolder(report) {
  const safeName = report.projectName.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+/, "").slice(0, 80) || "project";
  return `${report.projectId}-${safeName}`;
}

function reportArchiveFolder(report) {
  const safeTitle = report.title.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+/, "").slice(0, 80) || "report";
  return `${report.reportDate}-${report.id}-${safeTitle}`;
}

function streamZipFile(zipFile, res, next) {
  let packageFailed = false;
  const failPackage = (error) => {
    if (packageFailed) return;
    packageFailed = true;
    zipFile.outputStream.unpipe(res);
    if (!zipFile.outputStream.destroyed) zipFile.outputStream.destroy();
    if (res.headersSent) res.destroy(error);
    else next(error);
  };
  zipFile.on("error", failPackage);
  zipFile.outputStream.on("error", failPackage);
  res.on("close", () => {
    if (!res.writableEnded) zipFile.outputStream.destroy();
  });
  zipFile.outputStream.pipe(res);
  zipFile.end();
}

function uniqueEvidencePath(fileName, index, usedNames) {
  const safeName = sanitizeUploadFileName(fileName) || `evidence-${index + 1}`;
  const extension = path.extname(safeName);
  const baseName = safeName.slice(0, safeName.length - extension.length) || `evidence-${index + 1}`;
  let candidate = safeName;
  let suffix = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${baseName}-${suffix}${extension}`;
    suffix += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return `evidence/${candidate}`;
}

async function addReportEntries(zipFile, reportRows, attachmentRows, includeProjectFolders = false) {
  const attachmentsByReport = new Map();
  for (const attachment of attachmentRows) {
    const reportId = String(attachment.reportId);
    const files = attachmentsByReport.get(reportId) || [];
    files.push(attachment);
    attachmentsByReport.set(reportId, files);
  }

  for (const report of reportRows) {
    const attachments = attachmentsByReport.get(String(report.id));
    const files = attachments?.length ? attachments : [{
      fileName: report.fileName,
      storageKey: report.storageKey,
      fileSizeBytes: report.fileSizeBytes,
    }];
    const usedEvidenceNames = new Set();
    const folderParts = includeProjectFolders ? [projectArchiveFolder(report)] : [];
    folderParts.push(reportArchiveFolder(report));
    const folder = folderParts.join("/");
    for (const [index, file] of files.entries()) {
      const filePath = getStoredFilePath(file.storageKey);
      try {
        await access(filePath);
      } catch (error) {
        if (error.code === "ENOENT") throw new HttpError(404, `An attachment for report ${report.id} is missing.`);
        throw error;
      }
      zipFile.addFile(filePath, `${folder}/${uniqueEvidencePath(file.fileName, index, usedEvidenceNames)}`);
    }

    const pdf = await createReportPdf(report, files);
    zipFile.addBuffer(pdf, `${folder}/report.pdf`);
  }
}

async function cleanupUpload(filePath) {
  if (!filePath) return;
  try {
    await removeLocalFile(filePath);
  } catch (error) {
    console.error("Could not remove an incomplete report upload:", error);
  }
}

async function cleanupUploads(filePaths) {
  for (const filePath of filePaths) await cleanupUpload(filePath);
}

async function listReports(db, identity, query, maxUploadBytes, ownerId = null) {
  const { projectId, fromDate, toDate, q } = query;
  const filters = [isNull(reports.archivedAt), eq(projects.active, true)];
  if (ownerId !== null) filters.push(eq(reports.uploadedBy, ownerId));
  filters.push(...reportOwnerFilters(identity));
  if (projectId) filters.push(eq(reports.projectId, projectId));
  if (fromDate) filters.push(gte(reports.reportDate, fromDate));
  if (toDate) filters.push(lte(reports.reportDate, toDate));
  if (q) {
    const escapedQuery = q.replace(/[\\%_]/g, "\\$&");
    const pattern = `%${escapedQuery}%`;
    filters.push(or(
      ilike(reports.title, pattern),
      ilike(reports.description, pattern),
      ilike(reports.uploaderName, pattern),
      ilike(reports.uploaderDesignation, pattern),
      ilike(reports.fileName, pattern),
    ));
  }

  const rows = await db.select({
    id: reports.id,
    projectId: reports.projectId,
    projectName: projects.name,
    title: reports.title,
    description: reports.description,
    uploaderName: reports.uploaderName,
    uploaderDesignation: reports.uploaderDesignation,
    reportDate: reports.reportDate,
    createdAt: reports.createdAt,
    fileName: reports.fileName,
    fileSizeBytes: reports.fileSizeBytes,
  })
    .from(reports)
    .innerJoin(projects, eq(projects.id, reports.projectId))
    .where(and(...filters))
    .orderBy(desc(reports.reportDate), desc(reports.createdAt));

  const attachmentRows = rows.length
    ? await db.select({
      id: reportFiles.id,
      reportId: reportFiles.reportId,
      fileName: reportFiles.fileName,
      fileSizeBytes: reportFiles.fileSizeBytes,
    })
      .from(reportFiles)
      .where(inArray(reportFiles.reportId, rows.map((row) => row.id)))
      .orderBy(asc(reportFiles.id))
    : [];
  const attachmentsByReport = new Map();
  for (const attachment of attachmentRows) {
    const reportId = String(attachment.reportId);
    const files = attachmentsByReport.get(reportId) || [];
    files.push(attachment);
    attachmentsByReport.set(reportId, files);
  }

  return {
    success: true,
    data: rows.map((row) => toReport(row, attachmentsByReport.get(String(row.id)))),
    maxUploadBytes,
  };
}

function reportOwnerFilters(identity) {
  if (hasAdminAccess(identity.role)) return [];
  const projectIds = [...new Set([
    ...(identity.projectIds || [identity.projectId]),
    ...(identity.projectManagerProjectIds || []),
  ].filter(Boolean).map(Number))];
  const assignedProjectReports = projectIds.length
    ? inArray(reports.projectId, projectIds)
    : null;
  return [assignedProjectReports
    ? or(assignedProjectReports, eq(reports.uploadedBy, identity.id))
    : eq(reports.uploadedBy, identity.id)];
}

function canCommentOnReport(identity, projectId) {
  if (hasAdminAccess(identity.role)) return true;
  const projectIds = [
    ...(identity.projectIds || [identity.projectId]),
    ...(identity.projectManagerProjectIds || []),
  ].filter(Boolean).map((id) => String(id));
  return new Set(projectIds).has(String(projectId));
}

function groupCommentReactions(rows, accountId) {
  const grouped = new Map();
  for (const row of rows) {
    const commentId = String(row.commentId);
    if (!grouped.has(commentId)) grouped.set(commentId, new Map());
    const reactions = grouped.get(commentId);
    const existing = reactions.get(row.reaction);
    if (existing) {
      existing.count += 1;
      existing.reactedByMe ||= String(row.accountId) === String(accountId);
      existing.reactors.push({ name: row.accountName });
    } else {
      reactions.set(row.reaction, {
        reaction: row.reaction,
        count: 1,
        reactedByMe: String(row.accountId) === String(accountId),
        reactors: [{ name: row.accountName }],
      });
    }
  }
  return new Map([...grouped].map(([commentId, reactions]) => [
    commentId,
    reportCommentReactionEmojis
      .filter((reaction) => reactions.has(reaction))
      .map((reaction) => reactions.get(reaction)),
  ]));
}

async function findVisibleComment(db, reportId, commentId, identity) {
  const [comment] = await db.select({
    id: reportComments.id,
    authorId: reportComments.authorId,
  })
    .from(reportComments)
    .innerJoin(reports, eq(reports.id, reportComments.reportId))
    .where(and(
      eq(reportComments.id, commentId),
      eq(reportComments.reportId, reportId),
      isNull(reports.archivedAt),
      ...reportOwnerFilters(identity),
    ))
    .limit(1);
  if (!comment) throw new HttpError(404, "Comment not found.");
  return comment;
}

async function createProjectNotifications(database, { projectId, excludedAccountId, reportId, commentId = null, notificationType }) {
  const recipientResult = await database.execute(sql`
    SELECT DISTINCT account.id
      FROM cscfeed.accounts AS account
      LEFT JOIN cscfeed.account_project_assignments AS assignment
        ON assignment.account_id = account.id
      LEFT JOIN cscfeed.projects AS project
        ON project.id = ${projectId}
     WHERE account.active = true
       AND account.id <> ${excludedAccountId}
       AND (
         account.account_role IN ('admin', 'super_admin')
         OR project.manager_id = account.id
         OR assignment.project_id = ${projectId}
       )
  `);
  const recipientIds = recipientResult.rows
    .map((row) => Number(row.id))
    .filter((id) => Number.isInteger(id) && id > 0);
  if (!recipientIds.length) return;

  await database.insert(reportCommentNotifications).values(recipientIds.map((accountId) => ({
    accountId,
    reportId,
    commentId,
    notificationType,
  })));
}

export function createReportsRouter({ db, maxUploadBytes }) {
  const router = express.Router();
  router.use(requireIdentity(db));

  router.get("/notifications", asyncRoute(async (req, res) => {
    const rows = await db.select({
      id: reportCommentNotifications.id,
      notificationType: reportCommentNotifications.notificationType,
      reportId: reportCommentNotifications.reportId,
      commentId: reportCommentNotifications.commentId,
      createdAt: reportCommentNotifications.createdAt,
      readAt: reportCommentNotifications.readAt,
      reportTitle: reports.title,
      projectId: reports.projectId,
      projectName: projects.name,
      reportDate: reports.reportDate,
      authorName: reportComments.authorName,
      authorDesignation: reportComments.authorDesignation,
      actorName: reportCommentNotifications.actorName,
      reaction: reportCommentNotifications.reaction,
      body: reportComments.body,
      commentCreatedAt: reportComments.createdAt,
      uploaderName: reports.uploaderName,
      reportDescription: reports.description,
    })
      .from(reportCommentNotifications)
      .leftJoin(reportComments, eq(reportComments.id, reportCommentNotifications.commentId))
      .innerJoin(reports, eq(reports.id, reportCommentNotifications.reportId))
      .innerJoin(projects, eq(projects.id, reports.projectId))
      .where(and(
        eq(reportCommentNotifications.accountId, req.identity.id),
        isNull(reports.archivedAt),
        eq(projects.active, true),
      ))
      .orderBy(desc(reportCommentNotifications.createdAt), desc(reportCommentNotifications.id))
      .limit(100);
    return res.json({
      success: true,
      data: rows.map((row) => ({
        id: String(row.id),
        notificationType: row.notificationType,
        reportId: String(row.reportId),
        commentId: row.commentId === null ? null : String(row.commentId),
        projectId: String(row.projectId),
        projectName: row.projectName,
        reportTitle: row.reportTitle,
        reportDate: row.reportDate,
        authorName: row.authorName || row.uploaderName,
        authorDesignation: row.authorDesignation,
        actorName: row.actorName,
        reaction: row.reaction,
        body: row.body || row.reportDescription,
        createdAt: row.notificationType === "reaction" ? row.createdAt : row.commentCreatedAt || row.createdAt,
        readAt: row.readAt,
      })),
    });
  }));

  router.patch("/notifications/read-all", asyncRoute(async (req, res) => {
    await db.update(reportCommentNotifications)
      .set({ readAt: new Date() })
      .where(and(
        eq(reportCommentNotifications.accountId, req.identity.id),
        isNull(reportCommentNotifications.readAt),
      ));
    return res.json({ success: true, data: { updated: true } });
  }));

  router.patch("/notifications/:id/read", validate(idParamsSchema, "params"), asyncRoute(async (req, res) => {
    const [updated] = await db.update(reportCommentNotifications)
      .set({ readAt: new Date() })
      .where(and(
        eq(reportCommentNotifications.id, req.validated.params.id),
        eq(reportCommentNotifications.accountId, req.identity.id),
      ))
      .returning({ id: reportCommentNotifications.id });
    return res.json({
      success: true,
      data: { id: updated ? String(updated.id) : null },
    });
  }));

  router.delete("/selected", requireSuperUser, validate(reportBulkDeleteSchema), asyncRoute(async (req, res) => {
    const reportIds = req.validated.body.ids;
    const filePaths = await db.transaction(async (tx) => {
      const reportRows = await tx.select({
        id: reports.id,
        storageKey: reports.storageKey,
      })
        .from(reports)
        .where(inArray(reports.id, reportIds))
        .for("update");

      if (reportRows.length !== reportIds.length) {
        throw new HttpError(404, "One or more selected reports were not found.");
      }

      const attachmentRows = await tx.select({ storageKey: reportFiles.storageKey })
        .from(reportFiles)
        .where(inArray(reportFiles.reportId, reportIds));
      const storageKeys = new Set([
        ...reportRows.map((report) => report.storageKey),
        ...attachmentRows.map((file) => file.storageKey),
      ]);
      const paths = [...storageKeys].map((storageKey) => getStoredFilePath(storageKey));

      const deleted = await tx.delete(reports)
        .where(inArray(reports.id, reportIds))
        .returning({ id: reports.id });
      if (deleted.length !== reportIds.length) {
        throw new HttpError(409, "A selected report changed while the request was being processed.");
      }
      return paths;
    });

    let cleanupPendingCount = 0;
    for (const filePath of filePaths) {
      try {
        await removeLocalFile(filePath);
      } catch (error) {
        cleanupPendingCount += 1;
        console.error("A report was deleted, but its stored evidence file could not be removed:", error);
      }
    }

    return res.json({
      success: true,
      data: { deletedCount: reportIds.length, cleanupPendingCount },
    });
  }));

  router.get("/", requireAdmin, validate(reportQuerySchema, "query"), asyncRoute(async (req, res) => {
    return res.json(await listReports(db, req.identity, req.validated.query, maxUploadBytes));
  }));

  router.get("/managed", requireProjectManager, validate(reportQuerySchema, "query"), asyncRoute(async (req, res) => {
    return res.json(await listReports(db, req.identity, req.validated.query, maxUploadBytes));
  }));

  router.get("/mine", validate(reportQuerySchema, "query"), asyncRoute(async (req, res) => {
    return res.json(await listReports(db, req.identity, req.validated.query, maxUploadBytes));
  }));

  router.get("/:id/comments", validate(idParamsSchema, "params"), asyncRoute(async (req, res) => {
    const reportId = req.validated.params.id;
    const [report] = await db.select({ id: reports.id })
      .from(reports)
      .where(and(
        eq(reports.id, reportId),
        isNull(reports.archivedAt),
        ...reportOwnerFilters(req.identity),
      ))
      .limit(1);
    if (!report) throw new HttpError(404, "Report not found.");

    const comments = await db.select({
      id: reportComments.id,
      authorName: reportComments.authorName,
      authorDesignation: reportComments.authorDesignation,
      body: reportComments.body,
      createdAt: reportComments.createdAt,
    })
      .from(reportComments)
      .where(eq(reportComments.reportId, reportId))
      .orderBy(asc(reportComments.createdAt), asc(reportComments.id));
    const reactionRows = comments.length
      ? await db.select({
        commentId: reportCommentReactions.commentId,
        accountId: reportCommentReactions.accountId,
        reaction: reportCommentReactions.reaction,
        accountName: accounts.fullName,
      })
        .from(reportCommentReactions)
        .innerJoin(accounts, eq(accounts.id, reportCommentReactions.accountId))
        .where(inArray(reportCommentReactions.commentId, comments.map((comment) => comment.id)))
      : [];
    const reactionsByComment = groupCommentReactions(reactionRows, req.identity.id);
    return res.json({
      success: true,
      data: comments.map((comment) => ({
        id: String(comment.id),
        authorName: comment.authorName,
        authorDesignation: comment.authorDesignation,
        body: comment.body,
        createdAt: comment.createdAt,
        reactions: reactionsByComment.get(String(comment.id)) || [],
      })),
    });
  }));

  router.post("/:id/comments", validate(idParamsSchema, "params"), validate(reportCommentSchema), asyncRoute(async (req, res) => {
    const reportId = req.validated.params.id;
    const [report] = await db.select({ id: reports.id, projectId: reports.projectId })
      .from(reports)
      .where(and(
        eq(reports.id, reportId),
        isNull(reports.archivedAt),
        ...reportOwnerFilters(req.identity),
      ))
      .limit(1);
    if (!report) throw new HttpError(404, "Report not found.");
    if (!canCommentOnReport(req.identity, report.projectId)) {
      throw new HttpError(403, "You are unassigned to this project.");
    }

    const createComment = async (database) => {
      const [comment] = await database.insert(reportComments).values({
        reportId,
        authorId: req.identity.id,
        authorName: req.identity.name,
        authorDesignation: req.identity.designation || "",
        body: req.validated.body.body,
      }).returning({
        id: reportComments.id,
        authorName: reportComments.authorName,
        authorDesignation: reportComments.authorDesignation,
        body: reportComments.body,
        createdAt: reportComments.createdAt,
      });
      await createProjectNotifications(database, {
        projectId: report.projectId,
        excludedAccountId: req.identity.id,
        reportId,
        commentId: comment.id,
        notificationType: "comment",
      });
      return comment;
    };
    const comment = typeof db.transaction === "function"
      ? await db.transaction(createComment)
      : await createComment(db);
    return res.status(201).json({
      success: true,
      data: {
        id: String(comment.id),
        authorName: comment.authorName,
        authorDesignation: comment.authorDesignation,
        body: comment.body,
        createdAt: comment.createdAt,
        reactions: [],
      },
    });
  }));

  router.put("/:id/comments/:commentId/reactions", validate(reportCommentReactionParamsSchema, "params"), validate(reportCommentReactionSchema), asyncRoute(async (req, res) => {
    const { id: reportId, commentId } = req.validated.params;
    const comment = await findVisibleComment(db, reportId, commentId, req.identity);
    const { reaction, active } = req.validated.body;
    const updateReaction = async (database) => {
      if (active) {
        await database.insert(reportCommentReactions)
          .values({ commentId, accountId: req.identity.id, reaction })
          .onConflictDoNothing();
        if (comment.authorId && String(comment.authorId) !== String(req.identity.id)) {
          await database.insert(reportCommentNotifications)
            .values({
              accountId: comment.authorId,
              reportId,
              commentId,
              notificationType: "reaction",
              actorName: req.identity.name,
              reaction,
            })
            .onConflictDoUpdate({
              target: [
                reportCommentNotifications.accountId,
                reportCommentNotifications.commentId,
                reportCommentNotifications.notificationType,
              ],
              targetWhere: sql`${reportCommentNotifications.commentId} IS NOT NULL`,
              set: {
                actorName: req.identity.name,
                reaction,
                createdAt: new Date(),
                readAt: null,
              },
            });
        }
      } else {
        await database.delete(reportCommentReactions)
          .where(and(
            eq(reportCommentReactions.commentId, commentId),
            eq(reportCommentReactions.accountId, req.identity.id),
            eq(reportCommentReactions.reaction, reaction),
          ));
      }

      const reactionRows = await database.select({
        commentId: reportCommentReactions.commentId,
        accountId: reportCommentReactions.accountId,
        reaction: reportCommentReactions.reaction,
        accountName: accounts.fullName,
      })
        .from(reportCommentReactions)
        .innerJoin(accounts, eq(accounts.id, reportCommentReactions.accountId))
        .where(eq(reportCommentReactions.commentId, commentId));
      return groupCommentReactions(reactionRows, req.identity.id).get(String(commentId)) || [];
    };
    const reactions = typeof db.transaction === "function"
      ? await db.transaction(updateReaction)
      : await updateReaction(db);
    return res.json({ success: true, data: reactions });
  }));

  router.get("/by-uploader/:punchId", requireAdmin, validate(punchIdParamsSchema, "params"), validate(reportQuerySchema, "query"), asyncRoute(async (req, res) => {
    const [account] = await db.select({ id: accounts.id })
      .from(accounts)
      .where(and(
        eq(accounts.punchId, req.validated.params.punchId),
        inArray(accounts.accountRole, ["employee", "admin", "project_manager", superUserRole]),
      ))
      .limit(1);
    if (!account) throw new HttpError(404, "Employee account not found.");

    return res.json(await listReports(
      db,
      req.identity,
      req.validated.query,
      maxUploadBytes,
      Number(account.id),
    ));
  }));

  router.get("/projects/export", requireProjectReportManager, validate(reportQuerySchema, "query"), asyncRoute(async (req, res, next) => {
    const { fromDate, toDate } = req.validated.query;
    const projectFilters = [eq(projects.active, true)];
    if (!hasAdminAccess(req.identity.role)) {
      projectFilters.push(inArray(projects.id, req.identity.projectManagerProjectIds.map(Number)));
    }

    const projectRows = await db.select({
      id: projects.id,
      name: projects.name,
    })
      .from(projects)
      .where(and(...projectFilters))
      .orderBy(asc(projects.name));

    if (projectRows.length === 0) throw new HttpError(404, "There are no active projects available to export.");

    const projectIds = projectRows.map((project) => project.id);
    const reportRows = await db.select({
      id: reports.id,
      projectId: reports.projectId,
      projectName: projects.name,
      title: reports.title,
      description: reports.description,
      uploaderName: reports.uploaderName,
      uploaderDesignation: reports.uploaderDesignation,
      reportDate: reports.reportDate,
      createdAt: reports.createdAt,
      fileName: reports.fileName,
      storageKey: reports.storageKey,
      fileSizeBytes: reports.fileSizeBytes,
    })
      .from(reports)
      .innerJoin(projects, eq(projects.id, reports.projectId))
      .where(and(
        inArray(reports.projectId, projectIds),
        eq(projects.active, true),
        isNull(reports.archivedAt),
        ...(fromDate ? [gte(reports.reportDate, fromDate)] : []),
        ...(toDate ? [lte(reports.reportDate, toDate)] : []),
      ))
      .orderBy(asc(projects.name), desc(reports.reportDate), desc(reports.createdAt));

    if (reportRows.length === 0) throw new HttpError(404, "There are no active reports to export.");

    const attachmentRows = await db.select({
      id: reportFiles.id,
      reportId: reportFiles.reportId,
      fileName: reportFiles.fileName,
      storageKey: reportFiles.storageKey,
      fileSizeBytes: reportFiles.fileSizeBytes,
    })
      .from(reportFiles)
      .where(inArray(reportFiles.reportId, reportRows.map((report) => report.id)))
      .orderBy(asc(reportFiles.id));

    const zipFile = new yazl.ZipFile();
    await addReportEntries(zipFile, reportRows, attachmentRows, true);

    const archiveName = hasAdminAccess(req.identity.role) ? "all-projects-reports.zip" : "assigned-projects-reports.zip";
    res.attachment(reportDateRangeFileName(archiveName, fromDate, toDate));
    res.setHeader("X-Content-Type-Options", "nosniff");
    streamZipFile(zipFile, res, next);
  }));

  router.get("/project/:projectId/export", requireProjectReportManager, validate(projectIdParamsSchema, "params"), validate(reportQuerySchema, "query"), asyncRoute(async (req, res, next) => {
    const projectId = req.validated.params.projectId;
    const { fromDate, toDate } = req.validated.query;
    if (!canManageProjectReports(req.identity, projectId)) {
      throw new HttpError(403, "You can only export reports from your assigned projects.");
    }

    const reportRows = await db.select({
      id: reports.id,
      projectId: reports.projectId,
      projectName: projects.name,
      title: reports.title,
      description: reports.description,
      uploaderName: reports.uploaderName,
      uploaderDesignation: reports.uploaderDesignation,
      reportDate: reports.reportDate,
      createdAt: reports.createdAt,
      fileName: reports.fileName,
      storageKey: reports.storageKey,
      fileSizeBytes: reports.fileSizeBytes,
    })
      .from(reports)
      .innerJoin(projects, eq(projects.id, reports.projectId))
      .where(and(
        eq(projects.id, projectId),
        eq(projects.active, true),
        isNull(reports.archivedAt),
        ...(fromDate ? [gte(reports.reportDate, fromDate)] : []),
        ...(toDate ? [lte(reports.reportDate, toDate)] : []),
      ))
      .orderBy(desc(reports.reportDate), desc(reports.createdAt));

    if (reportRows.length === 0) throw new HttpError(404, "This project has no active reports to export.");

    const attachmentRows = await db.select({
      id: reportFiles.id,
      reportId: reportFiles.reportId,
      fileName: reportFiles.fileName,
      storageKey: reportFiles.storageKey,
      fileSizeBytes: reportFiles.fileSizeBytes,
    })
      .from(reportFiles)
      .where(inArray(reportFiles.reportId, reportRows.map((report) => report.id)))
      .orderBy(asc(reportFiles.id));
    const zipFile = new yazl.ZipFile();
    await addReportEntries(zipFile, reportRows, attachmentRows);

    res.attachment(reportDateRangeFileName(projectArchiveFileName(reportRows[0].projectName), fromDate, toDate));
    res.setHeader("X-Content-Type-Options", "nosniff");
    streamZipFile(zipFile, res, next);
  }));

  router.get("/:id/download", validate(idParamsSchema, "params"), asyncRoute(async (req, res, next) => {
    const [report] = await db.select({
      id: reports.id,
      projectName: projects.name,
      title: reports.title,
      description: reports.description,
      uploaderName: reports.uploaderName,
      uploaderDesignation: reports.uploaderDesignation,
      reportDate: reports.reportDate,
      createdAt: reports.createdAt,
      fileName: reports.fileName,
      storageKey: reports.storageKey,
      fileSizeBytes: reports.fileSizeBytes,
    })
      .from(reports)
      .innerJoin(projects, eq(projects.id, reports.projectId))
      .where(and(
        eq(reports.id, req.validated.params.id),
        isNull(reports.archivedAt),
        ...reportOwnerFilters(req.identity),
      ))
      .limit(1);

    if (!report) throw new HttpError(404, "Report not found.");

    const attachments = await db.select({
      fileName: reportFiles.fileName,
      storageKey: reportFiles.storageKey,
      fileSizeBytes: reportFiles.fileSizeBytes,
    })
      .from(reportFiles)
      .where(eq(reportFiles.reportId, report.id))
      .orderBy(asc(reportFiles.id));
    const files = attachments.length ? attachments : [{
      fileName: report.fileName,
      storageKey: report.storageKey,
      fileSizeBytes: report.fileSizeBytes,
    }];
    const storedFiles = [];
    const usedEvidenceNames = new Set();
    for (const [index, file] of files.entries()) {
      const filePath = getStoredFilePath(file.storageKey);
      try {
        await access(filePath);
      } catch (error) {
        if (error.code === "ENOENT") throw new HttpError(404, "A stored report attachment is missing.");
        throw error;
      }
      storedFiles.push({
        filePath,
        archivePath: uniqueEvidencePath(file.fileName, index, usedEvidenceNames),
      });
    }

    const pdf = await createReportPdf(report, files);
    const zipFile = new yazl.ZipFile();
    res.attachment(packageFileName(report.title, report.id));
    res.setHeader("X-Content-Type-Options", "nosniff");
    zipFile.addBuffer(pdf, "report.pdf");
    for (const file of storedFiles) {
      zipFile.addFile(file.filePath, file.archivePath);
    }
    streamZipFile(zipFile, res, next);
  }));

  router.post("/", reportUpload.fields([{ name: "files" }, { name: "file" }]), asyncRoute(async (req, res) => {
    const uploads = [
      ...(req.files?.files || []),
      ...(req.files?.file || []),
    ];
    const parsed = reportFormSchema.safeParse(req.body);
    if (!parsed.success) {
      await cleanupUploads(uploads.map((file) => file.path));
      throw new HttpError(400, parsed.error.issues[0]?.message || "Invalid report details.");
    }
    if (uploads.length === 0) {
      throw new HttpError(400, "Choose at least one report file to upload.");
    }

    const files = uploads.map((file) => ({
      upload: file,
      fileName: sanitizeUploadFileName(file.originalname),
    }));
    const invalidFile = files.find(({ fileName }) =>
      !fileName || fileName.length > 255 || !isSupportedReportFile(fileName),
    );
    if (invalidFile) {
      await cleanupUploads(uploads.map((file) => file.path));
      throw new HttpError(
        400,
        "Choose supported image, PDF, Word, Excel, CSV, or text files with names up to 255 characters.",
      );
    }

    const committedFiles = [];
    let reportRow;
    try {
      for (const { upload } of files) {
        committedFiles.push(await commitUpload(upload));
      }

      reportRow = await db.transaction(async (tx) => {
        const [project] = await tx.select({
          id: projects.id,
          name: projects.name,
          active: projects.active,
        })
          .from(projects)
          .where(eq(projects.id, parsed.data.projectId))
          .for("update");

        if (!project || !project.active) {
          throw new HttpError(404, "Choose an active project.");
        }
        if (!hasAdminAccess(req.identity.role)
          && req.identity.projectManagerProjectIds?.length
          && !req.identity.projectManagerProjectIds.includes(String(project.id))) {
          throw new HttpError(403, "You can only upload reports to your assigned projects.");
        }
        if (req.identity.role === "employee") {
          const assignedProjectIds = req.identity.projectIds || [req.identity.projectId].filter(Boolean);
          if (assignedProjectIds.length && !assignedProjectIds.includes(String(project.id))) {
            throw new HttpError(403, "You can only upload reports to your assigned projects.");
          }
        }

        const firstFile = files[0];
        const firstCommittedFile = committedFiles[0];
        const [report] = await tx.insert(reports).values({
          projectId: project.id,
          uploadedBy: req.identity.id,
          uploaderName: req.identity.name,
          uploaderPunchId: req.identity.punchId,
          uploaderDesignation: req.identity.designation || "",
          reportDate: parsed.data.reportDate,
          title: parsed.data.title,
          description: parsed.data.description,
          fileName: firstFile.fileName,
          storageKey: firstCommittedFile.storageKey,
          contentType: firstFile.upload.mimetype || "application/octet-stream",
          fileSizeBytes: firstFile.upload.size,
        }).returning();
        const attachments = await tx.insert(reportFiles).values(files.map(({ upload, fileName }, index) => ({
          reportId: report.id,
          fileName,
          storageKey: committedFiles[index].storageKey,
          contentType: upload.mimetype || "application/octet-stream",
          fileSizeBytes: upload.size,
        }))).returning();
        await createProjectNotifications(tx, {
          projectId: project.id,
          excludedAccountId: req.identity.id,
          reportId: report.id,
          notificationType: "report",
        });

        return {
          ...report,
          projectName: project.name,
          uploaderName: req.identity.name,
          files: attachments,
        };
      });
    } catch (error) {
      await cleanupUploads([
        ...committedFiles.map((file) => file.filePath),
        ...uploads.map((file) => file.path),
      ]);
      throw error;
    }

    return res.status(201).json({
      success: true,
      data: toReport(reportRow, reportRow.files),
    });
  }));

  router.patch("/:id", requireProjectReportManager, validate(idParamsSchema, "params"), reportUpload.fields([{ name: "files" }, { name: "file" }]), asyncRoute(async (req, res) => {
    const uploads = [
      ...(req.files?.files || []),
      ...(req.files?.file || []),
    ];
    let removeFileIds;
    try {
      removeFileIds = JSON.parse(req.body.removeFileIds || "[]");
    } catch {
      await cleanupUploads(uploads.map((file) => file.path));
      throw new HttpError(400, "Attachment removals must be a valid list.");
    }

    const parsed = reportEditSchema.safeParse({
      title: req.body.title,
      description: req.body.description,
      reportDate: req.body.reportDate,
      removeFileIds,
      removeLegacyFile: req.body.removeLegacyFile === "true",
    });
    if (!parsed.success) {
      await cleanupUploads(uploads.map((file) => file.path));
      throw new HttpError(400, parsed.error.issues[0]?.message || "Invalid report details.");
    }

    const files = uploads.map((file) => ({
      upload: file,
      fileName: sanitizeUploadFileName(file.originalname),
    }));
    const invalidFile = files.find(({ fileName }) =>
      !fileName || fileName.length > 255 || !isSupportedReportFile(fileName),
    );
    if (invalidFile) {
      await cleanupUploads(uploads.map((file) => file.path));
      throw new HttpError(
        400,
        "Choose supported image, PDF, Word, Excel, CSV, or text files with names up to 255 characters.",
      );
    }

    const committedFiles = [];
    let updatedReport;
    try {
      for (const { upload } of files) {
        committedFiles.push(await commitUpload(upload));
      }

      updatedReport = await db.transaction(async (tx) => {
        const [current] = await tx.select({
          id: reports.id,
          projectId: reports.projectId,
          projectName: projects.name,
          projectActive: projects.active,
          uploaderName: reports.uploaderName,
          title: reports.title,
          description: reports.description,
          reportDate: reports.reportDate,
          fileName: reports.fileName,
          storageKey: reports.storageKey,
          contentType: reports.contentType,
          fileSizeBytes: reports.fileSizeBytes,
          archivedAt: reports.archivedAt,
        })
          .from(reports)
          .innerJoin(projects, eq(projects.id, reports.projectId))
          .where(eq(reports.id, req.validated.params.id))
          .for("update");

        if (!current) throw new HttpError(404, "Report not found.");
        if (!current.projectActive || current.archivedAt) {
          throw new HttpError(409, "Archived or inactive-project reports cannot be edited.");
        }
        if (!canEditProjectReports(req.identity, current.projectId)) {
          throw new HttpError(403, "You can only edit reports in your assigned projects.");
        }

        let currentFiles = await tx.select({
          id: reportFiles.id,
          fileName: reportFiles.fileName,
          storageKey: reportFiles.storageKey,
          contentType: reportFiles.contentType,
          fileSizeBytes: reportFiles.fileSizeBytes,
        })
          .from(reportFiles)
          .where(eq(reportFiles.reportId, current.id))
          .orderBy(asc(reportFiles.id));

        let legacyAttachmentId = null;
        if (currentFiles.length === 0) {
          currentFiles = await tx.insert(reportFiles).values({
            reportId: current.id,
            fileName: current.fileName,
            storageKey: current.storageKey,
            contentType: current.contentType,
            fileSizeBytes: current.fileSizeBytes,
          }).returning();
          legacyAttachmentId = currentFiles[0].id;
        }

        const currentFileIds = new Set(currentFiles.map((file) => Number(file.id)));
        if (parsed.data.removeFileIds.some((id) => !currentFileIds.has(id))) {
          throw new HttpError(400, "One or more selected attachments do not belong to this report.");
        }

        const removeFileIdsSet = new Set(parsed.data.removeFileIds);
        if (parsed.data.removeLegacyFile && legacyAttachmentId !== null) {
          removeFileIdsSet.add(Number(legacyAttachmentId));
        }
        const removedFiles = currentFiles.filter((file) => removeFileIdsSet.has(Number(file.id)));
        const retainedFiles = currentFiles.filter((file) => !removeFileIdsSet.has(Number(file.id)));
        if (retainedFiles.length + committedFiles.length === 0) {
          throw new HttpError(409, "A report must keep at least one evidence attachment.");
        }

        const removedFilePaths = removedFiles.map((file) => getStoredFilePath(file.storageKey));
        if (removedFiles.length) {
          await tx.delete(reportFiles)
            .where(inArray(reportFiles.id, removedFiles.map((file) => file.id)));
        }

        const addedFiles = committedFiles.length
          ? await tx.insert(reportFiles).values(files.map(({ upload, fileName }, index) => ({
            reportId: current.id,
            fileName,
            storageKey: committedFiles[index].storageKey,
            contentType: upload.mimetype || "application/octet-stream",
            fileSizeBytes: upload.size,
          }))).returning()
          : [];
        const finalFiles = [...retainedFiles, ...addedFiles];
        const firstFile = finalFiles[0];
        const [report] = await tx.update(reports)
          .set({
            title: parsed.data.title,
            description: parsed.data.description,
            reportDate: parsed.data.reportDate,
            fileName: firstFile.fileName,
            storageKey: firstFile.storageKey,
            contentType: firstFile.contentType,
            fileSizeBytes: firstFile.fileSizeBytes,
          })
          .where(eq(reports.id, current.id))
          .returning();

        return {
          report: { ...report, projectName: current.projectName, uploaderName: current.uploaderName },
          files: finalFiles,
          removedFilePaths,
        };
      });
    } catch (error) {
      await cleanupUploads([
        ...committedFiles.map((file) => file.filePath),
        ...uploads.map((file) => file.path),
      ]);
      throw error;
    }

    let cleanupPendingCount = 0;
    for (const filePath of updatedReport.removedFilePaths) {
      try {
        await removeLocalFile(filePath);
      } catch (error) {
        cleanupPendingCount += 1;
        console.error("A report attachment was replaced, but its previous evidence file could not be removed:", error);
      }
    }

    return res.json({
      success: true,
      data: toReport(updatedReport.report, updatedReport.files),
      cleanupPendingCount,
    });
  }));

  router.get("/:id/files/:fileId/preview", validate(reportFileParamsSchema, "params"), asyncRoute(async (req, res, next) => {
    const [file] = await db.select({
      fileName: reportFiles.fileName,
      storageKey: reportFiles.storageKey,
    })
      .from(reportFiles)
      .innerJoin(reports, eq(reports.id, reportFiles.reportId))
      .where(and(
        eq(reportFiles.id, req.validated.params.fileId),
        eq(reportFiles.reportId, req.validated.params.id),
        isNull(reports.archivedAt),
        ...reportOwnerFilters(req.identity),
      ))
      .limit(1);

    if (!file) throw new HttpError(404, "Report file not found.");
    const extension = path.extname(file.fileName).toLowerCase();
    const previewTypes = new Map([
      [".bmp", "image/bmp"],
      [".gif", "image/gif"],
      [".jpeg", "image/jpeg"],
      [".jpg", "image/jpeg"],
      [".pdf", "application/pdf"],
      [".png", "image/png"],
      [".webp", "image/webp"],
    ]);
    const contentType = previewTypes.get(extension);
    if (!contentType) throw new HttpError(415, "This file type cannot be previewed inline.");

    const filePath = getStoredFilePath(file.storageKey);
    return res.sendFile(filePath, {
      headers: {
        "Content-Disposition": "inline",
        "Content-Security-Policy": "sandbox; default-src 'none'; frame-ancestors 'self'",
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
      },
    }, (error) => {
      if (!error) return;
      if (error.code === "ENOENT") {
        return next(new HttpError(404, "The stored report file is missing."));
      }
      return next(error);
    });
  }));

  router.get("/:id/files/:fileId", validate(reportFileParamsSchema, "params"), asyncRoute(async (req, res, next) => {
    const [file] = await db.select({
      fileName: reportFiles.fileName,
      storageKey: reportFiles.storageKey,
    })
      .from(reportFiles)
      .innerJoin(reports, eq(reports.id, reportFiles.reportId))
      .where(and(
        eq(reportFiles.id, req.validated.params.fileId),
        eq(reportFiles.reportId, req.validated.params.id),
        isNull(reports.archivedAt),
        ...reportOwnerFilters(req.identity),
      ))
      .limit(1);

    if (!file) throw new HttpError(404, "Report file not found.");
    const filePath = getStoredFilePath(file.storageKey);
    return res.download(filePath, file.fileName, {
      headers: { "X-Content-Type-Options": "nosniff" },
    }, (error) => {
      if (!error) return;
      if (error.code === "ENOENT") {
        return next(new HttpError(404, "The stored report file is missing."));
      }
      return next(error);
    });
  }));

  router.get("/:id/file", validate(idParamsSchema, "params"), asyncRoute(async (req, res, next) => {
    const [report] = await db.select({
      fileName: reports.fileName,
      storageKey: reports.storageKey,
    })
      .from(reports)
      .where(and(
        eq(reports.id, req.validated.params.id),
        isNull(reports.archivedAt),
        ...reportOwnerFilters(req.identity),
      ))
      .limit(1);

    if (!report) throw new HttpError(404, "Report file not found.");
    const filePath = getStoredFilePath(report.storageKey);
    return res.download(filePath, report.fileName, {
      headers: { "X-Content-Type-Options": "nosniff" },
    }, (error) => {
      if (!error) return;
      if (error.code === "ENOENT") {
        return next(new HttpError(404, "The stored report file is missing."));
      }
      return next(error);
    });
  }));

  router.post("/:id/archive", requireProjectReportManager, validate(idParamsSchema, "params"), asyncRoute(async (req, res) => {
    const reportId = req.validated.params.id;
    const archived = await db.transaction(async (tx) => {
      const [current] = await tx.select({
        id: reports.id,
        projectId: reports.projectId,
        archivedAt: reports.archivedAt,
      })
        .from(reports)
        .where(eq(reports.id, reportId))
        .for("update");

      if (!current) throw new HttpError(404, "Report not found.");
      assertReportTransition(current.archivedAt ? "archived" : "active", "archived", req.identity, current.projectId);

      const [updated] = await tx.update(reports)
        .set({ archivedAt: new Date(), archivedBy: req.identity.id })
        .where(eq(reports.id, reportId))
        .returning();
      return updated;
    });

    return res.json({ success: true, data: { id: String(archived.id), state: "archived" } });
  }));

  return router;
}
