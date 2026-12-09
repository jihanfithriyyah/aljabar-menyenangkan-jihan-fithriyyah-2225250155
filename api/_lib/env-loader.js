/* =========================================================
   SAFE ENVIRONMENT LOADER & DIAGNOSTICS — ALJABAR MENYENANGKAN
   Loads .env locally (BOM-safe) without ever logging or
   exposing secret values.
   ========================================================= */

"use strict";

const fs = require("fs");
const path = require("path");

function loadLocalEnv(rootDir = path.resolve(__dirname, "..", ".."), { override = false } = {}) {
  const envPath = path.join(rootDir, ".env");
  if (!fs.existsSync(envPath)) return { loaded: false, path: envPath };

  const raw = fs.readFileSync(envPath, "utf8").replace(/^\uFEFF/, "");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const m = trimmed.match(/^(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else {
      val = val.replace(/\s+#.*$/, "").trim();
    }
    if (override || !process.env[key]) {
      process.env[key] = val;
    }
  }
  return { loaded: true, path: envPath };
}

function isPlaceholderValue(val) {
  const s = String(val || "").trim();
  if (!s) return true;
  if (/TEMPEL_|GANTI_DENGAN|USER:PASSWORD@HOST/i.test(s)) return true;
  if (/xxxx$/i.test(s) && s.length < 30) return true;
  return false;
}

function inspectEnvConfig() {
  const gemKey = String(process.env.GEMINI_API_KEY || "").trim();
  const gemModel = String(process.env.GEMINI_MODEL || "").trim();
  const dbUrl = String(process.env.DATABASE_URL || "").trim();
  const quizSecret = String(process.env.QUIZ_SECRET || "").trim();

  const geminiKeyValidFormat = Boolean(gemKey) && !isPlaceholderValue(gemKey);

  return {
    geminiApiKey: !gemKey ? "missing" : (isPlaceholderValue(gemKey) ? "placeholder_or_invalid" : "configured"),
    geminiModel: gemModel || "(default: gemini-3.5-flash-lite)",
    databaseUrl: !dbUrl ? "missing" : (isPlaceholderValue(dbUrl) || !/^postgres(?:ql)?:\/\//i.test(dbUrl) ? "invalid_format" : "configured"),
    quizSecret: !quizSecret ? "missing" : (isPlaceholderValue(quizSecret) || quizSecret.length < 16 ? "weak_or_placeholder" : "configured"),
    geminiKeyValidFormat
  };
}

module.exports = {
  loadLocalEnv,
  isPlaceholderValue,
  inspectEnvConfig
};
