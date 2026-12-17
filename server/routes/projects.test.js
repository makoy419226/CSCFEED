import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { handleError } from "../errors.js";
import { accounts, projects } from "../../src/db/schema.js";
import { createProjectsRouter } from "./projects.js";

function createDb({ deleted = [], deleteError } = {}) {
  return {
    select() {
      const query = {
        from() { return this; },
        innerJoin() { return this; },
        leftJoin() { return this; },
        where() { return this; },
        async limit() {
          return [{ id: 1, name: "Administrator", role: "admin", punchId: "0000", username: "admin" }];
        },
      };
      return query;
    },
    delete() {
      return {
        where() { return this; },
        async returning() {
          if (deleteError) throw deleteError;
          return deleted;
        },
      };
    },
  };
}

async function requestDelete(db, id = "17") {
  const app = express();
  app.use("/api/projects", createProjectsRouter({ db, ready: () => true }));
  app.use(handleError);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));

  try {
    const { port } = server.address();
    return await fetch(`http://127.0.0.1:${port}/api/projects/${id}`, {
      method: "DELETE",
      headers: { cookie: "cscfeed_session=test-session" },
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

function createRenameDb(role = "admin", project = { id: 17, name: "Updated project", description: "", color: "blue" }) {
  const updates = [];
  return {
    updates,
    select() {
      return {
        from() { return this; },
        innerJoin() { return this; },
        leftJoin() { return this; },
        where() { return this; },
        orderBy() { return Promise.resolve([]); },
        async limit() {
          return [{
            id: role === "super_admin" ? 1 : 2,
            name: "Test User",
            role,
            punchId: role === "super_admin" ? "0000" : "1234",
            username: role,
            projectId: null,
          }];
        },
      };
    },
    update(table) {
      return {
        set(values) {
          updates.push({ table, values });
          return {
            where() {
              return {
                async returning() {
                  return project ? [{ ...project, ...values }] : [];
                },
              };
            },
          };
        },
      };
    },
  };
}

async function requestRename(db, body, id = "17") {
  const app = express();
  app.use(express.json());
  app.use("/api/projects", createProjectsRouter({ db, ready: () => true }));
  app.use(handleError);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const { port } = server.address();
    return await fetch(`http://127.0.0.1:${port}/api/projects/${id}/name`, {
      method: "PATCH",
      headers: { cookie: "cscfeed_session=test-session", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("project deletion returns the deleted project id", async () => {
  const response = await requestDelete(createDb({ deleted: [{ id: 17 }] }));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true, data: { id: "17" } });
});

test("project deletion reports a conflict when reports reference it", async () => {
  const response = await requestDelete(createDb({ deleteError: { code: "23503" } }));

  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    success: false,
    message: "Cannot delete a project that has reports.",
  });
});

test("project deletion returns not found for an unknown project", async () => {
  const response = await requestDelete(createDb());

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { success: false, message: "Project not found." });
});

test("an administrator can rename a project without changing its other fields", async () => {
  const db = createRenameDb();
  const response = await requestRename(db, { name: "Updated project" });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.data.name, "Updated project");
  assert.deepEqual(db.updates, [{ table: projects, values: { name: "Updated project" } }]);
});

test("the Super User can rename a project", async () => {
  const response = await requestRename(createRenameDb("super_admin"), { name: "Updated project" });

  assert.equal(response.status, 200);
});

test("employees cannot rename projects", async () => {
  const db = createRenameDb("employee");
  const response = await requestRename(db, { name: "Updated project" });

  assert.equal(response.status, 403);
  assert.deepEqual(db.updates, []);
});

function createManagerDb({ project, manager, previous = null, role = "super_admin" }) {
  const updates = [];
  const identity = { id: 1, name: "Administrator", role, punchId: "0000", username: "admin" };
  let projectSelects = 0;
  const tx = {
    select() {
      let table;
      return {
        from(value) { table = value; return this; },
        where() { return this; },
        async for() {
          if (table === accounts) return manager ? [manager] : [];
          projectSelects += 1;
          if (projectSelects === 1) return project ? [project] : [];
          return previous ? [previous] : [];
        },
      };
    },
    update(table) {
      return { set(values) { return { async where() { updates.push({ table, values }); } }; } };
    },
  };
  return {
    updates,
    select() {
      return {
        from() { return this; },
        innerJoin() { return this; },
        leftJoin() { return this; },
        where() { return this; },
        async limit() { return [identity]; },
      };
    },
    async transaction(callback) { return callback(tx); },
  };
}

async function patchManager(db, body, id = "5") {
  const app = express();
  app.use(express.json());
  app.use("/api/projects", createProjectsRouter({ db, ready: () => true }));
  app.use(handleError);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const { port } = server.address();
    return await fetch(`http://127.0.0.1:${port}/api/projects/${id}/manager`, {
      method: "PATCH",
      headers: { cookie: "cscfeed_session=test-session", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

const managedProject = { id: 5, name: "Project A", description: "", color: "blue", managerId: null };
const activeProjectManager = { id: 7, punchId: "2468", fullName: "Jane Employee", accountRole: "project_manager", active: true };

test("the Super User assigns an appointed Project Manager to a selected project", async () => {
  const db = createManagerDb({ project: managedProject, manager: activeProjectManager });
  const response = await patchManager(db, { punchId: "2468" });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.data.id, "5");
  assert.equal(body.data.managerPunchId, "2468");
  assert.equal(body.data.managerName, "Jane Employee");
  assert.deepEqual(db.updates, [{ table: projects, values: { managerId: 7 } }]);
});

test("a Project Manager can be assigned to an additional project", async () => {
  const db = createManagerDb({
    project: managedProject,
    manager: activeProjectManager,
    previous: { id: 9 },
  });
  const response = await patchManager(db, { punchId: "2468" });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.data.managerPunchId, "2468");
  assert.deepEqual(db.updates, [{ table: projects, values: { managerId: 7 } }]);
});

test("clearing the manager removes the assignment", async () => {
  const db = createManagerDb({ project: { ...managedProject, managerId: 7 } });
  const response = await patchManager(db, { punchId: null });

  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.managerPunchId, null);
  assert.deepEqual(db.updates, [{ table: projects, values: { managerId: null } }]);
});

test("inactive or non-Project-Manager accounts cannot be assigned", async () => {
  for (const manager of [
    { ...activeProjectManager, active: false },
    { ...activeProjectManager, accountRole: "employee" },
    { ...activeProjectManager, accountRole: "admin" },
  ]) {
    const db = createManagerDb({ project: managedProject, manager });
    const response = await patchManager(db, { punchId: "2468" });

    assert.equal(response.status, 409);
    assert.equal((await response.json()).message, "Only active appointed Project Managers can manage a project.");
    assert.equal(db.updates.length, 0);
  }
});

test("appointed admins cannot appoint a Project Manager", async () => {
  const db = createManagerDb({ project: managedProject, manager: activeProjectManager, role: "admin" });
  const response = await patchManager(db, { punchId: "2468" });

  assert.equal(response.status, 403);
  assert.equal((await response.json()).message, "Super User access is required.");
  assert.equal(db.updates.length, 0);
});

test("appointing a new manager leaves exactly one manager on the project", async () => {
  const db = createManagerDb({ project: { ...managedProject, managerId: 11 }, manager: activeProjectManager });
  const response = await patchManager(db, { punchId: "2468" });

  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.managerPunchId, "2468");
  // The project has a single manager column: the previous manager (11) is replaced, not added to.
  assert.deepEqual(db.updates, [{ table: projects, values: { managerId: 7 } }]);
});
