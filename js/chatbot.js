/* =========================================================
   CHATBOT "TANYA KAK JIHAN" (DeepSeek)
   Jendela chat ini ada di semua halaman.
   API Key TIDAK ada di sini; browser hanya menghubungi backend /api/chat.
   ========================================================= */

/* Alamat backend.
   - Di laptop (node server.js) dan di Netlify: biarkan "/api/chat".
   - Jika website dibuka dari GitHub Pages, isi ALAMAT_NETLIFY dengan link Netlify-mu,
     misalnya "https://aljabar-menyenangkan-kakjihan.netlify.app" */
const ALAMAT_NETLIFY = "";
const API_CHAT = location.hostname.endsWith("github.io") && ALAMAT_NETLIFY
  ? ALAMAT_NETLIFY + "/api/chat"
  : "api/chat";

(function () {
  const NAMA_HALAMAN = {
    "index.html": "Beranda", "kenalan.html": "Kenalan Aljabar", "metode.html": "Metode Penyederhanaan",
    "contoh.html": "Contoh Soal", "kuis.html": "Kuis"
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
        <div><b>Kak Jihan</b><small>Asisten belajar aljabar</small></div>
        <button class="cb-tutup" aria-label="Tutup chat">✕</button>
      </header>
      <div class="cb-tahap">
        <span data-t="1">1</span><span data-t="2">2</span><span data-t="3">3</span>
        <em>Tahapan berpikir RMT</em>
      </div>
      <div class="cb-isi" aria-live="polite"></div>
      <div class="cb-cepat">
        <button data-cepat="mulai">Aku bingung mulai dari mana</button>
        <button data-cepat="petunjuk">Minta petunjuk</button>
        <button data-cepat="cek">Cek langkahku</button>
      </div>
      <form class="cb-form">
        <textarea rows="1" maxlength="600" placeholder="Tulis pertanyaan atau langkahmu…"></textarea>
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
  const galat = wadah.querySelector(".cb-galat");
  const penandaTahap = wadah.querySelector(".cb-tahap");

  let riwayat = [];       // { role, content }
  let levelBantuan = 0;   // 0–3: makin tinggi makin banyak bantuan
  let sibuk = false;

  // ---------- Tampilan pesan ----------
  function amankan(t) {
    return t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  // Bentuk aljabar di antara `...` diberi warna suku sejenis (pakai fungsi warnai dari script.js)
  function format(teks) {
    let h = amankan(teks);
    h = h.replace(/`([^`]+)`/g, (_, eks) => {
      const rapi = eks.replace(/-/g, "−").replace(/\*/g, "×");
      return typeof warnai === "function"
        ? `<span class="cb-eks">${warnai(rapi)}</span>`
        : `<code>${rapi}</code>`;
    });
    h = h.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    h = h.replace(/\n/g, "<br>");
    return h;
  }

  function tambahPesan(role, teks) {
    const el = document.createElement("div");
    el.className = `cb-pesan ${role === "user" ? "saya" : "kj"}`;
    el.innerHTML = format(teks);
    isi.appendChild(el);
    isi.scrollTop = isi.scrollHeight;
    return el;
  }

  function aturTahap(n) {
    penandaTahap.querySelectorAll("span").forEach((s) => s.classList.toggle("aktif", Number(s.dataset.t) <= n));
    penandaTahap.querySelector("em").textContent = TAHAP[n] || "Tahapan berpikir RMT";
  }

  function namaSiswa() {
    try { return localStorage.getItem("namaSiswaAljabar") || ""; } catch (e) { return ""; }
  }


  /* =========================================================
     MODE DEMO (cadangan tanpa API Key)
     Dipakai otomatis jika DeepSeek/backend tidak bisa dihubungi.
     Tetap mengikuti RMT, petunjuk bertingkat, dan Cognitive Load,
     serta benar-benar MENGECEK langkah siswa dengan perhitungan.
     ========================================================= */
  let modeDemo = false;
  let soalDemo = "";   // bentuk aljabar yang sedang dikerjakan siswa
  let tahapDemo = 0;   // urutan bimbingan

  // Ubah teks seperti "5x − 3(2x − 4)" menjadi rumus yang bisa dihitung komputer
  function keRumus(t) {
    let r = t.replace(/[−–]/g, "-").replace(/×/g, "*").replace(/:/g, "/").replace(/\s+/g, "");
    if (!/^[0-9xyabp+\-*/().]+$/.test(r) || !/[xyabp]/.test(r)) return null;
    r = r.replace(/(\d)([xyabp(])/g, "$1*$2")
         .replace(/([xyabp)])([xyabp(\d])/g, "$1*$2")
         .replace(/([xyabp)])([xyabp(])/g, "$1*$2");
    return r;
  }
  function hitung(rumus, nilai) {
    try {
      return Function("x", "y", "a", "b", "p", `"use strict";return (${rumus});`)(nilai.x, nilai.y, nilai.a, nilai.b, nilai.p);
    } catch (e) { return NaN; }
  }
  function setara(t1, t2) {
    const r1 = keRumus(t1), r2 = keRumus(t2);
    if (!r1 || !r2) return null;
    for (let i = 0; i < 6; i++) {
      const n = { x: Math.round(Math.random() * 20 - 7), y: Math.round(Math.random() * 20 - 9),
                  a: Math.round(Math.random() * 9 + 1), b: Math.round(Math.random() * 9 - 4), p: Math.round(Math.random() * 9 + 2) };
      const h1 = hitung(r1, n), h2 = hitung(r2, n);
      if (!isFinite(h1) || !isFinite(h2)) return null;
      if (Math.abs(h1 - h2) > 1e-9) return false;
    }
    return true;
  }
  // Ambil bentuk aljabar terpanjang dari kalimat siswa
  function ambilBentuk(teks) {
    const cocok = teks.match(/[0-9xyabp+\-−–×*/().\s]{3,}/g) || [];
    return cocok.map((c) => c.trim()).filter((c) => keRumus(c) && /[+\-−–(]/.test(c))
                .sort((a, b) => b.length - a.length)[0] || "";
  }
  const tulis = (t) => "`" + t.trim().replace(/-/g, "−") + "`";

  function balasDemo(teks) {
    const nama = namaSiswa().split(" ")[0];
    const sapa = nama ? nama + ", " : "";
    const isCek = /^Tolong cek langkahku:/i.test(teks);

    // --- Saat kuis: jangan bocorkan jawaban ---
    const kk = window.konteksKuis;
    if (kk && !kk.sudahDijawab && !soalDemo) {
      const lvl = Math.max(levelBantuan, 1);
      if (lvl === 1) return "[TAHAP:1]\nAyo baca soal nomor " + kk.nomor + " pelan-pelan.\nInformasi apa saja yang diketahui, dan apa yang ditanyakan?";
      if (lvl === 2) return "[TAHAP:2]\nUbah dulu ceritanya menjadi bentuk aljabar, lalu sederhanakan: buka kurung, kumpulkan suku sejenis.\nBentuk aljabar apa yang kamu dapat?";
      return "[TAHAP:2]\nTulis langkahmu di kolom bawah, lalu tekan \"Cek langkahku\". Kak Jihan bantu periksa.\nPilihan mana yang paling cocok dengan hasil penyederhanaanmu?";
    }

    // --- Cek langkah siswa (benar-benar dihitung) ---
    if (isCek) {
      const langkah = ambilBentuk(teks.replace(/^Tolong cek langkahku:/i, ""));
      if (!soalDemo) {
        if (langkah) { soalDemo = langkah; tahapDemo = 1; }
        return "[TAHAP:1]\nKak Jihan perlu tahu soal awalnya dulu.\nTuliskan soal yang sedang kamu kerjakan, misalnya " + tulis("5x − 3(2x − 4) + 7") + ".";
      }
      if (!langkah) return "[TAHAP:2]\nKak Jihan belum menemukan bentuk aljabar di langkahmu.\nCoba tulis langkahnya saja, misalnya " + tulis("5x − 6x + 12 + 7") + ".";
      const hasil = setara(soalDemo, langkah);
      if (hasil === true) {
        // sederhana = tanpa kurung, tiap variabel muncul sekali, dan paling banyak satu konstanta
        const sukuSuku = langkah.replace(/[−–]/g, "-").replace(/\s+/g, "").split(/(?=[+-])/).filter(Boolean);
        const jenis = sukuSuku.map((u) => u.replace(/[+\-\d]/g, "") || "konstanta");
        const sudahSederhana = !/\(/.test(langkah) && new Set(jenis).size === jenis.length;
        tahapDemo = Math.max(tahapDemo, sudahSederhana ? 4 : 3);
        return sudahSederhana
          ? "[TAHAP:3]\nHebat, " + sapa + "langkahmu " + tulis(langkah) + " setara dengan soal awal!\nCoba jelaskan: suku mana saja yang kamu gabungkan, dan mengapa boleh digabung?"
          : "[TAHAP:2]\nBagus, " + tulis(langkah) + " masih setara dengan soal awal. Langkahmu benar!\nSekarang, suku mana yang sejenis dan bisa dikumpulkan?";
      }
      if (hasil === false) {
        const adaMinusKurung = /[−\-–]\s*\d*\s*\(/.test(soalDemo);
        return "[TAHAP:2]\nAda yang belum tepat di " + tulis(langkah) + ".\n" +
          (adaMinusKurung
            ? "Periksa lagi saat membuka kurung yang diawali tanda minus. Ingat: negatif × negatif = positif.\nBerapa hasil tanda minus dikali angka negatif di dalam kurung?"
            : "Periksa lagi: apakah angka di depan kurung sudah dikalikan ke SEMUA suku di dalamnya, dan apakah yang digabung benar-benar suku sejenis?\nBagian mana yang mau kamu periksa dulu?");
      }
      return "[TAHAP:2]\nKak Jihan belum bisa membaca langkahmu.\nTulis dengan huruf x, y, a, b, atau p dan tanda + − ( ), ya.";
    }

    // --- Siswa mengirim soal baru ---
    const bentuk = ambilBentuk(teks);
    if (bentuk && (!soalDemo || tahapDemo === 0 || bentuk.length > 6 && !setara(soalDemo, bentuk))) {
      soalDemo = bentuk; tahapDemo = 1; levelBantuan = 0;
      const adaKurung = /\(/.test(bentuk);
      return "[TAHAP:1]\nOke, kita kerjakan " + tulis(bentuk) + " bersama-sama, ya.\n" +
        (adaKurung
          ? "Pertama, perhatikan angka di depan kurung. Angka berapa itu, dan bertanda positif atau negatif?"
          : "Pertama, sebutkan suku-sukunya. Suku mana saja yang sejenis (variabelnya sama)?");
    }

    // --- Bimbingan bertahap sesuai level bantuan ---
    if (!soalDemo) {
      return "[TAHAP:1]\nTulis dulu soal yang ingin kamu kerjakan, misalnya " + tulis("5x − 3(2x − 4) + 7") + ".\nKak Jihan akan membimbingmu langkah demi langkah.";
    }
    tahapDemo++;
    const lvl = levelBantuan;
    const adaKurung = /\(/.test(soalDemo);
    if (lvl >= 3) {
      return "[TAHAP:2]\nContoh langkah pertama: kalikan angka di depan kurung ke setiap suku di dalamnya, termasuk tandanya.\nMisalnya " + tulis("−3(2x − 4)") + " menjadi " + tulis("−6x + 12") + ".\nSekarang coba kerjakan soalmu dengan cara yang sama, lalu tekan \"Cek langkahku\".";
    }
    if (lvl === 2 || tahapDemo === 2) {
      return adaKurung
        ? "[TAHAP:2]\nStrateginya: buka kurung dengan sifat distributif. Angka di depan kurung dikalikan ke SEMUA suku di dalamnya.\nHasil penjabaranmu seperti apa?"
        : "[TAHAP:2]\nStrateginya: kumpulkan suku yang sejenis (warnanya sama), lalu jumlahkan koefisiennya saja.\nApa hasilnya?";
    }
    if (tahapDemo === 3) {
      return "[TAHAP:2]\nSetelah kurung dibuka, kelompokkan suku sejenis: suku x dengan suku x, angka dengan angka.\nTulis hasilnya, lalu tekan \"Cek langkahku\".";
    }
    return "[TAHAP:3]\nSebelum selesai, coba periksa: masukkan x = 1 ke soal awal dan ke jawabanmu. Hasilnya sama?\nBagian mana yang tadi paling sulit untukmu?";
  }

  // ---------- Kirim ke backend ----------
  async function kirim(teks) {
    if (sibuk) return;
    teks = teks.trim();
    if (!teks) { galat.textContent = "Tulis pertanyaanmu dulu, ya."; return; }
    galat.textContent = "";
    sibuk = true;
    tambahPesan("user", teks);
    riwayat.push({ role: "user", content: teks });
    kolom.value = "";

    const mengetik = tambahPesan("assistant", "Kak Jihan sedang berpikir…");
    mengetik.classList.add("mengetik");

    try {
      const r = await fetch(API_CHAT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pesan: riwayat.slice(-12),
          halaman,
          namaSiswa: namaSiswa(),
          levelBantuan,
          konteksKuis: window.konteksKuis || null
        })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.balasan) throw new Error(data.error || "Server tidak menjawab.");
      if (modeDemo) { modeDemo = false; wadah.querySelector(".cb-kepala small").textContent = "Asisten belajar aljabar"; }

      let balasan = data.balasan || "";
      const m = balasan.match(/^\s*\[TAHAP\s*:\s*([123])\]\s*/i);
      if (m) { aturTahap(Number(m[1])); balasan = balasan.slice(m[0].length); }
      mengetik.classList.remove("mengetik");
      mengetik.innerHTML = format(balasan);
      riwayat.push({ role: "assistant", content: data.balasan });
    } catch (e) {
      // DeepSeek tidak bisa dihubungi → pakai mode demo
      console.warn("Mode demo dipakai:", e.message);
      if (!modeDemo) { modeDemo = true; wadah.querySelector(".cb-kepala small").textContent = "Mode demo (tanpa DeepSeek)"; }
      let balasan = balasDemo(teks);
      const m = balasan.match(/^\s*\[TAHAP\s*:\s*([123])\]\s*/i);
      if (m) { aturTahap(Number(m[1])); balasan = balasan.slice(m[0].length); }
      mengetik.classList.remove("mengetik");
      mengetik.innerHTML = format(balasan);
      riwayat.push({ role: "assistant", content: balasan });
    } finally {
      sibuk = false;
      isi.scrollTop = isi.scrollHeight;
    }
  }

  // ---------- Tombol bantuan bertingkat ----------
  const PESAN_CEPAT = {
    mulai: () => { levelBantuan = Math.max(levelBantuan, 1); return "Aku bingung mau mulai dari mana."; },
    petunjuk: () => { levelBantuan = Math.min(levelBantuan + 1, 3); return `Aku minta petunjuk (bantuan level ${levelBantuan}).`; },
    cek: () => {
      const langkah = kolom.value.trim();
      if (!langkah) { galat.textContent = "Tulis dulu langkahmu di kolom bawah, lalu tekan 'Cek langkahku'."; kolom.focus(); return null; }
      return "Tolong cek langkahku: " + langkah;
    }
  };

  wadah.querySelectorAll("[data-cepat]").forEach((b) => b.addEventListener("click", () => {
    const pesan = PESAN_CEPAT[b.dataset.cepat]();
    if (pesan) kirim(pesan);
  }));

  // ---------- Buka / tutup ----------
  function buka() {
    jendela.hidden = false;
    tombolBuka.hidden = true;
    if (!isi.children.length) {
      const nama = namaSiswa().split(" ")[0];
      tambahPesan("assistant",
        `Halo${nama ? ", " + nama : ""}! Aku Kak Jihan. Aku tidak akan langsung memberi jawaban, tapi aku akan menemanimu berpikir langkah demi langkah.\n\nTulis soal atau bagian yang membuatmu bingung, ya!`);
      aturTahap(1);
    }
    kolom.focus();
  }
  tombolBuka.addEventListener("click", buka);
  wadah.querySelector(".cb-tutup").addEventListener("click", () => { jendela.hidden = true; tombolBuka.hidden = false; });

  form.addEventListener("submit", (e) => { e.preventDefault(); kirim(kolom.value); });
  kolom.addEventListener("input", () => { galat.textContent = ""; });
  kolom.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); kirim(kolom.value); }
  });

  // Saat soal kuis berganti, bantuan kembali ke level 0
  window.addEventListener("soal-berganti", () => { levelBantuan = 0; });
})();
