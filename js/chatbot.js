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
        <button data-cepat="ide">Ide pertanyaan</button>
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
    const bersih = teks.replace(/[a-z]{3,}/gi, "|");   // kata biasa ("apa", "kenapa") bukan aljabar
    const cocok = bersih.match(/[0-9xyabp+\-−–×*/().\s]{3,}/g) || [];
    return cocok.map((c) => c.trim()).filter((c) => keRumus(c) && /[+\-−–(]/.test(c))
                .sort((a, b) => b.length - a.length)[0] || "";
  }
  const tulis = (t) => "`" + t.trim().replace(/-/g, "−") + "`";


  /* =========================================================
     BANK BIMBINGAN MODE DEMO (lebih dari 50 jenis pertanyaan)
     kata  : kata kunci yang dicari dalam pertanyaan siswa
     jawab : balasan Kak Jihan (selalu diakhiri pertanyaan pancingan)
     ========================================================= */
  const BANK = [
    // ---------- A. Konsep dasar ----------
    { kata: ["apa itu aljabar", "aljabar itu apa", "pengertian aljabar", "maksud aljabar"],
      jawab: "[TAHAP:1]\nAljabar adalah cara menulis matematika memakai huruf untuk bilangan yang belum diketahui.\nMisalnya harga 1 buku belum diketahui, kita tulis `x`. Kalau beli 3 buku, harganya ditulis berapa?" },
    { kata: ["variabel", "apa itu huruf"],
      jawab: "[TAHAP:1]\nVariabel adalah huruf yang mewakili bilangan yang belum diketahui, misalnya `x`, `y`, atau `a`.\nPada `3x + 2y − 5`, coba sebutkan: variabelnya apa saja?" },
    { kata: ["koefisien"],
      jawab: "[TAHAP:1]\nKoefisien adalah angka di depan variabel. Pada `7x`, koefisiennya 7.\nKalau sukunya hanya `x`, menurutmu koefisiennya berapa?" },
    { kata: ["konstanta"],
      jawab: "[TAHAP:1]\nKonstanta adalah suku yang hanya berupa angka, tanpa variabel. Tandanya ikut, ya!\nPada `4x + 2y − 9`, konstantanya berapa?" },
    { kata: ["apa itu suku", "suku itu apa", "pengertian suku", "berapa suku", "banyak suku"],
      jawab: "[TAHAP:1]\nSuku adalah bagian bentuk aljabar yang dipisahkan tanda + atau −.\nBentuk `3x + 2y − 5` punya berapa suku? Sebutkan satu per satu!" },
    { kata: ["suku sejenis", "sejenis itu", "apa itu sejenis"],
      jawab: "[TAHAP:1]\nSuku sejenis adalah suku yang variabel DAN pangkatnya sama persis. Koefisiennya boleh beda.\nApakah `4y` dan `−9y` sejenis? Mengapa?" },
    { kuat: true, kata: ["tidak sejenis", "gak sejenis", "ga sejenis", "5xy", "beda variabel", "x ditambah y", "x tambah y", "x dan y digabung", "x tidak boleh ditambah y", "x dan y tidak bisa", "kenapa tidak bisa digabung", "kenapa ga bisa digabung", "kenapa gak bisa digabung", "tidak bisa dijumlah"],
      jawab: "[TAHAP:2]\nSuku yang variabelnya berbeda tidak boleh digabung. `3x` dan `2y` seperti 3 apel dan 2 jeruk, tidak bisa jadi 5 \"apel-jeruk\".\nJadi, apakah `3x + 2y` masih bisa disederhanakan lagi?" },
    { kuat: true, kata: ["x itu 1x", "koefisien x itu 1", "kenapa koefisien", "koefisiennya 1", "x saja", "koefisien 1", "koefisiennya satu", "x sama dengan 1x", "tanpa angka"],
      jawab: "[TAHAP:1]\nKalau di depan variabel tidak ada angka, koefisiennya 1. Jadi `x` sama dengan `1x`, dan `−x` sama dengan `−1x`.\nKalau begitu, `6x − x` hasilnya berapa?" },
    { kuat: true, kata: ["pangkat", "kuadrat", "x2", "x²", "x^2"],
      jawab: "[TAHAP:1]\n`x` dan `x^2` tidak sejenis karena pangkatnya berbeda, walaupun hurufnya sama.\nDari `3x^2`, `2x`, dan `−x^2`, mana yang sejenis?" },
    { kuat: true, kata: ["ab dan ba", "ba sama", "urutan huruf", "xy dan yx"],
      jawab: "[TAHAP:1]\n`ab` sama dengan `ba`, karena urutan perkalian boleh ditukar (a × b = b × a). Jadi keduanya sejenis.\nApakah `2xy` dan `5yx` juga sejenis?" },
    { kata: ["paling sederhana", "bentuk sederhana itu", "maksud menyederhanakan", "artinya menyederhanakan", "kapan selesai"],
      jawab: "[TAHAP:3]\nBentuk paling sederhana artinya: tidak ada lagi kurung, dan tidak ada lagi suku sejenis yang bisa digabung.\nApakah `5x + 2 − x` sudah paling sederhana? Mengapa?" },
    { kata: ["kenapa pakai huruf", "kenapa huruf", "buat apa aljabar", "gunanya aljabar", "manfaat aljabar"],
      jawab: "[TAHAP:1]\nHuruf dipakai supaya kita bisa menulis aturan umum, walau nilainya belum tahu. Contohnya total harga belanja, keliling kebun, atau uang kas kelas.\nMenurutmu, di mana lagi aljabar bisa dipakai dalam kehidupanmu?" },

    // ---------- B. Cara dan metode ----------
    { kata: ["cara menyederhanakan", "cara mengerjakan soal", "langkah menyederhanakan", "langkah-langkah menyederhanakan", "menyederhanakan bentuk aljabar"],
      jawab: "[TAHAP:1]\nAda 3 langkah utama:\n1. Buka kurung (kalau ada).\n2. Kumpulkan suku sejenis.\n3. Hitung koefisiennya.\nCoba tuliskan soal yang ingin kamu kerjakan, nanti kita kerjakan bersama langkah demi langkah." },
    { kata: ["mengelompokkan", "kelompokkan", "mengumpulkan suku", "kumpulkan suku"],
      jawab: "[TAHAP:2]\nTaruh suku yang sejenis berdekatan, dan tanda di depannya ikut pindah. Contoh: `7x + 2 − 3x` menjadi `(7x − 3x) + 2`.\nSekarang, `7x − 3x` hasilnya berapa?" },
    { kata: ["distributif", "membuka kurung", "buka kurung", "kali kurung", "angka di depan kurung"],
      jawab: "[TAHAP:2]\nSifat distributif: angka di depan kurung dikalikan ke SETIAP suku di dalam kurung. `a(b + c) = ab + ac`.\nCoba: `2(3x + 4)` menjadi apa?" },
    { kata: ["minus di depan kurung", "negatif di depan kurung", "tanda minus kurung", "min di depan kurung", "mines"],
      jawab: "[TAHAP:2]\nTanda minus di depan kurung mengubah tanda SEMUA suku di dalamnya. Contoh: `−(2x − 5)` menjadi `−2x + 5`.\nKalau `−3(x − 4)`, suku −4 dikali −3 hasilnya positif atau negatif?" },
    { kuat: true, kata: ["aturan tanda", "tanda perkalian", "positif kali negatif", "negatif kali positif"],
      jawab: "[TAHAP:1]\nAturan tanda perkalian:\n(+) × (+) = +\n(+) × (−) = −\n(−) × (+) = −\n(−) × (−) = +\nBerapa hasil `−2 × (−5)`?" },
    { kuat: true, kata: ["minus kali minus", "negatif kali negatif", "min kali min"],
      jawab: "[TAHAP:2]\nNegatif dikali negatif hasilnya POSITIF. Ini bagian yang paling sering salah!\nJadi `−3 × (−4)` hasilnya berapa?" },
    { kata: ["mengurangkan", "pengurangan bentuk", "dikurangi kurung", "kurang kurung", "dikurangkan"],
      jawab: "[TAHAP:2]\nUntuk mengurangkan dua bentuk aljabar, ubah dulu SEMUA tanda pada bentuk kedua, lalu jumlahkan. Contoh: `(5x + 2) − (3x − 4)` menjadi `5x + 2 − 3x + 4`.\nSetelah itu, suku mana yang kamu kumpulkan?" },
    { kata: ["menjumlahkan", "penjumlahan bentuk", "dijumlahkan", "tambah kurung"],
      jawab: "[TAHAP:2]\nUntuk menjumlahkan dua bentuk aljabar, kurung boleh langsung dibuka tanpa mengubah tanda, lalu kumpulkan suku sejenis.\nCoba: `(2x + 3) + (4x − 1)`. Suku x-nya berapa kalau digabung?" },
    { kata: ["bersusun", "cara susun", "disusun ke bawah"],
      jawab: "[TAHAP:2]\nCara bersusun: tulis bentuk kedua di bawah bentuk pertama, dengan suku sejenis lurus dalam satu kolom. Lalu hitung per kolom.\nKolom suku x dari `4x + 3y` dan `x − 5y` jumlahnya berapa?" },
    { kata: ["ubin", "ubin aljabar", "keping aljabar", "alat peraga"],
      jawab: "[TAHAP:1]\nPada ubin aljabar, ubin positif dan negatif yang sejenis saling menghapus (nilainya nol).\nKalau ada 3 ubin `x` dan 1 ubin `−x`, berapa ubin x yang tersisa?" },
    { kuat: true, kata: ["suku pertama", "cuma suku pertama", "hanya suku pertama", "lupa dikali", "dikali semua"],
      jawab: "[TAHAP:2]\nKesalahan yang sering terjadi: hanya mengalikan suku pertama. `2(3x + 4)` bukan `6x + 4`.\nAngka 2 juga harus dikalikan ke 4. Jadi hasil yang benar berapa?" },
    { kata: ["hasil negatif koefisien", "4 dikurang 7", "kecil dikurang besar", "koefisien negatif", "jadi minus"],
      jawab: "[TAHAP:2]\nKalau koefisien kecil dikurangi yang besar, hasilnya negatif. Contoh: `4y − 7y = −3y`.\nCoba: `2x − 5x` hasilnya berapa?" },
    { kata: ["cara cek", "cek jawaban", "periksa jawaban", "benar atau salah", "jawabanku benar", "substitusi", "mengecek"],
      jawab: "[TAHAP:3]\nCara mengecek: pilih satu angka untuk x, misalnya x = 1. Masukkan ke soal awal dan ke jawabanmu. Kalau hasilnya sama, kemungkinan besar jawabanmu benar.\nKamu juga bisa tulis langkahmu lalu tekan \"Cek langkahku\". Mau coba?" },
    { kata: ["nilai x", "jika x =", "kalau x =", "x diganti", "mengganti x", "masukkan nilai"],
      jawab: "[TAHAP:2]\nSederhanakan dulu bentuknya, baru ganti x dengan angkanya. Ingat, `2x` artinya 2 × x.\nKalau x = 5, berapa nilai `2x + 3`?" },
    { kata: ["dikali variabel", "3 kali 2x", "kali x", "perkalian suku"],
      jawab: "[TAHAP:2]\nAngka dikali suku: kalikan angkanya saja, variabelnya tetap. Contoh: `3 × 2x = 6x`.\nBerapa hasil `−4 × 3y`?" },
    { kata: ["dibagi", "pembagian", "per 2"],
      jawab: "[TAHAP:2]\nUntuk membagi bentuk aljabar dengan angka, bagi setiap sukunya. Contoh: `(6x + 4) : 2 = 3x + 2`.\nBerapa hasil `(9x − 3) : 3`?" },

    // ---------- C. Mathematical Literacy dan soal cerita ----------
    { kata: ["soal cerita", "mulai dari mana", "bingung soal cerita"],
      jawab: "[TAHAP:1]\nUntuk soal cerita, mulai dengan membaca pelan-pelan, lalu tulis:\n1. Apa yang diketahui?\n2. Apa yang ditanyakan?\nCoba tuliskan informasi yang diketahui dari soalmu." },
    { kata: ["mengubah cerita", "membuat model", "model matematika", "bikin model", "dari cerita", "model aljabar", "jadi bentuk aljabar", "bikin aljabar", "menulis bentuk aljabar"],
      jawab: "[TAHAP:2]\nUntuk mengubah cerita menjadi aljabar: beri huruf untuk yang belum diketahui, lalu terjemahkan kata-katanya. \"Membeli 4 kotak berisi (x + 3)\" menjadi `4(x + 3)`. \"Memberikan 5\" berarti dikurangi 5.\nJadi, bentuk aljabarnya apa?" },
    { kata: ["keliling persegi panjang", "keliling"],
      jawab: "[TAHAP:2]\nKeliling persegi panjang = 2 × panjang + 2 × lebar. Kalau panjang dan lebarnya bentuk aljabar, tulis dalam kurung.\nKalau panjang `(2x + 3)` dan lebar `(x − 1)`, bagaimana menuliskan kelilingnya?" },
    { kata: ["luas persegi panjang", "luas"],
      jawab: "[TAHAP:2]\nLuas persegi panjang = panjang × lebar. Contoh: panjang `(x + 4)` dan lebar 3, luasnya `3(x + 4)`.\nBagaimana bentuk sederhananya?" },
    { kata: ["harga", "belanja", "membeli", "beli"],
      jawab: "[TAHAP:2]\nPada soal harga: total = banyak barang × harga satuan. Kalau ada potongan, dikurangi. Kalau ada tambahan, dijumlahkan.\nBarang apa saja yang dibeli di soalmu, dan berapa banyaknya?" },
    { kata: ["hasil negatif", "hasilnya negatif", "negatif artinya", "hasilnya minus", "artinya negatif", "uang minus", "kurang uang"],
      jawab: "[TAHAP:3]\nHasil negatif harus diartikan sesuai cerita. Misalnya sisa uang −6 ribu artinya uangnya KURANG 6 ribu, bukan dapat kembalian.\nMenurutmu, apakah hasil itu masuk akal dalam ceritamu?" },
    { kata: ["kesimpulan", "menafsirkan", "artinya apa", "arti hasil", "maksud hasil"],
      jawab: "[TAHAP:3]\nSetelah dapat hasil, kembali ke cerita: hasil itu menyatakan apa? Satuannya apa (rupiah, meter, pensil)? Masuk akal atau tidak?\nCoba tulis kesimpulanmu dalam satu kalimat." },
    { kata: ["lebih murah", "lebih mahal", "membandingkan", "bandingkan", "mana yang lebih"],
      jawab: "[TAHAP:2]\nUntuk membandingkan dua bentuk aljabar, sederhanakan keduanya dulu, lalu kurangkan: A − B. Kalau hasilnya positif, A lebih besar.\nSudah kamu sederhanakan kedua bentuknya?" },
    { kata: ["kesalahan", "salahnya di mana", "letak kesalahan", "salah dimana", "kesalahan budi", "salah budi"],
      jawab: "[TAHAP:3]\nUntuk mencari kesalahan, periksa setiap baris: apakah tanda di setiap perkalian sudah benar? Apakah yang digabung memang suku sejenis?\nBaris mana yang menurutmu mencurigakan?" },
    { kata: ["memberi alasan", "menjelaskan alasan", "kenapa begitu", "alasannya apa"],
      jawab: "[TAHAP:3]\nMenjelaskan alasan itu penting! Gunakan kata \"karena\". Contoh: \"`3x` dan `2y` tidak bisa digabung karena variabelnya berbeda.\"\nCoba jelaskan alasan langkah yang tadi kamu kerjakan." },
    { kata: ["mathematical literacy", "literasi matematika", "literasi"],
      jawab: "[TAHAP:1]\nLiterasi matematika artinya kemampuan memakai matematika untuk menyelesaikan masalah sehari-hari: bernalar, membuat model, menghitung, lalu menafsirkan hasil.\nMenurutmu, kemampuan mana yang paling sulit bagimu?" },
    { kata: ["reasoning", "penalaran", "bernalar"],
      jawab: "[TAHAP:3]\nReasoning (penalaran) artinya menilai dan memberi alasan, misalnya menentukan pendapat siapa yang benar dan menjelaskan mengapa.\nKalau ada yang bilang `2x + 3x = 5x^2`, setuju atau tidak? Mengapa?" },
    { kata: ["formulating", "merumuskan"],
      jawab: "[TAHAP:2]\nFormulating artinya mengubah situasi atau cerita menjadi bentuk matematika (model aljabar).\nKalau 1 tiket harganya x, bagaimana menulis harga 5 tiket?" },
    { kata: ["employing", "prosedur"],
      jawab: "[TAHAP:2]\nEmploying artinya memakai konsep dan prosedur dengan tepat, misalnya membuka kurung lalu mengumpulkan suku sejenis.\nMau latihan dengan `3(x + 2) − x`? Langkah pertamamu apa?" },
    { kata: ["interpreting", "evaluating", "mengevaluasi"],
      jawab: "[TAHAP:3]\nInterpreting/Evaluating artinya menafsirkan hasil dalam konteks dan memeriksa apakah masuk akal.\nKalau hasil hitungan panjang pagar −2 meter, apakah masuk akal? Apa yang harus kamu lakukan?" },

    // ---------- D. Contoh Soal di website ----------
    { kata: ["contoh 1", "contoh soal 1", "contoh pertama"],
      jawab: "[TAHAP:1]\nContoh 1: `5x + 3 − 2x + 4`. Tidak ada kurung, jadi langsung lihat warnanya.\nSuku mana yang sejenis dengan `5x`?" },
    { kata: ["contoh 2", "contoh soal 2", "contoh kedua"],
      jawab: "[TAHAP:1]\nContoh 2: `6x + 4y − x − 7y`. Ada dua jenis suku: suku x dan suku y.\nKalau suku x dikumpulkan, kamu dapat apa?" },
    { kata: ["contoh 3", "contoh soal 3", "contoh ketiga"],
      jawab: "[TAHAP:2]\nContoh 3: `4(x + 2y) − 3x`. Buka kurungnya dulu.\nAngka 4 dikalikan ke `x` dan ke `2y`. Hasilnya apa?" },
    { kata: ["contoh 4", "contoh soal 4", "contoh keempat"],
      jawab: "[TAHAP:2]\nContoh 4: `3(2x − 1) − 2(x − 4)`. Hati-hati dengan −2 di depan kurung kedua!\nBerapa hasil `−2 × (−4)`?" },
    { kata: ["contoh 5", "contoh soal 5", "permen", "rina"],
      jawab: "[TAHAP:1]\nContoh 5 (permen Rina): ada 3 bungkus, setiap bungkus berisi `(2x + 1)`, lalu diberikan x permen.\nBagaimana menuliskan banyak permen dalam 3 bungkus?" },
    { kata: ["contoh 6", "contoh soal 6", "taman"],
      jawab: "[TAHAP:1]\nContoh 6 (keliling taman): panjang `(2x + 3)` meter dan lebar `(x − 1)` meter.\nRumus keliling persegi panjang apa yang kamu ingat?" },

    // ---------- D2. Soal Literasi (pre-test/post-test) ----------
    { kata: ["soal literasi nomor 1", "toko a dan toko b", "toko a", "toko b", "nomor 1 literasi", "literasi nomor 1", "paket toko"],
      jawab: "[TAHAP:1]\nAyo identifikasi dulu. Paket A berisi 2 kantong, tiap kantong `3x + 2y`, lalu dapat potongan `x − y`.\nBagaimana menuliskan Paket A sebagai satu bentuk aljabar? Setelah itu, coba juga Paket B." },
    { kata: ["soal literasi nomor 2", "kebun pak budi", "pagar kawat", "pak budi", "pagar", "kebun", "nomor 2 literasi", "literasi nomor 2"],
      jawab: "[TAHAP:1]\nPagar dipasang di sekeliling kebun, kecuali di bagian pintu.\nRumus keliling persegi panjang apa yang kamu ingat? Lalu, lebar pintu harus ditambah atau dikurangi?" },
    { kata: ["soal literasi nomor 3", "taman sekolah", "biaya taman", "nomor 3 literasi", "literasi nomor 3"],
      jawab: "[TAHAP:2]\nLangkah pertama: buka kedua kurung dengan sifat distributif. Hati-hati dengan −2 di depan kurung kedua!\nBerapa hasil `−2 × (−4b)`? Tulis hasil penjabaranmu, nanti Kak Jihan cek." },
    { kata: ["soal literasi nomor 4", "catatan bendahara", "nomor 4 literasi", "literasi nomor 4", "sisa anggaran", "bendahara salah", "bendahara salahnya", "bendahara"],
      jawab: "[TAHAP:1]\nCoba kerjakan sendiri dulu bagian `−3(2x − 4)`, lalu bandingkan dengan catatan bendahara.\nDi baris mana hasilmu berbeda dengan catatan bendahara?" },


    // ---------- F. Tentang website ----------
    { kata: ["halaman apa saja", "isi website", "menu apa", "website ini", "web ini", "aplikasi ini", "fitur"],
      jawab: "[TAHAP:1]\nWebsite ini punya 6 halaman:\n1. **Beranda**\n2. **Kenalan Aljabar** (istilah dasar dan game suku sejenis)\n3. **Metode** (5 cara menyederhanakan)\n4. **Contoh Soal** (6 contoh dengan pembahasan bertahap)\n5. **Kuis** (10 soal dengan nilai otomatis)\n6. **Soal Literasi** (4 soal uraian)\nKamu mau mulai dari halaman mana?" },
    { kata: ["urutan belajar", "mulai belajar dari mana", "harus mulai dari", "belajar dari mana"],
      jawab: "[TAHAP:1]\nUrutan yang disarankan: Kenalan Aljabar → Metode → Contoh Soal → Kuis → Soal Literasi.\nSudah sampai halaman mana kamu sekarang?" },
    { kata: ["halaman kenalan", "kenalan aljabar"],
      jawab: "[TAHAP:1]\nHalaman **Kenalan Aljabar** menjelaskan variabel, koefisien, konstanta, dan suku. Ada juga game \"Tangkap Suku Sejenis\".\nSudah coba game-nya? Berapa skormu?" },
    { kata: ["halaman metode", "metode apa saja", "ada berapa metode", "lima metode", "5 metode"],
      jawab: "[TAHAP:2]\nHalaman **Metode** berisi 5 cara: mengelompokkan suku sejenis, sifat distributif, tanda negatif di depan kurung, ubin aljabar, dan cara bersusun.\nMetode mana yang menurutmu paling mudah?" },
    { kata: ["soal literasi", "halaman literasi", "soal uraian"], jenis: "umum",
      jawab: "[TAHAP:1]\nHalaman **Soal Literasi** berisi 4 soal cerita untuk melatih Reasoning, Formulating, Employing, dan Interpreting. Jawabanmu tersimpan otomatis.\nKalau buntu, klik \"Tanya Kak Jihan tentang soal ini\" di bawah soalnya. Mau mulai dari soal nomor berapa?" },
    { kata: ["arti warna", "berwarna", "warna biru", "warna oranye", "warna hijau", "kenapa berwarna", "warnanya"],
      jawab: "[TAHAP:1]\nWarna menandai suku sejenis: suku x **biru**, suku y **oranye**, konstanta **hijau**, dan variabel lain **merah muda**. Yang warnanya sama boleh digabung.\nDi `4x + 3 − x + 5`, suku mana yang warnanya sama?" },
    { kata: ["pasang aplikasi", "install", "instal", "di hp", "layar utama"],
      jawab: "[TAHAP:1]\nWebsite ini bisa dipasang seperti aplikasi. Di Chrome HP, ketuk menu ⋮ lalu pilih **Instal aplikasi** atau **Tambahkan ke layar utama**.\nSetelah terpasang, mau lanjut belajar materi apa?" },
    { kata: ["nilai", "skor", "hasil kuis"], jenis: "umum",
      jawab: "[TAHAP:3]\nNilai kuis muncul otomatis di akhir, lengkap dengan skor tiap indikator dan pembahasan setiap soal.\nIndikator mana yang skormu paling rendah? Kita latih bagian itu, yuk!" },
    { kata: ["jawaban hilang", "tersimpan", "menyimpan jawaban", "simpan jawaban"],
      jawab: "[TAHAP:1]\nDi halaman Soal Literasi, jawabanmu tersimpan otomatis di browser ini. Setelah selesai, klik **Selesai & Lihat Ringkasan** lalu **Salin Jawaban** untuk dikirim ke guru.\nAda soal yang masih mau kamu kerjakan?" },

    // ---------- G. Wawasan dan konsep tambahan ----------
    { kata: ["sejarah aljabar", "asal aljabar", "penemu aljabar", "al-khwarizmi", "al khwarizmi", "siapa yang menemukan"],
      jawab: "[TAHAP:1]\nKata \"aljabar\" berasal dari buku karya **Al-Khwarizmi**, ilmuwan Muslim dari Baghdad sekitar abad ke-9. Kata *al-jabr* artinya \"menyatukan bagian yang terpisah\", mirip dengan mengumpulkan suku sejenis!\nMenurutmu, apa hubungan arti kata itu dengan menyederhanakan bentuk aljabar?" },
    { kata: ["contoh dalam kehidupan", "kehidupan sehari-hari", "sehari hari", "contoh nyata", "dipakai di mana"],
      jawab: "[TAHAP:1]\nAljabar dipakai saat menghitung total belanja (`3x + 2y`), keliling kebun, uang kas kelas, atau tarif ojek per kilometer.\nCoba pikirkan satu kegiatanmu sehari-hari. Bisakah kamu menuliskannya dengan huruf?" },
    { kata: ["persamaan", "beda bentuk aljabar", "bentuk aljabar dan persamaan", "tanda sama dengan"],
      jawab: "[TAHAP:1]\n**Bentuk aljabar** tidak punya tanda \"=\", misalnya `3x + 5`. **Persamaan** punya tanda \"=\", misalnya `3x + 5 = 11`, dan bisa dicari nilai x-nya.\nYang kita pelajari di sini adalah menyederhanakan bentuk aljabar. Apakah `2x + 3 = 9` termasuk bentuk aljabar atau persamaan?" },
    { kata: ["suku satu", "suku dua", "suku tiga", "monomial", "binomial", "trinomial", "suku banyak"],
      jawab: "[TAHAP:1]\nBentuk aljabar diberi nama menurut banyak sukunya: suku satu (`5x`), suku dua (`3x + 2`), suku tiga (`x + 2y − 4`).\nBentuk `4a − 2b + 7 − c` termasuk suku berapa?" },
    { kata: ["x kali x", "x × x", "x dikali x", "perkalian variabel"],
      jawab: "[TAHAP:2]\n`x + x = 2x` (penjumlahan), tetapi `x × x = x^2` (perkalian). Jangan tertukar!\nBerapa hasil `y + y + y`? Lalu berapa `y × y`?" },
    { kata: ["faktor", "memfaktorkan", "faktorkan"],
      jawab: "[TAHAP:2]\nMemfaktorkan adalah kebalikan dari distributif. Contoh: `6x + 9` bisa ditulis `3(2x + 3)` karena 3 adalah faktor bersama.\nFaktor bersama dari `4x + 8` adalah berapa?" },
    { kata: ["tanda kurung", "fungsi kurung", "kenapa ada kurung", "kurung itu"],
      jawab: "[TAHAP:1]\nKurung menandakan beberapa suku dianggap satu kelompok. Angka di depan kurung berlaku untuk SEMUA suku di dalamnya.\nPada `3(x + 2)`, berapa kali `x` dan berapa kali `2`?" },
    { kata: ["negatif di depan x", "-x itu", "−x itu", "minus x"],
      jawab: "[TAHAP:1]\n`−x` artinya `−1 × x`, jadi koefisiennya −1.\nKalau begitu, `5x − x` sama dengan `5x + (−1x)`. Hasilnya berapa?" },
    { kata: ["susah aljabar", "aljabar susah", "kenapa sulit", "kenapa susah", "aljabar sulit", "takut matematika"],
      jawab: "[TAHAP:1]\nWajar kalau aljabar terasa sulit di awal, karena kita belajar berpikir dengan huruf. Kuncinya: kerjakan satu langkah kecil setiap kali.\nBagian mana yang paling membuatmu ragu? Kita mulai dari situ." },
    { kata: ["ujian", "ulangan", "persiapan tes", "pre-test", "post-test", "pretest", "posttest"],
      jawab: "[TAHAP:3]\nUntuk persiapan tes: pahami suku sejenis, latih membuka kurung (terutama tanda minus), lalu biasakan menulis langkah dan kesimpulan.\nMau Kak Jihan beri soal latihan sekarang? Ketik **beri aku soal latihan**." },
    { kata: ["rmt", "rigorous", "tahap 1 2 3", "angka 1 2 3", "tahapan berpikir"],
      jawab: "[TAHAP:1]\nAngka 1–2–3 di atas chat menunjukkan tahapan berpikirmu:\n1. Membangun alat berpikir (memahami soal)\n2. Membangun konsep (mengerjakan langkah)\n3. Menerapkan dan merefleksi (memeriksa dan menyimpulkan)\nSekarang kamu ingin berlatih di tahap mana?" },

    // ---------- H. Topik tambahan ----------
    { kata: ["nilai kuisku jelek", "nilai kuisku", "skor kuis", "nilaiku jelek", "nilai jelek", "kuisku jelek", "dapat nilai"],
      jawab: "[TAHAP:3]\nNilai bukan akhir, tapi petunjuk bagian mana yang perlu dilatih. Di layar hasil kuis ada skor per indikator dan pembahasan setiap soal.\nIndikator mana yang skornya paling rendah?" },
    { kata: ["siapa kak jihan", "siapa pembuat", "yang buat website", "pembuat web"],
      jawab: "[TAHAP:1]\nWebsite ini dibuat oleh Kak Jihan Fithriyyah, mahasiswa Pendidikan Matematika, untuk membantu siswa kelas VIII belajar aljabar.\nAda materi yang ingin kamu tanyakan?" },
    { kata: ["komutatif", "asosiatif", "sifat pertukaran", "sifat pengelompokan", "urutan boleh ditukar"],
      jawab: "[TAHAP:2]\nSifat komutatif: urutan penjumlahan boleh ditukar, `3x + 2 = 2 + 3x`. Sifat asosiatif: pengelompokan boleh diubah. Karena itu suku sejenis boleh kita kumpulkan.\nApakah `5 − x` sama dengan `x − 5`? Mengapa?" },
    { kata: ["lebihnya dari", "kurangnya dari", "dua kali", "tiga kali", "setengah dari", "menerjemahkan kalimat", "kalimat ke aljabar"],
      jawab: "[TAHAP:2]\nKamus kecil: \"5 lebihnya dari x\" = `x + 5`, \"3 kurangnya dari x\" = `x − 3`, \"dua kali x\" = `2x`.\nBagaimana menulis \"4 kurangnya dari tiga kali y\"?" },
    { kata: ["2x sama dengan x2", "x2 atau 2x", "angka di depan atau belakang", "penulisan aljabar", "aturan menulis"],
      jawab: "[TAHAP:1]\nKoefisien selalu ditulis di depan variabel: `2x`, bukan x2. Tanda kali antara angka dan huruf biasanya tidak ditulis.\nBagaimana cara menulis \"y dikali 7\" dalam aljabar?" },
    { kata: ["bilangan bulat", "operasi bilangan negatif", "tambah negatif", "kurang negatif", "minus tambah minus"],
      jawab: "[TAHAP:1]\nAturan bilangan bulat dipakai saat menghitung koefisien. Contoh: −3 + 5 = 2, dan −3 − 5 = −8.\nKalau `−2x − 4x`, koefisiennya −2 − 4 = berapa?" },
    { kata: ["urutan operasi", "kerjakan dulu", "kali dulu atau tambah", "kabataku", "mana yang duluan"],
      jawab: "[TAHAP:2]\nUrutan operasi: kerjakan yang di dalam kurung dulu, lalu perkalian/pembagian, baru penjumlahan/pengurangan. Pada aljabar, kurung dibuka dengan sifat distributif.\nPada `2 + 3(x − 1)`, bagian mana yang dikerjakan lebih dulu?" },
    { kata: ["kali kurung dengan kurung", "perkalian dua suku", "(x + 2)(x + 3)", "kurung dikali kurung", "perkalian bentuk aljabar"],
      jawab: "[TAHAP:2]\nUntuk mengalikan dua kurung, kalikan setiap suku di kurung pertama dengan setiap suku di kurung kedua. Contoh: `(x + 2)(x + 3)` = x·x + x·3 + 2·x + 2·3.\nSetelah itu, suku mana yang sejenis?" },
    { kata: ["kenapa minus jadi plus", "kenapa negatif kali negatif positif", "alasan minus kali minus"],
      jawab: "[TAHAP:3]\nBayangkan \"minus\" sebagai \"kebalikan\". Kebalikan dari kebalikan berarti kembali ke semula, jadi negatif × negatif = positif. Contoh: tidak \"tidak suka\" = suka.\nBisakah kamu memberi contoh lain dari kalimat sehari-hari?" },
    { kata: ["manfaat belajar", "buat apa belajar", "kenapa harus belajar", "penting gak", "penting tidak"],
      jawab: "[TAHAP:1]\nBelajar aljabar melatih berpikir runtut, teliti, dan logis. Kemampuan ini berguna untuk pelajaran lain, mengatur uang, sampai pekerjaan di masa depan.\nMenurutmu, kemampuan apa yang paling kamu butuhkan?" },
    { kata: ["teliti", "sering salah hitung", "ceroboh", "salah tanda terus"],
      jawab: "[TAHAP:3]\nSupaya teliti: tulis satu langkah per baris, beri warna atau garis bawah pada suku sejenis, dan cek tanda setiap membuka kurung.\nKesalahan apa yang paling sering kamu lakukan?" },
    { kata: ["lupa rumus", "susah hafal", "cara mengingat", "gampang lupa"],
      jawab: "[TAHAP:3]\nAljabar tidak perlu banyak hafalan, cukup pahami alasannya. Kalau tahu mengapa angka di depan kurung dikalikan ke semua suku, kamu tidak akan lupa.\nKonsep mana yang ingin kamu pahami alasannya?" },
    { kata: ["huruf apa saja", "boleh pakai huruf lain", "selain x", "huruf a b", "variabel lain"],
      jawab: "[TAHAP:1]\nVariabel boleh huruf apa saja, misalnya a, b, p, atau n. Biasanya dipilih huruf yang mudah diingat, misalnya h untuk harga atau p untuk panjang.\nKalau kamu memodelkan banyak pensil, huruf apa yang akan kamu pakai?" },
    { kata: ["konstanta negatif", "angka negatif sendiri", "suku negatif"],
      jawab: "[TAHAP:1]\nTanda di depan suku adalah milik suku itu. Pada `3x − 7`, konstantanya −7, bukan 7.\nPada `−2y + 5 − 9`, apa saja konstantanya?" },
    { kata: ["pecahan", "koefisien pecahan", "setengah x", "1/2"],
      jawab: "[TAHAP:2]\nKoefisien boleh berupa pecahan, misalnya `1/2 x`. Cara menggabungnya sama: jumlahkan koefisiennya. `1/2 x + 1/2 x = x`.\nBerapa hasil `3/4 x − 1/4 x`?" },
    { kata: ["desimal", "koma"],
      jawab: "[TAHAP:2]\nKoefisien desimal digabung seperti biasa: `1,5x + 2,5x = 4x`.\nBerapa hasil `0,5y + 1,2y`?" },
    { kata: ["chatbot", "kamu ai", "kamu robot", "kamu manusia", "pakai ai"],
      jawab: "[TAHAP:1]\nAku chatbot asisten belajar. Aku tidak memberi jawaban langsung, tapi membimbingmu berpikir langkah demi langkah.\nAda bagian materi yang ingin kita bahas sekarang?" },
    { kata: ["boleh tanya terus", "batas pertanyaan", "berapa kali tanya", "sampai kapan"],
      jawab: "[TAHAP:1]\nBoleh! Kamu bisa bertanya berapa kali pun, tidak ada batasnya.\nApa pertanyaanmu berikutnya?" },

    { kata: ["materi dari awal", "jelasin materi", "jelaskan materi", "rangkuman materi", "ringkasan materi", "materi hari ini", "materi aljabar", "belajar dari awal", "intinya apa"],
      jawab: "[TAHAP:1]\nRingkasan materi menyederhanakan bentuk aljabar:\n1. Kenali bagiannya: variabel, koefisien, konstanta, suku.\n2. Suku sejenis = variabel dan pangkatnya sama.\n3. Buka kurung dengan sifat distributif (hati-hati tanda minus).\n4. Kumpulkan suku sejenis, lalu hitung koefisiennya.\nKita mulai dari nomor berapa?" },

    // ---------- E. Belajar, perasaan, dan cara pakai ----------
    { kata: ["bingung", "tidak paham", "gak paham", "ga paham", "nggak ngerti", "gak ngerti", "ga ngerti", "tidak mengerti", "susah"], jenis: "umum",
      jawab: "[TAHAP:1]\nTidak apa-apa bingung, itu tanda kamu sedang belajar!\nCoba tulis soalnya, atau ceritakan bagian mana yang membuatmu bingung: membuka kurung, suku sejenis, atau soal cerita?" },
    { id: "jawaban", kata: ["jawabannya", "kasih jawaban", "kasih tau jawaban", "langsung jawab", "jawaban akhir", "kunci jawaban"], jenis: "umum",
      jawab: "[TAHAP:1]\nKak Jihan tidak memberi jawaban langsung, tapi akan menemanimu sampai kamu menemukannya sendiri. Itu jauh lebih berguna untuk ujian nanti!\nTulis soalnya, lalu ceritakan langkah pertama yang terpikir olehmu." },
    { kata: ["capek", "pusing", "stres", "menyerah", "males", "malas", "lelah"],
      jawab: "[TAHAP:1]\nBoleh istirahat sebentar, ya. Belajar sedikit-sedikit tetap ada hasilnya.\nKalau sudah siap, mau mulai dari soal yang mudah dulu?" },
    { kata: ["tips", "cara belajar", "biar jago", "supaya pintar", "agar paham"],
      jawab: "[TAHAP:3]\nTips belajar aljabar:\n1. Kenali suku sejenis lewat warnanya.\n2. Hati-hati dengan tanda minus.\n3. Selalu cek jawaban dengan x = 1.\nTips mana yang mau kamu latih dulu?" },
    { kata: ["cara pakai", "bisa apa", "fungsi chatbot", "kamu siapa", "siapa kamu"],
      jawab: "[TAHAP:1]\nAku Kak Jihan, teman berpikirmu. Tulis soal, tekan \"Minta petunjuk\" kalau buntu, atau tulis langkahmu lalu tekan \"Cek langkahku\".\nSoal apa yang ingin kamu kerjakan?" },
    { kata: ["kuis", "nilai kuis", "cara kuis"], jenis: "umum",
      jawab: "[TAHAP:1]\nKuis berisi 10 soal yang mencakup Reasoning, Formulating, Employing, dan Interpreting. Nilainya muncul otomatis di akhir.\nSaat mengerjakan, kamu boleh minta petunjuk ke Kak Jihan. Siap mencoba?" },
    { kata: ["terima kasih", "makasih", "thanks"],
      jawab: "[TAHAP:3]\nSama-sama! Kamu hebat sudah mau berusaha.\nBagian apa yang paling kamu pahami hari ini?" },
    { kata: ["halo", "hai", "hi kak", "assalamualaikum", "selamat pagi", "selamat siang", "selamat sore", "selamat malam"],
      jawab: "[TAHAP:1]\nHalo! Senang bertemu denganmu.\nHari ini kamu mau belajar apa: suku sejenis, membuka kurung, atau soal cerita?" }
  ];

  function rapikanTeks(t) {
    return " " + t.toLowerCase().replace(/[−–]/g, "-").replace(/\s+/g, " ") + " ";
  }

  const KATA_UMUM = new Set(["yang", "itu", "apa", "kak", "dong", "gimana", "bagaimana", "cara", "aku", "saya", "kalau", "dan", "atau", "ini", "ada", "jadi", "buat", "untuk", "dengan", "bisa", "tidak", "gak", "nggak", "kenapa", "mengapa"]);
  const pecahKata = (t) => t.split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !KATA_UMUM.has(w));

  function cariBank(teks) {
    const t = rapikanTeks(teks);
    const kataSiswa = pecahKata(t);
    let terbaik = null, skorTerbaik = 0;
    BANK.forEach((item) => {
      let skor = 0;
      item.kata.forEach((k) => { if (t.includes(k)) skor += k.length + 10; });
      // cadangan: kata penting yang mirip (misal "koefisiennya" ~ "koefisien")
      if (!skor) {
        const kunci = new Set(item.kata.flatMap(pecahKata));
        kataSiswa.forEach((w) => { for (const k of kunci) { if (w.startsWith(k) || k.startsWith(w)) { skor += 4; break; } } });
      }
      if (skor > skorTerbaik) { skorTerbaik = skor; terbaik = item; }
    });
    return terbaik ? Object.assign({ skor: skorTerbaik }, terbaik) : null;
  }

  function cekLangkah(langkah, sapa) {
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

  function balasDemo(teks) {
    const nama = namaSiswa().split(" ")[0];
    const sapa = nama ? nama + ", " : "";
    const isCek = /^Tolong cek langkahku:/i.test(teks);
    const tombolCepat = /^Aku (bingung mau mulai|minta petunjuk)/i.test(teks);
    const sedangKuis = window.konteksKuis && !window.konteksKuis.sudahDijawab;

    // --- Minta soal latihan: dibuat acak, lalu dibimbing dan dicek ---
    if (/soal latihan|latihan soal|kasih soal|beri soal|berikan soal|minta soal|soal lagi|latihan lagi/i.test(teks)) {
      const acak = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
      const p = acak(2, 5), q = acak(1, 6), r = acak(2, 4), t = acak(1, 5), u = acak(1, 9);
      const pilihan = [
        `${p}x + ${q} − ${r}x + ${u}`,
        `${p}(x + ${q}) − ${r}x`,
        `${p}x − ${r}(x − ${t}) + ${u}`,
        `${p}(2x + ${q}y) − ${r}(x − y)`
      ];
      soalDemo = pilihan[acak(0, pilihan.length - 1)]; tahapDemo = 1; levelBantuan = 0;
      return "[TAHAP:1]\nIni soal latihan untukmu: sederhanakan " + tulis(soalDemo) + ".\nTulis langkah pertamamu, nanti Kak Jihan cek. Apa yang kamu kerjakan lebih dulu?";
    }

    // --- Pertanyaan di luar materi diarahkan kembali dengan sopan ---
    const DI_LUAR = /\b(game|film|lagu|musik|makan|resep|pacar|bola|anime|drakor|tiktok|youtube|instagram|cuaca|planet|artis|presiden|hewan|kucing|liburan)\b/i;
    const ADA_MATERI = /aljabar|suku|variabel|koefisien|konstanta|kurung|soal|rumus|matematika|x|y/i;
    if (!isCek && DI_LUAR.test(teks) && !(ADA_MATERI.test(teks.replace(DI_LUAR, "")) && /aljabar|suku|soal|rumus/i.test(teks))) {
      return "[TAHAP:1]\nWah, itu menarik, tapi Kak Jihan khusus menemani belajar aljabar.\nYuk kembali belajar! Mau bahas suku sejenis, membuka kurung, atau soal cerita?";
    }

    // --- "Apakah 3x dan 5x sejenis?" → diperiksa sungguhan ---
    const tanyaSejenis = teks.replace(/[−–]/g, "-").match(/(-?\d*[a-z]+(?:\^?\d)?)\s+(?:dan|dengan|sama)\s+(-?\d*[a-z]+(?:\^?\d)?)\s+(?:itu\s+)?sejenis/i);
    if (tanyaSejenis && !/^(apakah|kalau|apa)$/i.test(tanyaSejenis[1])) {
      const bagianHuruf = (u) => u.toLowerCase().replace(/^-?\d*/, "").replace(/\^/g, "").split("").sort().join("");
      const [a, bb] = [tanyaSejenis[1], tanyaSejenis[2]];
      const sama = bagianHuruf(a) === bagianHuruf(bb) && bagianHuruf(a) !== "";
      return sama
        ? "[TAHAP:1]\nYa, " + tulis(a) + " dan " + tulis(bb) + " sejenis, karena variabel dan pangkatnya sama. Koefisiennya boleh berbeda.\nKalau digabung, " + tulis(a) + " dan " + tulis(bb) + " menjadi berapa?"
        : "[TAHAP:1]\nTidak, " + tulis(a) + " dan " + tulis(bb) + " tidak sejenis, karena variabel atau pangkatnya berbeda. Jadi keduanya tidak boleh digabung.\nCoba sebutkan satu suku yang sejenis dengan " + tulis(a) + "!";
    }

    // --- Pertanyaan umum dijawab dari bank bimbingan ---
    if (!isCek && !tombolCepat) {
      const item = cariBank(teks);
      const adaBentuk = !!ambilBentuk(teks);
      if (item && item.id === "jawaban") {
        return soalDemo
          ? "[TAHAP:2]\nKak Jihan tidak memberi jawaban langsung, tapi kita sudah dekat! Untuk " + tulis(soalDemo) + ", langkah apa yang sudah kamu tulis?\nTulis langkahmu lalu tekan \"Cek langkahku\"."
          : item.jawab;
      }
      if (item && (!adaBentuk || item.kuat) && !(item.jenis === "umum" && (sedangKuis || soalDemo))) return item.jawab;
    }

    // --- Saat kuis: jangan bocorkan jawaban ---
    const kk = window.konteksKuis;
    if (kk && !kk.sudahDijawab && !kk.literasi && !soalDemo) {
      const lvl = Math.max(levelBantuan, 1);
      if (lvl === 1) return "[TAHAP:1]\nAyo baca soal nomor " + kk.nomor + " pelan-pelan.\nInformasi apa saja yang diketahui, dan apa yang ditanyakan?";
      if (lvl === 2) return "[TAHAP:2]\nUbah dulu ceritanya menjadi bentuk aljabar, lalu sederhanakan: buka kurung, kumpulkan suku sejenis.\nBentuk aljabar apa yang kamu dapat?";
      return "[TAHAP:2]\nTulis langkahmu di kolom bawah, lalu tekan \"Cek langkahku\". Kak Jihan bantu periksa.\nPilihan mana yang paling cocok dengan hasil penyederhanaanmu?";
    }

    // --- Cek langkah siswa (tombol "Cek langkahku") ---
    if (isCek) return cekLangkah(ambilBentuk(teks.replace(/^Tolong cek langkahku:/i, "")), sapa);

    // --- Langkah yang dikirim dengan Enter juga dicek ---
    const bentukBaru = ambilBentuk(teks);
    if (bentukBaru && soalDemo && tahapDemo > 0 && !/soal (baru|lain)/i.test(teks)) {
      const kurungBaru = (bentukBaru.match(/\(/g) || []).length;
      const kurungLama = (soalDemo.match(/\(/g) || []).length;
      if (setara(soalDemo, bentukBaru) || kurungBaru < kurungLama) return cekLangkah(bentukBaru, sapa);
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
      if (/\b(game|main game|film|lagu|musik|makan|pacar|bola|anime|drakor|tiktok|youtube|instagram|cuaca)\b/i.test(teks)) {
        return "[TAHAP:1]\nWah, itu menarik, tapi Kak Jihan khusus menemani belajar aljabar.\nYuk kembali belajar! Mau bahas suku sejenis, membuka kurung, atau soal cerita?";
      }
      return "[TAHAP:1]\nPertanyaan menarik! Kak Jihan paling bisa membantu soal materi aljabar dan website ini, misalnya:\n• apa itu suku sejenis?\n• sejarah aljabar\n• contoh aljabar dalam kehidupan sehari-hari\n• halaman apa saja di website ini?\n• beri aku soal latihan\nKlik **Ide pertanyaan** untuk melihat pilihan lain, atau tulis soal yang ingin kamu kerjakan.";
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
      if (!langkah) { galat.textContent = "Ketik langkahmu di kolom bawah dulu, lalu klik 'Cek langkahku' (atau langsung kirim dengan Enter)."; kolom.focus(); return null; }
      return "Tolong cek langkahku: " + langkah;
    }
  };

  const IDE = ["Apa itu suku sejenis?", "Sejarah aljabar", "Contoh aljabar dalam kehidupan sehari-hari",
    "Beda bentuk aljabar dan persamaan", "Halaman apa saja di website ini?", "Arti warna pada suku",
    "Cara membuka kurung", "Kenapa minus kali minus jadi plus?", "Soal cerita mulai dari mana?",
    "Arti angka 1-2-3 di atas chat", "Beri aku soal latihan", "Tips persiapan ulangan"];
  function tampilIde() {
    const el = tambahPesan("assistant", "Pilih salah satu pertanyaan ini, atau tulis pertanyaanmu sendiri:");
    const grup = document.createElement("div");
    grup.className = "cb-ide";
    IDE.forEach((q) => {
      const t = document.createElement("button");
      t.type = "button"; t.textContent = q;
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

  // ---------- Buka / tutup ----------
  function buka() {
    jendela.hidden = false;
    tombolBuka.hidden = true;
    if (!isi.children.length) {
      const nama = namaSiswa().split(" ")[0];
      tambahPesan("assistant",
        `Halo${nama ? ", " + nama : ""}! Aku Kak Jihan. Aku tidak akan langsung memberi jawaban, tapi aku akan menemanimu berpikir langkah demi langkah.\n\nKamu boleh bertanya apa saja tentang materi aljabar dan website ini, atau tulis soal yang ingin kamu kerjakan. Klik **Ide pertanyaan** kalau bingung mau tanya apa.`);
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

  // Dipanggil dari halaman Soal Literasi: buka chat untuk soal tertentu
  window.bukaChatKakJihan = function (pesan, ekspresi) {
    buka();
    soalDemo = ekspresi || ""; tahapDemo = ekspresi ? 1 : 0; levelBantuan = 0;
    if (pesan) kirim(pesan);
  };

  // Saat soal kuis berganti, bantuan kembali ke level 0
  window.addEventListener("soal-berganti", () => { levelBantuan = 0; });
})();
