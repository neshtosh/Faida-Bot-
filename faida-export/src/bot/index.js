/**
 * Faida WhatsApp Bot — Entry Point (Fixed QR Display)
 */

require("dotenv").config();

const {
  default: makeWASocket,
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  downloadMediaMessage,
} = require("@whiskeysockets/baileys");
const { Boom } = require("@hapi/boom");
const pino = require("pino");
const qrcode = require("qrcode-terminal");
const path = require("path");
const fs = require("fs");

const { handleMessage, resumeAfterFormFetch } = require("./handler");
const { setFormReadyNotifier } = require("../forms/ondemand");
const { getOrCreate } = require("../lib/session");
const { startReminderScheduler } = require("../lib/reminders");
const { logIncoming, logReply, logError, logger } = require("../lib/logger");
const { validateEnv } = require("../lib/env");
const { startHealthServer, registerRoute, setBotStatus, setCurrentQr, clearCurrentQr, getQrPageUrl, getPublicUrlSetupHint, qrLifetimeMs, qrLifetimeLabel } = require("../lib/health");
const { createBaileysChannel, createCloudChannel } = require("../lib/channel");
const cloud = require("../lib/whatsapp-cloud");
const { startPilotScheduler } = require("../lib/pilot");
const { startOpportunityScheduler } = require("../lib/opportunities");
const { startBenefitsScheduler } = require("../lib/benefits-store");

const AUTH_FOLDER = path.join(__dirname, "../../.auth");
if (!fs.existsSync(AUTH_FOLDER)) fs.mkdirSync(AUTH_FOLDER, { recursive: true });

const baileyLogger = pino({ level: "silent" });
const PORT = process.env.PORT || 3000;

validateEnv();
startHealthServer(PORT);
startBenefitsScheduler();
startOpportunityScheduler();

// Per-user promise chains so each user's messages are handled in order: a
// second message (or one sent while an AI reply is pending) must see the
// state the first one left behind
const userQueues = new Map();

function runForUser(userId, task) {
  const next = (userQueues.get(userId) || Promise.resolve()).then(task, task);
  userQueues.set(userId, next);
  next.finally(() => {
    if (userQueues.get(userId) === next) userQueues.delete(userId);
  });
  return next;
}

// Latest live socket — reconnects replace it, and the reminder scheduler
// (started once) must always send through the current one.
let activeSock = null;
const baileysChannel = createBaileysChannel(() => activeSock);

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
let schedulersStarted = false;
// The channel messages go out on (Baileys or the Cloud API), for messages
// Faida starts itself, like "your form is ready"
let liveChannel = null;

/** Starts the deadline reminders and the pilot outbox once, on whichever channel is live. */
function startSchedulers(channel) {
  liveChannel = channel;
  if (schedulersStarted) return;
  schedulersStarted = true;
  startReminderScheduler(async (userId, text) => {
    await channel.sendText(userId, text);
    logReply(userId, text);
  });
  startPilotScheduler(channel);
}

/**
 * Handles one incoming message on either channel and sends the reply.
 * meta: { isVoice, image: { buffer, mimetype } }
 */
async function processIncoming(channel, userId, messageContent, meta = {}) {
  logIncoming(userId, messageContent, { isVoice: !!meta.isVoice });
  // No display name or raw text on the console — form answers include ID numbers
  console.log(`📨 Message (${meta.isVoice ? "voice" : meta.image ? "photo" : `${messageContent.length} chars`})`);

  try {
    const session = await getOrCreate(userId);
    const result = await handleMessage(userId, messageContent, session, meta);
    const payload = typeof result === "string" ? { reply: result } : result || {};
    if (payload.reply) {
      await channel.sendText(userId, payload.reply);
      logReply(userId, payload.reply);
    }
    if (payload.document?.path) {
      await channel.sendDocument(
        userId,
        fs.readFileSync(payload.document.path),
        payload.document.mimetype || "application/pdf",
        payload.document.fileName || "faida-form.pdf"
      );
      console.log(`📎 Sent PDF: ${payload.document.fileName}\n`);
      // PDFs contain ID numbers etc. — don't keep them on disk after delivery
      fs.promises.unlink(payload.document.path).catch(() => {});
    }
    console.log(`✅ Replied\n`);
  } catch (err) {
    logError(err, { userId, event: "message_handler" });
    console.error(`❌ Error:`, err.message);
    try {
      await channel.sendText(userId, "Sorry, something went wrong. 😔 Type *MENU* to start fresh.");
    } catch (_) {}
  }
}

// Saved forms past their retention period are deleted, at start and twice a day
const { sweepExpiredForms } = require("../lib/formstore");
const sweepForms = () => {
  try {
    const n = sweepExpiredForms();
    if (n) logger.info({ event: "saved_forms_expired", count: n }, "Deleted expired saved forms");
  } catch (err) {
    logError(err, { event: "saved_forms_sweep" });
  }
};
sweepForms();
setInterval(sweepForms, 12 * 60 * 60 * 1000).unref();

// A constituency's form was fetched in the background: pick the user's
// application up again (in their queue, so it can't race their messages)
setFormReadyNotifier(({ userId }) =>
  runForUser(userId, async () => {
    const reply = resumeAfterFormFetch(userId, await getOrCreate(userId));
    if (!reply) return; // they moved on while it was fetching
    if (!liveChannel) throw new Error("WhatsApp not connected");
    await liveChannel.sendText(userId, reply);
    logReply(userId, reply);
  })
);

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);
  const { version } = await fetchLatestBaileysVersion();

  console.log("\n🌿 Faida Benefits Bot starting...\n");

  const sock = makeWASocket({
    version,
    logger: baileyLogger,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, baileyLogger),
    },
    printQRInTerminal: false,
    generateHighQualityLinkPreview: false,
    // Keep each pairing QR for QR_REFRESH_MINUTES (default 1 hour) instead of Baileys' 60/20 seconds
    qrTimeout: qrLifetimeMs(),
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
    if (connection === "connecting") setBotStatus("connecting");

    if (qr) {
      setBotStatus("awaiting_qr_scan");
      setCurrentQr(qr);

      console.clear();
      console.log("╔══════════════════════════════════════════════╗");
      console.log("║     🌿  FAIDA BOT — Scan to Connect          ║");
      console.log("╚══════════════════════════════════════════════╝\n");
      qrcode.generate(qr, { small: true });
      const qrLink = getQrPageUrl();
      const setupHint = getPublicUrlSetupHint();

      console.log("\n🔗 Scan from your phone:");
      if (qrLink) {
        console.log(`   ${qrLink}\n`);
      } else if (setupHint) {
        console.log(`   ⚠️  ${setupHint}\n`);
      } else {
        console.log("   (Public link unavailable — check server logs)\n");
      }
      console.log("📱 Or scan the QR above in this terminal.");
      console.log("   WhatsApp → Settings → Linked Devices → Link a Device\n");
      console.log(`⏳ A new QR is made every ${qrLifetimeLabel()}; the page updates by itself.\n`);
    }

    if (connection === "close") {
      if (activeSock === sock) activeSock = null;
      setBotStatus("disconnected");
      const reason = new Boom(lastDisconnect?.error)?.output?.statusCode;
      const shouldReconnect = reason !== DisconnectReason.loggedOut;
      if (shouldReconnect) {
        logger.warn({ event: "connection_close", reason }, "Reconnecting");
        console.log("🔄 Reconnecting...\n");
        setTimeout(startBot, 3000);
      } else {
        clearCurrentQr();
        logger.warn({ event: "logged_out" }, "Bot logged out");
        console.log("🚫 Logged out. Delete the .auth folder and restart.\n");
      }
    }

    if (connection === "open") {
      activeSock = sock;
      clearCurrentQr();
      console.clear();
      console.log("╔══════════════════════════════════════════════╗");
      console.log("║     ✅  FAIDA BOT IS LIVE!                   ║");
      console.log("║     Waiting for messages...                  ║");
      console.log("╚══════════════════════════════════════════════╝\n");

      startSchedulers(baileysChannel);

      logger.info({ event: "bot_live" }, "Faida bot connected to WhatsApp");
      setBotStatus("connected");
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;

    for (const msg of messages) {
      if (msg.key.fromMe) continue;
      if (msg.key.remoteJid.endsWith("@g.us")) continue;
      if (!msg.message) continue;

      const isVoice = !!(msg.message.audioMessage || msg.message.pttMessage);
      const imageMessage = msg.message.imageMessage;

      const messageContent =
        msg.message.conversation ||
        msg.message.extendedTextMessage?.text ||
        imageMessage?.caption ||
        "";

      let image = null;
      if (imageMessage && Number(imageMessage.fileLength || 0) <= MAX_IMAGE_BYTES) {
        try {
          const buffer = await downloadMediaMessage(msg, "buffer", {}, { logger: baileyLogger, reuploadRequest: sock.updateMediaMessage });
          image = { buffer, mimetype: imageMessage.mimetype || "image/jpeg" };
        } catch (err) {
          logger.warn({ event: "image_download_failed", err: err.message }, "Could not download image");
        }
      }

      if (!messageContent.trim() && !isVoice && !image) continue;

      const userId = msg.key.remoteJid;
      runForUser(userId, () => processIncoming(baileysChannel, userId, messageContent, { isVoice, image }));
    }
  });
}

/**
 * WhatsApp Cloud API mode: no QR, no socket. Meta posts messages to /webhook.
 */
function startCloud() {
  const channel = createCloudChannel();

  registerRoute("GET", "/webhook", (req, res) => {
    const q = new URL(req.url || "/", "http://localhost").searchParams;
    if (q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === process.env.WHATSAPP_VERIFY_TOKEN) {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end(q.get("hub.challenge") || "");
    } else {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Forbidden.");
    }
  });

  registerRoute("POST", "/webhook", async (req, res, raw) => {
    if (!cloud.verifySignature(raw, req.headers["x-hub-signature-256"], process.env.WHATSAPP_APP_SECRET)) {
      res.writeHead(401, { "Content-Type": "text/plain" });
      res.end("Bad signature.");
      return;
    }
    // Acknowledge at once; Meta retries slow webhooks
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("ok");

    for (const m of cloud.parseWebhook(JSON.parse(raw.toString("utf8") || "{}"))) {
      let image = null;
      if (m.mediaId && m.type === "image") {
        try {
          image = await cloud.downloadMedia(m.mediaId);
        } catch (err) {
          logger.warn({ event: "image_download_failed", err: err.message }, "Could not download image");
        }
      }
      if (!m.text.trim() && !m.isVoice && !image) continue;
      runForUser(m.userId, () => processIncoming(channel, m.userId, m.text, { isVoice: m.isVoice, image }));
    }
  });

  startSchedulers(channel);
  setBotStatus("connected");
  logger.info({ event: "bot_live", channel: "cloud" }, "Faida bot live on the WhatsApp Cloud API");
  console.log("✅ Faida is live on the WhatsApp Cloud API (webhook: /webhook)\n");
}

if (cloud.isCloudConfigured()) {
  startCloud();
} else {
  startBot().catch((err) => {
    logError(err, { event: "fatal" });
    console.error("Fatal error:", err);
    process.exit(1);
  });
}