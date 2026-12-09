/* =========================================================
   INTENT ROUTER — KAK JIHAN AI 3.0
   Multi-signal intent classification & response strategy
   selector. Supports General AI + Mathematics Specialist
   without rejecting non-algebra topics.
   ========================================================= */

"use strict";

const { extractMathCandidates } = require("./math-engine");

const INTENTS = {
  GENERAL_KNOWLEDGE: "GENERAL_KNOWLEDGE",
  MATH_QUESTION: "MATH_QUESTION",
  MATH_EXPLANATION: "MATH_EXPLANATION",
  MATH_PROBLEM_SOLVING: "MATH_PROBLEM_SOLVING",
  LEARNING_GUIDANCE: "LEARNING_GUIDANCE",
  FOLLOW_UP: "FOLLOW_UP",
  CASUAL_CONVERSATION: "CASUAL_CONVERSATION",
  OUT_OF_SCOPE_CAPABILITY: "OUT_OF_SCOPE_CAPABILITY",
  AMBIGUOUS_REQUEST: "AMBIGUOUS_REQUEST"
};

const MATH_TERMS_RE = /\b(aljabar|variabel|koefisien|konstanta|suku|sejenis|distributif|komutatif|asosiatif|persamaan|pertidaksamaan|linear|kuadrat|pangkat|eksponen|pecahan|desimal|persen|rasio|perbandingan|keliling|luas\s+(?:persegi|segitiga|lingkaran|bangun|kebun|taman|tanah|permukaan)|volume|segitiga|persegi|lingkaran|sudut|pythagoras|gradien|fungsi\s+(?:matematika|linear|kuadrat|[a-z]\()|himpunan|peluang|statistika|rata-rata|median|modus|matriks|logaritma|trigonometri|turunan|integral|aritmatika|geometri|bilangan|faktor|fpb|kpk|akar|kurung|hitungan|matematika|mtk|rumus|sederhanakan|jabarkan|faktorkan|substitusi|eliminasi)\b/i;

const EXPLANATION_RE = /\b(apa itu|apa arti|pengertian|definisi|maksud|mengapa|kenapa|jelaskan|jelasin|bedanya|perbedaan|bagaimana cara kerja|konsep|alasan|mengapa bisa|kok bisa)\b/i;

const SOLVE_RE = /\b(sederhanakan|hitung|hitunglah|selesaikan|tentukan|carilah|cari nilai|berapakah|berapa hasil|hasil dari|jabarkan|faktorkan|cek|periksa|koreksi|apakah jawaban|jawaban saya|jawabanku|langkahku|benarkah)\b/i;

const GUIDANCE_RE = /\b(petunjuk|hint|bingung mulai|mulai dari mana|cara belajar|tips|latihan soal|soal latihan|buatkan soal|kasih soal|beri soal|lebih sulit|lebih mudah|panduan|bimbing|langkah demi langkah|rmt|tahapan berpikir)\b/i;

const WEBSITE_GUIDE_RE = /\b(website ini|web ini|halaman apa saja|kenalan aljabar|soal literasi|menu apa|fitur|cara pakai|ubin aljabar|cara bersusun|contoh soal \d|kuis di mana|letak halaman)\b/i;

const CASUAL_RE = /^(halo+|hai+|hi+|hey+|p+|permisi|assalamualaikum|selamat (pagi|siang|sore|malam)|apa kabar|makasih|terima kasih|thanks|oke+|ok+|siap|mantap|keren|hebat|dadah|bye|sampai jumpa|kamu siapa|siapa kamu|siapa kak jihan|namamu siapa|apa kamu ai|kamu robot)\b[!.?,\s]*$/i;

const FOLLOW_UP_RE = /\b(itu|tadi|tersebut|sebelumnya|yang tadi|kenapa begitu|kok bisa begitu|mengapa begitu|contoh lain|contoh lainnya|lagi dong|lebih sederhana|lebih simpel|lebih singkat|lebih detail|kurang paham|belum paham|belum ngerti|maksudnya|lanjut|terus|bagian mana|ulangin|ulangi)\b/i;

const OUT_OF_SCOPE_REALTIME_RE = /\b(cuaca (hari ini|besok|sekarang)|prakiraan cuaca|harga (saham|emas|bitcoin|kripto) (hari ini|sekarang)|kurs (hari ini|sekarang)|berita (terbaru|hari ini)|skor (bola|pertandingan) (tadi malam|semalam|hari ini)|jam berapa sekarang|tanggal berapa sekarang|lokasi saya|di mana posisi saya)\b/i;

const OUT_OF_SCOPE_ACTION_RE = /\b(buka(kan)? (browser|internet|google|youtube|link|url|situs)|browsing|akses internet|searching di google|cari di internet sekarang|kirim (email|whatsapp|wa|pesan)|hapus file|jalankan (kode|script|program) di (laptop|komputer)|akses database|login ke akun)\b/i;

const AMBIGUOUS_STANDALONE_RE = /^(apa|itu|ini|tolong|bantu|bantu dong|bantuin|gimana|bagaimana|kenapa|mengapa|maksudnya|jelasin|jelaskan|cek|coba|hmm+|\?+|\.+|tes|test)$/i;

function detectResponseStyle(text, levelBantuan = 0) {
  const t = (text || "").toLowerCase();
  return {
    wantsFullAnswer: /\b(jawaban lengkap|langsung jawab|kasih tahu jawabannya|jawab langsung|jelaskan lengkap|penyelesaian lengkap|tuntaskan|sampai selesai)\b/i.test(t),
    wantsSteps: /\b(langkah demi langkah|step by step|caranya|cara mengerjakannya|uraikan langkah|tahapannya|prosesnya)\b/i.test(t),
    wantsHint: levelBantuan > 0 || /\b(petunjuk|hint|clue|bingung mulai|sedikit bantuan|arahan saja)\b/i.test(t),
    wantsVerification: /\b(tolong cek|cek langkah|periksa jawaban|apakah jawaban|jawabanku benar|langkahku benar|koreksi|salah di mana)\b/i.test(t),
    wantsSimpler: /\b(lebih sederhana|lebih simpel|bahasa sederhana|lebih mudah dipahami|anak smp|singkat saja|ringkas)\b/i.test(t),
    wantsMoreExample: /\b(contoh lain|contoh lainnya|kasih contoh|beri contoh|contoh lagi)\b/i.test(t),
    wantsHarderPractice: /\b(lebih sulit|lebih menantang|level tinggi|soal susah|tantangan)\b/i.test(t),
    wantsPractice: /\b(latihan soal|soal latihan|buatkan soal|kasih soal|beri soal|uji aku)\b/i.test(t)
  };
}

function classifyIntent({ text, history = [], levelBantuan = 0, quizContext = null }) {
  const clean = (text || "").trim();
  const hasHistory = Array.isArray(history) && history.some((m) => m.role === "assistant");
  const style = detectResponseStyle(clean, levelBantuan);
  const mathCandidates = extractMathCandidates(clean);
  const hasMathSyntax = mathCandidates.expressions.length > 0 || mathCandidates.equations.length > 0;
  const hasMathTerms = MATH_TERMS_RE.test(clean);
  const wordCount = clean.split(/\s+/).filter(Boolean).length;

  // 1. Out-of-scope capability (real-time internet / external actions)
  if (OUT_OF_SCOPE_REALTIME_RE.test(clean) || OUT_OF_SCOPE_ACTION_RE.test(clean)) {
    return {
      intent: INTENTS.OUT_OF_SCOPE_CAPABILITY,
      strategy: "honest_boundary",
      domain: "general",
      style,
      hasMathSyntax,
      confidence: 0.92
    };
  }

  // 2. Active quiz / literacy question context
  const mentionsQuiz = /\b(kuis|soal|nomor\s*\d+|jawaban|pilihan|bantu)\b/i.test(clean);
  if (quizContext && quizContext.active) {
    if (!quizContext.verifiedAnswered && (levelBantuan > 0 || style.wantsHint || mentionsQuiz || hasMathSyntax || hasMathTerms)) {
      return {
        intent: levelBantuan > 0 || style.wantsHint ? INTENTS.LEARNING_GUIDANCE : INTENTS.MATH_QUESTION,
        strategy: "quiz_guided_hint",
        domain: "math",
        style,
        hasMathSyntax,
        confidence: 0.95
      };
    }
    if (quizContext.verifiedAnswered && (mentionsQuiz || hasMathSyntax || hasMathTerms || FOLLOW_UP_RE.test(clean))) {
      return {
        intent: INTENTS.MATH_EXPLANATION,
        strategy: "quiz_post_discussion",
        domain: "math",
        style,
        hasMathSyntax,
        confidence: 0.94
      };
    }
  }

  // 3. Ambiguous / underspecified short input
  if (!hasMathSyntax && (AMBIGUOUS_STANDALONE_RE.test(clean) || (wordCount <= 2 && clean.length <= 12 && !CASUAL_RE.test(clean) && !hasHistory))) {
    // Wait: "apa itu?" with history is FOLLOW_UP; without history it's AMBIGUOUS_REQUEST
    if (hasHistory && FOLLOW_UP_RE.test(clean)) {
      return inferFollowUp({ clean, history, style, hasMathSyntax, hasMathTerms });
    }
    return {
      intent: INTENTS.AMBIGUOUS_REQUEST,
      strategy: "clarify",
      domain: "general",
      style,
      hasMathSyntax: false,
      confidence: 0.88
    };
  }

  // 4. Casual conversation (greetings, thanks, identity small talk)
  if (CASUAL_RE.test(clean) && !hasMathSyntax) {
    return {
      intent: INTENTS.CASUAL_CONVERSATION,
      strategy: "casual_natural",
      domain: "general",
      style,
      hasMathSyntax: false,
      confidence: 0.92
    };
  }

  // 5. Follow-up detection (uses conversation history + referential / elliptical markers)
  const isLikelyFollowUp =
    hasHistory &&
    !hasMathSyntax &&
    (FOLLOW_UP_RE.test(clean) ||
      (wordCount <= 8 && /^(kenapa|mengapa|kok|terus|lalu|maksudnya|bagaimana dengan|kalau)\b/i.test(clean)));

  if (isLikelyFollowUp && !WEBSITE_GUIDE_RE.test(clean)) {
    return inferFollowUp({ clean, history, style, hasMathSyntax, hasMathTerms });
  }

  // 6. Learning guidance (hints, study strategies, practice generation, website navigation)
  if (levelBantuan > 0 || GUIDANCE_RE.test(clean) || WEBSITE_GUIDE_RE.test(clean)) {
    const recentText = (history || []).slice(-4).map((m) => m.content || "").join(" ");
    const historyMath = MATH_TERMS_RE.test(recentText) ||
      extractMathCandidates(recentText).expressions.length > 0 ||
      extractMathCandidates(recentText).equations.length > 0;
    const domain = levelBantuan > 0 || hasMathSyntax || hasMathTerms || WEBSITE_GUIDE_RE.test(clean) ||
      (quizContext && quizContext.active) || historyMath ||
      /\b(soal|latihan|pelajaran|belajar)\b/i.test(clean)
      ? "math"
      : "general";
    return {
      intent: INTENTS.LEARNING_GUIDANCE,
      strategy: domain === "math" ? "adaptive_tutor" : "general_guidance",
      domain,
      style,
      hasMathSyntax,
      confidence: 0.88
    };
  }

  // 7. Math conceptual explanation vs problem solving
  if ((hasMathSyntax || hasMathTerms) && EXPLANATION_RE.test(clean) && !SOLVE_RE.test(clean)) {
    return {
      intent: INTENTS.MATH_EXPLANATION,
      strategy: "hybrid_explain",
      domain: "math",
      style,
      hasMathSyntax,
      confidence: 0.91
    };
  }

  if (hasMathSyntax && (SOLVE_RE.test(clean) || !EXPLANATION_RE.test(clean))) {
    if (/^(kenapa|mengapa|kok|jelaskan|apa alasan)/i.test(clean) && !style.wantsVerification) {
      return {
        intent: INTENTS.MATH_EXPLANATION,
        strategy: "hybrid_explain",
        domain: "math",
        style,
        hasMathSyntax,
        confidence: 0.9
      };
    }
    return {
      intent: INTENTS.MATH_PROBLEM_SOLVING,
      strategy: style.wantsVerification ? "verify_student_work" : (style.wantsHint ? "guided_socratic" : "hybrid_solve"),
      domain: "math",
      style,
      hasMathSyntax,
      confidence: 0.93
    };
  }

  if (style.wantsVerification && (hasMathTerms || hasHistory)) {
    return {
      intent: INTENTS.MATH_PROBLEM_SOLVING,
      strategy: "verify_student_work",
      domain: "math",
      style,
      hasMathSyntax,
      confidence: 0.87
    };
  }

  // 9. Other math questions
  if (hasMathTerms || hasMathSyntax) {
    return {
      intent: INTENTS.MATH_QUESTION,
      strategy: "hybrid_explain",
      domain: "math",
      style,
      hasMathSyntax,
      confidence: 0.84
    };
  }

  // 10. General Knowledge & General AI tasks (science, history, tech, writing, summarizing, etc.)
  return {
    intent: INTENTS.GENERAL_KNOWLEDGE,
    strategy: "general_assistant",
    domain: "general",
    style,
    hasMathSyntax: false,
    confidence: 0.86
  };
}

function inferFollowUp({ clean, history, style, hasMathSyntax, hasMathTerms }) {
  // Check recent turns to see whether active context is math or general
  const recentText = history.slice(-4).map((m) => m.content || "").join(" ");
  const prevHasMath = hasMathTerms || MATH_TERMS_RE.test(recentText) ||
    extractMathCandidates(recentText).expressions.length > 0 ||
    extractMathCandidates(recentText).equations.length > 0;

  return {
    intent: INTENTS.FOLLOW_UP,
    strategy: prevHasMath ? "follow_up_math" : "follow_up_general",
    domain: prevHasMath ? "math" : "general",
    style,
    hasMathSyntax,
    confidence: 0.89
  };
}

module.exports = {
  INTENTS,
  classifyIntent,
  detectResponseStyle
};
