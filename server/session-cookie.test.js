import assert from "node:assert/strict";
import test from "node:test";
import { getSessionExpiry, setSessionCookie } from "./session-cookie.js";

test("remembered session lifetime is configurable and cookies are secure in production", () => {
  const originalDays = process.env.REMEMBER_ME_DAYS;
  const originalEnvironment = process.env.NODE_ENV;
  try {
    process.env.REMEMBER_ME_DAYS = "2";
    const now = Date.now();
    const expiresAt = getSessionExpiry(true).getTime();
    assert.ok(expiresAt - now > 47 * 60 * 60 * 1000);
    assert.ok(expiresAt - now <= 48 * 60 * 60 * 1000);

    process.env.NODE_ENV = "production";
    let cookie = "";
    setSessionCookie({ setHeader: (_name, value) => { cookie = value; } }, "opaque-token", new Date(Date.now() + 60_000));
    assert.match(cookie, /HttpOnly; SameSite=Strict; Max-Age=\d+; Secure/);
  } finally {
    if (originalDays === undefined) delete process.env.REMEMBER_ME_DAYS;
    else process.env.REMEMBER_ME_DAYS = originalDays;
    if (originalEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnvironment;
  }
});

test("invalid remembered session lifetimes fail explicitly", () => {
  const originalDays = process.env.REMEMBER_ME_DAYS;
  try {
    process.env.REMEMBER_ME_DAYS = "30days";
    assert.throws(() => getSessionExpiry(true), /REMEMBER_ME_DAYS must be an integer/);
  } finally {
    if (originalDays === undefined) delete process.env.REMEMBER_ME_DAYS;
    else process.env.REMEMBER_ME_DAYS = originalDays;
  }
});
