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
const { startHealthServer, setBotStatus, setCurrentQr, clearCurrentQr, getQrPageUrl, getPublicUrlSetupHint } = require("../lib/health");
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

// Per-user promise chains so each user's messages are handled in order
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

// A constituency's form was fetched in the background: pick the user's
// application up again (in their queue, so it can't race their messages)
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

setFormReadyNotifier(({ userId }) =>
  runForUser(userId, async () => {
    const reply = resumeAfterFormFetch(userId, await getOrCreate(userId));
    if (!reply) return; // they moved on while it was fetching
    if (!activeSock) throw new Error("WhatsApp not connected");
    await activeSock.sendMessage(userId, { text: reply });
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
      console.log("⏳ QR expires in ~60 seconds — page auto-refreshes with a new one.\n");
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

      startReminderScheduler(async (userId, text) => {
        if (!activeSock) throw new Error("WhatsApp not connected");
        await activeSock.sendMessage(userId, { text });
        logReply(userId, text);
      });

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

      const messageContent =
        msg.message.conversation ||
        msg.message.extendedTextMessage?.text ||
        msg.message.imageMessage?.caption ||
        "";

      if (!messageContent.trim() && !isVoice) continue;

      const userId = msg.key.remoteJid;

      logIncoming(userId, messageContent, { isVoice });
      // No display name or raw text on the console — form answers include ID numbers
      console.log(`📨 Message (${isVoice ? "voice" : `${messageContent.length} chars`})`);

      // One message at a time per user: a second message (or one sent while an
      // AI reply is pending) must see the state the first one left behind.
      runForUser(userId, async () => {
        try {
          const session = await getOrCreate(userId);
          const result = await handleMessage(userId, messageContent, session, { isVoice });
          const payload = typeof result === "string" ? { reply: result } : result || {};
          if (payload.reply) {
            await sock.sendMessage(userId, { text: payload.reply });
            logReply(userId, payload.reply);
          }
          if (payload.document?.path) {
            await sock.sendMessage(userId, {
              document: fs.readFileSync(payload.document.path),
              mimetype: payload.document.mimetype || "application/pdf",
              fileName: payload.document.fileName || "faida-form.pdf",
            });
            console.log(`📎 Sent PDF: ${payload.document.fileName}\n`);
            // PDFs contain ID numbers etc. — don't keep them on disk after delivery
            fs.promises.unlink(payload.document.path).catch(() => {});
          }
          console.log(`✅ Replied\n`);
        } catch (err) {
          logError(err, { userId, event: "message_handler" });
          console.error(`❌ Error:`, err.message);
          try {
            await sock.sendMessage(userId, {
              text: "Sorry, something went wrong. 😔 Type *MENU* to start fresh.",
            });
          } catch (_) {}
        }
      });
    }
  });
}

startBot().catch((err) => {
  logError(err, { event: "fatal" });
  console.error("Fatal error:", err);
  process.exit(1);
});