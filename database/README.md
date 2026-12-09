# Database Neon PostgreSQL — Aljabar Menyenangkan

Dokumen ini menjelaskan struktur tabel dan cara menjalankan migration SQL pada database **Neon PostgreSQL**.

## Daftar Tabel

1. `schema_migrations` — mencatat versi dan checksum migration yang sudah dijalankan.
2. `users` — identitas ringan siswa/pengguna berdasarkan hash token klien (tanpa password plaintext).
3. `conversations` — metadata sesi percakapan Kak Jihan, pemilik (`owner_key_hash`), dan rolling summary.
4. `conversation_messages` — riwayat pesan `user` dan `assistant` beserta metadata intent/domain/tahap RMT.
5. `quiz_sessions` — sesi kuis otoritatif dengan `token_version` untuk rotasi token dan pencegahan replay.
6. `quiz_answers` — jawaban per soal dengan `UNIQUE (session_id, question_number)` untuk mencegah jawaban duplikat.
7. `quiz_results` — nilai akhir, jumlah benar/salah, dan rincian skor indikator R, F, E, I yang dihitung backend.
8. `rate_limits` — pencatatan kuota request per IP/pengguna secara terdistribusi di lingkungan serverless.

## Persiapan di Neon

1. Buat project dan database di Neon Console (atau gunakan database Neon yang sudah ada).
2. Salin **Connection String** (format `postgresql://...sslmode=require`).
3. Tambahkan ke file `.env` lokal Anda:
   ```env
   DATABASE_URL=postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require
   ```
4. Pastikan file `.env` tidak pernah di-commit ke Git.

## Menjalankan & Memeriksa Migration Secara Lokal

1. Cek koneksi database Neon:
   ```bash
   npm run db:check
   ```
2. Jalankan migration SQL secara aman (idempotent, berjalan dalam transaksi):
   ```bash
   npm run db:migrate
   ```
   Catatan: Migration **tidak** dijalankan otomatis saat server startup agar tidak mengubah schema tanpa persetujuan.

## Menjalankan Manual lewat Neon SQL Editor (Opsional)

Jika ingin menjalankan secara manual di Neon Console → **SQL Editor**:
1. Buka file `database/migrations/001_initial_schema.sql`.
2. Salin seluruh isi SQL dan jalankan di SQL Editor Neon.
3. Jalankan `npm run db:check` di lokal untuk memverifikasi ke-8 tabel telah tersedia.
