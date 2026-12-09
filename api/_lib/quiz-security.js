/* =========================================================
   QUIZ SECURITY — ALJABAR MENYENANGKAN (NEON + HMAC-SHA256)
   Single source of truth for quiz questions, answer keys,
   explanations, Neon session persistence, token_version
   rotation (replay protection), and user isolation.
   ========================================================= */

"use strict";

const crypto = require("crypto");
const {
  DatabaseConfigError,
  DatabaseQueryError,
  isDatabaseConfigured,
  query,
  transaction,
  hashOwnerKey
} = require("./db");
const { sanitizeStudentName } = require("./context-manager");
const { ensureUser } = require("./conversation-store");

const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString("hex");
let warnedEphemeralDev = false;

class QuizConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "QuizConfigError";
  }
}

function isProductionEnv() {
  if (process.env.NODE_ENV === "production") return true;
  if (process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV)) return true;
  if (process.env.NETLIFY === "true") return true;
  if (process.env.AWS_LAMBDA_FUNCTION_NAME) return true;
  if (process.env.URL && !/localhost|127\.0\.0\.1/i.test(process.env.URL)) return true;
  return false;
}

function getQuizSecret() {
  const configured = typeof process.env.QUIZ_SECRET === "string"
    ? process.env.QUIZ_SECRET.trim()
    : "";

  const isPlaceholder = !configured ||
    configured === "GANTI_DENGAN_STRING_ACAK_PANJANG" ||
    configured.length < 16;

  if (!isPlaceholder) return configured;

  if (isProductionEnv()) {
    throw new QuizConfigError(
      "Konfigurasi keamanan kuis di server belum siap. Hubungi pengelola website."
    );
  }

  if (!warnedEphemeralDev) {
    warnedEphemeralDev = true;
    console.warn(
      "PERINGATAN: QUIZ_SECRET belum diatur untuk pengembangan lokal. Memakai secret sementara per proses (sesi kuis tidak bertahan jika server restart)."
    );
  }
  return EPHEMERAL_DEV_SECRET;
}

function resetQuizSecretWarningForTests() {
  warnedEphemeralDev = false;
}

// Authoritative server-side quiz bank (answer keys & explanations NEVER sent before answered)
const KUIS_BANK = [
  {
    nomor: 1,
    indikator: "R",
    tanya: "Toko A menjual paket alat tulis seharga 3(2x + y) − x, sedangkan Toko B menjual paket seharga 2(2x + 2y). Harga satu buku adalah x dan harga satu pensil adalah y, dengan harga buku lebih mahal daripada pensil (x > y). Pernyataan mana yang benar?",
    opsi: [
      "Paket B lebih murah, karena A − B = x − y dan x > y",
      "Paket A lebih murah, karena koefisien y pada paket A lebih kecil",
      "Harga keduanya sama, karena jumlah koefisiennya sama-sama 8",
      "Kedua paket tidak dapat dibandingkan"
    ],
    jawaban: "Paket B lebih murah, karena A − B = x − y dan x > y",
    bahas: "Paket A = 6x + 3y − x = 5x + 3y. Paket B = 4x + 4y. Selisihnya A − B = x − y. Karena x > y, selisihnya positif, artinya paket A lebih mahal dan paket B lebih murah.",
    kunciPola: ["paket b lebih murah", "a - b = x - y"]
  },
  {
    nomor: 2,
    indikator: "R",
    tanya: "Rani berkata, \"Bentuk 3x + 2y bisa disederhanakan menjadi 5xy.\" Pendapat mana yang paling tepat?",
    opsi: [
      "Rani salah, karena 3x dan 2y bukan suku sejenis sehingga tidak bisa digabung",
      "Rani benar, karena 3 + 2 = 5",
      "Rani salah, seharusnya hasilnya 6xy",
      "Rani benar, karena variabel x dan y boleh digabung"
    ],
    jawaban: "Rani salah, karena 3x dan 2y bukan suku sejenis sehingga tidak bisa digabung",
    bahas: "Hanya suku sejenis yang boleh dijumlahkan. 3x dan 2y memiliki variabel berbeda, jadi 3x + 2y sudah merupakan bentuk paling sederhana.",
    kunciPola: ["rani salah, karena 3x dan 2y bukan suku sejenis"]
  },
  {
    nomor: 3,
    indikator: "F",
    tanya: "Sebuah bingkai foto berbentuk persegi panjang dengan panjang (3x + 2) cm dan lebar (x − 1) cm. Bentuk aljabar paling sederhana untuk keliling bingkai tersebut adalah …",
    opsi: ["8x + 2", "4x + 1", "7x + 3", "8x + 6"],
    jawaban: "8x + 2",
    bahas: "Keliling = 2 × panjang + 2 × lebar = 2(3x + 2) + 2(x − 1) = 6x + 4 + 2x − 2 = 8x + 2.",
    kunciPola: ["8x + 2", "8x+2"]
  },
  {
    nomor: 4,
    indikator: "F",
    tanya: "Dina membeli 4 kotak pensil. Setiap kotak berisi (x + 3) pensil. Dina lalu memberikan 5 pensil kepada temannya. Bentuk aljabar yang menyatakan banyak pensil Dina sekarang adalah …",
    opsi: ["4x + 7", "4x − 2", "4x + 12", "x + 7"],
    jawaban: "4x + 7",
    bahas: "Modelnya 4(x + 3) − 5 = 4x + 12 − 5 = 4x + 7 pensil. Angka 4 harus dikalikan ke x dan ke 3.",
    kunciPola: ["4x + 7", "4x+7"]
  },
  {
    nomor: 5,
    indikator: "F",
    tanya: "Harga satu tiket masuk museum adalah x rupiah dan harga satu minuman adalah y rupiah. Sebuah rombongan membeli 5 tiket dan 5 minuman, lalu mendapat potongan seharga 2 minuman. Bentuk aljabar yang menyatakan total yang harus dibayar adalah …",
    opsi: [
      "5(x + y) − 2y = 5x + 3y",
      "5(x + y) − 2 = 5x + 5y − 2",
      "5x + y − 2y = 5x − y",
      "5(x − 2y) = 5x − 10y"
    ],
    jawaban: "5(x + y) − 2y = 5x + 3y",
    bahas: "5 tiket dan 5 minuman = 5(x + y). Potongan seharga 2 minuman = 2y. Total = 5x + 5y − 2y = 5x + 3y.",
    kunciPola: ["5x + 3y", "5x+3y"]
  },
  {
    nomor: 6,
    indikator: "E",
    tanya: "Uang tabungan Rudi bertambah (8x + 3) ribu rupiah, lalu ia memakai (5x − 6) ribu rupiah untuk membeli buku. Bentuk paling sederhana dari sisa tambahan tabungan Rudi, yaitu (8x + 3) − (5x − 6), adalah …",
    opsi: ["3x + 9", "3x − 3", "13x + 9", "13x − 3"],
    jawaban: "3x + 9",
    bahas: "Tanda minus di depan kurung mengubah semua tanda di dalamnya: 8x + 3 − 5x + 6 = (8x − 5x) + (3 + 6) = 3x + 9.",
    kunciPola: ["3x + 9", "3x+9"]
  },
  {
    nomor: 7,
    indikator: "E",
    tanya: "Hasil dari −2(x − 5) adalah …",
    opsi: ["−2x + 10", "−2x − 10", "2x − 10", "−2x + 5"],
    jawaban: "−2x + 10",
    bahas: "−2 × x = −2x dan −2 × (−5) = +10, karena negatif × negatif = positif.",
    kunciPola: ["-2x + 10", "-2x+10"]
  },
  {
    nomor: 8,
    indikator: "E",
    tanya: "Bentuk sederhana dari 5(x + y) − 3(x − y) adalah …",
    opsi: ["2x + 8y", "2x + 2y", "8x + 2y", "2x − 8y"],
    jawaban: "2x + 8y",
    bahas: "5x + 5y − 3x + 3y. Ingat −3 × (−y) = +3y. Hasilnya (5x − 3x) + (5y + 3y) = 2x + 8y.",
    kunciPola: ["2x + 8y", "2x+8y"]
  },
  {
    nomor: 9,
    indikator: "I",
    tanya: "Budi menyederhanakan 7x − 2(x + 4) dan mendapat hasil 5x + 8. Pernyataan yang tepat tentang pekerjaan Budi adalah …",
    opsi: [
      "Seharusnya 5x − 8, karena −2 × 4 = −8",
      "Jawaban Budi sudah benar",
      "Seharusnya 9x + 8",
      "Seharusnya 5x + 4"
    ],
    jawaban: "Seharusnya 5x − 8, karena −2 × 4 = −8",
    bahas: "7x − 2x − 8 = 5x − 8. Budi lupa bahwa tanda minus di depan 2 ikut dikalikan ke angka 4.",
    kunciPola: ["seharusnya 5x - 8", "5x - 8", "5x-8"]
  },
  {
    nomor: 10,
    indikator: "I",
    tanya: "Sinta membawa uang 50 ribu rupiah untuk membeli 4 pulpen. Harga satu pulpen (x + 2) ribu rupiah. Sisa uang Sinta dinyatakan dengan 50 − 4(x + 2) = 42 − 4x. Jika x = 12, hasilnya 42 − 48 = −6. Apa arti hasil tersebut?",
    opsi: [
      "Uang Sinta tidak cukup, ia masih kurang Rp6.000",
      "Sinta mendapat kembalian Rp6.000",
      "Sisa uang Sinta adalah Rp6.000",
      "Harga satu pulpen adalah Rp6.000"
    ],
    jawaban: "Uang Sinta tidak cukup, ia masih kurang Rp6.000",
    bahas: "Harga satu pulpen 12 + 2 = 14 ribu, jadi 4 pulpen = 56 ribu, lebih dari 50 ribu. Hasil negatif (−6) artinya uangnya kurang 6 ribu rupiah.",
    kunciPola: ["uang sinta tidak cukup", "masih kurang rp6.000", "kurang 6 ribu"]
  }
];

const NAMA_INDIKATOR = {
  R: "Mathematical Reasoning",
  F: "Formulating Situations Mathematically",
  E: "Employing Concepts, Facts, and Procedures",
  I: "Interpreting, Applying, and Evaluating"
};

const LITERASI_BANK = [
  {
    nomor: 1,
    tanya: "Toko A dan Toko B menjual paket alat tulis berisi buku (x) dan pulpen (y). Paket Toko A: 2 kantong, tiap kantong berisi 3x + 2y, lalu mendapat potongan x − y. Paket Toko B: 3 kantong, tiap kantong berisi 2x + y, lalu ditambah biaya kemasan y.",
    kunciPola: ["5x + 5y", "6x + 4y", "paket a lebih murah", "paket b lebih mahal"]
  },
  {
    nomor: 2,
    tanya: "Kebun Pak Budi berbentuk persegi panjang dengan panjang (3p + 5) meter dan lebar (2p − 1) meter. Sekeliling kebun dipasangi pagar, kecuali pintu masuk selebar (p + 2) meter.",
    kunciPola: ["9p + 6", "9p+6"]
  },
  {
    nomor: 3,
    tanya: "Biaya proyek taman sekolah: A = 4(2a − 3b + 5) − 2(3a − 4b + 7)",
    kunciPola: ["2a - 4b + 6", "20", "2 juta", "2.000.000"]
  },
  {
    nomor: 4,
    tanya: "Bendahara kelas menghitung sisa kas dengan rumus (5x − 3(2x − 4) + 7)",
    kunciPola: ["-x + 19", "-x+19"]
  }
];

function normalizeForMatch(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[−–—]/g, "-")
    .replace(/[`"'“”‘’]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function signPayload(payloadObj) {
  const secret = getQuizSecret();
  const json = JSON.stringify(payloadObj);
  const b64 = Buffer.from(json, "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

function verifySignedToken(token) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  if (!b64 || !sig || b64.length > 4096 || sig.length > 256) return null;

  const secret = getQuizSecret();
  const expectedSig = crypto.createHmac("sha256", secret).update(b64).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.exp !== "number" || Date.now() > parsed.exp) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function getPublicQuizQuestions() {
  return KUIS_BANK.map((s) => ({
    nomor: s.nomor,
    indikator: s.indikator,
    indikatorNama: NAMA_INDIKATOR[s.indikator],
    tanya: s.tanya,
    opsi: [...s.opsi]
  }));
}

function requireDatabaseOrThrow() {
  if (!isDatabaseConfigured()) {
    throw new DatabaseConfigError(
      "Database Neon (DATABASE_URL) belum dikonfigurasi. Kuis memerlukan koneksi database yang aktif."
    );
  }
}

async function createQuizSession({ clientKey = "", displayName = "" } = {}) {
  // Validate QUIZ_SECRET before touching DB so production misconfig fails immediately
  getQuizSecret();
  requireDatabaseOrThrow();

  const ownerKeyHash = hashOwnerKey(clientKey);
  const userId = await ensureUser(ownerKeyHash, displayName);
  const sessionId = crypto.randomUUID();
  const now = Date.now();
  const expiresAt = new Date(now + 6 * 60 * 60 * 1000);

  await query(
    `INSERT INTO quiz_sessions (id, user_id, owner_key_hash, token_version, status, total_questions, expires_at)
     VALUES ($1, $2, $3, 1, 'active', $4, $5)`,
    [sessionId, userId, ownerKeyHash, KUIS_BANK.length, expiresAt.toISOString()]
  );

  const payload = {
    sid: sessionId,
    ver: 1,
    okh: ownerKeyHash,
    iat: now,
    exp: expiresAt.getTime()
  };

  return {
    quizToken: signPayload(payload),
    answered: [],
    totalSoal: KUIS_BANK.length,
    questions: getPublicQuizQuestions()
  };
}

async function recordQuizAnswer(quizToken, nomor, selectedOption, { clientKey = "" } = {}) {
  const payload = verifySignedToken(quizToken);
  if (!payload || !payload.sid || !Number.isInteger(payload.ver)) {
    return {
      ok: false,
      status: 401,
      error: "Sesi kuis tidak valid atau sudah kedaluwarsa. Silakan mulai ulang kuis."
    };
  }

  const ownerKeyHash = hashOwnerKey(clientKey);
  if (payload.okh && payload.okh !== ownerKeyHash) {
    return {
      ok: false,
      status: 403,
      error: "Token kuis bukan milik pengguna ini."
    };
  }

  const qNum = Number(nomor);
  if (!Number.isInteger(qNum)) {
    return { ok: false, status: 400, error: "Nomor soal kuis tidak valid." };
  }
  const soal = KUIS_BANK.find((s) => s.nomor === qNum);
  if (!soal) {
    return { ok: false, status: 400, error: "Nomor soal kuis tidak valid." };
  }

  if (typeof selectedOption !== "string" || !selectedOption.trim() || selectedOption.length > 300) {
    return { ok: false, status: 400, error: "Pilihan jawaban tidak valid." };
  }

  const normChoice = normalizeForMatch(selectedOption);
  const optIdx = soal.opsi.findIndex((o) => normalizeForMatch(o) === normChoice);
  if (optIdx === -1) {
    return { ok: false, status: 400, error: "Pilihan jawaban tidak sesuai opsi soal." };
  }

  requireDatabaseOrThrow();

  const sessions = await query(
    `SELECT id, owner_key_hash, token_version, status, expires_at
     FROM quiz_sessions
     WHERE id = $1`,
    [payload.sid]
  );

  if (!sessions.length) {
    return { ok: false, status: 401, error: "Sesi kuis tidak ditemukan." };
  }
  const sess = sessions[0];
  if (sess.owner_key_hash !== ownerKeyHash) {
    return { ok: false, status: 403, error: "Akses sesi kuis ditolak." };
  }
  if (sess.status !== "active") {
    return { ok: false, status: 409, error: "Sesi kuis sudah selesai dan tidak dapat diubah." };
  }
  if (new Date(sess.expires_at).getTime() <= Date.now()) {
    return { ok: false, status: 401, error: "Sesi kuis sudah kedaluwarsa." };
  }
  if (Number(sess.token_version) !== Number(payload.ver)) {
    return {
      ok: false,
      status: 401,
      error: "Token kuis sudah tidak berlaku (replay terdeteksi). Gunakan token sesi terbaru."
    };
  }

  const chosenText = soal.opsi[optIdx];
  const isCorrect = normalizeForMatch(chosenText) === normalizeForMatch(soal.jawaban);

  // Atomic single-statement CTE: locks session row, increments token_version only if version matches,
  // and inserts into quiz_answers (UNIQUE(session_id, question_number) prevents duplicates).
  let cteRows;
  try {
    cteRows = await query(
      `WITH upd AS (
         UPDATE quiz_sessions
         SET token_version = token_version + 1
         WHERE id = $1
           AND owner_key_hash = $2
           AND token_version = $3
           AND status = 'active'
           AND expires_at > NOW()
         RETURNING id, token_version
       ),
       ins AS (
         INSERT INTO quiz_answers (session_id, question_number, selected_option_index, selected_option, is_correct)
         SELECT upd.id, $4, $5, $6, $7
         FROM upd
         RETURNING question_number
       )
       SELECT
         (SELECT token_version FROM upd) AS new_version,
         (SELECT question_number FROM ins) AS inserted_question`,
      [payload.sid, ownerKeyHash, payload.ver, qNum, optIdx, chosenText, isCorrect]
    );
  } catch (err) {
    if (err instanceof DatabaseQueryError && err.code === "23505") {
      return {
        ok: false,
        status: 409,
        error: "Soal ini sudah dijawab pada sesi ini dan tidak dapat diubah."
      };
    }
    throw err;
  }

  const cte = cteRows[0];
  if (!cte || !cte.new_version || !cte.inserted_question) {
    return {
      ok: false,
      status: 409,
      error: "Permintaan bersamaan atau token lama terdeteksi. Jawaban tidak dapat diproses."
    };
  }

  const answeredRows = await query(
    `SELECT question_number FROM quiz_answers WHERE session_id = $1 ORDER BY question_number ASC`,
    [payload.sid]
  );
  const answered = answeredRows.map((r) => Number(r.question_number));

  const newTokenPayload = {
    sid: payload.sid,
    ver: Number(cte.new_version),
    okh: ownerKeyHash,
    iat: payload.iat,
    exp: new Date(sess.expires_at).getTime()
  };

  return {
    ok: true,
    status: 200,
    nomor: qNum,
    correct: isCorrect,
    selectedOption: chosenText,
    correctAnswer: soal.jawaban,
    bahas: soal.bahas,
    answered,
    quizToken: signPayload(newTokenPayload)
  };
}

async function finishQuizSession(quizToken, { clientKey = "", studentName = "" } = {}) {
  const payload = verifySignedToken(quizToken);
  if (!payload || !payload.sid || !Number.isInteger(payload.ver)) {
    return {
      ok: false,
      status: 401,
      error: "Sesi kuis tidak valid atau sudah kedaluwarsa. Silakan mulai ulang kuis."
    };
  }

  const ownerKeyHash = hashOwnerKey(clientKey);
  if (payload.okh && payload.okh !== ownerKeyHash) {
    return { ok: false, status: 403, error: "Token kuis bukan milik pengguna ini." };
  }

  requireDatabaseOrThrow();

  const sessions = await query(
    `SELECT id, user_id, owner_key_hash, token_version, status, expires_at
     FROM quiz_sessions
     WHERE id = $1`,
    [payload.sid]
  );

  if (!sessions.length) {
    return { ok: false, status: 401, error: "Sesi kuis tidak ditemukan." };
  }
  const sess = sessions[0];
  if (sess.owner_key_hash !== ownerKeyHash) {
    return { ok: false, status: 403, error: "Akses sesi kuis ditolak." };
  }
  if (sess.status !== "active") {
    return { ok: false, status: 409, error: "Sesi kuis sudah selesai sebelumnya." };
  }
  if (new Date(sess.expires_at).getTime() <= Date.now()) {
    return { ok: false, status: 401, error: "Sesi kuis sudah kedaluwarsa." };
  }
  if (Number(sess.token_version) !== Number(payload.ver)) {
    return { ok: false, status: 401, error: "Token kuis sudah tidak berlaku (replay terdeteksi)." };
  }

  const answerRows = await query(
    `SELECT question_number, selected_option_index, selected_option, is_correct
     FROM quiz_answers
     WHERE session_id = $1
     ORDER BY question_number ASC`,
    [payload.sid]
  );

  if (answerRows.length < KUIS_BANK.length) {
    return {
      ok: false,
      status: 400,
      error: `Kuis belum selesai. Jawab seluruh ${KUIS_BANK.length} soal terlebih dahulu.`
    };
  }

  const byNomor = new Map(answerRows.map((r) => [Number(r.question_number), r]));
  let jumlahBenar = 0;

  const hasilPerSoal = KUIS_BANK.map((soal) => {
    const row = byNomor.get(soal.nomor);
    const dipilih = row ? row.selected_option : "";
    const benar = row ? Boolean(row.is_correct) : false;
    if (benar) jumlahBenar++;
    return {
      nomor: soal.nomor,
      indikator: soal.indikator,
      indikatorNama: NAMA_INDIKATOR[soal.indikator],
      tanya: soal.tanya,
      dipilih,
      jawabanBenar: soal.jawaban,
      benar,
      bahas: soal.bahas
    };
  });

  const jumlahSalah = KUIS_BANK.length - jumlahBenar;
  const nilai = jumlahBenar * 10;
  const indikatorSkor = Object.keys(NAMA_INDIKATOR).map((kode) => {
    const daftar = hasilPerSoal.filter((h) => h.indikator === kode);
    const benar = daftar.filter((h) => h.benar).length;
    return {
      kode,
      nama: NAMA_INDIKATOR[kode],
      benar,
      total: daftar.length,
      persen: Math.round((benar / daftar.length) * 100)
    };
  });

  const safeStudentName = sanitizeStudentName(studentName).slice(0, 80);

  // Atomic transaction: finalize quiz_sessions & persist quiz_results
  await transaction([
    {
      text: `UPDATE quiz_sessions
             SET status = 'completed',
                 token_version = token_version + 1,
                 completed_at = NOW()
             WHERE id = $1 AND owner_key_hash = $2 AND token_version = $3 AND status = 'active'`,
      params: [payload.sid, ownerKeyHash, payload.ver]
    },
    {
      text: `INSERT INTO quiz_results
               (session_id, user_id, owner_key_hash, student_name, correct_count, wrong_count, total_questions, score, indicator_scores)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
             ON CONFLICT (session_id) DO NOTHING`,
      params: [
        payload.sid,
        sess.user_id || null,
        ownerKeyHash,
        safeStudentName,
        jumlahBenar,
        jumlahSalah,
        KUIS_BANK.length,
        nilai,
        JSON.stringify(indikatorSkor)
      ]
    }
  ]);

  return {
    ok: true,
    status: 200,
    jumlahBenar,
    jumlahSalah,
    totalSoal: KUIS_BANK.length,
    nilai,
    indikatorSkor,
    hasilPerSoal
  };
}

function detectQuizQuestionInText(text) {
  const norm = normalizeForMatch(text);
  if (!norm || norm.length < 15) return null;

  for (const s of KUIS_BANK) {
    const qNorm = normalizeForMatch(s.tanya);
    const snippet = qNorm.slice(0, Math.min(45, qNorm.length));
    if (norm.includes(snippet)) {
      return { type: "kuis", soal: s };
    }
    const phrases = [
      "toko a menjual paket alat tulis seharga 3(2x + y)",
      "bentuk 3x + 2y bisa disederhanakan menjadi 5xy",
      "bingkai foto berbentuk persegi panjang dengan panjang (3x + 2)",
      "dina membeli 4 kotak pensil",
      "harga satu tiket masuk museum adalah x rupiah",
      "uang tabungan rudi bertambah (8x + 3)",
      "hasil dari -2(x - 5)",
      "bentuk sederhana dari 5(x + y) - 3(x - y)",
      "budi menyederhanakan 7x - 2(x + 4)",
      "sinta membawa uang 50 ribu rupiah"
    ];
    if (norm.includes(phrases[s.nomor - 1])) {
      return { type: "kuis", soal: s };
    }
  }

  for (const s of LITERASI_BANK) {
    const phrases = [
      "paket toko a terdiri dari 2 kantong",
      "kebun pak budi",
      "biaya pemasangan rumput dan batu taman",
      "bendahara kelas menghitung sisa anggaran kas"
    ];
    if (norm.includes(phrases[s.nomor - 1]) || norm.includes(normalizeForMatch(s.tanya).slice(0, 42))) {
      return { type: "literasi", soal: s };
    }
  }
  return null;
}

async function resolveQuizSecurityState(body = {}, userText = "", clientKey = "") {
  const rawCtx = body && typeof body.konteksKuis === "object" && body.konteksKuis !== null
    ? body.konteksKuis
    : null;
  const quizToken = typeof body.quizToken === "string"
    ? body.quizToken
    : (rawCtx && typeof rawCtx.quizToken === "string" ? rawCtx.quizToken : "");

  let verifiedToken = null;
  if (quizToken) {
    verifiedToken = verifySignedToken(quizToken);
  }

  const verifiedAnsweredNumbers = new Set();
  if (verifiedToken && verifiedToken.sid && isDatabaseConfigured()) {
    const ownerKeyHash = hashOwnerKey(clientKey);
    if (!verifiedToken.okh || verifiedToken.okh === ownerKeyHash) {
      const sessRows = await query(
        `SELECT id, owner_key_hash, token_version, expires_at
         FROM quiz_sessions
         WHERE id = $1`,
        [verifiedToken.sid]
      );
      if (
        sessRows.length &&
        sessRows[0].owner_key_hash === ownerKeyHash &&
        Number(sessRows[0].token_version) === Number(verifiedToken.ver) &&
        new Date(sessRows[0].expires_at).getTime() > Date.now()
      ) {
        const ansRows = await query(
          `SELECT question_number FROM quiz_answers WHERE session_id = $1`,
          [verifiedToken.sid]
        );
        ansRows.forEach((r) => verifiedAnsweredNumbers.add(Number(r.question_number)));
      }
    }
  }

  const matchedInText = detectQuizQuestionInText(userText);

  if (!rawCtx && !matchedInText) {
    return {
      active: false,
      literasi: false,
      nomor: null,
      tanya: "",
      opsi: [],
      jawabanSiswa: "",
      verifiedAnswered: false,
      tamperedAttempt: false,
      matchedSoal: null
    };
  }

  const isLiterasi = rawCtx ? Boolean(rawCtx.literasi) : (matchedInText?.type === "literasi");
  const nomor = rawCtx && rawCtx.nomor ? Number(rawCtx.nomor) : (matchedInText ? matchedInText.soal.nomor : null);

  // NEVER trust rawCtx.sudahDijawab from client JS!
  const clientClaimedAnswered = Boolean(rawCtx && rawCtx.sudahDijawab);
  const verifiedAnswered = !isLiterasi && nomor !== null && verifiedAnsweredNumbers.has(nomor);
  const tamperedAttempt = clientClaimedAnswered && !verifiedAnswered;

  const bankEntry = isLiterasi
    ? LITERASI_BANK.find((s) => s.nomor === nomor)
    : KUIS_BANK.find((s) => s.nomor === nomor);

  return {
    active: true,
    literasi: isLiterasi,
    nomor,
    tanya: bankEntry
      ? bankEntry.tanya
      : (rawCtx && typeof rawCtx.tanya === "string" ? rawCtx.tanya.slice(0, 600) : ""),
    opsi: !isLiterasi && bankEntry
      ? [...bankEntry.opsi]
      : [],
    jawabanSiswa: isLiterasi && rawCtx && typeof rawCtx.jawabanSiswa === "string"
      ? rawCtx.jawabanSiswa.slice(0, 800)
      : "",
    verifiedAnswered,
    tamperedAttempt,
    matchedSoal: bankEntry || null
  };
}

function checkQuizAnswerLeak(quizState, aiText) {
  if (!quizState || !quizState.active || quizState.verifiedAnswered || !quizState.matchedSoal) {
    return { leaked: false };
  }
  const normAi = normalizeForMatch(aiText);
  const patterns = quizState.matchedSoal.kunciPola || [];
  for (const pat of patterns) {
    if (normAi.includes(normalizeForMatch(pat))) {
      return { leaked: true, matchedPattern: pat };
    }
  }
  return { leaked: false };
}

module.exports = {
  QuizConfigError,
  KUIS_BANK,
  LITERASI_BANK,
  NAMA_INDIKATOR,
  isProductionEnv,
  getQuizSecret,
  resetQuizSecretWarningForTests,
  getPublicQuizQuestions,
  createQuizSession,
  recordQuizAnswer,
  finishQuizSession,
  verifySignedToken,
  detectQuizQuestionInText,
  resolveQuizSecurityState,
  checkQuizAnswerLeak
};
