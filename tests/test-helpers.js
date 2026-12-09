"use strict";

const crypto = require("crypto");

function makeMockFetch(responder) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, headers: init.headers || {}, body });
    const out = await responder({ url, init, body, callIndex: calls.length - 1 });
    const defaultGeminiJson = {
      candidates: [
        {
          content: {
            role: "model",
            parts: [{ text: out.content ?? "" }]
          },
          finishReason: out.finishReason || "STOP"
        }
      ]
    };
    const payload = out.json !== undefined ? out.json : defaultGeminiJson;
    return {
      ok: (out.status || 200) >= 200 && (out.status || 200) < 300,
      status: out.status || 200,
      text: async () => (typeof out.rawText === "string" ? out.rawText : JSON.stringify(payload)),
      json: async () => payload
    };
  };
  return { fetchImpl, calls };
}

/**
 * In-process PostgreSQL-compatible mock driver for Neon HTTP `sql.query` & `sql.transaction`.
 * Simulates primary keys, UNIQUE constraints (23505), optimistic token_version locking,
 * transactions with rollback, and parameterized queries.
 */
function createMockNeonDb() {
  const state = {
    schema_migrations: [],
    users: [],
    conversations: [],
    conversation_messages: [],
    quiz_sessions: [],
    quiz_answers: [],
    quiz_results: [],
    rate_limits: [],
    seqMsgId: 1,
    seqAnsId: 1,
    seqResId: 1,
    failNext: null
  };

  function cloneState() {
    return JSON.parse(JSON.stringify(state));
  }

  function restoreState(snap) {
    for (const k of Object.keys(snap)) state[k] = snap[k];
  }

  async function execQuery(text, params = []) {
    if (state.failNext) {
      const err = state.failNext;
      state.failNext = null;
      throw err;
    }

    const sql = String(text || "").replace(/\s+/g, " ").trim();

    if (/^SELECT 1 AS ok/i.test(sql)) {
      return [{ ok: 1 }];
    }

    if (/FROM information_schema\.tables/i.test(sql)) {
      const requested = Array.isArray(params[0]) ? params[0] : [];
      return requested.map((t) => ({ table_name: t }));
    }

    if (/^CREATE (EXTENSION|TABLE|INDEX)/i.test(sql)) {
      return [];
    }

    // schema_migrations
    if (/SELECT version, checksum FROM schema_migrations/i.test(sql)) {
      return state.schema_migrations.map((r) => ({ ...r }));
    }
    if (/INSERT INTO schema_migrations/i.test(sql)) {
      const [version, name, checksum] = params;
      if (state.schema_migrations.some((r) => r.version === version)) {
        const err = new Error("duplicate key value violates unique constraint");
        err.code = "23505";
        throw err;
      }
      state.schema_migrations.push({ version, name, checksum, applied_at: new Date().toISOString() });
      return [];
    }

    // users upsert
    if (/INSERT INTO users \(client_token_hash, display_name\)/i.test(sql)) {
      const [hash, displayName] = params;
      let user = state.users.find((u) => u.client_token_hash === hash);
      if (user) {
        if (displayName) user.display_name = displayName;
        user.updated_at = new Date().toISOString();
      } else {
        user = {
          id: crypto.randomUUID(),
          client_token_hash: hash,
          display_name: displayName || "",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        state.users.push(user);
      }
      return [{ id: user.id }];
    }

    // conversations
    if (/SELECT id, owner_key_hash, summary(?:, halaman, created_at, updated_at)? FROM conversations WHERE id = \$1/i.test(sql)) {
      const c = state.conversations.find((r) => r.id === params[0]);
      return c ? [{ ...c }] : [];
    }
    if (/SELECT id FROM conversations WHERE id = \$1 AND owner_key_hash = \$2/i.test(sql)) {
      const c = state.conversations.find((r) => r.id === params[0] && r.owner_key_hash === params[1]);
      return c ? [{ id: c.id }] : [];
    }
    if (/INSERT INTO conversations/i.test(sql)) {
      const [id, user_id, owner_key_hash, halaman] = params;
      state.conversations.push({
        id,
        user_id,
        owner_key_hash,
        title: "",
        summary: "",
        halaman: halaman || "",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
      return [];
    }
    if (/UPDATE conversations SET summary = \$2/i.test(sql)) {
      const [id, summary, title, owner_key_hash] = params;
      const c = state.conversations.find((r) => r.id === id && r.owner_key_hash === owner_key_hash);
      if (c) {
        c.summary = summary;
        if (!c.title) c.title = title;
        c.updated_at = new Date().toISOString();
      }
      return [];
    }
    if (/FROM conversation_messages WHERE conversation_id = \$1 ORDER BY id DESC/i.test(sql)) {
      return state.conversation_messages
        .filter((m) => m.conversation_id === params[0])
        .sort((a, b) => b.id - a.id)
        .slice(0, 24)
        .map((m) => ({ role: m.role, content: m.content }));
    }
    if (/FROM conversation_messages WHERE conversation_id = \$1 ORDER BY id ASC/i.test(sql)) {
      return state.conversation_messages
        .filter((m) => m.conversation_id === params[0])
        .sort((a, b) => a.id - b.id)
        .slice(0, 60)
        .map((m) => ({ ...m }));
    }
    if (/INSERT INTO conversation_messages/i.test(sql)) {
      const isAssistant = sql.includes("'assistant'");
      const [conversation_id, content, intent, domain, tahap] = params;
      state.conversation_messages.push({
        id: state.seqMsgId++,
        conversation_id,
        role: isAssistant ? "assistant" : "user",
        content,
        intent: intent || null,
        domain: domain || null,
        tahap: tahap ?? null,
        created_at: new Date().toISOString()
      });
      return [];
    }

    // quiz_sessions
    if (/INSERT INTO quiz_sessions/i.test(sql)) {
      const [id, user_id, owner_key_hash, total_questions, expires_at] = params;
      state.quiz_sessions.push({
        id,
        user_id,
        owner_key_hash,
        token_version: 1,
        status: "active",
        total_questions,
        expires_at,
        created_at: new Date().toISOString(),
        completed_at: null
      });
      return [];
    }
    if (/FROM quiz_sessions WHERE id = \$1/i.test(sql)) {
      const s = state.quiz_sessions.find((r) => r.id === params[0]);
      return s ? [{ ...s }] : [];
    }

    // Atomic CTE for quiz_answer
    if (/WITH upd AS \( UPDATE quiz_sessions/i.test(sql)) {
      const [sid, ownerKeyHash, expectedVer, qNum, optIdx, chosenText, isCorrect] = params;
      const sess = state.quiz_sessions.find((r) =>
        r.id === sid &&
        r.owner_key_hash === ownerKeyHash &&
        Number(r.token_version) === Number(expectedVer) &&
        r.status === "active" &&
        new Date(r.expires_at).getTime() > Date.now()
      );
      if (!sess) {
        return [{ new_version: null, inserted_question: null }];
      }
      if (state.quiz_answers.some((a) => a.session_id === sid && Number(a.question_number) === Number(qNum))) {
        const err = new Error("duplicate key value violates unique constraint uq_quiz_answers_session_question");
        err.code = "23505";
        throw err;
      }
      sess.token_version += 1;
      state.quiz_answers.push({
        id: state.seqAnsId++,
        session_id: sid,
        question_number: Number(qNum),
        selected_option_index: Number(optIdx),
        selected_option: chosenText,
        is_correct: Boolean(isCorrect),
        answered_at: new Date().toISOString()
      });
      return [{ new_version: sess.token_version, inserted_question: Number(qNum) }];
    }

    // quiz_answers selects
    if (/SELECT question_number FROM quiz_answers WHERE session_id = \$1/i.test(sql)) {
      return state.quiz_answers
        .filter((a) => a.session_id === params[0])
        .sort((a, b) => a.question_number - b.question_number)
        .map((a) => ({ question_number: a.question_number }));
    }
    if (/SELECT question_number, selected_option_index, selected_option, is_correct FROM quiz_answers WHERE session_id = \$1/i.test(sql)) {
      return state.quiz_answers
        .filter((a) => a.session_id === params[0])
        .sort((a, b) => a.question_number - b.question_number)
        .map((a) => ({ ...a }));
    }

    // quiz_finish updates & results
    if (/UPDATE quiz_sessions SET status = 'completed'/i.test(sql)) {
      const [sid, ownerKeyHash, expectedVer] = params;
      const sess = state.quiz_sessions.find((r) =>
        r.id === sid &&
        r.owner_key_hash === ownerKeyHash &&
        Number(r.token_version) === Number(expectedVer) &&
        r.status === "active"
      );
      if (sess) {
        sess.status = "completed";
        sess.token_version += 1;
        sess.completed_at = new Date().toISOString();
      }
      return [];
    }
    if (/INSERT INTO quiz_results/i.test(sql)) {
      const [session_id, user_id, owner_key_hash, student_name, correct_count, wrong_count, total_questions, score, indicator_scores] = params;
      if (!state.quiz_results.some((r) => r.session_id === session_id)) {
        state.quiz_results.push({
          id: state.seqResId++,
          session_id,
          user_id,
          owner_key_hash,
          student_name,
          correct_count,
          wrong_count,
          total_questions,
          score,
          indicator_scores: JSON.parse(indicator_scores),
          created_at: new Date().toISOString()
        });
      }
      return [];
    }

    // rate_limits upsert
    if (/INSERT INTO rate_limits/i.test(sql)) {
      const [bucketKey, windowMs] = params;
      const now = Date.now();
      let row = state.rate_limits.find((r) => r.bucket_key === bucketKey);
      if (!row) {
        row = { bucket_key: bucketKey, window_start_ms: now, request_count: 1 };
        state.rate_limits.push(row);
      } else if (now - row.window_start_ms >= windowMs) {
        row.window_start_ms = now;
        row.request_count = 1;
      } else {
        row.request_count += 1;
      }
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - row.window_start_ms)) / 1000));
      return [{ request_count: row.request_count, retry_after_sec: retryAfterSec }];
    }

    throw new Error(`MockNeonDb: unsupported SQL query: ${sql.slice(0, 120)}`);
  }

  return {
    state,
    query(text, params = []) {
      // Lazy thenable matching NeonQueryPromise: executes only when awaited or inside transaction()
      let cachedPromise = null;
      const run = () => {
        if (!cachedPromise) cachedPromise = execQuery(text, params);
        return cachedPromise;
      };
      return {
        then(resolve, reject) {
          return run().then(resolve, reject);
        },
        catch(reject) {
          return run().catch(reject);
        }
      };
    },
    async transaction(pendingQueries) {
      const snap = cloneState();
      try {
        const results = [];
        for (const q of pendingQueries) {
          results.push(await q);
        }
        return results;
      } catch (err) {
        restoreState(snap);
        throw err;
      }
    },
    reset() {
      state.schema_migrations = [];
      state.users = [];
      state.conversations = [];
      state.conversation_messages = [];
      state.quiz_sessions = [];
      state.quiz_answers = [];
      state.quiz_results = [];
      state.rate_limits = [];
      state.seqMsgId = 1;
      state.seqAnsId = 1;
      state.seqResId = 1;
      state.failNext = null;
    }
  };
}

module.exports = { makeMockFetch, createMockNeonDb };
