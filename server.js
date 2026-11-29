/* =========================================================
   SERVER LOKAL untuk mencoba chatbot di laptop (VS Code).
   Jalankan di Terminal:  node server.js
   lalu buka http://localhost:3000
   (Live Server TIDAK bisa menjalankan chatbot, pakai server ini.)
   ========================================================= */
const http = require("http");
const fs = require("fs");
const path = require("path");

// Baca file .env (berisi DEEPSEEK_API_KEY) tanpa perlu install apa pun
const fileEnv = path.join(__dirname, ".env");
if (fs.existsSync(fileEnv)) {
  for (const baris of fs.readFileSync(fileEnv, "utf8").split(/\r?\n/)) {
    const m = baris.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const { tanyaDeepSeek } = require("./api/chat-core");
const PORT = process.env.PORT || 3000;
const JENIS = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };
const DILARANG = [".env", "server.js", "api", "netlify", "package.json", ".git"];

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === "/api/chat" && req.method === "POST") {
    let isi = "";
    req.on("data", (c) => { isi += c; if (isi.length > 20000) req.destroy(); });
    req.on("end", async () => {
      try {
        const { status, data } = await tanyaDeepSeek(JSON.parse(isi || "{}"));
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      } catch (e) {
        console.error(e);
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Terjadi kesalahan di server." }));
      }
    });
    return;
  }

  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html";
  if (DILARANG.some((d) => rel === d || rel.startsWith(d + "/"))) { res.writeHead(403); return res.end("Dilarang"); }
  const file = path.join(__dirname, rel);
  if (!file.startsWith(__dirname)) { res.writeHead(403); return res.end("Dilarang"); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Halaman tidak ditemukan"); }
    res.writeHead(200, { "Content-Type": JENIS[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
}).listen(PORT, () => {
  console.log(`Website + chatbot berjalan di http://localhost:${PORT}`);
  if (!process.env.DEEPSEEK_API_KEY) console.log("PERINGATAN: DEEPSEEK_API_KEY belum diisi di file .env");
});
