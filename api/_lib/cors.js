/* =========================================================
   CORS & SECURITY HEADERS HELPER — ALJABAR MENYENANGKAN
   Shared between Vercel Serverless Function (api/chat.js)
   and local server.js.
   ========================================================= */

"use strict";

function parseAllowedOrigins() {
  const list = new Set();
  const envOrigins = (process.env.ALLOWED_ORIGINS || "").split(",");
  for (const item of envOrigins) {
    const trimmed = item.trim().replace(/\/+$/, "");
    if (trimmed) list.add(trimmed.toLowerCase());
  }
  // Vercel automatic deployment URL env vars (hostname without scheme)
  for (const key of ["VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"]) {
    const val = (process.env[key] || "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    if (val) list.add(`https://${val.toLowerCase()}`);
  }
  // Explicit site URL if configured
  for (const key of ["SITE_URL", "URL"]) {
    const val = (process.env[key] || "").trim().replace(/\/+$/, "");
    if (val) list.add(val.toLowerCase());
  }
  return list;
}

function isOriginAllowed(origin, hostHeader = "") {
  if (!origin) return true; // Same-origin or non-browser client without Origin header
  let parsed;
  try {
    parsed = new URL(origin);
  } catch (_) {
    return false;
  }

  const normalizedOrigin = parsed.origin.toLowerCase();
  if (
    (parsed.protocol === "http:" || parsed.protocol === "https:") &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return true;
  }

  if (hostHeader && parsed.host.toLowerCase() === String(hostHeader).toLowerCase()) {
    return true;
  }

  const allowed = parseAllowedOrigins();
  if (allowed.has(normalizedOrigin)) return true;

  return false;
}

function buildApiHeaders(origin, hostHeader = "", extraHeaders = {}) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    ...extraHeaders
  };
  if (origin && isOriginAllowed(origin, hostHeader)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

module.exports = {
  isOriginAllowed,
  buildApiHeaders
};
