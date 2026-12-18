import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import {
  authSessions,
  accountProjectAssignments,
  reportCommentReactions,
  reportCommentNotifications,
  reportComments,
  reports,
} from "../../src/db/schema.js";
import { handleError } from "../errors.js";
import { createReportsRouter } from "./reports.js";

function readSqlParts(sql) {
  const parts = [];
  for (const chunk of sql?.queryChunks || []) {
    if (Array.isArray(chunk)) {
      parts.push(...readSqlParts({ queryChunks: chunk }));
    } else if (chunk?.queryChunks) {
      parts.push(...readSqlParts(chunk));
    } else if (chunk?.encoder && Object.prototype.hasOwnProperty.call(chunk, "value")) {
      parts.push({ type: "parameter", value: chunk.value });
    } else if (chunk?.name) {
      parts.push({ type: "column", value: chunk.name });
    }
  }
  return parts;
}

function createDb(role, reportRows = [], accountRows = [], projectManagerProjectIds = [], assignedProjectIds = null) {
  let selectCalls = 0;
  const whereConditions = [];
  const ids = Array.isArray(projectManagerProjectIds) ? projectManagerProjectIds : [projectManagerProjectIds];
  const memberIds = assignedProjectIds || (role === "employee" ? [3] : []);
  const reportSelectCall = 3;
  const db = {
    get selectCalls() { return selectCalls; },
    whereConditions,
    async execute() { return { rows: [] }; },
    select() {
      const selectCall = ++selectCalls;
      let table;
      return {
        from(value) { table = value; return this; },
        innerJoin() { return this; },
        leftJoin() { return this; },
        where(condition) {
          whereConditions.push({ selectCall, condition });
          return this;
        },
        async limit() {
          if (selectCall === 1) {
            return [{
              id: 1,
              name: "Test User",
              role,
              punchId: role === "super_admin" ? "0000" : "1234",
              username: role,
              projectId: role === "employee" && memberIds.length ? String(memberIds[0]) : null,
              projectManagerProjectIds: ids.map(String),
            }];
          }
          if (role === "employee" && selectCall === 3 && reportRows.length && accountRows.length === 0) {
            return [{ id: reportRows[0].id, projectId: reportRows[0].projectId }];
          }
          if (accountRows.length && ((role === "admin" && selectCall === 2) || (role === "employee" && selectCall === 3))) return accountRows;
          if (role === "admin" && selectCall === 3) return reportRows;
          return selectCall === 2 && role !== "employee" ? accountRows : [];
        },
        async orderBy() {
          if (table === accountProjectAssignments) return memberIds.map((id) => ({ id }));
          if (role === "project_manager" && selectCall === 2) return ids.map((id) => ({ id }));
          if (role === "admin" && accountRows.length > 0 && selectCall === 3) return reportRows;
          if (selectCall === reportSelectCall) return reportRows;
          return [];
        },
      };
    },
  };
  return db;
}

async function withReportsApp(db, run) {
  const app = express();
  app.use(express.json());
  app.use("/api/reports", createReportsRouter({ db, maxUploadBytes: 1024 }));
  app.use(handleError);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));

  try {
    const { port } = server.address();
    await run((path, options = {}) => fetch(`http://127.0.0.1:${port}/api/reports${path}`, {
      ...options,
      headers: { ...options.headers, cookie: "cscfeed_session=test-session" },
    }));
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test("employees cannot list workspace reports and file lookups remain project-scoped", async () => {
  const listDb = createDb("employee");
  await withReportsApp(listDb, async (get) => {
    const listResponse = await get("/");

    assert.equal(listResponse.status, 403);
    assert.deepEqual(await listResponse.json(), {
      success: false,
      message: "Administrator access is required.",
    });
  });

  const fileDb = createDb("employee");
  await withReportsApp(fileDb, async (get) => {
    const fileResponse = await get("/17/file");

    assert.equal(fileResponse.status, 404);
    assert.deepEqual(await fileResponse.json(), {
      success: false,
      message: "Report file not found.",
    });
    assert.equal(fileDb.selectCalls, 3);
    const fileFilter = fileDb.whereConditions.find(({ selectCall }) => selectCall === 3);
    const sqlParts = readSqlParts(fileFilter.condition);
    assert.ok(sqlParts.some((part) => part.type === "column" && part.value === "project_id"));
    assert.ok(sqlParts.some((part) => part.type === "parameter" && part.value === 3));
  });
});

test("appointed admins are allowed through report-upload authorization", async () => {
  const db = createDb("admin");

  await withReportsApp(db, async (post) => {
    const response = await post("/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        projectId: "42",
        reportDate: "2026-12-15",
        title: "Daily progress",
        description: "Site update",
      }),
    });

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      success: false,
      message: "Choose at least one report file to upload.",
    });
  });
});

test("project members can see project reports in the dated log", async () => {
  const db = createDb("employee", [{
    id: 17,
    projectId: 3,
    projectName: "Project A",
    title: "Daily progress",
    description: "Site update",
    uploaderName: "Another User",
    uploaderDesignation: "Site Engineer",
    reportDate: "2026-11-25",
    fileName: "progress.pdf",
    fileSizeBytes: 123,
  }]);

  await withReportsApp(db, async (get) => {
    const response = await get("/mine");
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].title, "Daily progress");
    assert.equal(body.data[0].date, "2026-11-25");
    assert.equal(body.data[0].user, "Another User");
    assert.equal(body.data[0].designation, "Site Engineer");
    assert.equal(body.data[0].punchId, undefined);
    const ownReportsFilter = db.whereConditions.find(({ selectCall }) => selectCall === 3);
    const sqlParts = readSqlParts(ownReportsFilter.condition);
    assert.ok(sqlParts.some((part) => part.type === "column" && part.value === "project_id"));
    assert.ok(sqlParts.some((part) => part.type === "parameter" && part.value === 3));
  });
});

test("employees can see reports from every assigned project", async () => {
  const db = createDb("employee", [{
    id: 17,
    projectId: 4,
    projectName: "Project B",
    title: "Second project update",
    description: "",
    uploaderName: "Another User",
    reportDate: "2026-11-25",
    fileName: "progress.pdf",
    fileSizeBytes: 123,
  }], [], [], [3, 4]);

  await withReportsApp(db, async (get) => {
    const response = await get("/mine");
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.length, 1);
    const reportFilter = db.whereConditions.find(({ selectCall }) => selectCall === 3);
    const sqlParts = readSqlParts(reportFilter.condition);
    assert.ok(sqlParts.some((part) => part.type === "parameter" && part.value === 3));
    assert.ok(sqlParts.some((part) => part.type === "parameter" && part.value === 4));
  });
});

test("unassigned employees retain submitted reports but cannot comment", async () => {
  const db = createDb("employee", [{
    id: 17,
    projectId: 3,
    projectName: "Project A",
    title: "Submitted before unassignment",
    description: "Site update",
    uploaderName: "Test User",
    reportDate: "2026-12-14",
    fileName: "progress.pdf",
    fileSizeBytes: 123,
  }], [], [], []);

  await withReportsApp(db, async (request) => {
    const listResponse = await request("/mine");
    assert.equal(listResponse.status, 200);
    assert.equal((await listResponse.json()).data.length, 1);
  });

  const commentDb = createDb("employee", [{
    id: 17,
    projectId: 3,
  }], [], [], []);
  await withReportsApp(commentDb, async (request) => {
    const commentResponse = await request("/17/comments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "This should not be accepted." }),
    });
    assert.equal(commentResponse.status, 403);
    assert.equal((await commentResponse.json()).message, "You are unassigned to this project.");
  });
});

test("admins can comment on reports in any project", async () => {
  async function runAdminCommentTest(assignedProjectIds) {
    let inserted = null;
    let insertedNotifications = [];
    let selectCalls = 0;
    const db = {
      async execute() { return { rows: [{ id: 2 }, { id: 3 }] }; },
      select() {
        const selectCall = ++selectCalls;
        let table;
        return {
          from(value) { table = value; return this; },
          innerJoin() { return this; },
          leftJoin() { return this; },
          where() { return this; },
          async limit() {
            if (selectCall === 1) {
              return [{
                id: 1,
                name: "Admin User",
                role: "admin",
                punchId: "1234",
                designation: "Administrator",
                username: "admin",
                projectId: assignedProjectIds[0] ? String(assignedProjectIds[0]) : null,
                projectManagerProjectIds: [],
              }];
            }
            return [{ id: 17, projectId: 3 }];
          },
          async orderBy() {
            if (table === accountProjectAssignments) {
              return assignedProjectIds.map((id) => ({ id }));
            }
            return [];
          },
        };
      },
      insert(table) {
        return {
          values(values) {
            if (table === reportComments) inserted = values;
            if (table === reportCommentNotifications) insertedNotifications = values;
            return {
              async returning() {
                return [{ id: 9, ...values, createdAt: new Date("2026-12-14T10:00:00Z") }];
              },
            };
          },
        };
      },
    };

    await withReportsApp(db, async (request) => {
      const response = await request("/17/comments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Admin comment." }),
      });
      assert.equal(response.status, 201);
      assert.equal(inserted.authorId, 1);
      assert.deepEqual(insertedNotifications.map(({ accountId, reportId, commentId, notificationType }) => ({
        accountId, reportId, commentId, notificationType,
      })), [
        { accountId: 2, reportId: 17, commentId: 9, notificationType: "comment" },
        { accountId: 3, reportId: 17, commentId: 9, notificationType: "comment" },
      ]);
    });
  }

  await runAdminCommentTest([]);
  await runAdminCommentTest([8]);
});

test("project members can post comments with full-name and designation attribution", async () => {
  let inserted;
  let insertedNotifications = [];
  let selectCalls = 0;
  const whereConditions = [];
  const db = {
    async execute() { return { rows: [{ id: 2 }] }; },
    select() {
      const selectCall = ++selectCalls;
      let table;
      return {
        from(value) { table = value; return this; },
        innerJoin() { return this; },
        leftJoin() { return this; },
        where(condition) {
          whereConditions.push({ selectCall, condition });
          return this;
        },
        async limit() {
          return selectCall === 1
            ? [{
              id: 1,
              name: "Test User",
              role: "employee",
              punchId: "1234",
              designation: "Site Engineer",
              username: "employee",
              projectId: "3",
              projectManagerProjectIds: [],
            }]
            : [{ id: 17, projectId: 3 }];
        },
        async orderBy() {
          return table === accountProjectAssignments ? [{ id: 3 }, { id: 4 }] : [];
        },
      };
    },
    insert(table) {
      return {
        values(values) {
          if (table === reportComments) inserted = values;
          if (table === reportCommentNotifications) insertedNotifications = values;
          return {
            async returning() {
              return [{ id: 9, ...values, createdAt: new Date("2026-11-25T10:00:00Z") }];
            },
          };
        },
      };
    },
  };

  await withReportsApp(db, async (request) => {
    const response = await request("/17/comments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "Reviewed the progress." }),
    });
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.data.authorName, "Test User");
    assert.equal(body.data.authorDesignation, "Site Engineer");
    assert.equal(body.data.authorPunchId, undefined);
    assert.equal(body.data.body, "Reviewed the progress.");
    assert.equal(inserted.authorId, 1);
    assert.equal(inserted.authorName, "Test User");
    assert.equal(inserted.authorDesignation, "Site Engineer");
    assert.deepEqual(insertedNotifications, [{
      accountId: 2,
      reportId: 17,
      commentId: 9,
      notificationType: "comment",
    }]);
    const reportScope = whereConditions.find(({ selectCall }) => selectCall === 3);
    const sqlParts = readSqlParts(reportScope.condition);
    assert.ok(sqlParts.some((part) => part.type === "column" && part.value === "project_id"));
    assert.ok(sqlParts.some((part) => part.type === "parameter" && part.value === 3));
    assert.ok(sqlParts.some((part) => part.type === "parameter" && part.value === 4));
  });
});

test("comment reactions are visible to comment viewers and can be toggled", async () => {
  const comments = [{
    id: 9,
    authorId: 7,
    authorName: "Test User",
    authorDesignation: "Site Engineer",
    body: "Reviewed the progress.",
    createdAt: new Date("2026-11-25T10:00:00Z"),
  }];
  const reactions = [
    { commentId: 9, accountId: 1, reaction: "👍", accountName: "Test User" },
    { commentId: 9, accountId: 2, reaction: "👍", accountName: "Another User" },
    { commentId: 9, accountId: 2, reaction: "❤️", accountName: "Another User" },
  ];
  const reactionNotifications = [];
  const db = {
    select() {
      let table;
      const query = {
        from(value) { table = value; return this; },
        innerJoin() { return this; },
        leftJoin() { return this; },
        where() { return this; },
        limit() {
          if (table === authSessions) {
            return Promise.resolve([{
              id: 1,
              name: "Test User",
              designation: "Site Engineer",
              role: "admin",
              punchId: "1234",
              projectId: null,
              username: "admin",
            }]);
          }
          if (table === reports) return Promise.resolve([{ id: 17 }]);
          if (table === reportComments) return Promise.resolve(comments);
          return Promise.resolve([]);
        },
        orderBy() {
          return Promise.resolve(table === reportComments ? comments : []);
        },
        then(resolve, reject) {
          return Promise.resolve(table === reportCommentReactions ? reactions : []).then(resolve, reject);
        },
      };
      return query;
    },
    insert(table) {
      return {
        values(value) {
          return {
            async onConflictDoNothing() {
              if (table === reportCommentReactions && !reactions.some((item) =>
                item.commentId === value.commentId
                && item.accountId === value.accountId
                && item.reaction === value.reaction)) reactions.push({ ...value, accountName: "Test User" });
            },
            async onConflictDoUpdate(options) {
              if (table === reportCommentNotifications) reactionNotifications.push({ value, options });
            },
          };
        },
      };
    },
    delete(table) {
      return {
        where(condition) {
          if (table === reportCommentReactions) {
            const values = readSqlParts(condition)
              .filter(({ type }) => type === "parameter")
              .map(({ value }) => value);
            assert.ok(values.includes(9));
            assert.ok(values.includes(1));
            assert.ok(values.includes("👍"));
            for (let index = reactions.length - 1; index >= 0; index -= 1) {
              const item = reactions[index];
              if (item.commentId === 9 && item.accountId === 1 && item.reaction === "👍") reactions.splice(index, 1);
            }
          }
          return Promise.resolve();
        },
      };
    },
  };

  await withReportsApp(db, async (request) => {
    const listResponse = await request("/17/comments");
    const listBody = await listResponse.json();
    assert.equal(listResponse.status, 200);
    assert.deepEqual(listBody.data[0].reactions, [
      {
        reaction: "👍",
        count: 2,
        reactedByMe: true,
        reactors: [{ name: "Test User" }, { name: "Another User" }],
      },
      {
        reaction: "❤️",
        count: 1,
        reactedByMe: false,
        reactors: [{ name: "Another User" }],
      },
    ]);

    const reactionResponse = await request("/17/comments/9/reactions", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reaction: "😂", active: true }),
    });
    const reactionBody = await reactionResponse.json();
    assert.equal(reactionResponse.status, 200);
    assert.deepEqual(reactionBody.data.find(({ reaction }) => reaction === "😂"), {
      reaction: "😂",
      count: 1,
      reactedByMe: true,
      reactors: [{ name: "Test User" }],
    });
    assert.deepEqual(reactionNotifications[0].value, {
      accountId: 7,
      reportId: 17,
      commentId: 9,
      notificationType: "reaction",
      actorName: "Test User",
      reaction: "😂",
    });

    const removeResponse = await request("/17/comments/9/reactions", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reaction: "👍", active: false }),
    });
    const removeBody = await removeResponse.json();
    assert.equal(removeResponse.status, 200);
    assert.deepEqual(removeBody.data.find(({ reaction }) => reaction === "👍"), {
      reaction: "👍",
      count: 1,
      reactedByMe: false,
      reactors: [{ name: "Another User" }],
    });
  });
});

test("administrators can list reports", async () => {
  const db = createDb("admin");

  await withReportsApp(db, async (get) => {
    const response = await get("/");

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      success: true,
      data: [],
      maxUploadBytes: 1024,
    });
  });
});

test("the Super User can list all reports", async () => {
  const db = createDb("super_admin");

  await withReportsApp(db, async (get) => {
    const response = await get("/");

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      success: true,
      data: [],
      maxUploadBytes: 1024,
    });
  });
});

test("Project Managers only list reports from their assigned projects", async () => {
  const db = createDb("project_manager", [{
    id: 17,
    projectId: 4,
    projectName: "Project A",
    title: "Daily progress",
    description: "Site update",
    uploaderName: "Another Employee",
    reportDate: "2026-11-25",
    fileName: "progress.pdf",
    fileSizeBytes: 123,
  }], [], [3, 4]);

  await withReportsApp(db, async (get) => {
    const response = await get("/managed");
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.length, 1);
    const projectScope = db.whereConditions.find(({ selectCall }) => selectCall === 3);
    const sqlParts = readSqlParts(projectScope.condition);
    assert.ok(sqlParts.some((part) => part.type === "column" && part.value === "project_id"));
    assert.ok(sqlParts.some((part) => part.type === "parameter" && part.value === 3));
    assert.ok(sqlParts.some((part) => part.type === "parameter" && part.value === 4));
  });
});

test("employees without a Project Manager assignment cannot use the managed report list", async () => {
  const db = createDb("employee");

  await withReportsApp(db, async (get) => {
    const response = await get("/managed");

    assert.equal(response.status, 403);
    assert.equal((await response.json()).message, "Project Manager access is required.");
    assert.equal(db.selectCalls, 2);
  });
});

test("Project Managers cannot download or export reports from another project", async () => {
  const fileDb = createDb("project_manager", [], [], [3, 4]);
  await withReportsApp(fileDb, async (get) => {
    const response = await get("/17/file");

    assert.equal(response.status, 404);
    const fileScope = fileDb.whereConditions.find(({ selectCall }) => selectCall === 3);
    const sqlParts = readSqlParts(fileScope.condition);
    assert.ok(sqlParts.some((part) => part.type === "column" && part.value === "project_id"));
    assert.ok(sqlParts.some((part) => part.type === "parameter" && part.value === 3));
  });

  const exportDb = createDb("project_manager", [], [], [3, 4]);
  await withReportsApp(exportDb, async (get) => {
    const response = await get("/project/7/export");

    assert.equal(response.status, 403);
    assert.equal((await response.json()).message, "You can only export reports from your assigned projects.");
    assert.equal(exportDb.selectCalls, 2);
  });
});

test("administrators can view one employee's report log", async () => {
  const db = createDb("admin", [{
    id: 17,
    projectId: 3,
    projectName: "Project A",
    title: "Daily progress",
    description: "Site update",
    uploaderName: "Employee",
    reportDate: "2026-11-25",
    fileName: "progress.pdf",
    fileSizeBytes: 123,
  }], [{ id: 42 }]);

  await withReportsApp(db, async (get) => {
    const response = await get("/by-uploader/1234");
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].date, "2026-11-25");
    const employeeFilter = db.whereConditions.find(({ selectCall }) => selectCall === 3);
    const sqlParts = readSqlParts(employeeFilter.condition);
    assert.ok(sqlParts.some((part) => part.type === "column" && part.value === "uploaded_by"));
    assert.ok(sqlParts.some((part) => part.type === "parameter" && part.value === 42));
  });
});

test("administrators can view the Super User's report log", async () => {
  const db = createDb("admin", [{
    id: 17,
    projectId: 3,
    projectName: "Project A",
    title: "System update",
    description: "Administrative report",
    uploaderName: "Super User",
    reportDate: "2026-11-25",
    fileName: "progress.pdf",
    fileSizeBytes: 123,
  }], [{ id: 1 }]);

  await withReportsApp(db, async (get) => {
    const response = await get("/by-uploader/0000");
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].user, "Super User");
    const accountFilter = db.whereConditions.find(({ selectCall }) => selectCall === 2);
    assert.ok(readSqlParts(accountFilter.condition).some((part) =>
      part.type === "parameter" && part.value === "super_admin"));
  });
});

test("employees cannot open the administrator employee-report log endpoint", async () => {
  const db = createDb("employee");

  await withReportsApp(db, async (get) => {
    const response = await get("/by-uploader/1234");

    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      success: false,
      message: "Administrator access is required.",
    });
    assert.equal(db.selectCalls, 2);
  });
});
