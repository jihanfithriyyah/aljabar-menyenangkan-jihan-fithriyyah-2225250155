/* =========================================================
   CONVERSATION CONTEXT & MEMORY MANAGER — KAK JIHAN AI 3.0
   Manages active-session conversation history, token-safe
   windowing, deterministic rolling summarization, and clean
   separation of conversation context, learning profile,
   and quiz state.
   ========================================================= */

"use strict";

const { extractMathCandidates } = require("./math-engine");

const MAX_MESSAGE_CHARS = 2000;
const MAX_RECENT_MESSAGES = 12;
const MAX_TOTAL_HISTORY_CHARS = 7500;
const MAX_SUMMARY_CHARS = 900;

/**
 * Sanitizes a user/student display name consistently across chat and quiz tables.
 * Preserves up to two words with letters, hyphens, and apostrophes while stripping
 * HTML tags, digits, and disallowed special characters.
 */
function sanitizeStudentName(rawName) {
  if (typeof rawName !== "string") return "";
  const withoutTags = rawName
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ");

  const cleanedChars = withoutTags
    .replace(/\d+/g, "")
    .replace(/[^\p{L}\s'-]/gu, " ");

  const words = cleanedChars
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/^['-]+|['-]+$/g, ""))
    .filter((word) => /\p{L}/u.test(word));

  return words.slice(0, 2).join(" ").slice(0, 60).trim();
}

function sanitizeSingleName(rawName) {
  return sanitizeStudentName(rawName);
}

function summarizeDroppedTurns(droppedMessages, previousSummary = "") {
  const parts = [];
  if (previousSummary && typeof previousSummary === "string") {
    parts.push(previousSummary.trim().slice(0, 400));
  }

  const userTopics = [];
  const mathItems = [];
  const assistantNotes = [];

  for (const msg of droppedMessages) {
    const content = (msg.content || "").replace(/\s+/g, " ").trim();
    if (!content) continue;
    if (msg.role === "user") {
      userTopics.push(content.slice(0, 110));
      const cands = extractMathCandidates(content);
      cands.equations.slice(0, 1).forEach((e) => mathItems.push(e));
      cands.expressions.slice(0, 1).forEach((e) => mathItems.push(e));
    } else if (msg.role === "assistant") {
      const firstSentence = content.replace(/\[TAHAP\s*:\s*\d+\]\s*/gi, "").split(/(?<=[.!?])\s+/)[0] || "";
      if (firstSentence) assistantNotes.push(firstSentence.slice(0, 110));
    }
  }

  const summarySegments = [];
  if (parts.length) summarySegments.push(parts.join(" | "));
  if (userTopics.length) summarySegments.push("Topik sebelumnya dari pengguna: " + userTopics.slice(-4).join("; "));
  if (mathItems.length) summarySegments.push("Ekspresi/persamaan yang sempat dibahas: " + [...new Set(mathItems)].slice(-4).join(", "));
  if (assistantNotes.length) summarySegments.push("Ringkasan penjelasan terakhir Kak Jihan: " + assistantNotes.slice(-2).join(" | "));

  return summarySegments.join("\n").slice(0, MAX_SUMMARY_CHARS);
}

function buildConversationContext(rawHistory, rawSummary = "") {
  const validMessages = (Array.isArray(rawHistory) ? rawHistory : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, MAX_MESSAGE_CHARS)
    }))
    .filter((m) => m.content.length > 0);

  if (!validMessages.length) {
    return {
      recentMessages: [],
      summary: "",
      droppedCount: 0,
      hasPriorTurns: false,
      activeMathAnchor: null
    };
  }

  // Enforce both count limit and character/token budget from most recent backwards
  const selected = [];
  let charTotal = 0;
  for (let i = validMessages.length - 1; i >= 0; i--) {
    const msg = validMessages[i];
    if (selected.length >= MAX_RECENT_MESSAGES) break;
    if (selected.length > 0 && charTotal + msg.content.length > MAX_TOTAL_HISTORY_CHARS) break;
    selected.unshift(msg);
    charTotal += msg.content.length;
  }

  const droppedCount = validMessages.length - selected.length;
  const droppedMessages = droppedCount > 0 ? validMessages.slice(0, droppedCount) : [];
  const safePrevSummary = typeof rawSummary === "string" ? rawSummary.trim().slice(0, 500) : "";
  const summary = droppedMessages.length > 0
    ? summarizeDroppedTurns(droppedMessages, safePrevSummary)
    : safePrevSummary;

  // Find latest math expression/equation in recent messages (excluding current turn)
  let activeMathAnchor = null;
  for (let i = selected.length - 2; i >= 0; i--) {
    const cands = extractMathCandidates(selected[i].content);
    if (cands.equations.length) { activeMathAnchor = cands.equations[0]; break; }
    if (cands.expressions.length) { activeMathAnchor = cands.expressions[0]; break; }
  }

  return {
    recentMessages: selected,
    summary,
    droppedCount,
    hasPriorTurns: selected.length > 1 || Boolean(summary),
    activeMathAnchor
  };
}

function buildLearningProfile(body = {}, intentResult = {}) {
  const safePages = new Set([
    "Beranda", "Kenalan Aljabar", "Metode Penyederhanaan", "Contoh Soal", "Kuis", "Soal Literasi"
  ]);
  const rawPage = typeof body.halaman === "string" ? body.halaman.trim().slice(0, 40) : "";
  const halaman = safePages.has(rawPage) ? rawPage : (rawPage || "tidak diketahui");

  return {
    namaSiswa: sanitizeStudentName(body.namaSiswa),
    halaman,
    levelBantuan: Math.max(0, Math.min(3, Number(body.levelBantuan) || 0)),
    preferredStyle: intentResult.style || {}
  };
}

module.exports = {
  MAX_MESSAGE_CHARS,
  MAX_RECENT_MESSAGES,
  MAX_TOTAL_HISTORY_CHARS,
  MAX_SUMMARY_CHARS,
  sanitizeStudentName,
  sanitizeSingleName,
  summarizeDroppedTurns,
  buildConversationContext,
  buildLearningProfile
};
