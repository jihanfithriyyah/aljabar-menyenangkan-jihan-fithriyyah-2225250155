"use strict";

const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { classifyIntent, INTENTS } = require("../api/_lib/intent-router");
const { buildConversationContext, buildLearningProfile, sanitizeStudentName } = require("../api/_lib/context-manager");
const { tanyaKakJihan, resetRateLimiter } = require("../api/_lib/chat-core");
const { makeMockFetch } = require("./test-helpers");

describe("B. Context Understanding & Intent Routing (20 cases)", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "AIzaTestDummyGeminiKey1234567890abcd";
    process.env.QUIZ_SECRET = "test-quiz-secret";
    resetRateLimiter();
  });

  const mathHistory = [
    { role: "user", content: "Selesaikan 3x + 5 = 20" },
    { role: "assistant", content: "Kurangi kedua sisi dengan 5 menjadi 3x = 15, lalu bagi 3 sehingga x = 5." }
  ];

  const generalHistory = [
    { role: "user", content: "Apa itu demokrasi?" },
    { role: "assistant", content: "Demokrasi adalah sistem pemerintahan di mana kedaulatan berada di tangan rakyat." }
  ];

  it("CTX-1: classifies 'Kenapa hasilnya bisa begitu?' after math turn as FOLLOW_UP (math)", () => {
    const r = classifyIntent({ text: "Kenapa hasilnya bisa begitu?", history: mathHistory });
    assert.equal(r.intent, INTENTS.FOLLOW_UP);
    assert.equal(r.domain, "math");
  });

  it("CTX-2: classifies 'Kasih contoh lain dari penjelasan tadi.' after general turn as FOLLOW_UP (general)", () => {
    const r = classifyIntent({ text: "Kasih contoh lain dari penjelasan tadi.", history: generalHistory });
    assert.equal(r.intent, INTENTS.FOLLOW_UP);
    assert.equal(r.domain, "general");
    assert.equal(r.style.wantsMoreExample, true);
  });

  it("CTX-3: classifies 'Jelaskan dengan bahasa yang lebih sederhana' as FOLLOW_UP with simpler flag", () => {
    const r = classifyIntent({ text: "Jelaskan dengan bahasa yang lebih sederhana", history: generalHistory });
    assert.equal(r.intent, INTENTS.FOLLOW_UP);
    assert.equal(r.style.wantsSimpler, true);
  });

  it("CTX-4: classifies standalone ambiguous input '?' without history as AMBIGUOUS_REQUEST", () => {
    const r = classifyIntent({ text: "?", history: [] });
    assert.equal(r.intent, INTENTS.AMBIGUOUS_REQUEST);
  });

  it("CTX-5: classifies standalone ambiguous 'jelasin itu' without history as AMBIGUOUS_REQUEST", () => {
    const r = classifyIntent({ text: "jelasin itu", history: [] });
    assert.equal(r.intent, INTENTS.AMBIGUOUS_REQUEST);
  });

  it("CTX-6: classifies 'itu maksudnya apa?' WITH prior history as FOLLOW_UP", () => {
    const r = classifyIntent({ text: "itu maksudnya apa?", history: generalHistory });
    assert.equal(r.intent, INTENTS.FOLLOW_UP);
    assert.equal(r.domain, "general");
  });

  it("CTX-7: distinguishes 'Bagaimana cara kerja internet?' (GENERAL_KNOWLEDGE) from 'Buka internet sekarang' (OUT_OF_SCOPE)", () => {
    const r1 = classifyIntent({ text: "Bagaimana cara kerja internet?", history: [] });
    const r2 = classifyIntent({ text: "Buka internet dan carikan berita hari ini", history: [] });
    assert.equal(r1.intent, INTENTS.GENERAL_KNOWLEDGE);
    assert.equal(r2.intent, INTENTS.OUT_OF_SCOPE_CAPABILITY);
  });

  it("CTX-8: classifies 'Apa itu variabel?' as MATH_EXPLANATION", () => {
    const r = classifyIntent({ text: "Apa itu variabel?", history: [] });
    assert.equal(r.intent, INTENTS.MATH_EXPLANATION);
    assert.equal(r.domain, "math");
  });

  it("CTX-9: classifies 'Kenapa 3x + 2y tidak bisa menjadi 5xy?' as MATH_EXPLANATION", () => {
    const r = classifyIntent({ text: "Kenapa 3x + 2y tidak bisa menjadi 5xy?", history: [] });
    assert.equal(r.intent, INTENTS.MATH_EXPLANATION);
    assert.equal(r.domain, "math");
  });

  it("CTX-10: classifies 'Sederhanakan 3x + 2x - 4' as MATH_PROBLEM_SOLVING", () => {
    const r = classifyIntent({ text: "Sederhanakan 3x + 2x - 4", history: [] });
    assert.equal(r.intent, INTENTS.MATH_PROBLEM_SOLVING);
  });

  it("CTX-11: classifies 'Apakah jawaban saya benar?' after math turn as MATH_PROBLEM_SOLVING (verification)", () => {
    const r = classifyIntent({ text: "Apakah jawaban saya benar?", history: mathHistory });
    assert.equal(r.intent, INTENTS.MATH_PROBLEM_SOLVING);
    assert.equal(r.style.wantsVerification, true);
  });

  it("CTX-12: classifies 'Buatkan latihan soal yang lebih sulit' as LEARNING_GUIDANCE", () => {
    const r = classifyIntent({ text: "Buatkan latihan soal yang lebih sulit", history: mathHistory });
    assert.equal(r.intent, INTENTS.LEARNING_GUIDANCE);
    assert.equal(r.style.wantsHarderPractice, true);
  });

  it("CTX-13: classifies casual greeting 'Halo Kak Jihan!' as CASUAL_CONVERSATION", () => {
    const r = classifyIntent({ text: "Halo!", history: [] });
    assert.equal(r.intent, INTENTS.CASUAL_CONVERSATION);
    assert.equal(r.domain, "general");
  });

  it("CTX-14: classifies 'Aku bingung mulai dari mana' with levelBantuan=1 as LEARNING_GUIDANCE", () => {
    const r = classifyIntent({ text: "Aku bingung mau mulai dari mana.", history: [], levelBantuan: 1 });
    assert.equal(r.intent, INTENTS.LEARNING_GUIDANCE);
    assert.equal(r.style.wantsHint, true);
  });

  it("CTX-15: context manager bounds history to MAX_RECENT_MESSAGES and summarizes dropped turns", () => {
    const longHistory = [];
    for (let i = 1; i <= 18; i++) {
      longHistory.push({ role: "user", content: `Pertanyaan ke-${i} tentang aljabar ${i}x + 1` });
      longHistory.push({ role: "assistant", content: `Jawaban ke-${i}. Ini penjelasan singkatnya.` });
    }
    const ctx = buildConversationContext(longHistory);
    assert.equal(ctx.recentMessages.length, 12);
    assert.equal(ctx.droppedCount, 24);
    assert.ok(ctx.summary.length > 0);
    assert.ok(ctx.summary.includes("Topik sebelumnya"));
  });

  it("CTX-16: context manager extracts activeMathAnchor from prior turns", () => {
    const ctx = buildConversationContext([
      { role: "user", content: "Hitung 2(3x + 4)" },
      { role: "assistant", content: "Hasilnya 6x + 8." },
      { role: "user", content: "Kenapa hasilnya bisa begitu?" }
    ]);
    assert.ok(ctx.activeMathAnchor);
    assert.match(ctx.activeMathAnchor, /2\(3x \+ 4\)|6x \+ 8/);
  });

  it("CTX-17: learning profile sanitizes name consistently (keeps up to 2 words, strips tags/digits/symbols)", () => {
    const p = buildLearningProfile({
      namaSiswa: "Aisyah Putri <script>alert(1)</script>",
      halaman: "Kuis",
      levelBantuan: 2
    });
    assert.equal(p.namaSiswa, "Aisyah Putri");
    assert.equal(p.halaman, "Kuis");
    assert.equal(p.levelBantuan, 2);
  });

  it("CTX-17b: sanitizeStudentName handles 1-word, 2-word, 3-word, digits, and special characters safely", () => {
    assert.equal(sanitizeStudentName("Budi"), "Budi");
    assert.equal(sanitizeStudentName("Aisyah Putri"), "Aisyah Putri");
    assert.equal(sanitizeStudentName("Siti Nur Haliza"), "Siti Nur");
    assert.equal(sanitizeStudentName("TestSiswaAlpha2"), "TestSiswaAlpha");
    assert.equal(sanitizeStudentName("Rani 123"), "Rani");
    assert.equal(sanitizeStudentName("Budi2 Santoso9"), "Budi Santoso");
    assert.equal(sanitizeStudentName("Dewi!@# Kartika$%^ 123"), "Dewi Kartika");
    assert.equal(sanitizeStudentName("Al-Farizi D'Angelo"), "Al-Farizi D'Angelo");
    assert.equal(sanitizeStudentName("12345 !@# ---"), "");
  });

  it("CTX-18: prompt injects simpler language directive when user asks for simpler explanation", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "Singkatnya, machine learning itu seperti melatih komputer mengenali pola dari banyak contoh gambar."
    }));
    const res = await tanyaKakJihan({
      pesan: [
        { role: "user", content: "Apa perbedaan AI dan machine learning?" },
        { role: "assistant", content: "AI adalah bidang kecerdasan buatan yang luas, sedangkan machine learning adalah subbidangnya." },
        { role: "user", content: "Jelaskan dengan bahasa yang lebih sederhana" }
      ]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    const sys = calls[0].body.systemInstruction.parts[0].text;
    assert.match(sys, /bahasa yang lebih sederhana/i);
    assert.equal(res.data.meta.domain, "general");
  });

  it("CTX-19: prompt clarifies ambiguous request cleanly", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "Boleh diperjelas lagi, materi atau pertanyaan apa yang ingin kamu bahas?"
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "tolong" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.meta.intent, INTENTS.AMBIGUOUS_REQUEST);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /KLARIFIKASI/);
  });

  it("CTX-20: handles topic switch from General Knowledge to Algebra cleanly", async () => {
    const { fetchImpl } = makeMockFetch(async () => ({
      content: "[TAHAP:2]\n`3x + 2x − 4` = `5x − 4`."
    }));
    const res = await tanyaKakJihan({
      pesan: [
        { role: "user", content: "Siapa penemu bola lampu?" },
        { role: "assistant", content: "Thomas Edison." },
        { role: "user", content: "Sekarang sederhanakan 3x + 2x - 4" }
      ]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.meta.intent, INTENTS.MATH_PROBLEM_SOLVING);
    assert.equal(res.data.meta.domain, "math");
    assert.equal(res.data.meta.mathVerified, true);
  });
});
