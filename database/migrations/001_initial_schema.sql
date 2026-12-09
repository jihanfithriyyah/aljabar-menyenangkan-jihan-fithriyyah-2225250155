-- =========================================================
-- MIGRATION 001: INITIAL SCHEMA — ALJABAR MENYENANGKAN
-- Target: Neon PostgreSQL (idempotent / aman dijalankan ulang)
-- Tidak menyimpan password plaintext maupun API key/secret.
-- =========================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Pelacak versi migration
CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  checksum VARCHAR(64) NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Pengguna anonim/siswa (tanpa password plaintext atau PII berlebih)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_token_hash VARCHAR(64) NOT NULL UNIQUE,
  display_name VARCHAR(80) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_updated_at ON users (updated_at DESC);

-- 3. Sesi percakapan Kak Jihan AI 3.0 (terisolasi per owner_key_hash)
CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  owner_key_hash VARCHAR(64) NOT NULL,
  title VARCHAR(160) NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  halaman VARCHAR(60) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_owner_updated
  ON conversations (owner_key_hash, updated_at DESC);

-- 4. Pesan percakapan
CREATE TABLE IF NOT EXISTS conversation_messages (
  id BIGSERIAL PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  intent VARCHAR(40),
  domain VARCHAR(20),
  tahap SMALLINT CHECK (tahap IS NULL OR tahap IN (1, 2, 3)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conv_messages_conv_id
  ON conversation_messages (conversation_id, id ASC);

-- 5. Sesi kuis otoritatif (token_version mencegah replay token lama)
CREATE TABLE IF NOT EXISTS quiz_sessions (
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  owner_key_hash VARCHAR(64) NOT NULL,
  token_version INTEGER NOT NULL DEFAULT 1 CHECK (token_version >= 1),
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'expired')),
  total_questions SMALLINT NOT NULL DEFAULT 10,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_quiz_sessions_owner_status
  ON quiz_sessions (owner_key_hash, status, expires_at DESC);

-- 6. Jawaban kuis per soal (UNIQUE mencegah jawaban ganda & race condition)
CREATE TABLE IF NOT EXISTS quiz_answers (
  id BIGSERIAL PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES quiz_sessions(id) ON DELETE CASCADE,
  question_number SMALLINT NOT NULL CHECK (question_number BETWEEN 1 AND 10),
  selected_option_index SMALLINT NOT NULL CHECK (selected_option_index BETWEEN 0 AND 3),
  selected_option TEXT NOT NULL,
  is_correct BOOLEAN NOT NULL,
  answered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_quiz_answers_session_question UNIQUE (session_id, question_number)
);

CREATE INDEX IF NOT EXISTS idx_quiz_answers_session
  ON quiz_answers (session_id, question_number ASC);

-- 7. Hasil akhir kuis (dihitung backend dari quiz_answers)
CREATE TABLE IF NOT EXISTS quiz_results (
  id BIGSERIAL PRIMARY KEY,
  session_id UUID NOT NULL UNIQUE REFERENCES quiz_sessions(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  owner_key_hash VARCHAR(64) NOT NULL,
  student_name VARCHAR(80) NOT NULL DEFAULT '',
  correct_count SMALLINT NOT NULL,
  wrong_count SMALLINT NOT NULL,
  total_questions SMALLINT NOT NULL,
  score SMALLINT NOT NULL,
  indicator_scores JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quiz_results_owner_created
  ON quiz_results (owner_key_hash, created_at DESC);

-- 8. Rate limiter terdistribusi lintas instance serverless
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key VARCHAR(128) PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  request_count INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window_start
  ON rate_limits (window_start);
