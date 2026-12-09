/* =========================================================
   PRODUCTION BUILD & SECURITY VERIFICATION SCRIPT
   Memverifikasi struktur Vercel + Neon, sintaks seluruh JS,
   aset statis, bebas eval/Function, dan bebas secret/kunci
   kuis di frontend.
   ========================================================= */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const IS_VERCEL_BUILD = process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV);

const BASE_REQUIRED_FILES = [
  "index.html",
  "kenalan.html",
  "metode.html",
  "contoh.html",
  "kuis.html",
  "literasi.html",
  "css/style.css",
  "js/script.js",
  "js/chatbot.js",
  "manifest.json",
  "service-worker.js",
  "vercel.json",
  ".vercelignore",
  "api/chat.js",
  "api/_lib/env-loader.js",
  "api/_lib/db.js",
  "api/_lib/ai-provider.js",
  "api/_lib/rate-limiter.js",
  "api/_lib/conversation-store.js",
  "api/_lib/chat-core.js",
  "api/_lib/prompt-rmt.js",
  "api/_lib/intent-router.js",
  "api/_lib/context-manager.js",
  "api/_lib/math-engine.js",
  "api/_lib/quiz-security.js",
  "api/_lib/cors.js",
  "database/migrations/001_initial_schema.sql",
  "database/README.md",
  "scripts/db-migrate.js",
  "scripts/db-check.js",
  "scripts/vercel-build.js"
];

const REQUIRED_FILES = IS_VERCEL_BUILD
  ? BASE_REQUIRED_FILES
  : [...BASE_REQUIRED_FILES, "server.js"];

const BASE_JS_FILES = [
  "service-worker.js",
  "api/chat.js",
  "api/_lib/env-loader.js",
  "api/_lib/db.js",
  "api/_lib/ai-provider.js",
  "api/_lib/rate-limiter.js",
  "api/_lib/conversation-store.js",
  "api/_lib/chat-core.js",
  "api/_lib/prompt-rmt.js",
  "api/_lib/intent-router.js",
  "api/_lib/context-manager.js",
  "api/_lib/math-engine.js",
  "api/_lib/quiz-security.js",
  "api/_lib/cors.js",
  "js/script.js",
  "js/chatbot.js",
  "scripts/db-migrate.js",
  "scripts/db-check.js",
  "scripts/vercel-build.js",
  "scripts/build-check.js"
];

const JS_FILES = IS_VERCEL_BUILD
  ? BASE_JS_FILES
  : ["server.js", ...BASE_JS_FILES];

const FRONTEND_FILES = [
  "index.html",
  "kenalan.html",
  "metode.html",
  "contoh.html",
  "kuis.html",
  "literasi.html",
  "js/script.js",
  "js/chatbot.js"
];

const FORBIDDEN_QUIZ_STRINGS = [
  "Paket B lebih murah, karena A − B",
  "Rani salah, karena 3x dan 2y bukan suku sejenis",
  "Uang Sinta tidak cukup, ia masih kurang Rp6.000",
  "Budi lupa bahwa tanda minus di depan 2 ikut dikalikan"
];

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
}

let failed = false;

console.log("=== Production Build & Security Check (Vercel + Neon) ===");

// 1. Check required files exist
for (const rel of REQUIRED_FILES) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) {
    console.error(`[FAIL] File hilang: ${rel}`);
    failed = true;
  }
}

// 2. Ensure /api contains ONLY chat.js and _lib/ (no stray public serverless functions)
const apiEntries = fs.readdirSync(path.join(ROOT, "api"));
const publicApiJs = apiEntries.filter((e) => e.endsWith(".js"));
if (publicApiJs.length !== 1 || publicApiJs[0] !== "chat.js") {
  console.error(`[FAIL] Struktur /api tidak bersih; ditemukan file fungsi publik: ${publicApiJs.join(", ")}`);
  failed = true;
}

// 3. Syntax check all JS files via `node --check`
for (const rel of JS_FILES) {
  const full = path.join(ROOT, rel);
  try {
    execFileSync(process.execPath, ["--check", full], { stdio: "pipe" });
  } catch (err) {
    console.error(`[FAIL] Syntax error pada ${rel}:`, err.stderr?.toString() || err.message);
    failed = true;
  }
}

// 4. Check no eval() or Function() in executable JS code
const EVAL_CHECK_FILES = JS_FILES.filter((f) => f !== "scripts/build-check.js");
for (const rel of EVAL_CHECK_FILES) {
  const code = stripComments(fs.readFileSync(path.join(ROOT, rel), "utf8"));
  if (/\beval\s*\(/.test(code) || /\bFunction\s*\(/.test(code)) {
    console.error(`[FAIL] Terdeteksi eval() atau Function() pada ${rel}`);
    failed = true;
  }
}

// 5. Check no API keys, DB URLs, or quiz answer keys leaked into frontend files
for (const rel of FRONTEND_FILES) {
  const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
  if (
    /\bsk-[A-Za-z0-9_-]{16,}\b/.test(content) ||
    /\bAIza[0-9A-Za-z_-]{20,}\b/.test(content) ||
    /postgres(?:ql)?:\/\//i.test(content)
  ) {
    console.error(`[FAIL] Terindikasi secret/API key/DB URL di file frontend ${rel}`);
    failed = true;
  }
  for (const leak of FORBIDDEN_QUIZ_STRINGS) {
    if (content.includes(leak)) {
      console.error(`[FAIL] Terindikasi kunci jawaban/pembahasan kuis di file frontend ${rel}`);
      failed = true;
    }
  }
}

// 6. Verify .gitignore ignores .env and .vercelignore excludes local-only /server.js
const gitignore = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8");
if (!/^\s*\.env\s*$/m.test(gitignore)) {
  console.error("[FAIL] .gitignore tidak mengabaikan .env");
  failed = true;
}
const vercelignore = fs.readFileSync(path.join(ROOT, ".vercelignore"), "utf8");
if (!/^\s*\/?server\.js\s*$/m.test(vercelignore)) {
  console.error("[FAIL] .vercelignore harus mengecualikan /server.js agar Vercel tidak menjadikannya entrypoint production");
  failed = true;
}

// 7. Verify vercel.json explicit builds + routes (static dist + api/chat.js)
try {
  const vj = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  if (!Array.isArray(vj.builds) || vj.functions) {
    console.error("[FAIL] vercel.json harus memakai explicit 'builds' tanpa 'functions' yang saling bertentangan.");
    failed = true;
  } else {
    const hasStaticBuild = vj.builds.some(
      (b) => b.src === "package.json" && b.use === "@vercel/static-build" && b.config?.distDir === "dist"
    );
    const hasApiChat = vj.builds.some(
      (b) => b.src === "api/chat.js" && b.use === "@vercel/node"
    );
    if (!hasStaticBuild || !hasApiChat) {
      console.error("[FAIL] vercel.json builds harus mendefinisikan @vercel/static-build (distDir: dist) dan api/chat.js (@vercel/node).");
      failed = true;
    }
  }
} catch (err) {
  console.error("[FAIL] vercel.json tidak valid:", err.message);
  failed = true;
}

if (failed) {
  console.error("Production build check GAGAL.");
  process.exit(1);
}

console.log(`[OK] ${REQUIRED_FILES.length} file inti Vercel + Neon terverifikasi.`);
console.log(`[OK] Struktur /api bersih (hanya api/chat.js yang terekspos sebagai endpoint).`);
console.log(`[OK] ${JS_FILES.length} file JavaScript lolos syntax check & bebas eval/Function.`);
console.log(`[OK] ${FRONTEND_FILES.length} file frontend bebas secret & kunci kuis.`);
console.log("Production build check LULUS.");
