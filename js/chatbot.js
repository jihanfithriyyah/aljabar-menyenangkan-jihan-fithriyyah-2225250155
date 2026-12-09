/* =========================================================
   CHATBOT "TANYA KAK JIHAN" — KAK JIHAN AI 3.0
   General-Purpose AI Assistant + Mathematics Tutor.
   API Key TIDAK ada di sini; browser hanya menghubungi /api/chat.
   Zero eval() / Function(). Safe Markdown & LaTeX renderer.
   ========================================================= */

const ALAMAT_BACKEND = "";
const API_CHAT = ALAMAT_BACKEND ? ALAMAT_BACKEND.replace(/\/+$/, "") + "/api/chat" : "/api/chat";

(function () {
  const NAMA_HALAMAN = {
    "index.html": "Beranda",
    "kenalan.html": "Kenalan Aljabar",
    "metode.html": "Metode Penyederhanaan",
    "contoh.html": "Contoh Soal",
    "kuis.html": "Kuis",
    "literasi.html": "Soal Literasi"
  };
  const halaman = NAMA_HALAMAN[location.pathname.split("/").pop() || "index.html"] || "Beranda";
  const TAHAP = {
    1: "Tahap 1 · Pengembangan Kognitif",
    2: "Tahap 2 · Membangun Konsep",
    3: "Tahap 3 · Menerapkan & Refleksi"
  };

  // ---------- Bangun tampilan ----------
  const wadah = document.createElement("div");
  wadah.className = "cb";
  wadah.innerHTML = `
    <button class="cb-tombol" aria-label="Buka chat Tanya Kak Jihan">
      <span class="cb-tombol-ikon">KJ</span><span class="cb-tombol-teks">Tanya Kak Jihan</span>
    </button>
    <section class="cb-jendela" role="dialog" aria-label="Chat Tanya Kak Jihan" hidden>
      <header class="cb-kepala">
        <span class="cb-avatar">KJ</span>
        <div class="cb-judul">
          <b>Kak Jihan</b>
          <small>Asisten AI &amp; Tutor Matematika</small>
        </div>
        <button class="cb-reset" type="button" title="Mulai percakapan baru" aria-label="Percakapan baru">↻</button>
        <button class="cb-tutup" type="button" aria-label="Tutup chat">✕</button>
      </header>
      <div class="cb-tahap">
        <span data-t="1">1</span><span data-t="2">2</span><span data-t="3">3</span>
        <em>Siap membantu belajar &amp; tanya jawab umum</em>
      </div>
      <div class="cb-demo-banner" hidden>
        Mode Demo Offline aktif — server AI tidak terhubung. Jawaban terbatas pada materi dasar aljabar (bukan jawaban AI Google Gemini).
      </div>
      <div class="cb-isi" aria-live="polite"></div>
      <div class="cb-cepat">
        <button type="button" data-cepat="mulai">Aku bingung mulai dari mana</button>
        <button type="button" data-cepat="petunjuk">Minta petunjuk</button>
        <button type="button" data-cepat="cek">Cek langkahku</button>
        <button type="button" data-cepat="ide">Ide pertanyaan</button>
      </div>
      <form class="cb-form">
        <textarea rows="1" maxlength="2000" placeholder="Tanya apa saja atau tulis soal/langkahmu…"></textarea>
        <button type="submit" aria-label="Kirim">➤</button>
      </form>
      <p class="cb-galat"></p>
    </section>`;
  document.body.appendChild(wadah);

  const tombolBuka = wadah.querySelector(".cb-tombol");
  const jendela = wadah.querySelector(".cb-jendela");
  const isi = wadah.querySelector(".cb-isi");
  const form = wadah.querySelector(".cb-form");
  const kolom = form.querySelector("textarea");
  const tombolKirim = form.querySelector('button[type="submit"]');
  const galat = wadah.querySelector(".cb-galat");
  const penandaTahap = wadah.querySelector(".cb-tahap");
  const subJudul = wadah.querySelector(".cb-kepala small");
  const demoBanner = wadah.querySelector(".cb-demo-banner");
  const tombolReset = wadah.querySelector(".cb-reset");

  let riwayat = [];
  let ringkasanKonteks = "";
  let levelBantuan = 0;
  let sibuk = false;
  let modeDemo = false;

  // ---------- Sanitasi & Rendering Markdown + LaTeX Aman ----------
  function amankan(t) {
    return String(t || "").replace(/[&<>"]/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"
    }[c]));
  }

  function formatLatexIsi(rawEscaped) {
    let s = rawEscaped;
    // \frac{a}{b} (satu tingkat sederhana)
    s = s.replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '<span class="cb-frac"><span class="cb-frac-num">$1</span><span class="cb-frac-den">$2</span></span>');
    s = s.replace(/\\sqrt\s*\{([^{}]+)\}/g, "√($1)");
    s = s
      .replace(/\\times/g, "×")
      .replace(/\\cdot/g, "·")
      .replace(/\\div/g, "÷")
      .replace(/\\pm/g, "±")
      .replace(/\\le/g, "≤")
      .replace(/\\ge/g, "≥")
      .replace(/\\ne/g, "≠")
      .replace(/\\approx/g, "≈")
      .replace(/\\rightarrow|\\to/g, "→")
      .replace(/\\left|\\right/g, "")
      .replace(/\\text\s*\{([^{}]+)\}/g, "$1")
      .replace(/\^\{([^{}]+)\}/g, "<sup>$1</sup>")
      .replace(/\^(\d+)/g, "<sup>$1</sup>")
      .replace(/_\{([^{}]+)\}/g, "<sub>$1</sub>")
      .replace(/_(\d+)/g, "<sub>$1</sub>");
    return s;
  }

  function formatInline(rawEscaped, codePlaceholders) {
    let s = rawEscaped;

    // Lindungi blok LaTeX display & inline terlebih dahulu
    const mathTokens = [];
    const simpanMath = (html) => {
      const idx = mathTokens.length;
      mathTokens.push(html);
      return `@@MATH${idx}@@`;
    };

    s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => simpanMath(`<div class="cb-math-block">${formatLatexIsi(m.trim())}</div>`));
    s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => simpanMath(`<div class="cb-math-block">${formatLatexIsi(m.trim())}</div>`));
    s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => simpanMath(`<span class="cb-math-inline">${formatLatexIsi(m.trim())}</span>`));
    s = s.replace(/(^|[^\\])\$([^\n$]{1,160}?)\$/g, (_, pre, m) => `${pre}${simpanMath(`<span class="cb-math-inline">${formatLatexIsi(m.trim())}</span>`)}`);

    // Bold & Italic
    s = s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    s = s.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, "$1<em>$2</em>");

    // Link internal website yang aman (.html)
    s = s.replace(/\[([^\]]+)\]\(([a-z0-9_-]+\.html)\)/gi, '<a href="$2" class="cb-link">$1 →</a>');

    // Kembalikan math & code tokens
    s = s.replace(/@@MATH(\d+)@@/g, (_, i) => mathTokens[Number(i)] || "");
    s = s.replace(/@@CODE(\d+)@@/g, (_, i) => codePlaceholders[Number(i)] || "");
    return s;
  }

  function format(teks) {
    const escaped = amankan(teks);
    const codePlaceholders = [];
    const simpanCode = (html) => {
      const idx = codePlaceholders.length;
      codePlaceholders.push(html);
      return `@@CODE${idx}@@`;
    };

    // Ekstrak code block ```...``` dan inline code `...`
    let pre = escaped.replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, (_, code) =>
      simpanCode(`<pre class="cb-pre"><code>${code.trim()}</code></pre>`)
    );
    pre = pre.replace(/`([^`\n]+)`/g, (_, eks) => {
      const tampakAljabar = /^[0-9a-zA-Z+\-−–×*÷:/^().\s=]+$/.test(eks) && /[a-z]/i.test(eks) && !/[a-z]{4,}/i.test(eks);
      const rapi = eks.replace(/-/g, "−").replace(/\*/g, "×");
      if (tampakAljabar && typeof warnai === "function") {
        return simpanCode(`<span class="cb-eks">${warnai(rapi)}</span>`);
      }
      return simpanCode(`<code>${eks}</code>`);
    });

    // Proses baris menjadi paragraf, heading, dan daftar
    const lines = pre.split(/\r?\n/);
    const out = [];
    let listType = null; // "ul" | "ol"

    const closeList = () => {
      if (listType) {
        out.push(`</${listType}>`);
        listType = null;
      }
    };

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        closeList();
        continue;
      }
      const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
      if (ulMatch) {
        if (listType !== "ul") {
          closeList();
          listType = "ul";
          out.push('<ul class="cb-list">');
        }
        out.push(`<li>${formatInline(ulMatch[1], codePlaceholders)}</li>`);
        continue;
      }
      const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
      if (olMatch) {
        if (listType !== "ol") {
          closeList();
          listType = "ol";
          out.push('<ol class="cb-list">');
        }
        out.push(`<li>${formatInline(olMatch[1], codePlaceholders)}</li>`);
        continue;
      }
      closeList();
      const hMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
      if (hMatch) {
        out.push(`<div class="cb-heading">${formatInline(hMatch[1], codePlaceholders)}</div>`);
      } else {
        out.push(`<p>${formatInline(trimmed, codePlaceholders)}</p>`);
      }
    }
    closeList();
    return out.join("");
  }

  function tambahPesan(role, teks, extraClass = "") {
    const el = document.createElement("div");
    el.className = `cb-pesan ${role === "user" ? "saya" : "kj"} ${extraClass}`.trim();
    el.innerHTML = format(teks);
    isi.appendChild(el);
    isi.scrollTop = isi.scrollHeight;
    return el;
  }

  function aturTahap(n, domain = "math") {
    if (domain === "general" || !n) {
      penandaTahap.querySelectorAll("span").forEach((s) => s.classList.remove("aktif"));
      penandaTahap.querySelector("em").textContent = "Mode Asisten Umum · Siap menjawab berbagai topik";
      return;
    }
    penandaTahap.querySelectorAll("span").forEach((s) => s.classList.toggle("aktif", Number(s.dataset.t) <= n));
    penandaTahap.querySelector("em").textContent = TAHAP[n] || "Tahapan berpikir RMT";
  }

  function setModeDemo(aktif) {
    modeDemo = Boolean(aktif);
    demoBanner.hidden = !modeDemo;
    subJudul.textContent = modeDemo
      ? "Mode Demo Offline (Tanpa AI Server)"
      : "Asisten AI & Tutor Matematika";
  }

  function namaSiswa() {
    try { return localStorage.getItem("namaSiswaAljabar") || ""; } catch (e) { return ""; }
  }

  /* =========================================================
     PARSER & EVALUATOR MATEMATIKA AMAN (TANPA eval / Function)
     Untuk verifikasi offline mode demo saja.
     ========================================================= */
  let soalDemo = "";
  let tahapDemo = 0;

  function safeParseAndEval(raw, env) {
    const norm = String(raw || "")
      .replace(/[−–—]/g, "-")
      .replace(/×/g, "*")
      .replace(/[÷:]/g, "/")
      .replace(/(\d),(\d)/g, "$1.$2")
      .replace(/\s+/g, "");
    if (!norm || !/^[0-9a-zA-Z+\-*/().^]+$/.test(norm)) return NaN;

    const tokens = [];
    let i = 0;
    while (i < norm.length) {
      const ch = norm[i];
      if ((ch >= "0" && ch <= "9") || ch === ".") {
        let num = "";
        while (i < norm.length && ((norm[i] >= "0" && norm[i] <= "9") || norm[i] === ".")) num += norm[i++];
        const v = Number(num);
        if (!Number.isFinite(v)) return NaN;
        tokens.push({ t: "N", v });
        continue;
      }
      if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) {
        tokens.push({ t: "V", v: ch.toLowerCase() });
        i++;
        continue;
      }
      if ("+-*/^()".includes(ch)) {
        tokens.push({ t: ch, v: ch });
        i++;
        continue;
      }
      return NaN;
    }

    // Sisipkan perkalian implisit
    const full = [];
    for (let k = 0; k < tokens.length; k++) {
      const a = tokens[k];
      full.push(a);
      const b = tokens[k + 1];
      if (!b) continue;
      const l = a.t === "N" || a.t === "V" || a.t === ")";
      const r = b.t === "V" || b.t === "(" || (b.t === "N" && a.t === ")");
      if (l && r) full.push({ t: "*", v: "*" });
    }

    let pos = 0;
    const peek = () => full[pos] || null;
    const eat = () => full[pos++];
    const expr = () => {
      let v = term();
      while (peek() && (peek().t === "+" || peek().t === "-")) {
        const op = eat().t;
        const r = term();
        v = op === "+" ? v + r : v - r;
      }
      return v;
    };
    const term = () => {
      let v = unary();
      while (peek() && (peek().t === "*" || peek().t === "/")) {
        const op = eat().t;
        const r = unary();
        if (op === "/" && Math.abs(r) < 1e-12) return NaN;
        v = op === "*" ? v * r : v / r;
      }
      return v;
    };
    const unary = () => {
      if (peek() && (peek().t === "+" || peek().t === "-")) {
        const op = eat().t;
        const r = unary();
        return op === "-" ? -r : r;
      }
      return power();
    };
    const power = () => {
      const b = primary();
      if (peek() && peek().t === "^") {
        eat();
        return Math.pow(b, unary());
      }
      return b;
    };
    const primary = () => {
      const tk = peek();
      if (!tk) return NaN;
      if (tk.t === "N") { eat(); return tk.v; }
      if (tk.t === "V") { eat(); return Object.prototype.hasOwnProperty.call(env, tk.v) ? env[tk.v] : 2.5; }
      if (tk.t === "(") {
        eat();
        const v = expr();
        if (!peek() || peek().t !== ")") return NaN;
        eat();
        return v;
      }
      return NaN;
    };

    const res = expr();
    return pos === full.length ? res : NaN;
  }

  function setaraAman(t1, t2) {
    const titikUji = [
      { x: 2, y: 3, a: 5, b: 7, p: 11 },
      { x: -3, y: 5, a: 2, b: -4, p: 3 },
      { x: 7, y: -2, a: -3, b: 6, p: -5 },
      { x: 0, y: 4, a: 1, b: 2, p: 7 },
      { x: 11, y: 13, a: 4, b: -1, p: 2 }
    ];
    for (const env of titikUji) {
      const h1 = safeParseAndEval(t1, env);
      const h2 = safeParseAndEval(t2, env);
      if (!Number.isFinite(h1) || !Number.isFinite(h2)) return null;
      if (Math.abs(h1 - h2) > 1e-9) return false;
    }
    return true;
  }

  function ambilBentuk(teks) {
    const bersih = teks.replace(/[a-z]{3,}/gi, "|");
    const cocok = bersih.match(/[0-9a-zA-Z+\-−–×*/().^\s]{3,}/g) || [];
    return cocok
      .map((c) => c.trim())
      .filter((c) => !Number.isNaN(safeParseAndEval(c, { x: 2, y: 3, a: 4, b: 5, p: 6 })) && /[+\-−–(]/.test(c))
      .sort((a, b) => b.length - a.length)[0] || "";
  }

  const tulis = (t) => "`" + t.trim().replace(/-/g, "−") + "`";

  const BANK_DEMO = [
    { kata: ["variabel"], jawab: "[TAHAP:1]\nVariabel adalah huruf yang mewakili bilangan yang belum diketahui, misalnya `x`, `y`, atau `a`.\nPada `3x + 2y − 5`, variabelnya adalah `x` dan `y`." },
    { kata: ["koefisien"], jawab: "[TAHAP:1]\nKoefisien adalah angka di depan variabel. Pada `7x`, koefisiennya 7. Pada `x`, koefisiennya 1." },
    { kata: ["konstanta"], jawab: "[TAHAP:1]\nKonstanta adalah suku berupa angka tanpa variabel (tandanya ikut). Pada `4x + 2y − 9`, konstantanya −9." },
    { kata: ["suku sejenis", "tidak sejenis", "5xy"], jawab: "[TAHAP:2]\nSuku sejenis memiliki variabel dan pangkat yang sama persis. Suku `3x` dan `2y` berbeda variabel, sehingga tidak bisa digabung menjadi `5xy`." },
    { kata: ["distributif", "buka kurung", "membuka kurung"], jawab: "[TAHAP:2]\nSifat distributif mengalikan angka di depan kurung ke setiap suku di dalam kurung: `a(b + c) = ab + ac`. Contoh: `2(3x + 4) = 6x + 8`." },
    { kata: ["halaman apa saja", "isi website", "menu apa"], jawab: "[TAHAP:1]\nWebsite ini berisi 6 halaman: **Beranda**, **Kenalan Aljabar**, **Metode**, **Contoh Soal**, **Kuis**, dan **Soal Literasi**." }
  ];

  function balasDemoTerbatas(teks, alasanServer) {
    const bentuk = ambilBentuk(teks);
    const isCek = /^Tolong cek langkahku:/i.test(teks);

    if (isCek && soalDemo && bentuk) {
      const hasil = setaraAman(soalDemo, bentuk);
      if (hasil === true) {
        return `[Mode Demo Offline]\nLangkah ${tulis(bentuk)} konsisten secara numerik dengan ${tulis(soalDemo)}.\n*(Catatan: Server AI sedang tidak terhubung: ${alasanServer}.)*`;
      }
      if (hasil === false) {
        return `[Mode Demo Offline]\nLangkah ${tulis(bentuk)} belum setara dengan ${tulis(soalDemo)}. Periksa kembali tanda kurung dan penggabungan suku sejenis.\n*(Catatan: Server AI sedang tidak terhubung: ${alasanServer}.)*`;
      }
    }

    if (bentuk && /\b(sederhanakan|hitung|cek|langkah)\b/i.test(teks)) {
      soalDemo = bentuk;
      return `[Mode Demo Offline]\nAku mencatat ekspresi ${tulis(bentuk)} untuk latihan dasar offline. Tulis langkah penyederhanaanmu lalu klik **Cek langkahku**.\n*(Catatan: Untuk penjelasan AI lengkap, layanan server Google Gemini harus terhubung. Alasan: ${alasanServer})*`;
    }

    const low = teks.toLowerCase();
    const cocok = BANK_DEMO.find((b) => b.kata.some((k) => low.includes(k)));
    if (cocok) {
      return `[Mode Demo Offline]\n${cocok.jawab.replace(/^\[TAHAP:\d\]\s*/i, "")}\n*(Catatan: Respons ini berasal dari Mode Demo Offline terbatas karena server AI sedang tidak dapat dihubungi.)*`;
    }

    // Untuk pertanyaan pengetahuan umum / bebas saat server AI offline: jujur, jangan berpura-pura!
    return `Maaf, layanan AI Kak Jihan (Google Gemini) sedang tidak dapat dihubungi (${alasanServer}).\n\nSaat ini sistem berada dalam **Mode Demo Offline** yang hanya mendukung pengecekan langkah dasar aljabar dan ringkasan istilah di website. Untuk menjawab pertanyaan pengetahuan umum atau pembahasan soal lengkap, pastikan server berjalan dengan koneksi & \`GEMINI_API_KEY\` yang aktif.`;
  }

  // ---------- Kirim ke backend ----------
  function sesuaikanTinggiKolom() {
    kolom.style.height = "auto";
    kolom.style.height = Math.min(kolom.scrollHeight, 120) + "px";
  }

  function ambilClientKey() {
    try {
      let k = localStorage.getItem("aljabarClientKey");
      if (!k) {
        k = (window.crypto && typeof window.crypto.randomUUID === "function")
          ? window.crypto.randomUUID()
          : ("ck-" + Math.random().toString(36).slice(2) + Date.now().toString(36));
        localStorage.setItem("aljabarClientKey", k);
      }
      return k;
    } catch (e) {
      return "";
    }
  }

  function ambilConvId() {
    try { return sessionStorage.getItem("aljabarConvId") || ""; } catch (e) { return ""; }
  }

  function simpanConvId(id) {
    try {
      if (id) sessionStorage.setItem("aljabarConvId", id);
      else sessionStorage.removeItem("aljabarConvId");
    } catch (e) {}
  }

  let conversationId = ambilConvId();

  async function kirim(teks) {
    if (sibuk) return;
    teks = (teks || "").trim();
    if (!teks) {
      galat.textContent = "Tulis pertanyaanmu dulu, ya.";
      return;
    }

    galat.textContent = "";
    sibuk = true;
    tombolKirim.disabled = true;
    tambahPesan("user", teks);
    riwayat.push({ role: "user", content: teks });
    kolom.value = "";
    sesuaikanTinggiKolom();

    const mengetik = tambahPesan("assistant", "Kak Jihan sedang berpikir…", "mengetik");

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    try {
      const r = await fetch(API_CHAT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          pesan: riwayat.slice(-14),
          ringkasan: ringkasanKonteks,
          conversationId: conversationId || undefined,
          clientKey: ambilClientKey(),
          halaman,
          namaSiswa: namaSiswa(),
          levelBantuan,
          quizToken: window.quizSessionToken || "",
          konteksKuis: window.konteksKuis || null
        })
      });
      clearTimeout(timeoutId);

      const data = await r.json().catch(() => ({}));

      // Error klien/validasi/rate-limit: tampilkan error jujur TANPA masuk mode demo
      if (r.status === 400 || r.status === 403 || r.status === 413 || r.status === 429) {
        mengetik.remove();
        riwayat.pop();
        galat.textContent = data.error || "Permintaan tidak dapat diproses.";
        return;
      }

      // Error server/provider AI (401/402/404/500/502/503/504): tampilkan pesan error jujur TANPA berubah ke Mode Demo
      if (!r.ok) {
        if (modeDemo) setModeDemo(false);
        riwayat.pop();
        const pesanError = data.error || `Layanan AI gagal merespons (HTTP ${r.status}).`;
        mengetik.classList.remove("mengetik");
        mengetik.classList.add("cb-error-msg");
        mengetik.innerHTML = format(`⚠️ ${pesanError}`);
        galat.textContent = pesanError;
        return;
      }

      if (!data.balasan) {
        riwayat.pop();
        const pesanKosong = "Layanan AI mengembalikan respons kosong. Coba kirim ulang pertanyaanmu, ya.";
        mengetik.classList.remove("mengetik");
        mengetik.classList.add("cb-error-msg");
        mengetik.innerHTML = format(`⚠️ ${pesanKosong}`);
        galat.textContent = pesanKosong;
        return;
      }

      if (modeDemo) setModeDemo(false);
      if (data.conversationId) {
        conversationId = data.conversationId;
        simpanConvId(conversationId);
      }

      let balasan = data.balasan;
      if (data.meta && typeof data.meta.summary === "string") {
        ringkasanKonteks = data.meta.summary;
      }

      const domain = data.meta?.domain || "math";
      const tahapMatch = balasan.match(/\[TAHAP\s*:\s*([123])\]/i);
      const tahap = data.tahap || (tahapMatch ? Number(tahapMatch[1]) : null);
      balasan = balasan
        .replace(/^[ \t]*\[TAHAP\s*:\s*\d+\][ \t]*(?:\r?\n)?/gim, "")
        .replace(/[ \t]+\[TAHAP\s*:\s*\d+\][ \t]+/gi, " ")
        .replace(/[ \t]*\[TAHAP\s*:\s*\d+\][ \t]*/gi, "")
        .trim();

      aturTahap(tahap, domain);
      mengetik.classList.remove("mengetik");
      mengetik.innerHTML = format(balasan);
      riwayat.push({ role: "assistant", content: balasan });
    } catch (e) {
      clearTimeout(timeoutId);
      if (e && e.name === "AbortError") {
        riwayat.pop();
        const pesanTimeout = "Waktu tunggu ke server AI habis (timeout). Silakan coba kirim ulang pertanyaanmu.";
        mengetik.classList.remove("mengetik");
        mengetik.classList.add("cb-error-msg");
        mengetik.innerHTML = format(`⚠️ ${pesanTimeout}`);
        galat.textContent = pesanTimeout;
        return;
      }

      // Mode Demo Offline hanya aktif ketika koneksi ke backend benar-benar putus/offline
      const alasan = e?.message || "koneksi ke server gagal";
      setModeDemo(true);
      const balasanDemo = balasDemoTerbatas(teks, alasan);
      aturTahap(null, "general");
      mengetik.classList.remove("mengetik");
      mengetik.classList.add("cb-demo-msg");
      mengetik.innerHTML = format(balasanDemo);
      riwayat.push({ role: "assistant", content: balasanDemo });
    } finally {
      sibuk = false;
      tombolKirim.disabled = false;
      isi.scrollTop = isi.scrollHeight;
    }
  }

  // ---------- Tombol bantuan bertingkat ----------
  const PESAN_CEPAT = {
    mulai: () => {
      levelBantuan = Math.max(levelBantuan, 1);
      return "Aku bingung mau mulai dari mana.";
    },
    petunjuk: () => {
      levelBantuan = Math.min(levelBantuan + 1, 3);
      return `Aku minta petunjuk (bantuan level ${levelBantuan}).`;
    },
    cek: () => {
      const langkah = kolom.value.trim();
      if (!langkah) {
        galat.textContent = "Ketik langkahmu di kolom bawah dulu, lalu klik 'Cek langkahku' (atau langsung kirim dengan Enter).";
        kolom.focus();
        return null;
      }
      return "Tolong cek langkahku: " + langkah;
    }
  };

  const IDE = [
    "Apa perbedaan AI dan machine learning?",
    "Bagaimana cara kerja internet?",
    "Apa itu demokrasi?",
    "Apa itu suku sejenis?",
    "Kenapa 3x + 2y tidak bisa menjadi 5xy?",
    "Sederhanakan 3x + 2x − 4",
    "Hitung 2(3x + 4)",
    "Selesaikan 3x + 5 = 20",
    "Kenapa minus kali minus jadi plus?",
    "Beri aku soal latihan"
  ];

  function tampilIde() {
    const el = tambahPesan("assistant", "Pilih salah satu contoh pertanyaan ini, atau tulis pertanyaanmu sendiri (materi sekolah maupun pengetahuan umum):");
    const grup = document.createElement("div");
    grup.className = "cb-ide";
    IDE.forEach((q) => {
      const t = document.createElement("button");
      t.type = "button";
      t.textContent = q;
      t.addEventListener("click", () => kirim(q));
      grup.appendChild(t);
    });
    el.appendChild(grup);
    isi.scrollTop = isi.scrollHeight;
  }

  wadah.querySelectorAll("[data-cepat]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.cepat === "ide") { tampilIde(); return; }
    const pesan = PESAN_CEPAT[b.dataset.cepat]();
    if (pesan) kirim(pesan);
  }));

  function tampilSapaanAwal() {
    const nama = namaSiswa().split(" ")[0];
    tambahPesan(
      "assistant",
      `Halo${nama ? ", " + nama : ""}! Aku **Kak Jihan**, asisten AI sekaligus tutor matematikamu.\n\nKamu bisa bertanya **apa saja** — mulai dari pengetahuan umum (sains, teknologi, sejarah, penulisan) hingga belajar matematika & aljabar langkah demi langkah. Klik **Ide pertanyaan** atau langsung ketik pertanyaanmu!`
    );
    aturTahap(null, "general");
  }

  function resetPercakapan() {
    if (sibuk) return;
    riwayat = [];
    ringkasanKonteks = "";
    conversationId = "";
    simpanConvId("");
    levelBantuan = 0;
    soalDemo = "";
    tahapDemo = 0;
    galat.textContent = "";
    isi.innerHTML = "";
    setModeDemo(false);
    tampilSapaanAwal();
  }

  // ---------- Buka / tutup ----------
  function buka() {
    jendela.hidden = false;
    tombolBuka.hidden = true;
    if (!isi.children.length) {
      tampilSapaanAwal();
    }
    kolom.focus();
  }

  tombolBuka.addEventListener("click", buka);
  tombolReset.addEventListener("click", resetPercakapan);
  wadah.querySelector(".cb-tutup").addEventListener("click", () => {
    jendela.hidden = true;
    tombolBuka.hidden = false;
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    kirim(kolom.value);
  });
  kolom.addEventListener("input", () => {
    galat.textContent = "";
    sesuaikanTinggiKolom();
  });
  kolom.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      kirim(kolom.value);
    }
  });

  window.bukaChatKakJihan = function (pesan, ekspresi) {
    buka();
    soalDemo = ekspresi || "";
    tahapDemo = ekspresi ? 1 : 0;
    levelBantuan = 0;
    if (pesan) kirim(pesan);
  };

  window.addEventListener("soal-berganti", () => { levelBantuan = 0; });
})();
