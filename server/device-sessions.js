import { createHash } from "node:crypto";
import express from "express";
import rateLimit from "express-rate-limit";
import { and, desc, eq, gt, gte, isNull, lte, ne, sql } from "drizzle-orm";
import {
  accounts,
  authLoginActivity,
  authSessions,
  employeeDevices,
} from "../src/db/schema.js";
import { asyncRoute, HttpError } from "./errors.js";
import { requireSameOrigin } from "./csrf.js";
import {
  readSessionToken,
  requireAdmin,
  requireIdentity,
} from "./identity.js";
import { clearSessionCookie, createTokenHash } from "./session-cookie.js";
import { validate } from "./validation.js";
import {
  adminDeviceQuerySchema,
  deviceIdParamsSchema,
  deviceLabelSchema,
  loginActivityQuerySchema,
  adminRevokeAllParamsSchema,
  adminSessionParamsSchema,
  sessionIdParamsSchema,
} from "./schemas.js";

const actionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
});

function parseUserAgent(userAgent) {
  const browser = [
    ["Edge", /Edg(?:e|A|iOS)?\/([\d.]+)/],
    ["Opera", /(?:OPR|Opera)\/([\d.]+)/],
    ["Samsung Internet", /SamsungBrowser\/([\d.]+)/],
    ["Firefox", /Firefox\/([\d.]+)/],
    ["Chrome", /(?:Chrome|CriOS)\/([\d.]+)/],
    ["Safari", /Version\/([\d.]+).*Safari/],
  ].find(([, expression]) => expression.test(userAgent));
  const os = [
    ["Windows", /Windows NT ([\d.]+)/],
    ["Android", /Android ([\d.]+)/],
    ["iOS", /(?:iPhone OS|CPU OS) ([\d_]+)/],
    ["macOS", /Mac OS X ([\d_]+)/],
    ["Linux", /Linux/],
  ].find(([, expression]) => expression.test(userAgent));
  return {
    browserName: browser?.[0] || "Unknown browser",
    browserVersion: browser ? userAgent.match(browser[1])[1] : "",
    osName: os?.[0] || "Unknown OS",
    osVersion: os ? (userAgent.match(os[1])?.[1] || "").replaceAll("_", ".") : "",
  };
}

export async function recordLoginSuccess(db, req, account, token, expiresAt, rememberMe) {
  const userAgent = req.get("user-agent") || "";
  const fingerprintHash = createHash("sha256").update(userAgent).digest("hex");
  const metadata = parseUserAgent(userAgent);
  const [device] = await db.insert(employeeDevices)
    .values({
      accountId: account.id,
      fingerprintHash,
      ...metadata,
    })
    .onConflictDoUpdate({
      target: [employeeDevices.accountId, employeeDevices.fingerprintHash],
      set: {
        ...metadata,
        lastSeenAt: new Date(),
        updatedAt: new Date(),
      },
    })
    .returning({ id: employeeDevices.id });

  const [session] = await db.insert(authSessions).values({
    tokenHash: createTokenHash(token),
    accountId: account.id,
    deviceId: device.id,
    rememberMe,
    expiresAt,
    lastSeenAt: new Date(),
  }).returning({ id: authSessions.id });

  await recordActivity(db, req, {
    accountId: account.id,
    deviceId: device.id,
    sessionId: session.id,
    eventType: "login_success",
    metadata: { rememberMe },
  });
  return device.id;
}

export function recordActivity(db, req, event) {
  return db.insert(authLoginActivity).values({
    accountId: event.accountId ?? null,
    deviceId: event.deviceId ?? null,
    sessionId: event.sessionId ?? null,
    eventType: event.eventType,
    ipAddress: req.ip || null,
    metadata: event.metadata || {},
  });
}

function toSession(row, currentTokenHash) {
  const now = Date.now();
  return {
    id: row.sessionId,
    deviceId: row.deviceId,
    createdAt: row.createdAt,
    lastSeenAt: row.lastSeenAt,
    expiresAt: row.expiresAt,
    rememberMe: row.rememberMe,
    revokedAt: row.revokedAt,
    revokeReason: row.revokeReason,
    isCurrentSession: row.tokenHash === currentTokenHash,
    status: row.revokedAt ? "revoked" : new Date(row.expiresAt).getTime() <= now ? "expired" : "active",
  };
}

function withDeviceSessions(devices, rows, currentTokenHash) {
  const sessionsByDevice = new Map();
  const legacySessions = [];
  for (const row of rows) {
    if (row.deviceId === null) {
      legacySessions.push(toSession(row, currentTokenHash));
      continue;
    }
    const sessions = sessionsByDevice.get(row.deviceId) || [];
    sessions.push(toSession(row, currentTokenHash));
    sessionsByDevice.set(row.deviceId, sessions);
  }
  const result = devices.map((device) => ({
    ...device,
    sessions: sessionsByDevice.get(device.id) || [],
  }));
  if (legacySessions.length) {
    result.push({
      id: "legacy",
      deviceLabel: null,
      browserName: "Unregistered browser",
      browserVersion: "",
      osName: "Unknown OS",
      osVersion: "",
      firstSeenAt: legacySessions[legacySessions.length - 1].createdAt,
      lastSeenAt: legacySessions[0].lastSeenAt,
      sessions: legacySessions,
    });
  }
  return result;
}

const sessionSelection = {
  sessionId: authSessions.id,
  tokenHash: authSessions.tokenHash,
  deviceId: employeeDevices.id,
  createdAt: authSessions.createdAt,
  lastSeenAt: authSessions.lastSeenAt,
  expiresAt: authSessions.expiresAt,
  rememberMe: authSessions.rememberMe,
  revokedAt: authSessions.revokedAt,
  revokeReason: authSessions.revokeReason,
};

function deviceSessionQuery(db, accountId) {
  return db.select({
    ...sessionSelection,
    deviceLabel: employeeDevices.deviceLabel,
    browserName: employeeDevices.browserName,
    browserVersion: employeeDevices.browserVersion,
    osName: employeeDevices.osName,
    osVersion: employeeDevices.osVersion,
    firstSeenAt: employeeDevices.firstSeenAt,
    deviceLastSeenAt: employeeDevices.lastSeenAt,
  })
    .from(authSessions)
    .leftJoin(employeeDevices, eq(employeeDevices.id, authSessions.deviceId))
    .where(eq(authSessions.accountId, accountId))
    .orderBy(desc(authSessions.createdAt));
}

export function createDeviceSessionsRouter({ db }) {
  const router = express.Router();
  router.use(requireIdentity(db));

  router.get("/devices", asyncRoute(async (req, res) => {
    const devices = await db.select({
      id: employeeDevices.id,
      deviceLabel: employeeDevices.deviceLabel,
      browserName: employeeDevices.browserName,
      browserVersion: employeeDevices.browserVersion,
      osName: employeeDevices.osName,
      osVersion: employeeDevices.osVersion,
      firstSeenAt: employeeDevices.firstSeenAt,
      lastSeenAt: employeeDevices.lastSeenAt,
    })
      .from(employeeDevices)
      .where(eq(employeeDevices.accountId, req.identity.id))
      .orderBy(desc(employeeDevices.lastSeenAt));
    const rows = await deviceSessionQuery(db, req.identity.id);
    const currentTokenHash = createTokenHash(readSessionToken(req));
    return res.json({
      success: true,
      data: withDeviceSessions(devices, rows, currentTokenHash),
    });
  }));

  router.patch("/devices/:deviceId", actionLimiter, requireSameOrigin, validate(deviceIdParamsSchema, "params"), validate(deviceLabelSchema), asyncRoute(async (req, res) => {
    const [device] = await db.update(employeeDevices)
      .set({ deviceLabel: req.validated.body.label, updatedAt: new Date() })
      .where(and(
        eq(employeeDevices.id, req.validated.params.deviceId),
        eq(employeeDevices.accountId, req.identity.id),
      ))
      .returning({ id: employeeDevices.id });
    if (!device) throw new HttpError(404, "Device not found.");
    return res.json({ success: true });
  }));

  router.post("/sessions/revoke-others", actionLimiter, requireSameOrigin, asyncRoute(async (req, res) => {
    const currentTokenHash = createTokenHash(readSessionToken(req));
    const revokedAt = new Date();
    const revoked = await db.update(authSessions)
      .set({ revokedAt, revokeReason: "employee_revoke_others" })
      .where(and(
        eq(authSessions.accountId, req.identity.id),
        isNull(authSessions.revokedAt),
        gt(authSessions.expiresAt, new Date()),
        ne(authSessions.tokenHash, currentTokenHash),
      ))
      .returning({ id: authSessions.id });
    await recordActivity(db, req, {
      accountId: req.identity.id,
      eventType: "employee_revoke_others",
      metadata: { revokedCount: revoked.length },
    });
    return res.json({ success: true, data: { revokedCount: revoked.length } });
  }));

  router.post("/sessions/:sessionId/revoke", actionLimiter, requireSameOrigin, validate(sessionIdParamsSchema, "params"), asyncRoute(async (req, res) => {
    const [session] = await db.select({
      id: authSessions.id,
      tokenHash: authSessions.tokenHash,
      deviceId: authSessions.deviceId,
      revokedAt: authSessions.revokedAt,
      expiresAt: authSessions.expiresAt,
    })
      .from(authSessions)
      .where(and(
        eq(authSessions.id, req.validated.params.sessionId),
        eq(authSessions.accountId, req.identity.id),
      ))
      .limit(1);
    if (!session) throw new HttpError(404, "Session not found.");
    if (session.revokedAt) throw new HttpError(409, "This session is already revoked.");
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      throw new HttpError(409, "This session is already expired.");
    }
    const revokedAt = new Date();
    await db.update(authSessions)
      .set({ revokedAt, revokeReason: "employee_session_revocation" })
      .where(eq(authSessions.id, session.id));
    await recordActivity(db, req, {
      accountId: req.identity.id,
      deviceId: session.deviceId,
      sessionId: session.id,
      eventType: "employee_session_revocation",
    });
    const isCurrentSession = session.tokenHash === createTokenHash(readSessionToken(req));
    if (isCurrentSession) clearSessionCookie(res);
    return res.json({ success: true, data: { isCurrentSession } });
  }));

  const admin = express.Router();
  admin.use(requireAdmin);
  admin.get("/devices", validate(adminDeviceQuerySchema, "query"), asyncRoute(async (req, res) => {
    const [target] = await db.select({ id: accounts.id, punchId: accounts.punchId })
      .from(accounts)
      .where(eq(accounts.punchId, req.validated.query.employeeId))
      .limit(1);
    if (!target || target.punchId === "0000") throw new HttpError(404, "Employee account not found.");
    const devices = await db.select({
      id: employeeDevices.id,
      deviceLabel: employeeDevices.deviceLabel,
      browserName: employeeDevices.browserName,
      browserVersion: employeeDevices.browserVersion,
      osName: employeeDevices.osName,
      osVersion: employeeDevices.osVersion,
      firstSeenAt: employeeDevices.firstSeenAt,
      lastSeenAt: employeeDevices.lastSeenAt,
    })
      .from(employeeDevices)
      .where(eq(employeeDevices.accountId, target.id))
      .orderBy(desc(employeeDevices.lastSeenAt));
    const rows = await deviceSessionQuery(db, target.id);
    const currentTokenHash = createTokenHash(readSessionToken(req));
    return res.json({
      success: true,
      data: withDeviceSessions(devices, rows, currentTokenHash),
    });
  }));

  admin.get("/summary", validate(adminDeviceQuerySchema, "query"), asyncRoute(async (req, res) => {
    const [target] = await db.select({ id: accounts.id, punchId: accounts.punchId })
      .from(accounts)
      .where(eq(accounts.punchId, req.validated.query.employeeId))
      .limit(1);
    if (!target || target.punchId === "0000") throw new HttpError(404, "Employee account not found.");
    const [activeSessions] = await db.select({ count: sql`count(*)` })
      .from(authSessions)
      .where(and(
        eq(authSessions.accountId, target.id),
        gt(authSessions.expiresAt, new Date()),
        isNull(authSessions.revokedAt),
      ));
    const recentCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [recentFailedLogins] = await db.select({ count: sql`count(*)` })
      .from(authLoginActivity)
      .where(and(
        eq(authLoginActivity.accountId, target.id),
        eq(authLoginActivity.eventType, "login_failed"),
        gte(authLoginActivity.createdAt, recentCutoff),
      ));
    return res.json({
      success: true,
      data: {
        activeSessionCount: Number(activeSessions?.count || 0),
        failedLoginCount30Days: Number(recentFailedLogins?.count || 0),
      },
    });
  }));

  admin.post("/employees/:punchId/sessions/:sessionId/revoke", actionLimiter, requireSameOrigin, validate(adminSessionParamsSchema, "params"), asyncRoute(async (req, res) => {
    const [target] = await db.select({ id: accounts.id, punchId: accounts.punchId })
      .from(accounts)
      .where(eq(accounts.punchId, req.validated.params.punchId))
      .limit(1);
    if (!target || target.punchId === "0000") throw new HttpError(404, "Employee account not found.");
    const [session] = await db.select({
      id: authSessions.id,
      tokenHash: authSessions.tokenHash,
      deviceId: authSessions.deviceId,
      revokedAt: authSessions.revokedAt,
      expiresAt: authSessions.expiresAt,
    })
      .from(authSessions)
      .where(and(
        eq(authSessions.id, req.validated.params.sessionId),
        eq(authSessions.accountId, target.id),
      ))
      .limit(1);
    if (!session) throw new HttpError(404, "Session not found for this employee.");
    if (session.revokedAt) throw new HttpError(409, "This session is already revoked.");
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      throw new HttpError(409, "This session is already expired.");
    }
    await db.update(authSessions)
      .set({ revokedAt: new Date(), revokeReason: "admin_session_revocation", revokedBy: req.identity.id })
      .where(eq(authSessions.id, session.id));
    await recordActivity(db, req, {
      accountId: target.id,
      deviceId: session.deviceId,
      sessionId: session.id,
      eventType: "admin_session_revocation",
      metadata: { actorId: req.identity.id },
    });
    const isCurrentSession = session.tokenHash === createTokenHash(readSessionToken(req));
    if (isCurrentSession) clearSessionCookie(res);
    return res.json({ success: true, data: { isCurrentSession } });
  }));

  admin.post("/employees/:punchId/sessions/revoke", actionLimiter, requireSameOrigin, validate(adminRevokeAllParamsSchema, "params"), asyncRoute(async (req, res) => {
    const [target] = await db.select({ id: accounts.id, punchId: accounts.punchId })
      .from(accounts)
      .where(eq(accounts.punchId, req.validated.params.punchId))
      .limit(1);
    if (!target || target.punchId === "0000") throw new HttpError(404, "Employee account not found.");
    const revoked = await db.update(authSessions)
      .set({ revokedAt: new Date(), revokeReason: "admin_revoke_all", revokedBy: req.identity.id })
      .where(and(
        eq(authSessions.accountId, target.id),
        isNull(authSessions.revokedAt),
        gt(authSessions.expiresAt, new Date()),
      ))
      .returning({ id: authSessions.id });
    await recordActivity(db, req, {
      accountId: target.id,
      eventType: "admin_revoke_all",
      metadata: { actorId: req.identity.id, revokedCount: revoked.length },
    });
    const isCurrentSession = target.id === req.identity.id;
    if (isCurrentSession) clearSessionCookie(res);
    return res.json({ success: true, data: { revokedCount: revoked.length, isCurrentSession } });
  }));

  admin.get("/activity", validate(loginActivityQuerySchema, "query"), asyncRoute(async (req, res) => {
    const { employeeId, eventType, fromDate, toDate, limit, offset } = req.validated.query;
    const conditions = [];
    if (employeeId) conditions.push(eq(accounts.punchId, employeeId));
    if (eventType) conditions.push(eq(authLoginActivity.eventType, eventType));
    if (fromDate) conditions.push(gte(authLoginActivity.createdAt, new Date(`${fromDate}T00:00:00.000Z`)));
    if (toDate) conditions.push(lte(authLoginActivity.createdAt, new Date(`${toDate}T23:59:59.999Z`)));
    let rowsQuery = db.select({
      id: authLoginActivity.id,
      eventType: authLoginActivity.eventType,
      accountId: authLoginActivity.accountId,
      employeeName: accounts.fullName,
      employeePunchId: accounts.punchId,
      deviceId: authLoginActivity.deviceId,
      sessionId: authLoginActivity.sessionId,
      ipAddress: authLoginActivity.ipAddress,
      metadata: authLoginActivity.metadata,
      createdAt: authLoginActivity.createdAt,
    })
      .from(authLoginActivity)
      .leftJoin(accounts, eq(accounts.id, authLoginActivity.accountId));
    if (conditions.length) rowsQuery = rowsQuery.where(and(...conditions));
    const rows = await rowsQuery
      .orderBy(desc(authLoginActivity.createdAt), desc(authLoginActivity.id))
      .limit(limit)
      .offset(offset);
    let countQuery = db.select({ count: sql`count(*)` })
      .from(authLoginActivity)
      .leftJoin(accounts, eq(accounts.id, authLoginActivity.accountId));
    if (conditions.length) countQuery = countQuery.where(and(...conditions));
    const total = await countQuery;
    return res.json({
      success: true,
      data: rows,
      pagination: { limit, offset, total: Number(total[0]?.count || 0) },
    });
  }));

  router.use("/admin", admin);
  return router;
}
