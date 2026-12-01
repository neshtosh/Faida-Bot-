/**
 * Faida — outgoing message channel
 * ──────────────────────────────────────────────────────────
 * One small interface over the two ways the bot talks to WhatsApp, so the
 * message handler, reminders and the pilot outbox don't care which is live:
 *
 *   sendText(userId, text)
 *   sendDocument(userId, buffer, mimetype, fileName)
 *   sendTemplate(userId, name, language, params, text)
 *     Cloud API: an approved template (or plain text with
 *     PILOT_TEMPLATE_MODE=text, e.g. while templates await approval).
 *     Baileys: the rendered text.
 */

const cloud = require("./whatsapp-cloud");

function createBaileysChannel(getSock) {
  const sock = () => {
    const s = getSock();
    if (!s) throw new Error("WhatsApp not connected");
    return s;
  };
  return {
    kind: "baileys",
    async sendText(userId, text) {
      await sock().sendMessage(userId, { text });
    },
    async sendDocument(userId, buffer, mimetype, fileName) {
      await sock().sendMessage(userId, { document: buffer, mimetype, fileName });
    },
    async sendTemplate(userId, _name, _language, _params, text) {
      await sock().sendMessage(userId, { text });
    },
  };
}

function createCloudChannel() {
  return {
    kind: "cloud",
    async sendText(userId, text) {
      await cloud.sendText(userId, text);
    },
    async sendDocument(userId, buffer, mimetype, fileName) {
      await cloud.sendDocument(userId, buffer, mimetype, fileName);
    },
    async sendTemplate(userId, name, language, params, text) {
      if ((process.env.PILOT_TEMPLATE_MODE || "").toLowerCase() === "text") return cloud.sendText(userId, text);
      await cloud.sendTemplate(userId, name, language, params);
    },
  };
}

module.exports = { createBaileysChannel, createCloudChannel };
