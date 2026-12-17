import { HttpError } from "./errors.js";

export function requireSameOrigin(req, _res, next) {
  if (req.get("sec-fetch-site") === "cross-site") {
    return next(new HttpError(403, "Cross-site session actions are not allowed."));
  }
  const origin = req.get("origin");
  if (!origin) return next();

  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return next(new HttpError(403, "Session action origin is invalid."));
  }
  if (!["http:", "https:"].includes(parsedOrigin.protocol)) {
    return next(new HttpError(403, "Session action origin is invalid."));
  }

  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0].trim();
  const forwardedProtocol = req.get("x-forwarded-proto")?.split(",")[0].trim();
  const expectedHost = forwardedHost || req.get("host");
  const expectedProtocol = forwardedProtocol || req.protocol;
  if (parsedOrigin.host !== expectedHost || parsedOrigin.protocol !== `${expectedProtocol}:`) {
    return next(new HttpError(403, "Cross-origin session actions are not allowed."));
  }
  return next();
}
