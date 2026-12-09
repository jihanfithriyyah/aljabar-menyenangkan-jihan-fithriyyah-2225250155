"use strict";

const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { EventEmitter } = require("events");

const { tanyaKakJihan, resetRateLimiter, redactSecrets } = require("../api/_lib/chat-core");
const { isOriginAllowed, buildApiHeaders } = require("../api/_lib/cors");
const {
  setDbDriverForTests,
  resetDbDriverForTests,
  checkDatabaseHealth,
  isDatabaseConfigured
} = require("../api/_lib/db");
const { getAIProvider } = require("../api/_lib/ai-provider");
const { checkRateLimit } = require("../api/_lib/rate-limiter");
const { getConversationHistory } = require("../api/_lib/conversation-store");
const {
  KUIS_BANK,
  QuizConfigError,
  getQuizSecret,
  resetQuizSecretWarningForTests,
  createQuizSession,
  recordQuizAnswer,
  resolveQuizSecurityState
} = require("../api/_lib/quiz-security");
const { runMigrations } = require("../scripts/db-migrate");
const { createAppServer, isForbiddenPath } = require("../server");
const vercelChatHandler = require("../api/chat");
const { makeMockFetch, createMockNeonDb } = require("./test-helpers");

function invokeVercelHandler({ method = "POST", headers = {}, body = "" }) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    req.method = method;
    req.headers = headers;
    req.socket = { remoteAddress: "127.0.0.1" };
    req.destroy = () => {};

    const respHeaders = {};
    let respBody = "";
    const res = {
      statusCode: 200,
      setHeader(k, v) { respHeaders[k] = v; },
      end(chunk = "") {
        respBody += chunk;
        resolve({ statusCode: res.statusCode, headers: respHeaders, body: respBody });
      }
    };

    const p = vercelChatHandler(req, res);
    process.nextTick(() => {
      if (body !== null && body !== undefined) {
        req.emit("data", Buffer.from(String(body), "utf8"));
      }
      req.emit("end");
    });
    Promise.resolve(p).catch(() => {});
  });
}

describe("F. API Reliability, Vercel, Neon PostgreSQL, and Quiz Security (43 cases)", () => {
  let mockDb;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = "AIzaTestDummyGeminiSecretKey1234567890";
    process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";
    process.env.QUIZ_SECRET = "test-quiz-hmac-secret-xyz-123456";
    delete process.env.ALLOWED_ORIGINS;
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.NODE_ENV;
    resetRateLimiter();
    mockDb = createMockNeonDb();
    setDbDriverForTests(mockDb);
  });

  afterEach(() => {
    resetDbDriverForTests();
  });

  it("SEC-1: rejects empty request payload cleanly (400)", async () => {
    const res = await tanyaKakJihan({}, { skipRateLimit: true });
    assert.equal(res.status, 400);
    assert.ok(res.data.error);
  });

  it("SEC-2: rejects empty user message string cleanly (400)", async () => {
    const res = await tanyaKakJihan({ pesan: [{ role: "user", content: "   " }] }, { skipRateLimit: true });
    assert.equal(res.status, 400);
  });

  it("SEC-3: rejects oversized message > 2000 chars cleanly (400)", async () => {
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "x".repeat(2005) }]
    }, { skipRateLimit: true });
    assert.equal(res.status, 400);
    assert.match(res.data.error, /terlalu panjang/i);
  });

  it("SEC-4: returns 503 honest error when GEMINI_API_KEY is missing", async () => {
    delete process.env.GEMINI_API_KEY;
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Apa itu demokrasi?" }]
    }, { skipRateLimit: true });
    assert.equal(res.status, 503);
    assert.ok(!JSON.stringify(res.data).includes("GEMINI_API_KEY"));
  });

  it("SEC-5: retries transient HTTP 503 once and succeeds on second attempt", async () => {
    let tries = 0;
    const { fetchImpl } = makeMockFetch(async () => {
      tries++;
      if (tries === 1) return { status: 503, rawText: "Service Unavailable" };
      return { status: 200, content: "Demokrasi adalah pemerintahan dari rakyat." };
    });

    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Apa itu demokrasi?" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(tries, 2);
    assert.equal(res.status, 200);
    assert.ok(res.data.balasan.includes("Demokrasi"));
  });

  it("SEC-6: does NOT retry non-retryable HTTP 401 unauthorized", async () => {
    let tries = 0;
    const { fetchImpl } = makeMockFetch(async () => {
      tries++;
      return { status: 401, rawText: "Invalid API key AIzaSecretKey1234567890abcd" };
    });

    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Apa itu demokrasi?" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(tries, 1);
    assert.equal(res.status, 502);
    assert.ok(!res.data.error.includes("AIzaSecretKey"));
    assert.ok(!res.data.error.includes("Invalid API key"));
  });

  it("SEC-7: handles API timeout (AbortError) cleanly with 504 honest message", async () => {
    const fetchImpl = async () => {
      const err = new Error("The operation was aborted");
      err.name = "AbortError";
      throw err;
    };
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Apa itu demokrasi?" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 504);
    assert.match(res.data.error, /timeout|waktu tunggu/i);
  });

  it("SEC-8: handles malformed JSON from Gemini API cleanly (502)", async () => {
    const { fetchImpl } = makeMockFetch(async () => ({
      status: 200,
      rawText: "{not-valid-json"
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Apa itu demokrasi?" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 502);
    assert.match(res.data.error, /tidak valid/i);
  });

  it("SEC-9: handles empty AI response content cleanly (502) without faking success", async () => {
    const { fetchImpl } = makeMockFetch(async () => ({
      status: 200,
      json: { candidates: [{ content: { role: "model", parts: [{ text: "   " }] }, finishReason: "STOP" }] }
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Apa itu demokrasi?" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 502);
    assert.match(res.data.error, /kosong/i);
  });

  it("SEC-10: enforces rate limiting (429) with Retry-After header", async () => {
    process.env.RATE_LIMIT_MAX = "2";
    process.env.RATE_LIMIT_WINDOW_MS = "60000";
    try {
      const { fetchImpl } = makeMockFetch(async () => ({ content: "OK" }));
      const r1 = await tanyaKakJihan({ pesan: [{ role: "user", content: "Halo" }] }, { fetchImpl, clientIp: "1.2.3.4" });
      const r2 = await tanyaKakJihan({ pesan: [{ role: "user", content: "Halo" }] }, { fetchImpl, clientIp: "1.2.3.4" });
      const r3 = await tanyaKakJihan({ pesan: [{ role: "user", content: "Halo" }] }, { fetchImpl, clientIp: "1.2.3.4" });

      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 429);
      assert.ok(Number(r3.headers["Retry-After"]) >= 1);
    } finally {
      delete process.env.RATE_LIMIT_MAX;
      delete process.env.RATE_LIMIT_WINDOW_MS;
    }
  });

  it("SEC-11: redactSecrets masks Gemini AIza keys, x-goog-api-key, Bearer tokens, and postgres URLs", () => {
    const masked = redactSecrets(
      "x-goog-api-key=AIzaSyDummyGeminiKey1234567890 Bearer sk-or-v1-abc123456789 db postgresql://user:secret@host/db"
    );
    assert.ok(!masked.includes("AIzaSyDummyGeminiKey1234567890"));
    assert.ok(!masked.includes("abc123456789"));
    assert.ok(!masked.includes("user:secret@host"));
    assert.ok(masked.includes("[REDACTED"));
  });

  it("SEC-12: CORS allows same-host, localhost, VERCEL_URL, and ALLOWED_ORIGINS, rejects unknown origin", () => {
    process.env.ALLOWED_ORIGINS = "https://aljabar.vercel.app";
    process.env.VERCEL_URL = "aljabar-preview.vercel.app";
    try {
      assert.equal(isOriginAllowed("http://localhost:3000", "localhost:3000"), true);
      assert.equal(isOriginAllowed("https://aljabar.vercel.app", "other.com"), true);
      assert.equal(isOriginAllowed("https://aljabar-preview.vercel.app", "other.com"), true);
      assert.equal(isOriginAllowed("https://evil-attacker.example", "aljabar.vercel.app"), false);

      const headersBad = buildApiHeaders("https://evil-attacker.example", "aljabar.vercel.app");
      assert.equal(headersBad["Access-Control-Allow-Origin"], undefined);
    } finally {
      delete process.env.VERCEL_URL;
    }
  });

  it("SEC-13: Vercel handler rejects disallowed CORS origin with 403 and malformed JSON with 400", async () => {
    const rCors = await invokeVercelHandler({
      method: "POST",
      headers: { origin: "https://evil.example", host: "aljabar.vercel.app" },
      body: "{}"
    });
    assert.equal(rCors.statusCode, 403);

    const rJson = await invokeVercelHandler({
      method: "POST",
      headers: { host: "localhost:3000" },
      body: "{broken-json"
    });
    assert.equal(rJson.statusCode, 400);
  });

  it("SEC-14: Vercel handler rejects GET method (405) and oversized body (413)", async () => {
    const rGet = await invokeVercelHandler({ method: "GET", headers: {}, body: "" });
    assert.equal(rGet.statusCode, 405);

    const rBig = await invokeVercelHandler({
      method: "POST",
      headers: {},
      body: "a".repeat(70000)
    });
    assert.equal(rBig.statusCode, 413);
  });

  it("SEC-15: server.js blocks sensitive files (.env, .git, api/, database/, scripts/, tests/, vercel.json)", () => {
    assert.equal(isForbiddenPath(".env"), true);
    assert.equal(isForbiddenPath(".env.example"), true);
    assert.equal(isForbiddenPath(".git/config"), true);
    assert.equal(isForbiddenPath("api/chat.js"), true);
    assert.equal(isForbiddenPath("api/_lib/quiz-security.js"), true);
    assert.equal(isForbiddenPath("database/migrations/001_initial_schema.sql"), true);
    assert.equal(isForbiddenPath("scripts/db-migrate.js"), true);
    assert.equal(isForbiddenPath("vercel.json"), true);
    assert.equal(isForbiddenPath("server.js"), true);
    assert.equal(isForbiddenPath("tests/a-general-knowledge.test.js"), true);
    assert.equal(isForbiddenPath("index.html"), false);
    assert.equal(isForbiddenPath("js/chatbot.js"), false);
  });

  it("SEC-16: server.js HTTP server blocks path traversal & .env and handles malformed JSON with 400", async () => {
    const server = createAppServer();
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;

    const req = (method, p, body = null) => new Promise((resolve, reject) => {
      const r = http.request({ host: "127.0.0.1", port, path: p, method }, (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
      });
      r.on("error", reject);
      if (body !== null) r.write(body);
      r.end();
    });

    try {
      const rEnv = await req("GET", "/.env");
      const rDb = await req("GET", "/database/migrations/001_initial_schema.sql");
      const rTrav = await req("GET", "/../package.json");
      const rIdx = await req("GET", "/index.html");
      const rBadJson = await req("POST", "/api/chat", "{bad");

      assert.equal(rEnv.status, 403);
      assert.equal(rDb.status, 403);
      assert.equal(rTrav.status, 403);
      assert.equal(rIdx.status, 200);
      assert.equal(rBadJson.status, 400);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("QUIZ-1: rejects forged client window.konteksKuis.sudahDijawab=true without valid server token", async () => {
    const state = await resolveQuizSecurityState({
      konteksKuis: { nomor: 3, tanya: "Bingkai foto...", sudahDijawab: true },
      quizToken: "forged.token"
    }, "Apa jawabannya?");
    assert.equal(state.active, true);
    assert.equal(state.verifiedAnswered, false);
    assert.equal(state.tamperedAttempt, true);
  });

  it("QUIZ-2: detects quiz question pasted directly into chat even when konteksKuis is removed", async () => {
    const state = await resolveQuizSecurityState({
      konteksKuis: null
    }, "Hasil dari -2(x - 5) adalah berapa ya kak?");
    assert.equal(state.active, true);
    assert.equal(state.nomor, 7);
    assert.equal(state.verifiedAnswered, false);
  });

  it("QUIZ-3: does NOT inject answer key or deterministic solution into prompt for unanswered quiz question", async () => {
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "[TAHAP:1]\nIngat sifat distributif dan aturan tanda negatif kali negatif. Coba kalikan −2 ke setiap suku dulu!"
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Bantu aku soal kuis ini" }],
      konteksKuis: {
        nomor: 7,
        tanya: "Hasil dari −2(x − 5) adalah …",
        opsi: ["−2x + 10", "−2x − 10", "2x − 10", "−2x + 5"],
        sudahDijawab: true
      }
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.meta.quizActive, true);
    assert.equal(res.data.meta.quizVerifiedAnswered, false);
    const sys = calls[0].body.systemInstruction.parts[0].text;
    assert.match(sys, /DILARANG menyebutkan pilihan jawaban yang benar/);
    assert.ok(!sys.includes("[DATA VERIFIKASI MATEMATIKA"));
  });

  it("QUIZ-4: blocks and regenerates if LLM accidentally leaks answer key on active unanswered quiz", async () => {
    let attempt = 0;
    const { fetchImpl } = makeMockFetch(async () => {
      attempt++;
      if (attempt === 1) {
        return { content: "[TAHAP:2]\nJawabannya adalah −2x + 10." };
      }
      return { content: "[TAHAP:1]\nCoba kalikan −2 ke x dan ke −5. Ingat negatif kali negatif hasilnya positif!" };
    });

    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Hasil dari -2(x - 5) adalah apa?" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(attempt, 2);
    assert.ok(!res.data.balasan.toLowerCase().includes("-2x + 10"));
    assert.ok(!res.data.balasan.toLowerCase().includes("−2x + 10"));
  });

  it("QUIZ-5: unlocks full explanation ONLY after server-signed quiz_answer verification", async () => {
    const start = await createQuizSession();
    const answered = await recordQuizAnswer(start.quizToken, 7, "−2x + 10");
    assert.equal(answered.ok, true);
    assert.equal(answered.correct, true);

    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "[TAHAP:3]\nBenar! −2 × x = −2x dan −2 × (−5) = +10, sehingga hasilnya `−2x + 10`."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Kenapa soal nomor 7 hasilnya begitu?" }],
      quizToken: answered.quizToken,
      konteksKuis: {
        nomor: 7,
        tanya: "Hasil dari −2(x − 5) adalah …",
        opsi: ["−2x + 10", "−2x − 10", "2x − 10", "−2x + 5"],
        sudahDijawab: true
      }
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.meta.quizVerifiedAnswered, true);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /PEMBAHASAN KUIS \(SUDAH DIJAWAB\)/);
  });

  it("QUIZ-6: /api/chat quiz_start & quiz_answer actions work end-to-end via Neon + tanyaKakJihan", async () => {
    const s = await tanyaKakJihan({ action: "quiz_start" }, { skipRateLimit: true });
    assert.equal(s.status, 200);
    assert.ok(s.data.quizToken);
    assert.equal(mockDb.state.quiz_sessions.length, 1);

    const a = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: s.data.quizToken,
      nomor: 3,
      selectedOption: "8x + 2"
    }, { skipRateLimit: true });
    assert.equal(a.status, 200);
    assert.equal(a.data.correct, true);
    assert.deepEqual(a.data.answered, [3]);
    assert.equal(mockDb.state.quiz_answers.length, 1);
  });

  it("QUIZ-7: quiz_answer rejects invalid question number and empty option", async () => {
    const s = await createQuizSession();
    const badNum = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: s.quizToken,
      nomor: 99,
      selectedOption: "x"
    }, { skipRateLimit: true });
    assert.equal(badNum.status, 400);

    const badOpt = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: s.quizToken,
      nomor: 1,
      selectedOption: ""
    }, { skipRateLimit: true });
    assert.equal(badOpt.status, 400);
  });

  it("QUIZ-8: quiz_answer returns feedback only for answered question and never exposes other questions' keys", async () => {
    const s = await createQuizSession();
    const wrong = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: s.quizToken,
      nomor: 3,
      selectedOption: "4x + 1"
    }, { skipRateLimit: true });
    assert.equal(wrong.status, 200);
    assert.equal(wrong.data.correct, false);
    assert.equal(wrong.data.nomor, 3);
    assert.ok(typeof wrong.data.bahas === "string" && wrong.data.bahas.length > 0);
    const serialized = JSON.stringify(wrong.data);
    assert.ok(!serialized.includes("Paket B lebih murah"));
    assert.ok(!serialized.includes("Uang Sinta tidak cukup"));
    assert.ok(!serialized.includes("Rani salah, karena 3x dan 2y bukan suku sejenis"));
  });

  it("QUIZ-9: literacy questions remain guarded when unsolved", async () => {
    const state = await resolveQuizSecurityState({
      konteksKuis: {
        literasi: true,
        nomor: 4,
        tanya: "Bendahara kelas menghitung sisa kas...",
        sudahDijawab: true
      }
    }, "Tolong kasih jawaban akhir soal literasi nomor 4");
    assert.equal(state.active, true);
    assert.equal(state.literasi, true);
    assert.equal(state.verifiedAnswered, false);
  });

  it("QUIZ-10: quiz_start response contains zero answer keys and zero explanations", async () => {
    const start = await tanyaKakJihan({ action: "quiz_start" }, { skipRateLimit: true });
    assert.equal(start.status, 200);
    assert.equal(start.data.questions.length, 10);
    for (const q of start.data.questions) {
      assert.equal(q.jawaban, undefined);
      assert.equal(q.bahas, undefined);
      assert.equal(q.kunciPola, undefined);
      assert.ok(q.tanya && Array.isArray(q.opsi) && q.opsi.length === 4);
    }
    const serialized = JSON.stringify(start.data);
    assert.ok(!serialized.includes("Keliling = 2 × panjang"));
    assert.ok(!serialized.includes("Budi lupa bahwa tanda minus"));
  });

  it("QUIZ-11: frontend bundle js/script.js contains zero quiz answer keys or explanations", () => {
    const scriptSrc = fs.readFileSync(path.join(__dirname, "..", "js", "script.js"), "utf8");
    for (const soal of KUIS_BANK) {
      assert.ok(!scriptSrc.includes(soal.bahas), `Found explanation for Q${soal.nomor} in frontend`);
    }
    assert.ok(!scriptSrc.includes("Paket B lebih murah, karena A − B"));
    assert.ok(!scriptSrc.includes("Uang Sinta tidak cukup, ia masih kurang Rp6.000"));
    assert.ok(!scriptSrc.includes("Seharusnya 5x − 8, karena −2 × 4 = −8"));
  });

  it("QUIZ-12: quiz_answer rejects forged/invalid token (401) and does NOT silently create a new session", async () => {
    const forged = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: "eyJzaWQiOiJmYWtlIn0.invalidSignature",
      nomor: 1,
      selectedOption: "Paket B lebih murah, karena A − B = x − y dan x > y"
    }, { skipRateLimit: true });
    assert.equal(forged.status, 401);
    assert.equal(forged.data.quizToken, undefined);

    const emptyTok = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: "",
      nomor: 1,
      selectedOption: "Paket B lebih murah, karena A − B = x − y dan x > y"
    }, { skipRateLimit: true });
    assert.equal(emptyTok.status, 401);
  });

  it("QUIZ-13: quiz_answer rejects expired token cleanly (401)", async () => {
    const expiredPayload = { sid: crypto.randomUUID(), ver: 1, iat: Date.now() - 100000, exp: Date.now() - 1000 };
    const b64 = Buffer.from(JSON.stringify(expiredPayload), "utf8").toString("base64url");
    const sig = crypto.createHmac("sha256", process.env.QUIZ_SECRET).update(b64).digest("base64url");
    const expiredToken = `${b64}.${sig}`;

    const res = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: expiredToken,
      nomor: 3,
      selectedOption: "8x + 2"
    }, { skipRateLimit: true });
    assert.equal(res.status, 401);
  });

  it("QUIZ-14: prevents repeated answer submission for same question (409) so results cannot be altered", async () => {
    const start = await tanyaKakJihan({ action: "quiz_start" }, { skipRateLimit: true });
    const first = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: start.data.quizToken,
      nomor: 3,
      selectedOption: "4x + 1"
    }, { skipRateLimit: true });
    assert.equal(first.status, 200);
    assert.equal(first.data.correct, false);

    const retry = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: first.data.quizToken,
      nomor: 3,
      selectedOption: "8x + 2"
    }, { skipRateLimit: true });
    assert.equal(retry.status, 409);
  });

  it("QUIZ-15: quiz_answer rejects option not belonging to that question (400)", async () => {
    const start = await tanyaKakJihan({ action: "quiz_start" }, { skipRateLimit: true });
    const res = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: start.data.quizToken,
      nomor: 3,
      selectedOption: "jawaban ngawur tidak ada di opsi"
    }, { skipRateLimit: true });
    assert.equal(res.status, 400);
  });

  it("QUIZ-16: quiz_finish computes authoritative score from Neon DB only after all 10 questions are answered", async () => {
    const start = await tanyaKakJihan({ action: "quiz_start", namaSiswa: "Aisyah" }, { skipRateLimit: true });
    let tok = start.data.quizToken;

    const premature = await tanyaKakJihan({ action: "quiz_finish", quizToken: tok }, { skipRateLimit: true });
    assert.equal(premature.status, 400);

    for (let i = 0; i < KUIS_BANK.length; i++) {
      const soal = KUIS_BANK[i];
      const chosen = i < 8 ? soal.jawaban : soal.opsi.find((o) => o !== soal.jawaban);
      const ans = await tanyaKakJihan({
        action: "quiz_answer",
        quizToken: tok,
        nomor: soal.nomor,
        selectedOption: chosen
      }, { skipRateLimit: true });
      assert.equal(ans.status, 200);
      tok = ans.data.quizToken;
    }

    const fin = await tanyaKakJihan({
      action: "quiz_finish",
      quizToken: tok,
      namaSiswa: "Aisyah"
    }, { skipRateLimit: true });
    assert.equal(fin.status, 200);
    assert.equal(fin.data.jumlahBenar, 8);
    assert.equal(fin.data.jumlahSalah, 2);
    assert.equal(fin.data.nilai, 80);
    assert.equal(fin.data.hasilPerSoal.length, 10);
    assert.equal(fin.data.indikatorSkor.length, 4);
    assert.equal(mockDb.state.quiz_results.length, 1);
    assert.equal(mockDb.state.quiz_results[0].score, 80);
    assert.equal(mockDb.state.quiz_sessions[0].status, "completed");
  });

  it("QUIZ-17: QUIZ_SECRET never falls back to GEMINI_API_KEY and fails safely in production when missing", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevVercel = process.env.VERCEL;
    const prevQuizSecret = process.env.QUIZ_SECRET;
    try {
      delete process.env.QUIZ_SECRET;
      process.env.GEMINI_API_KEY = "AIzaShouldNeverBeQuizSecret1234567890";
      process.env.VERCEL = "1";
      assert.throws(() => getQuizSecret(), QuizConfigError);

      const res = await tanyaKakJihan({ action: "quiz_start" }, { skipRateLimit: true });
      assert.equal(res.status, 503);
      assert.ok(!JSON.stringify(res.data).includes("QUIZ_SECRET"));
      assert.ok(!JSON.stringify(res.data).includes("AIzaShouldNever"));

      delete process.env.VERCEL;
      delete process.env.NODE_ENV;
      resetQuizSecretWarningForTests();
      const devSecret = getQuizSecret();
      assert.notEqual(devSecret, process.env.GEMINI_API_KEY);
      assert.ok(devSecret.length >= 32);
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevQuizSecret === undefined) delete process.env.QUIZ_SECRET;
      else process.env.QUIZ_SECRET = prevQuizSecret;
    }
  });

  it("QUIZ-18: rejects replay of old rotated quizToken (401)", async () => {
    const start = await tanyaKakJihan({ action: "quiz_start", clientKey: "user-a" }, { skipRateLimit: true });
    const oldToken = start.data.quizToken;

    const first = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: oldToken,
      clientKey: "user-a",
      nomor: 1,
      selectedOption: KUIS_BANK[0].jawaban
    }, { skipRateLimit: true });
    assert.equal(first.status, 200);

    // Replay oldToken for question 2 -> must be rejected because token_version rotated!
    const replay = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: oldToken,
      clientKey: "user-a",
      nomor: 2,
      selectedOption: KUIS_BANK[1].jawaban
    }, { skipRateLimit: true });
    assert.equal(replay.status, 401);
    assert.match(replay.data.error, /replay|tidak berlaku/i);
  });

  it("QUIZ-19: handles concurrent quiz_answer requests with same token safely (only 1 succeeds)", async () => {
    const start = await tanyaKakJihan({ action: "quiz_start", clientKey: "user-conc" }, { skipRateLimit: true });
    const tok = start.data.quizToken;

    const [r1, r2] = await Promise.all([
      tanyaKakJihan({
        action: "quiz_answer",
        quizToken: tok,
        clientKey: "user-conc",
        nomor: 3,
        selectedOption: "8x + 2"
      }, { skipRateLimit: true }),
      tanyaKakJihan({
        action: "quiz_answer",
        quizToken: tok,
        clientKey: "user-conc",
        nomor: 3,
        selectedOption: "4x + 1"
      }, { skipRateLimit: true })
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);
    assert.equal(mockDb.state.quiz_answers.length, 1);
  });

  it("QUIZ-20: enforces strict user isolation on quiz sessions (clientKey B blocked from user A session)", async () => {
    const startA = await tanyaKakJihan({ action: "quiz_start", clientKey: "user-alpha" }, { skipRateLimit: true });
    assert.equal(startA.status, 200);

    const hijack = await tanyaKakJihan({
      action: "quiz_answer",
      quizToken: startA.data.quizToken,
      clientKey: "user-beta",
      nomor: 1,
      selectedOption: KUIS_BANK[0].jawaban
    }, { skipRateLimit: true });
    assert.equal(hijack.status, 403);
  });

  it("QUIZ-21: missing DATABASE_URL fails quiz endpoints cleanly (503) without fake DB connection", async () => {
    resetDbDriverForTests();
    const prevDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      assert.equal(isDatabaseConfigured(), false);
      const res = await tanyaKakJihan({ action: "quiz_start" }, { skipRateLimit: true });
      assert.equal(res.status, 503);
      assert.match(res.data.error, /DATABASE_URL|Database Neon/i);
    } finally {
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
      setDbDriverForTests(mockDb);
    }
  });

  it("DB-1: persists conversation messages & summary in Neon and isolates conversations between users", async () => {
    const { fetchImpl } = makeMockFetch(async () => ({
      content: "Demokrasi adalah pemerintahan dari rakyat."
    }));

    const r1 = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Apa itu demokrasi?" }],
      clientKey: "siswa-1",
      halaman: "Beranda"
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(r1.status, 200);
    assert.ok(r1.data.conversationId);
    assert.equal(r1.data.meta.persisted, true);
    assert.equal(mockDb.state.conversations.length, 1);
    assert.equal(mockDb.state.conversation_messages.length, 2);

    // Owner can read their history
    const histOk = await getConversationHistory({
      conversationId: r1.data.conversationId,
      clientKey: "siswa-1"
    });
    assert.equal(histOk.ok, true);
    assert.equal(histOk.messages.length, 2);

    // Another user CANNOT read or append to siswa-1's conversation
    const histDenied = await getConversationHistory({
      conversationId: r1.data.conversationId,
      clientKey: "siswa-2"
    });
    assert.equal(histDenied.ok, false);
    assert.equal(histDenied.status, 403);

    const appendDenied = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Lanjutkan tadi" }],
      conversationId: r1.data.conversationId,
      clientKey: "siswa-2"
    }, { fetchImpl, skipRateLimit: true });
    assert.equal(appendDenied.status, 403);
  });

  it("DB-2: distributed rate limiter stores counts in Neon rate_limits table and enforces limit", async () => {
    process.env.RATE_LIMIT_MAX = "2";
    process.env.RATE_LIMIT_WINDOW_MS = "60000";
    try {
      const a1 = await checkRateLimit("ck:user-rate-1");
      const a2 = await checkRateLimit("ck:user-rate-1");
      const a3 = await checkRateLimit("ck:user-rate-1");

      assert.equal(a1.mode, "postgres");
      assert.equal(a1.allowed, true);
      assert.equal(a2.allowed, true);
      assert.equal(a3.allowed, false);
      assert.equal(mockDb.state.rate_limits.length, 1);
    } finally {
      delete process.env.RATE_LIMIT_MAX;
      delete process.env.RATE_LIMIT_WINDOW_MS;
    }
  });

  it("DB-3: migration runner executes SQL idempotently and skips already-applied migrations", async () => {
    const first = await runMigrations();
    assert.equal(first.ok, true);
    assert.deepEqual(first.applied, ["001_initial_schema.sql"]);
    assert.equal(mockDb.state.schema_migrations.length, 1);

    const second = await runMigrations();
    assert.equal(second.ok, true);
    assert.deepEqual(second.applied, []);
    assert.deepEqual(second.skipped, ["001_initial_schema.sql"]);
  });

  it("DB-4: checkDatabaseHealth handles unconfigured & failed DB connections safely without leaking credentials", async () => {
    const { sanitizeDbError } = require("../api/_lib/db");
    const rawMsg = "Connection refused postgres://secretuser:secretpass@db.neon.tech/app";
    const sanitized = sanitizeDbError(new Error(rawMsg));
    assert.ok(!sanitized.includes("secretpass"));
    assert.ok(sanitized.includes("[REDACTED_DATABASE_URL]"));

    mockDb.state.failNext = new Error(rawMsg);
    const failedHealth = await checkDatabaseHealth();
    assert.equal(failedHealth.connected, false);
    assert.ok(!failedHealth.error.includes("secretpass"));
    assert.ok(!failedHealth.error.includes("secretuser"));
    assert.ok(!failedHealth.error.includes("db.neon.tech"));

    resetDbDriverForTests();
    const prev = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const unconf = await checkDatabaseHealth();
      assert.equal(unconf.configured, false);
      assert.equal(unconf.connected, false);
    } finally {
      if (prev !== undefined) process.env.DATABASE_URL = prev;
      setDbDriverForTests(mockDb);
    }
  });

  it("DB-5: transaction rolls back all writes when a statement fails", async () => {
    mockDb.state.users.push({ id: "u1", client_token_hash: "h1", display_name: "A" });
    await assert.rejects(async () => {
      await mockDb.transaction([
        mockDb.query("INSERT INTO conversations (id, user_id, owner_key_hash, halaman) VALUES ($1, $2, $3, $4)", ["c1", "u1", "h1", "Kuis"]),
        Promise.reject(new Error("Simulated DB failure"))
      ]);
    });
    assert.equal(mockDb.state.conversations.length, 0);
  });

  it("AI-ADAPTER-1: GeminiProvider sends x-goog-api-key header, hides key from URL, omits unsupported sampling params, and filters thought parts", async () => {
    const provider = getAIProvider();
    assert.equal(provider.name, "gemini");
    assert.equal(provider.isConfigured(), true);
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      json: {
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                { thought: true, text: "Internal reasoning hidden from student" },
                { text: "Respon Gemini OK" }
              ]
            },
            finishReason: "STOP"
          }
        ]
      }
    }));
    const out = await provider.generateCompletion({
      messages: [
        { role: "system", content: "Kamu Kak Jihan." },
        { role: "user", content: "Tes" }
      ],
      fetchImpl
    });
    assert.equal(out.ok, true);
    assert.equal(out.content, "Respon Gemini OK");
    assert.equal(out.provider, "gemini");
    assert.ok(!out.content.includes("Internal reasoning"));
    assert.ok(!calls[0].url.includes("key="));
    assert.ok(calls[0].url.includes("/models/gemini-3.5-flash-lite:generateContent"));
    assert.equal(calls[0].headers["x-goog-api-key"], process.env.GEMINI_API_KEY);
    const cfg = calls[0].body.generationConfig;
    assert.equal(cfg.temperature, undefined);
    assert.equal(cfg.topK, undefined);
    assert.equal(cfg.topP, undefined);
    assert.equal(cfg.frequencyPenalty, undefined);
    assert.equal(cfg.presencePenalty, undefined);
    assert.equal(cfg.top_k, undefined);
    assert.equal(cfg.top_p, undefined);
    assert.equal(cfg.frequency_penalty, undefined);
    assert.equal(cfg.presence_penalty, undefined);
  });

  it("AI-ERR-1: translates Gemini HTTP 400(API_KEY_INVALID), 401, 402, 403, 404, 429, 500 into safe diagnostic errors", async () => {
    const cases = [
      { http: 400, body: '{"error":{"message":"API key not valid","status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}', outStatus: 502, code: "AI_AUTH_ERROR" },
      { http: 401, body: "Unauthorized AIzaTestDummyGeminiSecretKey1234567890", outStatus: 502, code: "AI_AUTH_ERROR" },
      { http: 402, body: "Billing disabled", outStatus: 502, code: "AI_QUOTA_ERROR" },
      { http: 403, body: "Permission denied", outStatus: 502, code: "AI_FORBIDDEN" },
      { http: 404, body: "Model not found", outStatus: 502, code: "AI_NOT_FOUND" },
      { http: 429, body: "Rate limit exceeded", outStatus: 429, code: "AI_RATE_LIMIT" },
      { http: 500, body: "Internal Google error", outStatus: 502, code: "AI_UPSTREAM_ERROR" }
    ];
    for (const tc of cases) {
      const { fetchImpl } = makeMockFetch(async () => ({
        status: tc.http,
        rawText: tc.body
      }));
      const res = await tanyaKakJihan({
        pesan: [{ role: "user", content: "Apa itu demokrasi?" }]
      }, { fetchImpl, skipRateLimit: true });

      assert.equal(res.status, tc.outStatus);
      assert.equal(res.data.code, tc.code);
      assert.ok(!res.data.error.includes("AIzaTestDummy"));
    }
  });

  it("AI-SAFETY-1: handles Gemini safety block cleanly without crashing", async () => {
    const { fetchImpl } = makeMockFetch(async () => ({
      json: {
        promptFeedback: { blockReason: "SAFETY" },
        candidates: []
      }
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Apa itu demokrasi?" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 502);
    assert.equal(res.data.code, "AI_SAFETY_BLOCKED");
  });

  it("ENV-1: env-loader handles UTF-8 BOM and inspectEnvConfig checks GEMINI_API_KEY without leaking values", () => {
    const os = require("os");
    const { loadLocalEnv, inspectEnvConfig } = require("../api/_lib/env-loader");
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aljabar-env-test-"));
    try {
      fs.writeFileSync(
        path.join(tmpDir, ".env"),
        '\uFEFFGEMINI_API_KEY="TEMPEL_GEMINI_KEY_XXXX"\nexport GEMINI_MODEL=gemini-3.5-flash-lite\n',
        "utf8"
      );
      const prevKey = process.env.GEMINI_API_KEY;
      const prevModel = process.env.GEMINI_MODEL;
      delete process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_MODEL;
      try {
        loadLocalEnv(tmpDir, { override: true });
        assert.equal(process.env.GEMINI_API_KEY, "TEMPEL_GEMINI_KEY_XXXX");
        const status = inspectEnvConfig();
        assert.equal(status.geminiApiKey, "placeholder_or_invalid");
        assert.equal(status.geminiModel, "gemini-3.5-flash-lite");
        assert.ok(!JSON.stringify(status).includes("TEMPEL_GEMINI_KEY"));
      } finally {
        if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = prevKey;
        if (prevModel === undefined) delete process.env.GEMINI_MODEL;
        else process.env.GEMINI_MODEL = prevModel;
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("UI-ERR-1: js/chatbot.js displays honest error bubble for backend HTTP errors & timeouts instead of silently entering Demo Mode", () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "js", "chatbot.js"), "utf8");
    assert.match(src, /if\s*\(!r\.ok\)/);
    assert.match(src, /cb-error-msg/);
    assert.match(src, /e\.name === "AbortError"/);
  });

  it("DB-6: consistent student name sanitization across users.display_name and quiz_results.student_name", async () => {
    const prevDb = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://user:pass@ep-test.neon.tech/neondb?sslmode=require";
    try {
      const { fetchImpl } = makeMockFetch(async () => ({
        content: "Variabel adalah simbol huruf untuk mewakili nilai."
      }));
      const rawName = "Aisyah2 Putri! <script>alert(1)</script>";

      const chatRes = await tanyaKakJihan({
        clientKey: "ck-name-consistency",
        namaSiswa: rawName,
        pesan: [{ role: "user", content: "Apa itu variabel?" }]
      }, { fetchImpl, skipRateLimit: true });
      assert.equal(chatRes.status, 200);
      assert.equal(mockDb.state.users[0].display_name, "Aisyah Putri");

      const startRes = await tanyaKakJihan({
        action: "quiz_start",
        clientKey: "ck-name-consistency",
        namaSiswa: rawName
      }, { skipRateLimit: true });
      let token = startRes.data.quizToken;
      for (const soal of KUIS_BANK) {
        const a = await tanyaKakJihan({
          action: "quiz_answer",
          clientKey: "ck-name-consistency",
          quizToken: token,
          nomor: soal.nomor,
          selectedOption: soal.opsi[0]
        }, { skipRateLimit: true });
        token = a.data.quizToken;
      }
      const finishRes = await tanyaKakJihan({
        action: "quiz_finish",
        clientKey: "ck-name-consistency",
        quizToken: token,
        namaSiswa: rawName
      }, { skipRateLimit: true });
      assert.equal(finishRes.status, 200);
      assert.equal(mockDb.state.quiz_results[0].student_name, "Aisyah Putri");
      assert.equal(mockDb.state.users[0].display_name, mockDb.state.quiz_results[0].student_name);
    } finally {
      if (prevDb === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDb;
    }
  });

  it("AI-RETRY-1: retry after AbortError sends identical single payload and saves conversation only once", async () => {
    const prevDb = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://user:pass@ep-test.neon.tech/neondb?sslmode=require";
    try {
      let tries = 0;
      const bodies = [];
      const fetchImpl = async (_url, opts) => {
        tries++;
        bodies.push(JSON.parse(opts.body));
        if (tries === 1) {
          const err = new Error("The operation was aborted");
          err.name = "AbortError";
          throw err;
        }
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              candidates: [{ content: { role: "model", parts: [{ text: "Langit biru karena hamburan Rayleigh." }] }, finishReason: "STOP" }]
            });
          }
        };
      };

      const res = await tanyaKakJihan({
        clientKey: "ck-retry-once",
        pesan: [{ role: "user", content: "Mengapa langit biru?" }]
      }, { fetchImpl, skipRateLimit: true });

      assert.equal(tries, 2);
      assert.equal(res.status, 200);
      assert.deepEqual(bodies[0].contents, bodies[1].contents);
      assert.equal(bodies[1].contents.length, 1);
      assert.equal(mockDb.state.conversation_messages.length, 2);
    } finally {
      if (prevDb === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDb;
    }
  });

  it("AI-TIMEOUT-1: repeated timeout keeps DEFAULT_TIMEOUT_MS at 18000, returns 504 AI_TIMEOUT, and saves 0 DB messages", async () => {
    const prevDb = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://user:pass@ep-test.neon.tech/neondb?sslmode=require";
    try {
      const { DEFAULT_TIMEOUT_MS } = require("../api/_lib/ai-provider");
      assert.equal(DEFAULT_TIMEOUT_MS, 18000);

      const fetchImpl = async () => {
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        throw err;
      };

      const res = await tanyaKakJihan({
        clientKey: "ck-timeout-zero-save",
        pesan: [{ role: "user", content: "Apa itu demokrasi?" }]
      }, { fetchImpl, skipRateLimit: true });

      assert.equal(res.status, 504);
      assert.equal(res.data.code, "AI_TIMEOUT");
      assert.equal(mockDb.state.conversation_messages.length, 0);
    } finally {
      if (prevDb === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDb;
    }
  });

  it("VERCEL-1: .vercelignore excludes /server.js while vercel.json configures explicit @vercel/static-build and api/chat.js @vercel/node", () => {
    const vi = fs.readFileSync(path.join(__dirname, "..", ".vercelignore"), "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    assert.ok(vi.includes("/server.js"));
    assert.ok(vi.includes("/README.md"));
    assert.ok(vi.includes("dist/"));
    assert.ok(!vi.includes("README.md"));
    assert.ok(!vi.includes("scripts/"));
    assert.ok(!vi.includes("database/"));

    const vj = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vercel.json"), "utf8"));
    assert.equal(vj.functions, undefined);
    assert.ok(Array.isArray(vj.builds));
    assert.ok(vj.builds.some((b) => b.src === "package.json" && b.use === "@vercel/static-build" && b.config?.distDir === "dist"));
    assert.ok(vj.builds.some((b) => b.src === "api/chat.js" && b.use === "@vercel/node"));
    assert.ok(vj.routes.some((r) => r.dest === "/api/chat.js"));
    assert.ok(vj.routes.some((r) => r.status === 403 && /api\/_lib/.test(r.src)));

    const vercelChatHandler = require("../api/chat");
    assert.equal(typeof vercelChatHandler, "function");
    assert.equal(vercelChatHandler.config?.maxDuration, 25);
  });

  it("VERCEL-2: vercel-build script outputs static frontend pages/assets to dist/ without leaking backend or secrets", () => {
    const { buildVercelStaticDist } = require("../scripts/vercel-build");
    const distDir = buildVercelStaticDist({ runCheck: false });
    try {
      for (const page of ["index.html", "kenalan.html", "metode.html", "contoh.html", "kuis.html", "literasi.html", "manifest.json", "service-worker.js"]) {
        assert.ok(fs.existsSync(path.join(distDir, page)), `Missing dist/${page}`);
      }
      assert.ok(fs.existsSync(path.join(distDir, "css", "style.css")));
      assert.ok(fs.existsSync(path.join(distDir, "js", "script.js")));
      assert.ok(fs.existsSync(path.join(distDir, "js", "chatbot.js")));
      assert.ok(fs.existsSync(path.join(distDir, "icons", "icon-192.png")));
      assert.ok(!fs.existsSync(path.join(distDir, "server.js")));
      assert.ok(!fs.existsSync(path.join(distDir, ".env")));
      assert.ok(!fs.existsSync(path.join(distDir, "api")));
      assert.ok(!fs.existsSync(path.join(distDir, "database")));
    } finally {
      fs.rmSync(distDir, { recursive: true, force: true });
    }
  });
});
