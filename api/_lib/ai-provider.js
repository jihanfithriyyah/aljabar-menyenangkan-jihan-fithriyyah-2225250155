/* =========================================================
   GOOGLE GEMINI AI PROVIDER ADAPTER — KAK JIHAN AI 3.0
   Official Google Gemini REST API (generateContent).
   API Key only used on backend via x-goog-api-key header.
   ========================================================= */

"use strict";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_TIMEOUT_MS = 18000;
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

function redactSecrets(text) {
  return String(text || "")
    .replace(/x-goog-api-key\s*[:=]\s*[A-Za-z0-9_-]+/gi, "x-goog-api-key=[REDACTED]")
    .replace(/([?&]key=)[^&\s"']+/gi, "$1[REDACTED]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_GEMINI_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/\bsk-(?:or-v1-)?[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_KEY]")
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[REDACTED_DATABASE_URL]");
}

function safeLogError(label, detail) {
  console.error(label, redactSecrets(detail));
}

function toGeminiPayload(messages, { maxTokens } = {}) {
  const systemParts = [];
  const contents = [];

  for (const msg of Array.isArray(messages) ? messages : []) {
    if (!msg || typeof msg.content !== "string" || !msg.content.trim()) continue;
    if (msg.role === "system") {
      systemParts.push({ text: msg.content });
    } else {
      const role = msg.role === "assistant" ? "model" : "user";
      const prev = contents[contents.length - 1];
      // Merge consecutive same-role turns so Gemini alternating role constraint stays valid
      if (prev && prev.role === role) {
        prev.parts.push({ text: msg.content });
      } else {
        contents.push({ role, parts: [{ text: msg.content }] });
      }
    }
  }

  // Gemini contents must begin with a user turn
  while (contents.length > 0 && contents[0].role !== "user") {
    contents.shift();
  }

  // Omit unsupported custom sampling params (temperature, topK, topP, frequencyPenalty, presencePenalty) for gemini-3.5-flash-lite
  const payload = {
    contents,
    generationConfig: {
      maxOutputTokens: Math.max(256, Number(maxTokens) || 1600)
    }
  };

  if (systemParts.length > 0) {
    payload.systemInstruction = { parts: systemParts };
  }

  return payload;
}

function extractGeminiText(parsed) {
  if (!parsed || typeof parsed !== "object") return { text: "", blocked: false };

  if (parsed.promptFeedback && parsed.promptFeedback.blockReason) {
    return { text: "", blocked: true, reason: parsed.promptFeedback.blockReason };
  }

  const candidate = Array.isArray(parsed.candidates) ? parsed.candidates[0] : null;
  if (!candidate) return { text: "", blocked: false };

  if (candidate.finishReason === "SAFETY" || candidate.finishReason === "PROHIBITED_CONTENT") {
    return { text: "", blocked: true, reason: candidate.finishReason };
  }

  const parts = candidate?.content?.parts;
  if (!Array.isArray(parts)) return { text: "", blocked: false };

  // Filter out internal reasoning parts (`thought: true`) so only user-facing answer text is returned
  const text = parts
    .filter((p) => p && !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("")
    .trim();

  return { text, blocked: false, finishReason: candidate.finishReason };
}

class GeminiProvider {
  constructor() {
    this.name = "gemini";
  }

  isConfigured() {
    const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
    return Boolean(apiKey && !/TEMPEL_|GANTI_DENGAN/i.test(apiKey));
  }

  async generateCompletion({
    messages,
    maxTokens = 1600,
    timeoutMs,
    fetchImpl = global.fetch
  }) {
    const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey || /TEMPEL_|GANTI_DENGAN/i.test(apiKey)) {
      return {
        ok: false,
        status: 503,
        code: "AI_NOT_CONFIGURED",
        error: "Konfigurasi AI di server belum aktif. Hubungi pengelola website."
      };
    }

    if (typeof fetchImpl !== "function") {
      return { ok: false, status: 500, error: "Lingkungan server tidak mendukung permintaan HTTP." };
    }

    const baseUrl = String(process.env.GEMINI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
    const model = String(process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
    const resolvedTimeout = Math.max(2000, Number(timeoutMs || process.env.GEMINI_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS);
    // Keep total retry wall-clock under Vercel 25s maxDuration & frontend 25s abort limit
    const totalBudgetMs = (timeoutMs || process.env.GEMINI_TIMEOUT_MS)
      ? resolvedTimeout + Math.min(5000, resolvedTimeout)
      : 23000;
    const startedAt = Date.now();
    const minRetryRemainingMs = 1500;
    const endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
    const bodyPayload = toGeminiPayload(messages, { maxTokens });

    const maxAttempts = 2;
    let lastError = null;
    let lastFailure = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const elapsedMs = Date.now() - startedAt;
      const remainingMs = totalBudgetMs - elapsedMs;
      if (attempt > 1 && remainingMs < minRetryRemainingMs) break;

      const attemptTimeoutMs = Math.min(resolvedTimeout, Math.max(1000, remainingMs));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);

      try {
        const response = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey
          },
          body: JSON.stringify(bodyPayload),
          signal: controller.signal
        });
        clearTimeout(timer);

        if (!response.ok) {
          const errBody = await response.text().catch(() => "");
          safeLogError(`Gemini HTTP ${response.status} (attempt ${attempt}):`, errBody.slice(0, 300));

          const remainingAfter = totalBudgetMs - (Date.now() - startedAt);
          if (RETRYABLE_STATUSES.has(response.status) && attempt < maxAttempts && remainingAfter >= minRetryRemainingMs + 350) {
            lastFailure = {
              ok: false,
              status: response.status === 429 ? 429 : 502,
              code: response.status === 429 ? "AI_RATE_LIMIT" : "AI_UPSTREAM_ERROR",
              error: response.status === 429
                ? "Batas permintaan Google Gemini sedang tercapai (HTTP 429). Tunggu beberapa detik lalu coba lagi, ya."
                : "Layanan Google Gemini sedang mengalami gangguan sementara. Coba beberapa saat lagi, ya."
            };
            await new Promise((r) => setTimeout(r, 350));
            continue;
          }

          const isKeyError = response.status === 401 ||
            (response.status === 400 && /API_KEY_INVALID|API key not valid/i.test(errBody));
          const isQuotaError = response.status === 402 ||
            ((response.status === 403 || response.status === 429) && /BILLING_DISABLED|QUOTA_EXCEEDED|billing/i.test(errBody));

          if (isKeyError) {
            return {
              ok: false,
              status: 502,
              code: "AI_AUTH_ERROR",
              error: "Autentikasi ke Google Gemini gagal. Periksa kevalidan API key di konfigurasi server."
            };
          }
          if (isQuotaError) {
            return {
              ok: false,
              status: 502,
              code: "AI_QUOTA_ERROR",
              error: "Kuota atau billing Google Gemini API habis/tidak aktif. Periksa kuota akun Google AI Studio / Cloud."
            };
          }
          if (response.status === 403) {
            return {
              ok: false,
              status: 502,
              code: "AI_FORBIDDEN",
              error: "Akses ke Google Gemini API ditolak (HTTP 403). Periksa izin dan kuota API key."
            };
          }
          if (response.status === 404) {
            return {
              ok: false,
              status: 502,
              code: "AI_NOT_FOUND",
              error: "Model atau endpoint Google Gemini tidak ditemukan (HTTP 404). Periksa konfigurasi model di server."
            };
          }
          if (response.status === 400) {
            return {
              ok: false,
              status: 502,
              code: "AI_BAD_REQUEST",
              error: "Permintaan ke layanan Google Gemini tidak dapat diproses (HTTP 400)."
            };
          }
          if (response.status === 429) {
            return {
              ok: false,
              status: 429,
              code: "AI_RATE_LIMIT",
              error: "Batas permintaan Google Gemini sedang tercapai (HTTP 429). Tunggu beberapa detik lalu coba lagi, ya."
            };
          }
          return {
            ok: false,
            status: 502,
            code: "AI_UPSTREAM_ERROR",
            error: "Layanan Google Gemini sedang mengalami gangguan sementara. Coba beberapa saat lagi, ya."
          };
        }

        const rawText = await response.text();
        let parsed;
        try {
          parsed = JSON.parse(rawText);
        } catch (_) {
          safeLogError("Gemini malformed JSON:", rawText.slice(0, 200));
          return {
            ok: false,
            status: 502,
            code: "AI_INVALID_JSON",
            error: "Respons dari layanan Google Gemini tidak valid. Silakan coba kirim ulang pertanyaanmu."
          };
        }

        const extracted = extractGeminiText(parsed);
        if (extracted.blocked) {
          return {
            ok: false,
            status: 502,
            code: "AI_SAFETY_BLOCKED",
            error: "Permintaan ini tidak dapat dijawab oleh sistem keamanan konten AI. Coba ubah kalimat pertanyaanmu, ya."
          };
        }
        if (!extracted.text) {
          safeLogError("Gemini empty content:", JSON.stringify(parsed).slice(0, 200));
          return {
            ok: false,
            status: 502,
            code: "AI_EMPTY_RESPONSE",
            error: "Layanan Google Gemini mengembalikan respons kosong. Coba ulangi pertanyaanmu, ya."
          };
        }

        return { ok: true, content: extracted.text, provider: this.name, model };
      } catch (err) {
        clearTimeout(timer);
        lastError = err;
        const isAbort = err && (err.name === "AbortError" || /abort|timeout/i.test(err.message || ""));
        safeLogError(`Gemini request failed (attempt ${attempt}):`, err?.message || String(err));
        const timeoutOrNetFailure = {
          ok: false,
          status: isAbort ? 504 : 502,
          code: isAbort ? "AI_TIMEOUT" : "AI_NETWORK_ERROR",
          error: isAbort
            ? "Waktu tunggu layanan Google Gemini habis (timeout). Coba lagi sebentar, ya."
            : "Tidak dapat terhubung ke layanan Google Gemini saat ini. Periksa koneksi atau coba lagi nanti."
        };
        const remainingAfter = totalBudgetMs - (Date.now() - startedAt);
        if (attempt < maxAttempts && remainingAfter >= minRetryRemainingMs + 300) {
          lastFailure = timeoutOrNetFailure;
          await new Promise((r) => setTimeout(r, 300));
          continue;
        }
        return timeoutOrNetFailure;
      }
    }

    safeLogError("Gemini exhausted retries:", lastError?.message || "unknown");
    return lastFailure || {
      ok: false,
      status: 502,
      code: "AI_UPSTREAM_ERROR",
      error: "Layanan Google Gemini sedang bermasalah. Silakan coba lagi nanti."
    };
  }
}

const PROVIDERS = {
  gemini: new GeminiProvider()
};

function getAIProvider() {
  return PROVIDERS.gemini;
}

module.exports = {
  DEFAULT_MODEL,
  DEFAULT_BASE_URL,
  DEFAULT_TIMEOUT_MS,
  GeminiProvider,
  getAIProvider,
  toGeminiPayload,
  extractGeminiText,
  redactSecrets,
  safeLogError
};
