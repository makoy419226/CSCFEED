import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { accountProjectAssignments, authLoginActivity, authSessions } from "../src/db/schema.js";
import { handleError } from "./errors.js";
import { createDeviceSessionsRouter } from "./device-sessions.js";
import { createTokenHash } from "./session-cookie.js";

function createDb(role) {
  const identity = {
    id: 21,
    name: "Test Employee",
    designation: "",
    role,
    punchId: "1234",
    projectId: null,
    username: "1234",
    sessionDeviceId: null,
    sessionLastSeenAt: new Date(),
  };
  return {
    select() {
      let table;
      const query = {
        from(value) { table = value; return this; },
        innerJoin() { return this; },
        leftJoin() { return this; },
        where() { return this; },
        async limit() { return table === authSessions ? [identity] : []; },
        async orderBy() { return []; },
      };
      return query;
    },
  };
}

async function requestAs(role, url) {
  const app = express();
  app.use("/api/auth", createDeviceSessionsRouter({ db: createDb(role) }));
  app.use(handleError);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      headers: { Cookie: "cscfeed_session=test-token" },
    });
    return response;
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test("employee identities cannot access administrator device or activity endpoints", async () => {
  const devices = await requestAs("employee", "/api/auth/admin/devices?employeeId=1234");
  const activity = await requestAs("employee", "/api/auth/admin/activity");

  assert.equal(devices.status, 403);
  assert.equal(activity.status, 403);
});

function readSqlParameters(value) {
  const parameters = [];
  for (const chunk of value?.queryChunks || []) {
    if (chunk?.queryChunks) parameters.push(...readSqlParameters(chunk));
    else if (chunk?.encoder && Object.prototype.hasOwnProperty.call(chunk, "value")) {
      parameters.push(chunk.value);
    }
  }
  return parameters;
}

async function revokeOwnSession({ foreign = false } = {}) {
  const updates = [];
  const activity = [];
  let sessionQueryParameters = [];
  let authSessionSelects = 0;
  const identity = {
    id: 21,
    name: "Test Employee",
    designation: "",
    role: "employee",
    punchId: "1234",
    projectId: null,
    username: "1234",
    sessionDeviceId: null,
    sessionLastSeenAt: new Date(),
  };
  const db = {
    select() {
      let table;
      let condition;
      return {
        from(value) { table = value; return this; },
        innerJoin() { return this; },
        leftJoin() { return this; },
        where(value) { condition = value; return this; },
        async limit() {
          if (table !== authSessions) return [];
          authSessionSelects += 1;
          if (authSessionSelects === 1) return [identity];
          sessionQueryParameters = readSqlParameters(condition);
          if (foreign || !sessionQueryParameters.includes(21) || !sessionQueryParameters.includes(77)) return [];
          return [{
            id: 77,
            tokenHash: createTokenHash("another-browser-token"),
            deviceId: 9,
            revokedAt: null,
            expiresAt: new Date(Date.now() + 60_000),
          }];
        },
        async orderBy() {
          return table === accountProjectAssignments ? [] : [];
        },
      };
    },
    update(table) {
      return {
        set(values) {
          return {
            async where() { updates.push({ table, values }); },
          };
        },
      };
    },
    insert(table) {
      return {
        async values(values) { activity.push({ table, values }); },
      };
    },
  };
  const app = express();
  app.use("/api/auth", createDeviceSessionsRouter({ db }));
  app.use(handleError);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/sessions/77/revoke`, {
      method: "POST",
      headers: { Cookie: "cscfeed_session=test-token" },
    });
    return { response, updates, activity, sessionQueryParameters };
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test("employees can revoke their own sessions and the action is audited", async () => {
  const { response, updates, activity, sessionQueryParameters } = await revokeOwnSession();

  assert.equal(response.status, 200);
  assert.ok(sessionQueryParameters.includes(21));
  assert.ok(sessionQueryParameters.includes(77));
  assert.equal(updates[0].table, authSessions);
  assert.equal(updates[0].values.revokeReason, "employee_session_revocation");
  assert.equal(activity[0].table, authLoginActivity);
  assert.equal(activity[0].values.eventType, "employee_session_revocation");
});

test("employees cannot revoke another account's session", async () => {
  const { response, updates, activity, sessionQueryParameters } = await revokeOwnSession({ foreign: true });

  assert.equal(response.status, 404);
  assert.ok(sessionQueryParameters.includes(21));
  assert.equal(updates.length, 0);
  assert.equal(activity.length, 0);
});
