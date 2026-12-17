import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { handleError } from "./errors.js";
import { requireSameOrigin } from "./csrf.js";

test("session actions reject mismatched origins and cross-site fetches", async () => {
  const app = express();
  app.post("/session-action", requireSameOrigin, (_req, res) => res.json({ success: true }));
  app.use(handleError);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));

  try {
    const { port } = server.address();
    const url = `http://127.0.0.1:${port}/session-action`;
    const sameOrigin = await fetch(url, { method: "POST", headers: { Origin: `http://127.0.0.1:${port}` } });
    const differentOrigin = await fetch(url, { method: "POST", headers: { Origin: "https://attacker.example" } });
    const crossSite = await fetch(url, {
      method: "POST",
      headers: {
        Origin: `http://127.0.0.1:${port}`,
        "Sec-Fetch-Site": "cross-site",
      },
    });

    assert.equal(sameOrigin.status, 200);
    assert.equal(differentOrigin.status, 403);
    assert.equal(crossSite.status, 403);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});
