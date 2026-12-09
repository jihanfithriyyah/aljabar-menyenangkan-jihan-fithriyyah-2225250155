/* =========================================================
   NEON POSTGRESQL CONNECTION CHECK — npm run db:check
   Memeriksa koneksi Neon dan kelengkapan ke-8 tabel tanpa
   mencetak connection string / credential.
   ========================================================= */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const { loadLocalEnv } = require("../api/_lib/env-loader");
loadLocalEnv(ROOT);

const { checkDatabaseHealth } = require("../api/_lib/db");

async function main() {
  console.log("=== Neon PostgreSQL Health Check ===");
  const status = await checkDatabaseHealth();

  if (!status.configured) {
    console.error("[BELUM DIKONFIGURASI] DATABASE_URL belum diisi di .env.");
    console.error("Petunjuk: Salin connection string Neon ke .env sebagai DATABASE_URL=postgresql://..., lalu jalankan 'npm run db:migrate'.");
    process.exit(1);
  }

  if (!status.connected) {
    console.error("[GAGAL TERHUBUNG]", status.error || "Tidak dapat menghubungi database Neon.");
    process.exit(1);
  }

  console.log("[OK] Koneksi ke Neon PostgreSQL berhasil.");
  console.log("Tabel tersedia:", status.tablesPresent.length ? status.tablesPresent.join(", ") : "(belum ada)");

  if (status.missingTables.length) {
    console.error("[PERINGATAN] Tabel belum lengkap:", status.missingTables.join(", "));
    console.error("Jalankan 'npm run db:migrate' untuk membuat seluruh tabel.");
    process.exit(1);
  }

  console.log("[OK] Seluruh 8 tabel Neon terverifikasi.");
}

main().catch((err) => {
  console.error("[ERROR]", err?.message || "Gagal memeriksa database.");
  process.exit(1);
});
