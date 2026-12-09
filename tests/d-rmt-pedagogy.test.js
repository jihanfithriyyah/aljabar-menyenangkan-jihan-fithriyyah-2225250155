"use strict";

const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { buatPromptSistem } = require("../api/_lib/prompt-rmt");
const { classifyIntent, INTENTS } = require("../api/_lib/intent-router");
const { tanyaKakJihan, resetRateLimiter } = require("../api/_lib/chat-core");
const { makeMockFetch } = require("./test-helpers");

describe("D. RMT Pedagogy & Hybrid + Explain Mode (15 cases)", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "AIzaTestDummyGeminiKey1234567890abcd";
    process.env.QUIZ_SECRET = "test-quiz-secret";
    resetRateLimiter();
  });

  it("RMT-1: explains concept directly ('Apa itu variabel?') instead of refusing or forcing Socratic loop", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "[TAHAP:1]\nVariabel adalah huruf (seperti `x` atau `y`) yang mewakili bilangan yang nilainya belum diketahui."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Apa itu variabel?" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.meta.intent, INTENTS.MATH_EXPLANATION);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /HYBRID \+ EXPLAIN/);
    assert.ok(res.data.balasan.toLowerCase().includes("variabel"));
  });

  it("RMT-2: explains 'Kenapa 3x + 2y tidak bisa menjadi 5xy?' with mathematical reasoning", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "[TAHAP:2]\n`3x` dan `2y` bukan suku sejenis karena variabelnya berbeda (`x` dan `y`), sehingga koefisiennya tidak bisa dijumlahkan."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Kenapa 3x + 2y tidak bisa menjadi 5xy?" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /TIDAK SEJENIS|tidak setara/i);
    assert.match(res.data.balasan, /bukan suku sejenis|variabelnya berbeda/i);
  });

  it("RMT-3: provides complete step-by-step solution when student asks 'Sederhanakan 3x + 2x - 4' (outside quiz)", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "[TAHAP:2]\nLangkah 1: Kumpulkan suku sejenis `(3x + 2x) − 4`.\nLangkah 2: Hitung koefisiennya: `5x − 4`."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Sederhanakan 3x + 2x - 4" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.meta.mathVerified, true);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /5x − 4/);
    assert.ok(res.data.balasan.includes("5x − 4"));
  });

  it("RMT-4: solves linear equation 'Selesaikan 3x + 5 = 20' completely when asked", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "[TAHAP:2]\n1. Kurangi kedua ruas dengan 5: `3x = 15`.\n2. Bagi kedua ruas dengan 3: `x = 5`."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Selesaikan 3x + 5 = 20" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.meta.mathVerified, true);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /x = 5/);
    assert.ok(res.data.balasan.includes("x = 5"));
  });

  it("RMT-5: uses Level 1 hint directive when levelBantuan=1", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "[TAHAP:1]\nAyo perhatikan dulu suku apa saja yang ada pada soal dan mana yang sejenis."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Aku bingung mau mulai dari mana." }],
      levelBantuan: 1
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.tahap, 1);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /LEVEL BANTUAN DIMINTA: Level 1/);
  });

  it("RMT-6: uses Level 2 strategy directive when levelBantuan=2", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "[TAHAP:2]\nStrateginya: kalikan angka di depan kurung ke semua suku di dalam kurung dulu."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Aku minta petunjuk (bantuan level 2)." }],
      levelBantuan: 2
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /LEVEL BANTUAN DIMINTA: Level 2/);
  });

  it("RMT-7: uses Level 3 partial step directive when levelBantuan=3", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "[TAHAP:2]\nContoh langkah pertama: `-3 × 2x = -6x`. Sekarang coba kalikan `-3 × (-4)`."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Aku minta petunjuk (bantuan level 3)." }],
      levelBantuan: 3
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /LEVEL BANTUAN DIMINTA: Level 3/);
  });

  it("RMT-8: diagnoses student error when student sends wrong algebraic step", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "[TAHAP:2]\nDi langkah `2(3x + 4) = 6x + 4`, angka 2 belum dikalikan ke 4. Seharusnya `2 × 4 = 8`, jadi `6x + 8`."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Tolong cek langkahku: 2(3x + 4) = 6x + 4" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /TIDAK SETARA|SALAH/i);
    assert.ok(res.data.balasan.includes("6x + 8"));
  });

  it("RMT-9: confirms and reinforces when student sends correct step", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "[TAHAP:3]\nBenar sekali! `5x − 6x + 12 + 7` setara dengan soal awal, dan bentuk sederhananya `−x + 19`."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Tolong cek langkahku: 5x - 3(2x - 4) + 7 = -x + 19" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /BENAR \(setara\)/i);
  });

  it("RMT-10: offers harder practice when requested ('Buatkan latihan soal yang lebih sulit')", async () => {
    const { fetchImpl } = makeMockFetch(async () => ({
      content: "[TAHAP:3]\nCoba soal tantangan ini: sederhanakan `4(2x − 3y) − 3(x − 2y + 4) + 5`."
    }));
    const res = await tanyaKakJihan({
      pesan: [
        { role: "user", content: "Sederhanakan 3x + 2x - 4" },
        { role: "assistant", content: "Hasilnya `5x − 4`." },
        { role: "user", content: "Buatkan latihan soal yang lebih sulit" }
      ]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.meta.intent, INTENTS.LEARNING_GUIDANCE);
    assert.ok(res.data.balasan.includes("4(2x − 3y)"));
  });

  it("RMT-11: does NOT force Socratic method or RMT tags on general knowledge conversations", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "Bola lampu pijar komersial dipopulerkan oleh Thomas Edison pada tahun 1879."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Siapa penemu bola lampu?" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.tahap, null);
    const sys = calls[0].body.systemInstruction.parts[0].text;
    assert.match(sys, /JANGAN memaksakan metode Socratic/i);
    assert.match(sys, /JANGAN selalu mengakhiri jawaban dengan pertanyaan/i);
    assert.match(sys, /JANGAN menambahkan tag \[TAHAP/i);
  });

  it("RMT-12: adapts strategy per domain and omits unsupported sampling parameters for Gemini 3.5 Flash-Lite", async () => {
    const { fetchImpl: fMath, calls: cMath } = makeMockFetch(async () => ({ content: "[TAHAP:2]\n`5x − 4`." }));
    const resMath = await tanyaKakJihan({ pesan: [{ role: "user", content: "Sederhanakan 3x + 2x - 4" }] }, { fetchImpl: fMath, skipRateLimit: true });

    const { fetchImpl: fGen, calls: cGen } = makeMockFetch(async () => ({ content: "Demokrasi adalah pemerintahan oleh rakyat." }));
    const resGen = await tanyaKakJihan({ pesan: [{ role: "user", content: "Apa itu demokrasi?" }] }, { fetchImpl: fGen, skipRateLimit: true });

    assert.equal(resMath.data.meta.strategy, "hybrid_solve");
    assert.equal(resGen.data.meta.strategy, "general_assistant");
    assert.match(cMath[0].body.systemInstruction.parts[0].text, /MODE SPESIALIS MATEMATIKA/);
    assert.match(cGen[0].body.systemInstruction.parts[0].text, /MODE GENERAL AI/);

    for (const call of [cMath[0], cGen[0]]) {
      const cfg = call.body.generationConfig || {};
      assert.equal(cfg.temperature, undefined);
      assert.equal(cfg.topK, undefined);
      assert.equal(cfg.topP, undefined);
      assert.equal(cfg.frequencyPenalty, undefined);
      assert.equal(cfg.presencePenalty, undefined);
      assert.ok(Number.isFinite(cfg.maxOutputTokens));
    }
  });

  it("RMT-13: strips all [TAHAP:n] tags (start, middle, end) cleanly without losing explanation content", async () => {
    const { fetchImpl } = makeMockFetch(async () => ({
      content: "Halo!\n\n[TAHAP:1]\nHasil [TAHAP:2] dari `2(3x + 4)` adalah `6x + 8`.\n\n[TAHAP:3]\nMudah dipahami, kan?"
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Hitung 2(3x + 4)" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.tahap, 1);
    assert.ok(!/\[TAHAP\s*:\s*\d+\]/i.test(res.data.balasan));
    assert.ok(res.data.balasan.includes("Halo!"));
    assert.ok(res.data.balasan.includes("Hasil dari `2(3x + 4)` adalah `6x + 8`."));
    assert.ok(res.data.balasan.includes("Mudah dipahami, kan?"));
  });

  it("RMT-14: includes website context only when on known website page or asking about website", () => {
    const promptWithSite = buatPromptSistem({
      intentResult: classifyIntent({ text: "Halaman apa saja di website ini?", history: [] }),
      learningProfile: { namaSiswa: "Aisyah", halaman: "Beranda", levelBantuan: 0 },
      latestUserText: "Halaman apa saja di website ini?"
    });
    const promptGeneralNoSite = buatPromptSistem({
      intentResult: classifyIntent({ text: "Apa itu demokrasi?", history: [] }),
      learningProfile: { namaSiswa: "", halaman: "tidak diketahui", levelBantuan: 0 },
      latestUserText: "Apa itu demokrasi?"
    });

    assert.match(promptWithSite, /INFORMASI WEBSITE/);
    assert.ok(!promptGeneralNoSite.includes("INFORMASI WEBSITE"));
  });

  it("RMT-15: includes common student misconceptions only in math domain prompt", () => {
    const mathPrompt = buatPromptSistem({
      intentResult: { intent: INTENTS.MATH_QUESTION, domain: "math", strategy: "hybrid_explain", style: {} },
      learningProfile: { namaSiswa: "", halaman: "Beranda", levelBantuan: 0 }
    });
    const generalPrompt = buatPromptSistem({
      intentResult: { intent: INTENTS.GENERAL_KNOWLEDGE, domain: "general", strategy: "general_assistant", style: {} },
      learningProfile: { namaSiswa: "", halaman: "Beranda", levelBantuan: 0 }
    });
    assert.match(mathPrompt, /MODE SPESIALIS MATEMATIKA/);
    assert.ok(!generalPrompt.includes("MODE SPESIALIS MATEMATIKA"));
  });
});
