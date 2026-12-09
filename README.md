# Aljabar Menyenangkan – Belajar Menyederhanakan Bentuk Aljabar bersama Kak Jihan

Website pembelajaran untuk siswa SMP kelas VIII, dilengkapi asisten AI **"Tanya Kak Jihan AI 3.0"**
berbasis **Google Gemini API**, **Vercel Serverless**, dan **Neon PostgreSQL**.

Dibuat oleh: Jihan Fithriyyah (NIM 2225250155)

## Fitur Utama

- **Kak Jihan AI 3.0 (Hybrid + Explain)**: General-Purpose AI Assistant sekaligus tutor matematika dengan pendekatan RMT adaptif, intent router, context summarization, dan mathematical reasoning engine deterministik tanpa `eval()`/`Function()`.
- **Kuis & Keamanan Sisi Server**: Bank soal, kunci jawaban, pembahasan, token rotasi HMAC-SHA256, dan penilaian akhir dikelola penuh oleh backend + Neon PostgreSQL.
- **Materi Pembelajaran**: Beranda, Kenalan Aljabar, Metode (5 cara menyederhanakan), Contoh Soal (6 contoh), Kuis (10 soal), dan Soal Literasi (4 soal uraian).

## Keamanan API Key & Database

- `GEMINI_API_KEY`, `DATABASE_URL`, dan `QUIZ_SECRET` hanya diakses di backend dan tidak pernah dikirim ke browser.
- Lokal: disimpan di `.env` (diabaikan oleh `.gitignore`).
- Produksi: disimpan di **Environment Variables** Vercel.

## Menjalankan di Laptop

1. Pasang Node.js (versi 18 ke atas) dan jalankan `npm install`.
2. Salin `.env.example` menjadi `.env`, isi `GEMINI_API_KEY`, `GEMINI_MODEL`, `DATABASE_URL`, dan `QUIZ_SECRET`.
3. Cek database & jalankan migration: `npm run db:check` lalu `npm run db:migrate`.
4. Jalankan server lokal: `npm run dev`
5. Buka `http://localhost:3000`.

## Struktur Project

```text
index.html, kenalan.html, metode.html, contoh.html, kuis.html, literasi.html
css/style.css, js/script.js, js/chatbot.js, service-worker.js, manifest.json
api/chat.js            Vercel Serverless Function (POST /api/chat)
api/_lib/              Modul backend (Gemini adapter, math engine, quiz security, Neon DB)
database/              Migration SQL & panduan Neon PostgreSQL
scripts/               db-migrate.js, db-check.js, build-check.js
tests/                 Automated tests (6 suite)
server.js              Server lokal untuk development
vercel.json            Konfigurasi routing & header keamanan Vercel
```
