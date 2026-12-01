/**
 * Faida email outbox
 * ──────────────────────────────────────────────────────────
 * Sends the emails the dashboard queues in `email_outbox` (migration
 * 11_org_onboarding.sql), such as the invite an organisation gets 5–10
 * minutes after filling in "Tell us about your programme".
 *
 * A row goes out once it is `queued` and its `send_after` time has passed.
 * Faida staff can hold it, send it at once, or cancel it from the admin
 * dashboard. The body is encrypted because it holds a sign-in link.
 *
 * Transport (EMAIL_TRANSPORT):
 *   resend  Resend's API (the default when RESEND_API_KEY is set)
 *   file    writes each email as JSON to EMAIL_FILE_DIR (development, tests)
 * Sender: EMAIL_FROM, default "Faida <onboard@faidahelp.co.ke>".
 */

const fs = require("fs");
const path = require("path");
const { getPilotStore } = require("./pilot-store");
const { decryptJson } = require("./privacy");
const { logger } = require("./logger");

const DEFAULT_FROM = "Faida <onboard@faidahelp.co.ke>";
const MAX_ATTEMPTS = 5;

function transport() {
  const forced = String(process.env.EMAIL_TRANSPORT || "").toLowerCase();
  if (forced) return forced;
  return process.env.RESEND_API_KEY ? "resend" : "none";
}

/** Sends one email. Returns the provider's id. */
async function sendEmail({ to, subject, html, text, idempotencyKey }) {
  const from = process.env.EMAIL_FROM || DEFAULT_FROM;
  const kind = transport();
  if (kind === "file") {
    const dir = process.env.EMAIL_FILE_DIR || path.join(__dirname, "../../data/emails");
    fs.mkdirSync(dir, { recursive: true });
    const id = `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, from, to, subject, html, text }, null, 1));
    return id;
  }
  if (kind !== "resend") throw new Error("No email transport: set RESEND_API_KEY");
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not set");
  const body = { from, to: [to], subject, html, text };
  if (process.env.EMAIL_REPLY_TO) body.reply_to = process.env.EMAIL_REPLY_TO;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Resend ${res.status}: ${data.message || data.name || "request failed"}`);
  return data.id || null;
}

/** Sends every queued email whose time has come. */
async function processEmailOutbox({ now = new Date(), limit = 20 } = {}) {
  const store = getPilotStore();
  const result = { sent: 0, failed: 0, waiting: 0 };
  const queued = await store.list("email_outbox", { status: "queued" }, { orderBy: "send_after" });
  const due = queued.filter((e) => new Date(e.send_after) <= now).slice(0, limit);
  result.waiting = queued.length - due.length;
  if (!due.length) return result;
  if (transport() === "none") {
    logger.warn({ event: "email_outbox_no_transport", due: due.length }, "Emails are due but RESEND_API_KEY is not set");
    return result;
  }

  const orgs = new Map();
  for (const email of due) {
    try {
      if (email.org_id) {
        if (!orgs.has(email.org_id)) orgs.set(email.org_id, await store.get("organisations", email.org_id));
        const org = orgs.get(email.org_id);
        if (!org) { await store.update("email_outbox", email.id, { status: "cancelled", error: "organisation deleted" }); continue; }
        if (org.status === "suspended") continue; // stays queued; sent if the organisation is reactivated
      }
      const body = decryptJson(email.body_enc);
      if (!body) throw new Error("can't read the email body: FAIDA_ENCRYPTION_KEY must match the dashboard's");
      const providerId = await sendEmail({ to: email.to_email, subject: email.subject, html: body.html, text: body.text, idempotencyKey: email.id });
      await store.update("email_outbox", email.id, {
        status: "sent", sent_at: new Date().toISOString(), attempts: (email.attempts || 0) + 1, error: null, provider_id: providerId,
      });
      result.sent++;
      logger.info({ event: "email_sent", kind: email.kind }, "Email sent");
    } catch (err) {
      const attempts = (email.attempts || 0) + 1;
      const retryAt = new Date(now.getTime() + attempts * 2 * 60 * 1000).toISOString();
      await store.update("email_outbox", email.id, {
        attempts, error: String(err.message || err).slice(0, 300),
        status: attempts >= MAX_ATTEMPTS ? "failed" : "queued", send_after: retryAt,
      });
      result.failed++;
      logger.warn({ event: "email_send_error", kind: email.kind, err: err.message }, "Email not sent");
    }
  }
  return result;
}

/** Checks the email outbox every 15 seconds, whether or not WhatsApp is connected. */
function startEmailScheduler() {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await processEmailOutbox();
    } catch (err) {
      logger.warn({ event: "email_outbox_loop_error", err: err.message }, "Email outbox loop failed");
    } finally {
      busy = false;
    }
  }, 15 * 1000);
  if (timer.unref) timer.unref();
}

module.exports = { processEmailOutbox, startEmailScheduler, sendEmail };
