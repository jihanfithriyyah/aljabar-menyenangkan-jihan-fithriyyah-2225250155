/* Backend online (Netlify Functions): alamatnya /api/chat */
const { tanyaDeepSeek } = require("../../api/chat-core");

const HEADER = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: HEADER, body: "" };
  if (event.httpMethod !== "POST") return { statusCode: 405, headers: HEADER, body: JSON.stringify({ error: "Gunakan POST" }) };
  try {
    const { status, data } = await tanyaDeepSeek(JSON.parse(event.body || "{}"));
    return { statusCode: status, headers: HEADER, body: JSON.stringify(data) };
  } catch (e) {
    console.error(e);
    return { statusCode: 500, headers: HEADER, body: JSON.stringify({ error: "Terjadi kesalahan di server." }) };
  }
};
