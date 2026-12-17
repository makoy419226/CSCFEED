import { createHash, randomBytes } from "node:crypto";

const cookieName = "cscfeed_session";
const lifetimeSeconds = 8 * 60 * 60;

function rememberMeLifetimeSeconds() {
  const days = Number(process.env.REMEMBER_ME_DAYS || "30");
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    throw new Error("REMEMBER_ME_DAYS must be an integer between 1 and 3650.");
  }
  return days * 24 * 60 * 60;
}

export function createSessionToken() {
  return randomBytes(32).toString("base64url");
}

export function createTokenHash(token) {
  return createHash("sha256").update(token).digest("hex");
}

export function setSessionCookie(res, token, expiresAt) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  res.setHeader(
    "Set-Cookie",
    `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`,
  );
}

export function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`,
  );
}

export function getSessionExpiry(rememberMe = false) {
  return new Date(Date.now() + (rememberMe ? rememberMeLifetimeSeconds() : lifetimeSeconds) * 1000);
}
