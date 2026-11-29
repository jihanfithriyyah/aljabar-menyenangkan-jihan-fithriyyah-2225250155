# Aljabar Menyenangkan – Belajar Menyederhanakan Bentuk Aljabar bersama Kak Jihan

Website pembelajaran untuk siswa SMP kelas VIII, dilengkapi chatbot **"Tanya Kak Jihan"**
berbasis **DeepSeek API** yang berperan sebagai **pembimbing proses berpikir matematis**.

Dibuat oleh: Jihan Fithriyyah (NIM 2225250155)

## Fitur chatbot (fungsi pedagogis)

| Tuntutan | Penerapan |
|---|---|
| Membimbing Mathematical Literacy bertahap | Chatbot memandu: pahami informasi → rumuskan model → kerjakan prosedur → tafsirkan/periksa hasil |
| Rigorous Mathematical Thinking (RMT) | Setiap balasan diberi penanda tahap RMT (1 Pengembangan Kognitif, 2 Konten sebagai Proses, 3 Praktik Konstruksi Konseptual) yang tampil di jendela chat |
| Intrinsic Load | Satu balasan = satu langkah/satu pertanyaan; soal dipecah menjadi langkah kecil |
| Extraneous Load | Balasan maksimal 4–5 kalimat pendek; bentuk aljabar otomatis diberi warna suku sejenis (sama dengan materi) |
| Germane Load | Setiap balasan diakhiri pertanyaan yang meminta siswa berpikir/menjelaskan alasan |
| Petunjuk sesuai kesulitan | Tombol "Aku bingung mulai dari mana", "Minta petunjuk" (level 1→3) dan "Cek langkahku" |
| Tidak memberi jawaban akhir | Aturan wajib di prompt; saat kuis, chatbot hanya menerima soal & pilihan (tanpa kunci jawaban) |

Aturan pedagogis lengkap ada di `api/prompt-rmt.js`.

## Keamanan API Key

- API Key **tidak** ada di kode frontend dan **tidak** diunggah ke GitHub.
- Lokal: disimpan di file `.env` (diabaikan oleh `.gitignore`).
- Online: disimpan di **Environment variables** Netlify dengan nama `DEEPSEEK_API_KEY`.
- Browser hanya memanggil backend `/api/chat` (`server.js` lokal / `netlify/functions/chat.js` online).

## Menjalankan di laptop

1. Pasang Node.js (versi 18 ke atas).
2. Salin `.env.example` menjadi `.env`, isi `DEEPSEEK_API_KEY`.
3. Di Terminal VS Code: `node server.js`
4. Buka `http://localhost:3000`

## Struktur

```
index.html, kenalan.html, metode.html, contoh.html, kuis.html   halaman website
css/style.css, js/script.js, js/chatbot.js                      tampilan & interaksi
api/prompt-rmt.js      aturan RMT + Cognitive Load (otak chatbot)
api/chat-core.js       penghubung ke DeepSeek (backend)
netlify/functions/chat.js, netlify.toml   backend online di Netlify
server.js              server lokal untuk uji coba
.env.example           contoh tempat API Key
```
