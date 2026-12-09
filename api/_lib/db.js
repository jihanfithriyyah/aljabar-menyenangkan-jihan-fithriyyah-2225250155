/* =========================================================
   NEON POSTGRESQL DATABASE ADAPTER — ALJABAR MENYENANGKAN
   Uses @neondatabase/serverless HTTP driver (Node 18+/Vercel).
   All queries are parameterized. Never logs DATABASE_URL.
   ========================================================= */

"use strict";

const crypto = require("crypto");
const { neon } = require("@neondatabase/serverless");

class DatabaseConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "DatabaseConfigError";
  }
}

class DatabaseQueryError extends Error {
  constructor(message, code = null) {
    super(message);
    this.name = "DatabaseQueryError";
    this.code = code;
  }
}

let cachedUrl = "";
let cachedSql = null;
let testDriverOverride = null;

function isPlaceholderUrl(url) {
  const s = String(url || "").trim();
  if (!s) return true;
  if (/USER:PASSWORD@HOST|TEMPEL_DATABASE_URL/i.test(s)) return true;
  if (!/^postgres(?:ql)?:\/\//i.test(s)) return true;
  return false;
}

function isDatabaseConfigured() {
  if (testDriverOverride) return true;
  return !isPlaceholderUrl(process.env.DATABASE_URL);
}

function getSqlClient() {
  if (testDriverOverride) return testDriverOverride;
  const url = String(process.env.DATABASE_URL || "").trim();
  if (isPlaceholderUrl(url)) {
    throw new DatabaseConfigError(
      "Database Neon (DATABASE_URL) belum dikonfigurasi. Isi DATABASE_URL di .env atau Environment Variables Vercel."
    );
  }
  if (!cachedSql || cachedUrl !== url) {
    cachedUrl = url;
    cachedSql = neon(url);
  }
  return cachedSql;
}

function setDbDriverForTests(mockDriver) {
  testDriverOverride = mockDriver || null;
}

function resetDbDriverForTests() {
  testDriverOverride = null;
  cachedUrl = "";
  cachedSql = null;
}

function sanitizeDbError(err) {
  const msg = String(err?.message || err || "Database error");
  return msg
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[REDACTED_DATABASE_URL]")
    .replace(/password=[^\s&"']+/gi, "password=[REDACTED]");
}

async function query(text, params = []) {
  const sql = getSqlClient();
  try {
    const result = await sql.query(text, params);
    return Array.isArray(result) ? result : (result?.rows || []);
  } catch (err) {
    const code = err?.code || null;
    console.error("Neon query error:", code || "", sanitizeDbError(err));
    const wrapped = new DatabaseQueryError("Operasi database gagal.", code);
    throw wrapped;
  }
}

/**
 * Executes multiple parameterized queries inside an atomic database transaction.
 * buildQueries(sql) returns an array of query objects/promises for neon.transaction(),
 * or for test mock drivers calls driver.transaction(queries).
 */
async function transaction(queriesSpec) {
  const sql = getSqlClient();
  try {
    if (typeof sql.transaction === "function") {
      // If queriesSpec is an array of { text, params }, convert via sql.query
      const built = queriesSpec.map((q) => sql.query(q.text, q.params || []));
      const results = await sql.transaction(built);
      return results.map((r) => (Array.isArray(r) ? r : (r?.rows || [])));
    }
    throw new Error("Driver database tidak mendukung transaksi.");
  } catch (err) {
    const code = err?.code || null;
    console.error("Neon transaction error:", code || "", sanitizeDbError(err));
    throw new DatabaseQueryError("Transaksi database gagal.", code);
  }
}

const REQUIRED_TABLES = [
  "schema_migrations",
  "users",
  "conversations",
  "conversation_messages",
  "quiz_sessions",
  "quiz_answers",
  "quiz_results",
  "rate_limits"
];

async function checkDatabaseHealth() {
  if (!isDatabaseConfigured()) {
    return {
      configured: false,
      connected: false,
      missingTables: [...REQUIRED_TABLES],
      error: "DATABASE_URL belum diatur."
    };
  }
  try {
    await query("SELECT 1 AS ok");
    const rows = await query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [REQUIRED_TABLES]
    );
    const present = new Set(rows.map((r) => r.table_name));
    const missingTables = REQUIRED_TABLES.filter((t) => !present.has(t));
    return {
      configured: true,
      connected: true,
      tablesPresent: [...present].sort(),
      missingTables
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      missingTables: [...REQUIRED_TABLES],
      error: sanitizeDbError(err)
    };
  }
}

function hashOwnerKey(rawKey) {
  const val = typeof rawKey === "string" && rawKey.trim()
    ? rawKey.trim().slice(0, 128)
    : "anonymous";
  return crypto.createHash("sha256").update(val).digest("hex");
}

module.exports = {
  DatabaseConfigError,
  DatabaseQueryError,
  REQUIRED_TABLES,
  isDatabaseConfigured,
  getSqlClient,
  setDbDriverForTests,
  resetDbDriverForTests,
  sanitizeDbError,
  query,
  transaction,
  checkDatabaseHealth,
  hashOwnerKey
};
