/**
 * Faida — WhatsApp Cloud API (Meta) channel
 * ──────────────────────────────────────────────────────────
 * Used instead of Baileys when WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID
 * are set (docs/PILOT.md §4, "WhatsApp channel"). Messages Faida starts go
 * out as approved templates; replies inside the 24-hour window go out as text.
 *
 * Incoming messages arrive on the bot's HTTP server at /webhook:
 *   GET  /webhook  Meta's verification handshake (WHATSAPP_VERIFY_TOKEN)
 *   POST /webhook  messages; signed with WHATSAPP_APP_SECRET when that is set
 *
 * User IDs stay in the Baileys form ("2547…@s.whatsapp.net") so the hashed
 * IDs, sessions and pilot records are the same on either channel.
 */

const crypto = require("crypto");

const GRAPH = () => `https://graph.facebook.com/${process.env.WHATSAPP_GRAPH_VERSION || "v21.0"}`;

function isCloudConfigured() {
  return !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

function userIdFromWaId(waId) {
  return `${String(waId).replace(/\D/g, "")}@s.whatsapp.net`;
}

function waIdFromUserId(userId) {
  return String(userId).split("@")[0].replace(/\D/g, "");
}

async function graphFetch(path, init = {}) {
  const res = await fetch(`${GRAPH()}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, ...(init.headers || {}) },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`WhatsApp API ${res.status}: ${body.slice(0, 300)}`);
  }
  return res;
}

function messagesPath() {
  return `/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
}

/** Body for a plain text message. */
function buildTextMessage(to, text) {
  return { messaging_product: "whatsapp", to: waIdFromUserId(to), type: "text", text: { body: String(text).slice(0, 4096), preview_url: false } };
}

/** Body for an approved template with positional body parameters. */
function buildTemplateMessage(to, name, language, params) {
  return {
    messaging_product: "whatsapp",
    to: waIdFromUserId(to),
    type: "template",
    template: {
      name,
      language: { code: language === "sw" ? "sw" : "en" },
      components: params.length ? [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] : [],
    },
  };
}

async function sendJson(body) {
  const res = await graphFetch(messagesPath(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function sendText(to, text) {
  return sendJson(buildTextMessage(to, text));
}

async function sendTemplate(to, name, language, params) {
  return sendJson(buildTemplateMessage(to, name, language, params));
}

async function sendDocument(to, buffer, mimetype, fileName) {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", mimetype);
  form.append("file", new Blob([buffer], { type: mimetype }), fileName);
  const upload = await graphFetch(`/${process.env.WHATSAPP_PHONE_NUMBER_ID}/media`, { method: "POST", body: form });
  const { id } = await upload.json();
  return sendJson({ messaging_product: "whatsapp", to: waIdFromUserId(to), type: "document", document: { id, filename: fileName } });
}

/** Downloads a media item (e.g. a photo of a document). */
async function downloadMedia(mediaId) {
  const meta = await (await graphFetch(`/${mediaId}`)).json();
  const file = await graphFetch(meta.url.replace(/^https:\/\/graph\.facebook\.com\/v[\d.]+/, ""), {});
  return { buffer: Buffer.from(await file.arrayBuffer()), mimetype: meta.mime_type || "image/jpeg" };
}

/**
 * Pulls incoming messages out of a webhook body.
 * Returns [{ userId, id, type, text, mediaId, mimetype, isVoice }].
 */
function parseWebhook(body) {
  const out = [];
  for (const entry of (body && body.entry) || []) {
    for (const change of entry.changes || []) {
      for (const m of (change.value && change.value.messages) || []) {
        out.push({
          userId: userIdFromWaId(m.from),
          id: m.id,
          type: m.type,
          text:
            (m.text && m.text.body) ||
            (m.image && m.image.caption) ||
            (m.button && m.button.text) ||
            (m.interactive && m.interactive.button_reply && m.interactive.button_reply.title) ||
            "",
          mediaId: (m.image && m.image.id) || (m.document && m.document.id) || null,
          mimetype: (m.image && m.image.mime_type) || (m.document && m.document.mime_type) || null,
          isVoice: m.type === "audio",
        });
      }
    }
  }
  return out;
}

/** Checks Meta's X-Hub-Signature-256 header against the raw body. */
function verifySignature(rawBody, header, appSecret) {
  if (!appSecret) return true;
  if (!header || !header.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", appSecret).update(rawBody).digest("hex");
  const given = header.slice(7);
  return given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

module.exports = {
  isCloudConfigured,
  userIdFromWaId,
  waIdFromUserId,
  buildTextMessage,
  buildTemplateMessage,
  sendText,
  sendTemplate,
  sendDocument,
  downloadMedia,
  parseWebhook,
  verifySignature,
};
