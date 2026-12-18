import {
  bigint,
  boolean,
  check,
  date,
  index,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
export * from "./auth-schema.js";

const cscfeed = pgSchema("cscfeed");

export const accounts = cscfeed.table("accounts", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  punchId: text("punch_id").notNull(),
  fullName: text("full_name").notNull(),
  designation: text("designation").notNull().default(""),
  accountRole: text("account_role").notNull().default("employee"),
  adminBaseRole: text("admin_base_role"),
  active: boolean("active").notNull().default(true),
  projectId: bigint("project_id", { mode: "number" }).references(() => projects.id, { onDelete: "set null" }),
  externalSubject: text("external_subject"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("accounts_punch_id_unique").on(table.punchId),
  uniqueIndex("accounts_external_subject_unique").on(table.externalSubject),
  index("accounts_project_id_idx").on(table.projectId),
]);

export const projects = cscfeed.table("projects", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  color: text("color").notNull().default("blue"),
  active: boolean("active").notNull().default(true),
  managerId: bigint("manager_id", { mode: "number" }).references(() => accounts.id, { onDelete: "set null" }),
  createdBy: bigint("created_by", { mode: "number" }).references(() => accounts.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("projects_name_ci_unique").on(sql`lower(${table.name})`),
]);

export const accountProjectAssignments = cscfeed.table("account_project_assignments", {
  accountId: bigint("account_id", { mode: "number" })
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  projectId: bigint("project_id", { mode: "number" })
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.accountId, table.projectId] }),
  index("account_project_assignments_project_id_idx").on(table.projectId),
]);

export const reports = cscfeed.table("reports", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  projectId: bigint("project_id", { mode: "number" })
    .notNull()
    .references(() => projects.id, { onDelete: "restrict" }),
  uploadedBy: bigint("uploaded_by", { mode: "number" })
    .references(() => accounts.id, { onDelete: "set null" }),
  uploaderName: text("uploader_name").notNull(),
  uploaderPunchId: text("uploader_punch_id").notNull(),
  uploaderDesignation: text("uploader_designation").notNull().default(""),
  reportDate: date("report_date", { mode: "string" }).notNull().default(sql`CURRENT_DATE`),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  fileName: text("file_name").notNull(),
  storageKey: text("storage_key").notNull().unique(),
  contentType: text("content_type").notNull(),
  fileSizeBytes: bigint("file_size_bytes", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  archivedBy: bigint("archived_by", { mode: "number" }).references(() => accounts.id, { onDelete: "set null" }),
}, (table) => [
  index("reports_project_date_idx").on(table.projectId, table.reportDate),
  index("reports_uploader_date_idx").on(table.uploadedBy, table.reportDate),
]);

export const reportFiles = cscfeed.table("report_files", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  reportId: bigint("report_id", { mode: "number" })
    .notNull()
    .references(() => reports.id, { onDelete: "cascade" }),
  fileName: text("file_name").notNull(),
  storageKey: text("storage_key").notNull(),
  contentType: text("content_type").notNull(),
  fileSizeBytes: bigint("file_size_bytes", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("report_files_storage_key_unique").on(table.storageKey),
  index("report_files_report_id_idx").on(table.reportId),
]);

export const reportComments = cscfeed.table("report_comments", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  reportId: bigint("report_id", { mode: "number" })
    .notNull()
    .references(() => reports.id, { onDelete: "cascade" }),
  authorId: bigint("author_id", { mode: "number" }).references(() => accounts.id, { onDelete: "set null" }),
  authorName: text("author_name").notNull(),
  authorDesignation: text("author_designation").notNull().default(""),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("report_comments_report_created_idx").on(table.reportId, table.createdAt),
]);

export const reportCommentReactions = cscfeed.table("report_comment_reactions", {
  commentId: bigint("comment_id", { mode: "number" })
    .notNull()
    .references(() => reportComments.id, { onDelete: "cascade" }),
  accountId: bigint("account_id", { mode: "number" })
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  reaction: text("reaction").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.commentId, table.accountId, table.reaction] }),
  check("report_comment_reactions_reaction_check", sql`${table.reaction} IN ('👍', '❤️', '😂', '😮', '😢', '👏')`),
]);

export const reportCommentNotifications = cscfeed.table("report_comment_notifications", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  notificationType: text("notification_type").notNull().default("comment"),
  actorName: text("actor_name"),
  reaction: text("reaction"),
  accountId: bigint("account_id", { mode: "number" })
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  reportId: bigint("report_id", { mode: "number" })
    .notNull()
    .references(() => reports.id, { onDelete: "cascade" }),
  commentId: bigint("comment_id", { mode: "number" })
    .references(() => reportComments.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp("read_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("report_comment_notifications_account_comment_type_unique")
    .on(table.accountId, table.commentId, table.notificationType)
    .where(sql`${table.commentId} IS NOT NULL`),
  uniqueIndex("report_comment_notifications_account_report_unique")
    .on(table.accountId, table.reportId)
    .where(sql`${table.notificationType} = 'report'`),
  index("report_comment_notifications_account_created_idx").on(table.accountId, table.createdAt),
]);

export const manpowerTransfers = cscfeed.table("manpower_transfers", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  employeePunchId: text("employee_punch_id").notNull(),
  employeeName: text("employee_name").notNull(),
  fromProjectName: text("from_project_name"),
  toProjectName: text("to_project_name"),
  transferredBy: bigint("transferred_by", { mode: "number" }).references(() => accounts.id, { onDelete: "set null" }),
  transferredByName: text("transferred_by_name").notNull(),
  transferredAt: timestamp("transferred_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("manpower_transfers_transferred_at_idx").on(table.transferredAt),
]);
