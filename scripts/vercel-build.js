/* =========================================================
   VERCEL STATIC BUILD SCRIPT — npm run vercel-build
   1. Menjalankan scripts/build-check.js (validasi & keamanan).
   2. Menyiapkan folder dist/ berisi HANYA aset frontend statis
      untuk disajikan melalui Vercel CDN.
   ========================================================= */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT, "dist");

const STATIC_FILES = [
  "index.html",
  "kenalan.html",
  "metode.html",
  "contoh.html",
  "kuis.html",
  "literasi.html",
  "manifest.json",
  "service-worker.js"
];

const STATIC_DIRS = ["css", "js", "icons"];

function copyDirRecursive(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) {
    throw new Error(`Direktori aset statis tidak ditemukan: ${srcDir}`);
  }
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function buildVercelStaticDist({ runCheck = true } = {}) {
  if (runCheck) {
    execFileSync(process.execPath, [path.join(ROOT, "scripts", "build-check.js")], {
      stdio: "inherit",
      env: process.env
    });
  }

  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  for (const rel of STATIC_FILES) {
    const src = path.join(ROOT, rel);
    if (!fs.existsSync(src)) {
      throw new Error(`Aset statis wajib hilang: ${rel}`);
    }
    fs.copyFileSync(src, path.join(DIST_DIR, rel));
  }

  for (const dir of STATIC_DIRS) {
    copyDirRecursive(path.join(ROOT, dir), path.join(DIST_DIR, dir));
  }

  console.log(`[OK] Folder static output dist/ siap untuk Vercel CDN.`);
  return DIST_DIR;
}

if (require.main === module) {
  buildVercelStaticDist();
}

module.exports = { buildVercelStaticDist, STATIC_FILES, STATIC_DIRS };
