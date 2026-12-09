/* =========================================================
   INTI CHATBOT — KAK JIHAN AI 3.0 (VERCEL + NEON + GEMINI)
   Orchestrates request validation, distributed rate limiting,
   Google Gemini adapter, conversation persistence, intent
   routing, context summarization, quiz security, and math
   verification.
   ========================================================= */

"use strict";

const { buatPromptSistem } = require("./prompt-rmt");
const { classifyIntent, INTENTS } = require("./intent-router");
const {
  MAX_MESSAGE_CHARS,
  buildConversationContext,
  buildLearningProfile
} = require("./context-manager");
const { analyzeMathProblem, verifyAIResponseMath } = require("./math-engine");
const { DatabaseConfigError } = require("./db");
const { getAIProvider, redactSecrets, safeLogError } = require("./ai-provider");
const { checkRateLimit, resetRateLimiter } = require("./rate-limiter");
const {
  loadOrCreateConversation,
  saveConversationTurn,
  getConversationHistory
} = require("./conversation-store");
const {
  QuizConfigError,
  createQuizSession,
  recordQuizAnswer,
  finishQuizSession,
  resolveQuizSecurityState,
  checkQuizAnswerLeak
} = require("./quiz-security");

function inferTahap(intentResult, rawReply) {
  if (!intentResult || intentResult.domain !== "math") return null;
  const m = String(rawReply || "").match(/\[TAHAP\s*:\s*([123])\]/i);
  if (m) return Number(m[1]);
  if (intentResult.intent === INTENTS.MATH_PROBLEM_SOLVING && intentResult.style?.wantsVerification) return 3;
  if (intentResult.intent === INTENTS.MATH_PROBLEM_SOLVING) return 2;
  return 1;
}

function cleanReplyText(raw) {
  return String(raw || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^[ \t]*\[TAHAP\s*:\s*\d+\][ \t]*(?:\r?\n)?/gim, "")
    .replace(/[ \t]+\[TAHAP\s*:\s*\d+\][ \t]+/gi, " ")
    .replace(/[ \t]*\[TAHAP\s*:\s*\d+\][ \t]*/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractClientKey(body, options) {
  if (typeof body?.clientKey === "string" && body.clientKey.trim()) {
    return body.clientKey.trim().slice(0, 128);
  }
  return options.clientKey || "anonymous";
}

async function tanyaKakJihan(body, options = {}) {
  // 1. Basic body validation
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { status: 400, data: { error: "Format permintaan tidak valid." } };
  }

  const clientIp = options.clientIp || "anonymous";
  const clientKey = extractClientKey(body, options);

  // 2. Distributed rate limiting (Neon PostgreSQL when configured)
  if (!options.skipRateLimit) {
    const rateKey = clientKey !== "anonymous" ? `ck:${clientKey}` : `ip:${clientIp}`;
    const rate = await checkRateLimit(rateKey);
    if (!rate.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSec) },
        data: { error: "Terlalu banyak permintaan dalam waktu singkat. Tunggu sebentar sebelum mengirim lagi, ya." }
      };
    }
  }

  // 3. Quiz session, answer checking, & final grading (Neon + HMAC-SHA256 authority)
  if (body.action === "quiz_start") {
    try {
      const data = await createQuizSession({ clientKey, displayName: body.namaSiswa });
      return { status: 200, data };
    } catch (err) {
      if (err instanceof QuizConfigError || err instanceof DatabaseConfigError) {
        return { status: 503, data: { error: err.message } };
      }
      throw err;
    }
  }

  if (body.action === "quiz_answer") {
    try {
      const res = await recordQuizAnswer(body.quizToken, body.nomor, body.selectedOption, { clientKey });
      if (!res.ok) return { status: res.status || 400, data: { error: res.error } };
      return { status: 200, data: res };
    } catch (err) {
      if (err instanceof QuizConfigError || err instanceof DatabaseConfigError) {
        return { status: 503, data: { error: err.message } };
      }
      throw err;
    }
  }

  if (body.action === "quiz_finish") {
    try {
      const res = await finishQuizSession(body.quizToken, { clientKey, studentName: body.namaSiswa });
      if (!res.ok) return { status: res.status || 400, data: { error: res.error } };
      return { status: 200, data: res };
    } catch (err) {
      if (err instanceof QuizConfigError || err instanceof DatabaseConfigError) {
        return { status: 503, data: { error: err.message } };
      }
      throw err;
    }
  }

  if (body.action === "chat_history") {
    const hist = await getConversationHistory({ conversationId: body.conversationId, clientKey });
    if (!hist.ok) return { status: hist.status || 400, data: { error: hist.error } };
    return { status: 200, data: hist };
  }

  // 4. Validate Google Gemini AI Provider configuration
  const provider = options.aiProvider || getAIProvider();
  if (!provider.isConfigured()) {
    return {
      status: 503,
      data: { error: "Konfigurasi AI di server belum aktif. Hubungi pengelola website." }
    };
  }

  // 5. Validate messages & input lengths
  if (!Array.isArray(body.pesan) || body.pesan.length === 0) {
    return { status: 400, data: { error: "Pesan tidak boleh kosong." } };
  }

  const lastRaw = body.pesan[body.pesan.length - 1];
  if (!lastRaw || lastRaw.role !== "user" || typeof lastRaw.content !== "string" || !lastRaw.content.trim()) {
    return { status: 400, data: { error: "Pesan pengguna kosong atau tidak valid." } };
  }
  if (lastRaw.content.trim().length > MAX_MESSAGE_CHARS) {
    return {
      status: 400,
      data: { error: `Pesan terlalu panjang (maksimal ${MAX_MESSAGE_CHARS} karakter). Coba ringkas sedikit, ya.` }
    };
  }

  // 6. Load or create persisted conversation in Neon (with strict owner isolation)
  const profile = buildLearningProfile(body, {});
  let persistedConv = { persisted: false, conversationId: null, summary: "", storedMessages: [] };
  try {
    const loaded = await loadOrCreateConversation({
      conversationId: body.conversationId,
      clientKey,
      displayName: profile.namaSiswa,
      halaman: profile.halaman
    });
    if (loaded && loaded.ok === false) {
      return { status: loaded.status || 403, data: { error: loaded.error } };
    }
    if (loaded) persistedConv = loaded;
  } catch (err) {
    safeLogError("Conversation load failed (continuing stateless):", err?.message || String(err));
  }

  const incomingMessages = body.pesan;
  const effectiveHistory = persistedConv.persisted &&
    persistedConv.storedMessages.length > 0 &&
    incomingMessages.length === 1
    ? [...persistedConv.storedMessages, incomingMessages[0]]
    : incomingMessages;

  const convCtx = buildConversationContext(effectiveHistory, persistedConv.summary || body.ringkasan);
  if (!convCtx.recentMessages.length || convCtx.recentMessages[convCtx.recentMessages.length - 1].role !== "user") {
    return { status: 400, data: { error: "Pesan pengguna kosong." } };
  }

  const latestUserText = convCtx.recentMessages[convCtx.recentMessages.length - 1].content;

  // 7. Quiz security resolution (never trust client sudahDijawab boolean!)
  let quizState;
  try {
    quizState = await resolveQuizSecurityState(body, latestUserText, clientKey);
  } catch (err) {
    if (err instanceof QuizConfigError || err instanceof DatabaseConfigError) {
      return { status: 503, data: { error: err.message } };
    }
    throw err;
  }

  // 8. Intent classification & routing
  const intentResult = classifyIntent({
    text: latestUserText,
    history: convCtx.recentMessages.slice(0, -1),
    levelBantuan: profile.levelBantuan,
    quizContext: quizState
  });
  profile.preferredStyle = intentResult.style;

  // 9. Deterministic mathematical analysis (ONLY for math domain)
  const mathAnalysis = intentResult.domain === "math"
    ? analyzeMathProblem(latestUserText)
    : null;

  // 10. Build adaptive system prompt
  const promptSistem = buatPromptSistem({
    intentResult,
    learningProfile: profile,
    quizState,
    mathAnalysis,
    contextSummary: convCtx.summary,
    latestUserText
  });

  const fetchImpl = options.fetchImpl || global.fetch;
  const apiMessages = [{ role: "system", content: promptSistem }, ...convCtx.recentMessages];

  const firstCall = await provider.generateCompletion({
    messages: apiMessages,
    maxTokens: 1600,
    fetchImpl
  });

  if (!firstCall.ok) {
    return {
      status: firstCall.status,
      data: firstCall.code
        ? { error: firstCall.error, code: firstCall.code }
        : { error: firstCall.error }
    };
  }

  let rawContent = firstCall.content;
  let mathVerified = null;

  // 11. Post-generation quiz leak guard
  const leakCheck = checkQuizAnswerLeak(quizState, rawContent);
  if (leakCheck.leaked) {
    const guardMessages = [
      ...apiMessages,
      { role: "assistant", content: rawContent },
      {
        role: "user",
        content: "[INSTRUKSI SISTEM]: Balasanmu sebelumnya membocorkan jawaban soal kuis yang belum dijawab. Tulis ulang dengan HANYA memberi petunjuk konsep/strategi awal tanpa menyebut jawaban akhir atau pilihan yang benar."
      }
    ];
    const regen = await provider.generateCompletion({
      messages: guardMessages,
      maxTokens: 1000,
      fetchImpl
    });
    if (regen.ok && !checkQuizAnswerLeak(quizState, regen.content).leaked) {
      rawContent = regen.content;
    } else {
      rawContent = "[TAHAP:1]\nUntuk soal kuis ini, Kak Jihan belum bisa memberikan jawaban akhirnya karena kamu belum menjawabnya. Coba identifikasi dulu informasi yang diketahui dan ubah ke bentuk aljabar langkah demi langkah, lalu pilih jawabanmu di halaman kuis!";
    }
  }

  // 12. Post-generation deterministic math consistency guard
  if (
    intentResult.domain === "math" &&
    mathAnalysis &&
    (!quizState.active || quizState.verifiedAnswered)
  ) {
    const check = verifyAIResponseMath(mathAnalysis, rawContent);
    mathVerified = check.passed;
    if (!check.passed) {
      safeLogError("Math contradiction detected in AI response:", JSON.stringify(check.contradictions));
      const fixMessages = [
        ...apiMessages,
        { role: "assistant", content: rawContent },
        {
          role: "user",
          content: `[KOREKSI VALIDATOR MATEMATIKA]: Ada ketidaksesuaian perhitungan pada respons sebelumnya (${check.contradictions[0].claimed}). Fakta terverifikasi: ${mathAnalysis.summaryForPrompt}. Tulis ulang penjelasan dengan langkah dan hasil akhir yang benar sesuai fakta terverifikasi tersebut.`
        }
      ];
      const regenMath = await provider.generateCompletion({
        messages: fixMessages,
        maxTokens: 1600,
        fetchImpl
      });
      if (regenMath.ok) {
        const recheck = verifyAIResponseMath(mathAnalysis, regenMath.content);
        if (recheck.passed) {
          rawContent = regenMath.content;
          mathVerified = true;
        } else {
          mathVerified = false;
          rawContent = `[TAHAP:2]\nBerdasarkan pemeriksaan validator matematika:\n${mathAnalysis.summaryForPrompt}\nJika kamu ingin penjelasan tiap langkahnya, beri tahu bagian mana yang ingin dibahas lebih lanjut!`;
        }
      } else {
        mathVerified = false;
        rawContent = `[TAHAP:2]\nBerdasarkan pemeriksaan validator matematika:\n${mathAnalysis.summaryForPrompt}`;
      }
    }
  }

  const tahap = inferTahap(intentResult, rawContent);
  const balasan = cleanReplyText(rawContent);

  if (!balasan) {
    return {
      status: 502,
      data: { error: "Layanan AI menghasilkan respons kosong. Silakan ulangi pertanyaanmu." }
    };
  }

  // 13. Persist turn in Neon PostgreSQL if configured
  let persisted = false;
  if (persistedConv.persisted && persistedConv.conversationId) {
    try {
      const saved = await saveConversationTurn({
        conversationId: persistedConv.conversationId,
        clientKey,
        userContent: latestUserText,
        assistantContent: balasan,
        summary: convCtx.summary,
        intent: intentResult.intent,
        domain: intentResult.domain,
        tahap
      });
      persisted = saved.saved;
    } catch (err) {
      safeLogError("Conversation save failed:", err?.message || String(err));
    }
  }

  return {
    status: 200,
    data: {
      balasan,
      tahap,
      conversationId: persistedConv.conversationId || null,
      meta: {
        intent: intentResult.intent,
        domain: intentResult.domain,
        strategy: intentResult.strategy,
        summary: convCtx.summary,
        persisted,
        provider: provider.name,
        model: firstCall.model || undefined,
        mathVerified,
        quizActive: quizState.active,
        quizVerifiedAnswered: quizState.verifiedAnswered
      }
    }
  };
}

module.exports = {
  tanyaKakJihan,
  checkRateLimit,
  resetRateLimiter,
  redactSecrets
};
