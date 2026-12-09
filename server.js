/* =========================================================
   SERVER LOKAL untuk menjalankan website, kuis Neon, dan
   chatbot Kak Jihan AI 3.0 di laptop.
   Jalankan di Terminal:  npm run dev   (atau npm start)
   lalu buka http://localhost:3000
   ========================================================= */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

const { loadLocalEnv, inspectEnvConfig } = require("./api/_lib/env-loader");
loadLocalEnv(__dirname);

const { tanyaKakJihan, redactSecrets } = require("./api/_lib/chat-core");
const { isOriginAllowed, buildApiHeaders } = require("./api/_lib/cors");
const { isDatabaseConfigured } = require("./api/_lib/db");

const PORT = process.env.PORT || 3000;
const MAX_BODY_BYTES = 65536;
const JENIS = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};
const DILARANG_PREFIX = new Set([
  ".env", "server.js", "api", "database", "netlify", "package.json", "package-lock.json",
  ".git", ".gitignore", "tests", "scripts", "node_modules", "readme.md", "vercel.json"
]);

function isForbiddenPath(relPath) {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const segments = normalized.split("/").filter(Boolean);
  if (!segments.length) return false;
  for (const seg of segments) {
    const low = seg.toLowerCase();
    if (low.startsWith(".")) return true;
    if (DILARANG_PREFIX.has(low)) return true;
  }
  return false;
}

function createAppServer() {
  return http.createServer(async (req, res) => {
    const host = req.headers.host || `localhost:${PORT}`;
    const url = new URL(req.url, `http://${host}`);

    if (url.pathname === "/api/chat") {
      const origin = req.headers.origin || "";
      const apiHeaders = buildApiHeaders(origin, host);

      if (origin && !isOriginAllowed(origin, host)) {
        res.writeHead(403, apiHeaders);
        res.end(JSON.stringify({ error: "Origin tidak diizinkan." }));
        return;
      }

      if (req.method === "OPTIONS") {
        res.writeHead(204, apiHeaders);
        res.end();
        return;
      }

      if (req.method !== "POST") {
        res.writeHead(405, apiHeaders);
        res.end(JSON.stringify({ error: "Gunakan metode POST." }));
        return;
      }

      const chunks = [];
      let totalBytes = 0;
      let tooLarge = false;

      req.on("data", (chunk) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_BODY_BYTES) {
          tooLarge = true;
          res.writeHead(413, apiHeaders);
          res.end(JSON.stringify({ error: "Ukuran permintaan terlalu besar." }));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });

      req.on("end", async () => {
        if (tooLarge) return;
        const rawBody = Buffer.concat(chunks).toString("utf8");
        let parsedBody;
        try {
          parsedBody = JSON.parse(rawBody || "{}");
        } catch (_) {
          res.writeHead(400, apiHeaders);
          res.end(JSON.stringify({ error: "Format JSON permintaan tidak valid." }));
          return;
        }

        const clientIp = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "local")
          .split(",")[0].trim();

        try {
          const result = await tanyaKakJihan(parsedBody, { clientIp });
          const finalHeaders = result.headers ? { ...apiHeaders, ...result.headers } : apiHeaders;
          res.writeHead(result.status, finalHeaders);
          res.end(JSON.stringify(result.data));
        } catch (e) {
          console.error("Server /api/chat error:", redactSecrets(e?.message || String(e)));
          res.writeHead(500, apiHeaders);
          res.end(JSON.stringify({ error: "Terjadi kesalahan di server." }));
        }
      });
      return;
    }

    let rel;
    try {
      rel = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html";
    } catch (_) {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Permintaan tidak valid");
      return;
    }

    if (isForbiddenPath(rel)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" });
      res.end("Dilarang");
      return;
    }

    const file = path.resolve(__dirname, rel);
    const relFromRoot = path.relative(__dirname, file);
    if (relFromRoot.startsWith("..") || path.isAbsolute(relFromRoot)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" });
      res.end("Dilarang");
      return;
    }

    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Halaman tidak ditemukan");
        return;
      }
      res.writeHead(200, {
        "Content-Type": JENIS[path.extname(file).toLowerCase()] || "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin"
      });
      res.end(data);
    });
  });
}

if (require.main === module) {
  const server = createAppServer();
  server.listen(PORT, () => {
    const envStatus = inspectEnvConfig();
    console.log(`Website + API lokal berjalan di http://localhost:${PORT}`);
    if (envStatus.geminiApiKey === "missing") {
      console.log("PERINGATAN: GEMINI_API_KEY belum diisi di file .env");
    } else if (envStatus.geminiApiKey === "placeholder_or_invalid") {
      console.log("PERINGATAN: GEMINI_API_KEY di file .env masih terlihat seperti placeholder/tidak valid.");
    }
    if (!isDatabaseConfigured()) {
      console.log("PERINGATAN: DATABASE_URL belum diisi di file .env. Kuis & persistensi Neon belum aktif.");
      console.log("  Petunjuk: isi DATABASE_URL di .env, lalu jalankan 'npm run db:migrate' dan 'npm run db:check'.");
    }
    if (envStatus.quizSecret !== "configured") {
      console.log("PERINGATAN: QUIZ_SECRET belum diisi di file .env (memakai secret sementara untuk dev lokal).");
    }
  });
}

module.exports = { createAppServer, isForbiddenPath };
