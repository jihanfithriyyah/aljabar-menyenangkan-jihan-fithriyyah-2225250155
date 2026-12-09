/* =========================================================
   VERCEL SERVERLESS FUNCTION — POST /api/chat
   Routes chat and quiz requests into api/_lib/chat-core.
   ========================================================= */

"use strict";

const { tanyaKakJihan, redactSecrets } = require("./_lib/chat-core");
const { isOriginAllowed, buildApiHeaders } = require("./_lib/cors");

const MAX_BODY_BYTES = 65536;

function setHeaders(res, headers) {
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined) res.setHeader(k, v);
  }
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === "string") {
        if (Buffer.byteLength(req.body, "utf8") > MAX_BODY_BYTES) {
          const e = new Error("Payload too large");
          e.statusCode = 413;
          return reject(e);
        }
        return resolve(req.body);
      }
      if (typeof req.body === "object") {
        const serialized = JSON.stringify(req.body);
        if (Buffer.byteLength(serialized, "utf8") > MAX_BODY_BYTES) {
          const e = new Error("Payload too large");
          e.statusCode = 413;
          return reject(e);
        }
        return resolve(serialized);
      }
    }

    const chunks = [];
    let totalBytes = 0;
    req.on("data", (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        const e = new Error("Payload too large");
        e.statusCode = 413;
        req.destroy();
        reject(e);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

module.exports = async function handler(req, res) {
  const headersObj = req.headers || {};
  const origin = headersObj.origin || headersObj.Origin || "";
  const host = headersObj.host || headersObj.Host || "";
  const respHeaders = buildApiHeaders(origin, host);
  setHeaders(res, respHeaders);

  if (origin && !isOriginAllowed(origin, host)) {
    res.statusCode = 403;
    res.end(JSON.stringify({ error: "Origin tidak diizinkan." }));
    return;
  }

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end("");
    return;
  }

  if (req.method !== "POST") {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: "Gunakan metode POST." }));
    return;
  }

  let rawBody = "";
  try {
    rawBody = await readRawBody(req);
  } catch (err) {
    res.statusCode = err?.statusCode === 413 ? 413 : 400;
    res.end(JSON.stringify({
      error: err?.statusCode === 413
        ? "Ukuran permintaan terlalu besar."
        : "Gagal membaca badan permintaan."
    }));
    return;
  }

  let parsedBody;
  try {
    parsedBody = JSON.parse(rawBody || "{}");
  } catch (_) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: "Format JSON permintaan tidak valid." }));
    return;
  }

  const forwarded = headersObj["x-vercel-forwarded-for"] || headersObj["x-forwarded-for"] || "";
  const clientIp = String(forwarded).split(",")[0].trim() || req.socket?.remoteAddress || "vercel-client";

  try {
    const result = await tanyaKakJihan(parsedBody, { clientIp });
    if (result.headers) setHeaders(res, result.headers);
    res.statusCode = result.status;
    res.end(JSON.stringify(result.data));
  } catch (err) {
    console.error("Vercel /api/chat error:", redactSecrets(err?.message || String(err)));
    res.statusCode = 500;
    res.end(JSON.stringify({ error: "Terjadi kesalahan di server." }));
  }
};

module.exports.config = {
  maxDuration: 25
};
