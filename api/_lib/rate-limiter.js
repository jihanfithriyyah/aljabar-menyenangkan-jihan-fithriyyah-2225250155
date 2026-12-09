/* =========================================================
   DISTRIBUTED RATE LIMITER — ALJABAR MENYENANGKAN
   Uses Neon PostgreSQL `rate_limits` table across serverless
   instances when DATABASE_URL is configured; falls back to
   process memory only in unconfigured local/unit-test mode.
   ========================================================= */

"use strict";

const { isDatabaseConfigured, query } = require("./db");

const memoryBuckets = new Map();

function getRateConfig() {
  return {
    windowMs: Math.max(1000, Number(process.env.RATE_LIMIT_WINDOW_MS) || 60000),
    maxReq: Math.max(1, Number(process.env.RATE_LIMIT_MAX) || 30)
  };
}

function checkMemoryFallback(clientKey) {
  const { windowMs, maxReq } = getRateConfig();
  const now = Date.now();
  const key = String(clientKey || "anonymous").slice(0, 80);
  const timestamps = (memoryBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxReq) {
    const oldest = timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    memoryBuckets.set(key, timestamps);
    return { allowed: false, retryAfterSec, mode: "memory_fallback" };
  }
  timestamps.push(now);
  memoryBuckets.set(key, timestamps);
  if (memoryBuckets.size > 2000) {
    const firstKey = memoryBuckets.keys().next().value;
    if (firstKey) memoryBuckets.delete(firstKey);
  }
  return { allowed: true, retryAfterSec: 0, mode: "memory_fallback" };
}

async function checkRateLimit(clientKey = "anonymous") {
  const { windowMs, maxReq } = getRateConfig();
  const safeKey = String(clientKey || "anonymous").slice(0, 120);

  if (!isDatabaseConfigured()) {
    return checkMemoryFallback(safeKey);
  }

  try {
    const windowSeconds = Math.ceil(windowMs / 1000);
    const rows = await query(
      `INSERT INTO rate_limits (bucket_key, window_start, request_count, updated_at)
       VALUES ($1, NOW(), 1, NOW())
       ON CONFLICT (bucket_key) DO UPDATE SET
         request_count = CASE
           WHEN EXTRACT(EPOCH FROM (NOW() - rate_limits.window_start)) * 1000 >= $2
           THEN 1
           ELSE rate_limits.request_count + 1
         END,
         window_start = CASE
           WHEN EXTRACT(EPOCH FROM (NOW() - rate_limits.window_start)) * 1000 >= $2
           THEN NOW()
           ELSE rate_limits.window_start
         END,
         updated_at = NOW()
       RETURNING request_count,
         GREATEST(1, CEIL(($2 - EXTRACT(EPOCH FROM (NOW() - window_start)) * 1000) / 1000.0))::int AS retry_after_sec`,
      [safeKey, windowMs]
    );

    const row = rows[0];
    if (!row) return { allowed: true, retryAfterSec: 0, mode: "postgres" };
    if (Number(row.request_count) > maxReq) {
      return {
        allowed: false,
        retryAfterSec: Math.min(windowSeconds, Math.max(1, Number(row.retry_after_sec) || 1)),
        mode: "postgres"
      };
    }
    return { allowed: true, retryAfterSec: 0, mode: "postgres" };
  } catch (_) {
    // Fail open only to local memory protection if DB rate-limit table is temporarily unreachable
    return checkMemoryFallback(safeKey);
  }
}

function resetRateLimiter() {
  memoryBuckets.clear();
}

module.exports = {
  getRateConfig,
  checkRateLimit,
  resetRateLimiter
};
