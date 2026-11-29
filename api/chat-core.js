/* =========================================================
   INTI CHATBOT – mengirim pesan ke DeepSeek dari BACKEND.
   API Key diambil dari variabel lingkungan DEEPSEEK_API_KEY,
   tidak pernah dikirim ke browser siswa.
   ========================================================= */
const { buatPromptSistem } = require("./prompt-rmt");

const BATAS_PESAN = 12;     // hanya 12 pesan terakhir yang dikirim (hemat & fokus)
const BATAS_HURUF = 600;    // panjang maksimal satu pesan siswa

async function tanyaDeepSeek(body) {
  const kunci = process.env.DEEPSEEK_API_KEY;
  if (!kunci) {
    return { status: 500, data: { error: "API Key DeepSeek belum diatur di server (DEEPSEEK_API_KEY)." } };
  }

  const riwayat = Array.isArray(body.pesan) ? body.pesan : [];
  const pesanBersih = riwayat
    .filter((p) => p && (p.role === "user" || p.role === "assistant") && typeof p.content === "string")
    .slice(-BATAS_PESAN)
    .map((p) => ({ role: p.role, content: p.content.slice(0, BATAS_HURUF) }));

  if (!pesanBersih.length || pesanBersih[pesanBersih.length - 1].role !== "user") {
    return { status: 400, data: { error: "Pesan siswa kosong." } };
  }

  const promptSistem = buatPromptSistem({
    halaman: String(body.halaman || "").slice(0, 40),
    namaSiswa: String(body.namaSiswa || "").slice(0, 40),
    levelBantuan: Math.max(0, Math.min(3, Number(body.levelBantuan) || 0)),
    konteksKuis: body.konteksKuis || null
  });

  // Alamat layanan: DeepSeek langsung (bawaan) atau perantara seperti OpenRouter
  const alamat = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
  const jawab = await fetch(alamat + "/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${kunci}`,
      "X-Title": "Aljabar Menyenangkan"
    },
    body: JSON.stringify({
      model: process.env.DEEPSEEK_MODEL || "deepseek-chat",
      messages: [{ role: "system", content: promptSistem }, ...pesanBersih],
      temperature: 0.4,
      max_tokens: 400
    })
  });

  if (!jawab.ok) {
    const teks = await jawab.text();
    console.error("DeepSeek error", jawab.status, teks);
    return { status: 502, data: { error: "Kak Jihan sedang tidak bisa dihubungi. Coba lagi sebentar, ya." } };
  }

  const hasil = await jawab.json();
  const balasan = (hasil.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim() || "Maaf, Kak Jihan belum bisa menjawab. Coba tulis ulang pertanyaanmu, ya.";
  return { status: 200, data: { balasan } };
}

module.exports = { tanyaDeepSeek };
