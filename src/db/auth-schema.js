import {
  bigint,
  boolean,
  index,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const cscfeed = pgSchema("cscfeed");

export const employeeDevices = cscfeed.table("employee_devices", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  accountId: bigint("account_id", { mode: "number" }).notNull(),
  deviceLabel: text("device_label"),
  fingerprintHash: text("fingerprint_hash").notNull(),
  browserName: text("browser_name").notNull(),
  browserVersion: text("browser_version").notNull().default(""),
  osName: text("os_name").notNull(),
  osVersion: text("os_version").notNull().default(""),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("employee_devices_account_fingerprint_unique").on(table.accountId, table.fingerprintHash),
  index("employee_devices_account_id_idx").on(table.accountId),
]);

export const authLoginActivity = cscfeed.table("employee_login_activity", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  accountId: bigint("account_id", { mode: "number" }),
  deviceId: bigint("device_id", { mode: "number" }),
  sessionId: bigint("session_id", { mode: "number" }),
  eventType: text("event_type").notNull(),
  ipAddress: text("ip_address"),
  metadata: jsonb("metadata").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("employee_login_activity_created_at_idx").on(table.createdAt),
  index("employee_login_activity_account_created_idx").on(table.accountId, table.createdAt),
  index("employee_login_activity_event_created_idx").on(table.eventType, table.createdAt),
]);

export const authSessions = cscfeed.table("auth_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  id: bigint("id", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
  accountId: bigint("account_id", { mode: "number" }).notNull(),
  deviceId: bigint("device_id", { mode: "number" }),
  rememberMe: boolean("remember_me").notNull().default(false),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokeReason: text("revoke_reason"),
  revokedBy: bigint("revoked_by", { mode: "number" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("auth_sessions_account_id_idx").on(table.accountId),
  index("auth_sessions_expires_at_idx").on(table.expiresAt),
  index("auth_sessions_device_id_idx").on(table.deviceId),
  uniqueIndex("auth_sessions_id_unique").on(table.id),
]);

export const authCredentials = cscfeed.table("auth_credentials", {
  accountId: bigint("account_id", { mode: "number" }).primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  passwordCiphertext: text("password_ciphertext"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
