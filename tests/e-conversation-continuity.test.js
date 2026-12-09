"use strict";

const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { buildConversationContext, summarizeDroppedTurns } = require("../api/_lib/context-manager");
const { tanyaKakJihan, resetRateLimiter } = require("../api/_lib/chat-core");
const { makeMockFetch } = require("./test-helpers");

describe("E. Conversation Continuity & Frontend Consistency (15 cases)", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "AIzaTestDummyGeminiKey1234567890abcd";
    process.env.QUIZ_SECRET = "test-quiz-secret";
    resetRateLimiter();
  });

  it("CONT-1: preserves multi-turn math context for 'Kenapa hasilnya bisa begitu?'", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "[TAHAP:3]\nKarena 20 dikurangi 5 sama dengan 15, lalu 15 dibagi 3 menghasilkan `x = 5`."
    }));
    const res = await tanyaKakJihan({
      pesan: [
        { role: "user", content: "Selesaikan 3x + 5 = 20" },
        { role: "assistant", content: "Kurangi 5 dari kedua sisi menjadi 3x = 15, sehingga x = 5." },
        { role: "user", content: "Kenapa hasilnya bisa begitu?" }
      ]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.ok(calls[0].body.systemInstruction.parts[0].text.length > 0);
    assert.equal(calls[0].body.contents.length, 3);
    assert.equal(calls[0].body.contents[1].role, "model");
    assert.equal(res.data.meta.domain, "math");
  });

  it("CONT-2: preserves multi-turn general context for 'Kasih contoh lain dari penjelasan tadi.'", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "Contoh lainnya adalah sistem rekomendasi film di platform streaming yang mempelajari tontonanmu."
    }));
    const res = await tanyaKakJihan({
      pesan: [
        { role: "user", content: "Apa perbedaan AI dan machine learning?" },
        { role: "assistant", content: "Machine learning adalah cabang AI yang belajar dari data, misalnya filter spam email." },
        { role: "user", content: "Kasih contoh lain dari penjelasan tadi." }
      ]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.meta.domain, "general");
    assert.match(calls[0].body.systemInstruction.parts[0].text, /contoh lain/i);
  });

  it("CONT-3: handles 'Apakah jawaban saya benar?' referencing previous turn", async () => {
    const { fetchImpl } = makeMockFetch(async () => ({
      content: "[TAHAP:3]\nYa, `5x − 4` sudah benar dan paling sederhana."
    }));
    const res = await tanyaKakJihan({
      pesan: [
        { role: "user", content: "Sederhanakan 3x + 2x - 4" },
        { role: "assistant", content: "Coba kelompokkan suku yang sejenis dulu." },
        { role: "user", content: "Apakah jawaban saya benar? Saya dapat 5x - 4" }
      ]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.meta.domain, "math");
  });

  it("CONT-4: returns rolling summary in meta.summary when history exceeds window", async () => {
    const longPesan = [];
    for (let i = 1; i <= 14; i++) {
      longPesan.push({ role: "user", content: `Pertanyaan umum ke-${i} tentang sejarah dan sains.` });
      longPesan.push({ role: "assistant", content: `Penjelasan ke-${i} yang ringkas dan jelas.` });
    }
    longPesan.push({ role: "user", content: "Kasih contoh lain dari penjelasan tadi." });

    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "Berikut contoh tambahannya sesuai pembahasan sebelumnya."
    }));
    const res = await tanyaKakJihan({ pesan: longPesan }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.ok(res.data.meta.summary.length > 0);
    assert.ok(calls[0].body.contents.length <= 12);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /RINGKASAN KONTEKS PERCAKAPAN SEBELUMNYA/);
  });

  it("CONT-5: merges previous ringkasan with newly dropped messages", () => {
    const s = summarizeDroppedTurns(
      [{ role: "user", content: "Hitung 2(3x + 4)" }, { role: "assistant", content: "Hasilnya 6x + 8." }],
      "Sebelumnya membahas pengertian variabel."
    );
    assert.ok(s.includes("Sebelumnya membahas pengertian variabel"));
    assert.ok(s.includes("2(3x + 4)"));
  });

  it("CONT-6: enforces MAX_TOTAL_HISTORY_CHARS even if fewer than 12 giant messages", () => {
    const giant = "a".repeat(1900);
    const msgs = [];
    for (let i = 0; i < 8; i++) {
      msgs.push({ role: i % 2 === 0 ? "user" : "assistant", content: giant });
    }
    msgs.push({ role: "user", content: "Pertanyaan terakhir" });
    const ctx = buildConversationContext(msgs);
    assert.ok(ctx.recentMessages.length < 9);
    assert.ok(ctx.droppedCount > 0);
  });

  it("CONT-7: separates conversation context from quiz state and learning profile", () => {
    const ctx = buildConversationContext([
      { role: "user", content: "Halo" },
      { role: "assistant", content: "Halo! Ada yang bisa kubantu?" },
      { role: "user", content: "Jelaskan sejarah Indonesia." }
    ]);
    assert.equal(ctx.recentMessages.length, 3);
    assert.equal(ctx.activeMathAnchor, null);
    assert.equal(ctx.hasPriorTurns, true);
  });

  it("CONT-8: does not claim persistent cross-session memory in system prompt", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "Aku hanya mengingat percakapan selama sesi chat ini berlangsung."
    }));
    await tanyaKakJihan({
      pesan: [{ role: "user", content: "Apakah kamu mengingat chatku minggu lalu?" }]
    }, { fetchImpl, skipRateLimit: true });

    const sys = calls[0].body.systemInstruction.parts[0].text;
    assert.match(sys, /bukan memori lintas sesi|tidak dilakukan|memori permanen lintas sesi/i);
  });

  it("CONT-9: frontend js/chatbot.js contains zero eval() or Function() calls", () => {
    const raw = fs.readFileSync(path.join(__dirname, "..", "js", "chatbot.js"), "utf8");
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.ok(!/\beval\s*\(/.test(code));
    assert.ok(!/\bFunction\s*\(/.test(code));
  });

  it("CONT-10: frontend js/chatbot.js supports long messages (maxlength >= 1500) and sends ringkasan", () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "js", "chatbot.js"), "utf8");
    assert.match(src, /maxlength="2000"/);
    assert.match(src, /ringkasan:\s*ringkasanKonteks/);
  });

  it("CONT-11: frontend js/chatbot.js protects against duplicate sends and shows loading state", () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "js", "chatbot.js"), "utf8");
    assert.match(src, /if\s*\(sibuk\)\s*return;/);
    assert.match(src, /tombolKirim\.disabled\s*=\s*true/);
    assert.match(src, /Kak Jihan sedang berpikir/);
  });

  it("CONT-12: frontend js/chatbot.js escapes HTML before markdown/LaTeX formatting (XSS safe)", () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "js", "chatbot.js"), "utf8");
    assert.match(src, /const escaped = amankan\(teks\)/);
    assert.match(src, /cb-math-inline/);
    assert.match(src, /cb-math-block/);
  });

  it("CONT-13: frontend js/chatbot.js clearly labels Demo Mode and never fakes real AI for general questions", () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "js", "chatbot.js"), "utf8");
    assert.match(src, /Mode Demo Offline/);
    assert.match(src, /bukan jawaban AI Google Gemini/);
    assert.match(src, /r\.status === 400 \|\| r\.status === 403 \|\| r\.status === 413 \|\| r\.status === 429/);
  });

  it("CONT-14: frontend js/script.js integrates quizToken & quiz_finish without exposing answer keys", () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "js", "script.js"), "utf8");
    assert.match(src, /action:\s*"quiz_start"/);
    assert.match(src, /action:\s*"quiz_answer"/);
    assert.match(src, /action:\s*"quiz_finish"/);
    assert.match(src, /quizToken/);
    assert.ok(!src.includes("Paket B lebih murah, karena A − B"));
    assert.ok(!src.includes("Uang Sinta tidak cukup, ia masih kurang Rp6.000"));
  });

  it("CONT-15: service-worker.js skips /api/ routes and bumped cache version", () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "service-worker.js"), "utf8");
    assert.match(src, /aljabar-v5/);
    assert.match(src, /startsWith\(["']\/api\/["']\)/);
  });
});
