/* =========================================================
   NEON POSTGRESQL MIGRATION RUNNER — npm run db:migrate
   Menjalankan file SQL di database/migrations/ secara aman,
   idempotent, dan tercatat di tabel schema_migrations.
   ========================================================= */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
const { loadLocalEnv } = require("../api/_lib/env-loader");
loadLocalEnv(ROOT);

const { isDatabaseConfigured, query, transaction, sanitizeDbError } = require("../api/_lib/db");

function splitSqlStatements(sqlContent) {
  // Remove single-line `--` comments while preserving quoted strings
  const lines = sqlContent.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    return trimmed.startsWith("--") ? "" : line;
  });
  const cleaned = lines.join("\n");

  const statements = [];
  let current = "";
  let inSingleQuote = false;
  let inDollarTag = null;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];

    if (!inSingleQuote && !inDollarTag && ch === "$") {
      const rest = cleaned.slice(i);
      const tagMatch = rest.match(/^\$[A-Za-z0-9_]*\$/);
      if (tagMatch) {
        inDollarTag = tagMatch[0];
        current += inDollarTag;
        i += inDollarTag.length - 1;
        continue;
      }
    } else if (inDollarTag && cleaned.startsWith(inDollarTag, i)) {
      current += inDollarTag;
      i += inDollarTag.length - 1;
      inDollarTag = null;
      continue;
    }

    if (!inDollarTag && ch === "'") {
      if (inSingleQuote && cleaned[i + 1] === "'") {
        current += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
    }

    if (!inSingleQuote && !inDollarTag && ch === ";") {
      const stmt = current.trim();
      if (stmt) statements.push(stmt);
      current = "";
      continue;
    }
    current += ch;
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

async function runMigrations({ migrationsDir = path.join(ROOT, "database", "migrations") } = {}) {
  if (!isDatabaseConfigured()) {
    return {
      ok: false,
      error: "DATABASE_URL belum diatur atau masih placeholder. Isi DATABASE_URL di .env sebelum menjalankan migration."
    };
  }

  if (!fs.existsSync(migrationsDir)) {
    return { ok: false, error: "Direktori database/migrations tidak ditemukan." };
  }

  const files = fs.readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  if (!files.length) {
    return { ok: true, applied: [], skipped: [] };
  }

  // Ensure schema_migrations exists before reading applied versions
  await query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(64) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      checksum VARCHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const appliedRows = await query(`SELECT version, checksum FROM schema_migrations`);
  const appliedMap = new Map(appliedRows.map((r) => [r.version, r.checksum]));

  const applied = [];
  const skipped = [];

  for (const file of files) {
    const version = file.split("_")[0] || file;
    const fullPath = path.join(migrationsDir, file);
    const sqlText = fs.readFileSync(fullPath, "utf8");
    const checksum = crypto.createHash("sha256").update(sqlText, "utf8").digest("hex");

    if (appliedMap.has(version)) {
      if (appliedMap.get(version) !== checksum) {
        return {
          ok: false,
          error: `Checksum migration ${file} berubah setelah pernah diterapkan. Buat file migration baru alih-alih mengubah file lama.`
        };
      }
      skipped.push(file);
      continue;
    }

    const statements = splitSqlStatements(sqlText);
    const txQueries = statements.map((stmt) => ({ text: stmt, params: [] }));
    txQueries.push({
      text: `INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)`,
      params: [version, file, checksum]
    });

    await transaction(txQueries);
    applied.push(file);
  }

  return { ok: true, applied, skipped };
}

if (require.main === module) {
  runMigrations()
    .then((res) => {
      if (!res.ok) {
        console.error("[DB MIGRATE GAGAL]", res.error);
        process.exit(1);
      }
      console.log("=== Neon Migration Selesai ===");
      console.log("Diterapkan:", res.applied.length ? res.applied.join(", ") : "(tidak ada migration baru)");
      console.log("Dilewati (sudah ada):", res.skipped.length ? res.skipped.join(", ") : "(tidak ada)");
    })
    .catch((err) => {
      console.error("[DB MIGRATE ERROR]", sanitizeDbError(err));
      process.exit(1);
    });
}

module.exports = { splitSqlStatements, runMigrations };
