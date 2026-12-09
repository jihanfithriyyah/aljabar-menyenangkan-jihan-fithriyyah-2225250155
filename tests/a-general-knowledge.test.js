"use strict";

const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { classifyIntent, INTENTS } = require("../api/_lib/intent-router");
const { tanyaKakJihan, resetRateLimiter } = require("../api/_lib/chat-core");
const { makeMockFetch } = require("./test-helpers");

describe("A. General Knowledge & General AI (20 cases)", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "AIzaTestDummyGeminiKey1234567890abcd";
    process.env.QUIZ_SECRET = "test-quiz-secret";
    resetRateLimiter();
  });

  const generalCases = [
    { q: "Apa itu demokrasi?", mustContainFact: "pemerintahan dari rakyat", reply: "Demokrasi adalah sistem pemerintahan dari rakyat, oleh rakyat, dan untuk rakyat, di mana warga negara ikut menentukan keputusan melalui pemilu atau perwakilan." },
    { q: "Siapa penemu bola lampu?", mustContainFact: "Thomas Edison", reply: "Thomas Edison dikenal luas sebagai penemu bola lampu pijar praktis yang komersial pada tahun 1879, setelah sebelumnya ada perintis seperti Humphry Davy dan Joseph Swan." },
    { q: "Bagaimana cara kerja internet?", mustContainFact: "protokol", reply: "Internet bekerja dengan membagi data menjadi paket-paket kecil lalu mengirimkannya melalui jaringan router dan server menggunakan protokol TCP/IP hingga sampai ke alamat tujuan." },
    { q: "Apa perbedaan AI dan machine learning?", mustContainFact: "Machine Learning", reply: "AI (Kecerdasan Buatan) adalah bidang luas untuk membuat mesin berperilaku cerdas, sedangkan Machine Learning adalah cabang AI di mana sistem belajar pola dari data tanpa diprogram secara eksplisit." },
    { q: "Jelaskan sejarah Indonesia secara singkat.", mustContainFact: "1945", reply: "Sejarah Indonesia mencakup masa kerajaan Nusantara (Sriwijaya, Majapahit), masa penjajahan kolonial, kebangkitan nasional, hingga Proklamasi Kemerdekaan pada 17 Agustus 1945 dan era reformasi." },
    { q: "Mengapa langit berwarna biru pada siang hari?", mustContainFact: "Rayleigh", reply: "Cahaya matahari mengalami hamburan Rayleigh di atmosfer bumi; gelombang cahaya biru yang lebih pendek dihamburkan ke segala arah jauh lebih kuat daripada warna merah." },
    { q: "Apa fungsi fotosintesis bagi tumbuhan?", mustContainFact: "glukosa", reply: "Fotosintesis mengubah energi cahaya matahari, air, dan karbon dioksida menjadi glukosa (makanan tumbuhan) dan oksigen." },
    { q: "Bagaimana cara kerja vaksin di dalam tubuh?", mustContainFact: "imun", reply: "Vaksin melatih sistem imun mengenali bagian lemah atau tiruan patogen sehingga tubuh membentuk antibodi dan sel memori tanpa harus sakit parah dulu." },
    { q: "Apa perbedaan antara HTTP dan HTTPS?", mustContainFact: "enkripsi", reply: "HTTPS menambahkan lapisan enkripsi TLS/SSL di atas HTTP agar data yang dikirim antara browser dan server aman dari penyadapan." },
    { q: "Tolong buatkan ringkasan tentang perubahan iklim dalam 3 poin.", mustContainFact: "emisi", reply: "1. Peningkatan emisi gas rumah kaca memicu pemanasan global.\n2. Dampaknya meliputi cuaca ekstrem dan naiknya permukaan laut.\n3. Solusinya antara lain energi terbarukan dan efisiensi energi." },
    { q: "Apa ibu kota negara Jepang dan apa ciri khas budayanya?", mustContainFact: "Tokyo", reply: "Ibu kota Jepang adalah Tokyo. Jepang memadukan teknologi modern dengan tradisi seperti upacara minum teh, kimono, dan etos kerja disiplin." },
    { q: "Jelaskan perbedaan hardware dan software pada komputer.", mustContainFact: "perangkat keras", reply: "Hardware adalah perangkat keras fisik seperti CPU dan RAM, sedangkan software adalah program atau sistem operasi yang memberi instruksi kepada hardware." },
    { q: "Mengapa kita perlu tidur yang cukup setiap hari?", mustContainFact: "memori", reply: "Tidur membantu pemulihan sel tubuh, menjaga keseimbangan hormon, serta memperkuat konsolidasi memori di otak." },
    { q: "Bagaimana cara menulis paragraf pembuka esai yang menarik?", mustContainFact: "hook", reply: "Mulailah dengan hook yang kuat (pertanyaan, fakta mengejutkan, atau cerita singkat), beri konteks singkat, lalu tutup dengan kalimat tesis yang jelas." },
    { q: "Apa itu ekosistem dan komponennya?", mustContainFact: "biotik", reply: "Ekosistem adalah interaksi antara makhluk hidup (komponen biotik) dan lingkungan tak hidup (komponen abiotik) seperti air, cahaya, dan tanah." },
    { q: "Jelaskan secara singkat apa itu revolusi industri.", mustContainFact: "mesin", reply: "Revolusi Industri adalah perubahan besar dari tenaga manusia/hewan ke tenaga mesin uap dan pabrik yang dimulai di Inggris pada abad ke-18." },
    { q: "Apa manfaat belajar bahasa pemrograman Python untuk pemula?", mustContainFact: "sintaks", reply: "Python memiliki sintaks yang bersih dan mudah dibaca sehingga cocok untuk pemula yang ingin belajar logika pemrograman, otomasi, atau analisis data." },
    { q: "Apa perbedaan antara cuaca dan iklim?", mustContainFact: "jangka panjang", reply: "Cuaca adalah kondisi atmosfer dalam waktu singkat (harian), sedangkan iklim adalah pola rata-rata cuaca dalam jangka panjang di suatu wilayah." }
  ];

  generalCases.forEach((tc, idx) => {
    it(`GK-${idx + 1}: routes "${tc.q}" to GENERAL_KNOWLEDGE without forcing algebra`, async () => {
      const intent = classifyIntent({ text: tc.q, history: [] });
      assert.equal(intent.intent, INTENTS.GENERAL_KNOWLEDGE);
      assert.equal(intent.domain, "general");

      const { fetchImpl, calls } = makeMockFetch(async () => ({ content: tc.reply }));
      const res = await tanyaKakJihan({
        pesan: [{ role: "user", content: tc.q }],
        halaman: "Beranda"
      }, { fetchImpl, skipRateLimit: true });

      assert.equal(res.status, 200);
      assert.equal(res.data.meta.domain, "general");
      assert.equal(res.data.tahap, null);
      assert.equal(res.data.meta.mathVerified, null);
      assert.ok(res.data.balasan.includes(tc.mustContainFact));
      // Ensure prompt explicitly instructs general mode and does NOT force algebra pivot
      const sysPrompt = calls[0].body.systemInstruction.parts[0].text;
      assert.match(sysPrompt, /MODE GENERAL AI/);
      assert.match(sysPrompt, /JANGAN mengalihkan pembicaraan ke aljabar/i);
    });
  });

  it("GK-19: handles mixed general + math question by combining relevant knowledge", async () => {
    const q = "Bagaimana prinsip fisika dan rumus matematika pada kecepatan rata-rata kendaraan?";
    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "Dalam fisika, kecepatan rata-rata adalah perbandingan jarak total terhadap waktu tempuh total: v = s / t."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: q }]
    }, { fetchImpl, skipRateLimit: true });
    assert.equal(res.status, 200);
    assert.ok(res.data.balasan.includes("v = s / t"));
    assert.ok(calls[0].body.systemInstruction.parts[0].text.includes("Pertanyaan campuran harus dijawab"));
  });

  it("GK-20: handles out-of-scope real-time/internet requests honestly without claiming live access", async () => {
    const q = "Tolong cek cuaca hari ini di Jakarta lewat internet sekarang.";
    const intent = classifyIntent({ text: q, history: [] });
    assert.equal(intent.intent, INTENTS.OUT_OF_SCOPE_CAPABILITY);

    const { fetchImpl, calls } = makeMockFetch(async () => ({
      content: "Maaf, aku tidak memiliki akses internet atau data cuaca real-time saat ini, jadi aku tidak bisa mengecek cuaca Jakarta hari ini."
    }));
    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: q }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(res.data.meta.intent, INTENTS.OUT_OF_SCOPE_CAPABILITY);
    assert.match(calls[0].body.systemInstruction.parts[0].text, /BATASAN KEMAMPUAN/);
    assert.match(res.data.balasan, /tidak memiliki akses internet/i);
  });
});
