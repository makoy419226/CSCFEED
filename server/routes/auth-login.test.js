import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import express from "express";
import test from "node:test";
import { authLoginActivity, authSessions, employeeDevices } from "../../src/db/schema.js";
import { handleError } from "../errors.js";
import { createAuthRouter } from "./auth.js";

function createDb(account) {
  const insertedSessions = [];
  return {
    insertedSessions,
    select() {
      return {
        from() { return this; },
        innerJoin() { return this; },
        leftJoin() { return this; },
        where() { return this; },
        async limit() { return [account]; },
        async orderBy() { return account.employeeProjects || account.projectManagerProjects || []; },
      };
    },
    delete() {
      return { async where() {} };
    },
    insert(table) {
      const builder = {
        values(value) {
          insertedSessions.push({ table, value });
          return this;
        },
        onConflictDoUpdate() { return this; },
        async returning() {
          return [{ id: table === employeeDevices ? 100 : 200 }];
        },
      };
      return builder;
    },
  };
}

async function withLoginApp(db, login) {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", createAuthRouter({ db, ready: () => true }));
  app.use(handleError);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));

  try {
    const { port } = server.address();
    return await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(login),
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test("appointed admins keep Punch ID sign-in and receive admin sessions", async () => {
  const db = createDb({
    id: 12,
    fullName: "Appointed Admin",
    role: "admin",
    punchId: "1234",
    active: true,
  });

  const response = await withLoginApp(db, { employeeId: "1234" });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.user.role, "admin");
  assert.ok(db.insertedSessions.some(({ table }) => table === authSessions));
});

test("appointed admins cannot use Super User username/password sign-in", async () => {
  const db = createDb({
    id: 12,
    fullName: "Appointed Admin",
    role: "admin",
    punchId: "1234",
    active: true,
    username: "appointed",
    passwordHash: await bcrypt.hash("valid-password", 4),
  });

  const response = await withLoginApp(db, { username: "appointed", password: "valid-password" });

  assert.equal(response.status, 401);
  assert.equal(db.insertedSessions.filter(({ table }) => table === authSessions).length, 0);
  assert.ok(db.insertedSessions.some(({ table }) => table === authLoginActivity));
});

test("appointed Project Managers sign in and receive all assigned project ids", async () => {
  const db = createDb({
    id: 15,
    fullName: "Project Manager",
    designation: "Site Engineer",
    role: "project_manager",
    punchId: "4567",
    projectId: 5,
    active: true,
    projectManagerProjects: [{ id: 5 }, { id: 8 }],
  });

  const response = await withLoginApp(db, { employeeId: "4567" });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.user.role, "project_manager");
  assert.equal(body.user.designation, "Site Engineer");
  assert.equal(body.user.projectId, "5");
  assert.deepEqual(body.user.projectManagerProjectIds, ["5", "8"]);
});

test("employees sign in with every assigned project id", async () => {
  const db = createDb({
    id: 21,
    fullName: "Multi-project Employee",
    designation: "Site Engineer",
    role: "employee",
    punchId: "5678",
    projectId: 5,
    active: true,
    employeeProjects: [{ id: 5 }, { id: 6 }],
  });

  const response = await withLoginApp(db, { employeeId: "5678" });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.user.projectId, "5");
  assert.deepEqual(body.user.projectIds, ["5", "6"]);
});

test("the Super User can continue using username/password sign-in", async () => {
  const db = createDb({
    id: 1,
    fullName: "CSC Feed Super User",
    role: "super_admin",
    punchId: "0000",
    active: true,
    username: "admin",
    passwordHash: await bcrypt.hash("valid-password", 4),
  });

  const response = await withLoginApp(db, { username: "admin", password: "valid-password" });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.user.role, "super_admin");
  assert.ok(db.insertedSessions.some(({ table }) => table === authSessions));
});

test("employee Remember me creates a 30-day session and persistent HttpOnly cookie", async () => {
  const db = createDb({
    id: 33,
    fullName: "Remembered Employee",
    role: "employee",
    punchId: "3456",
    active: true,
  });
  const response = await withLoginApp(db, { employeeId: "3456", rememberMe: true });
  const session = db.insertedSessions.find(({ table }) => table === authSessions).value;
  const cookie = response.headers.get("set-cookie");

  assert.equal(response.status, 200);
  assert.equal(session.rememberMe, true);
  assert.ok(session.expiresAt.getTime() - Date.now() > 29 * 24 * 60 * 60 * 1000);
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  const maxAge = Number(cookie.match(/Max-Age=(\d+)/)[1]);
  assert.ok(maxAge > 2_591_000 && maxAge <= 2_592_000);
  assert.notEqual(session.tokenHash, cookie.match(/cscfeed_session=([^;]+)/)[1]);
});

test("employee sign-in without Remember me preserves the 8-hour session lifetime", async () => {
  const db = createDb({
    id: 34,
    fullName: "Standard Employee",
    role: "employee",
    punchId: "3457",
    active: true,
  });
  const response = await withLoginApp(db, { employeeId: "3457" });
  const session = db.insertedSessions.find(({ table }) => table === authSessions).value;

  assert.equal(response.status, 200);
  assert.equal(session.rememberMe, false);
  assert.ok(session.expiresAt.getTime() - Date.now() <= 8 * 60 * 60 * 1000);
});
