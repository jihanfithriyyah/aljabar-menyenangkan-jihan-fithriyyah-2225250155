/* =========================================================
   CONVERSATION PERSISTENCE STORE — NEON POSTGRESQL
   Stores users, conversations, messages, and rolling summaries
   with strict owner_key_hash isolation between users.
   ========================================================= */

"use strict";

const crypto = require("crypto");
const { isDatabaseConfigured, query, hashOwnerKey } = require("./db");
const { sanitizeStudentName } = require("./context-manager");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUuid(id) {
  return typeof id === "string" && UUID_RE.test(id.trim());
}

async function ensureUser(ownerKeyHash, displayName = "") {
  const safeName = sanitizeStudentName(displayName).slice(0, 80);
  const rows = await query(
    `INSERT INTO users (client_token_hash, display_name)
     VALUES ($1, $2)
     ON CONFLICT (client_token_hash) DO UPDATE SET
       display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE users.display_name END,
       updated_at = NOW()
     RETURNING id`,
    [ownerKeyHash, safeName]
  );
  return rows[0]?.id || null;
}

async function loadOrCreateConversation({ conversationId, clientKey, displayName = "", halaman = "" }) {
  if (!isDatabaseConfigured()) {
    return { persisted: false, conversationId: null, summary: "", storedMessages: [] };
  }

  const ownerKeyHash = hashOwnerKey(clientKey);
  const userId = await ensureUser(ownerKeyHash, displayName);

  if (conversationId) {
    if (!isValidUuid(conversationId)) {
      return { ok: false, status: 400, error: "Format ID percakapan tidak valid." };
    }
    const existing = await query(
      `SELECT id, owner_key_hash, summary
       FROM conversations
       WHERE id = $1`,
      [conversationId]
    );
    if (existing.length > 0) {
      if (existing[0].owner_key_hash !== ownerKeyHash) {
        return { ok: false, status: 403, error: "Akses ke percakapan ini ditolak." };
      }
      const msgs = await query(
        `SELECT role, content
         FROM conversation_messages
         WHERE conversation_id = $1
         ORDER BY id DESC
         LIMIT 24`,
        [conversationId]
      );
      return {
        ok: true,
        persisted: true,
        conversationId: existing[0].id,
        ownerKeyHash,
        userId,
        summary: existing[0].summary || "",
        storedMessages: msgs.reverse()
      };
    }
  }

  const newId = crypto.randomUUID();
  await query(
    `INSERT INTO conversations (id, user_id, owner_key_hash, halaman, summary)
     VALUES ($1, $2, $3, $4, '')`,
    [newId, userId, ownerKeyHash, String(halaman || "").slice(0, 60)]
  );

  return {
    ok: true,
    persisted: true,
    conversationId: newId,
    ownerKeyHash,
    userId,
    summary: "",
    storedMessages: []
  };
}

async function saveConversationTurn({
  conversationId,
  clientKey,
  userContent,
  assistantContent,
  summary = "",
  intent = null,
  domain = null,
  tahap = null
}) {
  if (!isDatabaseConfigured() || !isValidUuid(conversationId)) {
    return { saved: false };
  }
  const ownerKeyHash = hashOwnerKey(clientKey);
  const owned = await query(
    `SELECT id FROM conversations WHERE id = $1 AND owner_key_hash = $2`,
    [conversationId, ownerKeyHash]
  );
  if (!owned.length) return { saved: false };

  await query(
    `INSERT INTO conversation_messages (conversation_id, role, content, intent, domain)
     VALUES ($1, 'user', $2, $3, $4)`,
    [conversationId, userContent, intent, domain]
  );

  await query(
    `INSERT INTO conversation_messages (conversation_id, role, content, intent, domain, tahap)
     VALUES ($1, 'assistant', $2, $3, $4, $5)`,
    [conversationId, assistantContent, intent, domain, tahap]
  );

  const title = String(userContent || "").replace(/\s+/g, " ").trim().slice(0, 120);
  await query(
    `UPDATE conversations
     SET summary = $2,
         title = CASE WHEN title = '' THEN $3 ELSE title END,
         updated_at = NOW()
     WHERE id = $1 AND owner_key_hash = $4`,
    [conversationId, String(summary || "").slice(0, 900), title, ownerKeyHash]
  );

  return { saved: true };
}

async function getConversationHistory({ conversationId, clientKey }) {
  if (!isDatabaseConfigured()) {
    return { ok: true, persisted: false, messages: [], summary: "" };
  }
  if (!isValidUuid(conversationId)) {
    return { ok: false, status: 400, error: "Format ID percakapan tidak valid." };
  }
  const ownerKeyHash = hashOwnerKey(clientKey);
  const conv = await query(
    `SELECT id, owner_key_hash, summary, halaman, created_at, updated_at
     FROM conversations
     WHERE id = $1`,
    [conversationId]
  );
  if (!conv.length) {
    return { ok: false, status: 404, error: "Percakapan tidak ditemukan." };
  }
  if (conv[0].owner_key_hash !== ownerKeyHash) {
    return { ok: false, status: 403, error: "Akses ke percakapan ini ditolak." };
  }
  const messages = await query(
    `SELECT role, content, intent, domain, tahap, created_at
     FROM conversation_messages
     WHERE conversation_id = $1
     ORDER BY id ASC
     LIMIT 60`,
    [conversationId]
  );
  return {
    ok: true,
    persisted: true,
    conversationId: conv[0].id,
    summary: conv[0].summary || "",
    messages
  };
}

module.exports = {
  isValidUuid,
  ensureUser,
  loadOrCreateConversation,
  saveConversationTurn,
  getConversationHistory
};
