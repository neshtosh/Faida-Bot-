/**
 * Saved forms
 * ──────────────────────────────────────────────────────────
 * Keeps a copy of each filled official form so the user can ask for it
 * again (MY FORM) if they lose it before printing. Copies are:
 *   - encrypted (AES-256-GCM, FAIDA_ENCRYPTION_KEY), never stored in clear;
 *     without a key, nothing is kept
 *   - filed under the user's salted hash, not their number
 *   - deleted after FAIDA_FORM_RETENTION_DAYS (default 30), and by
 *     DELETE MY DATA
 *   - limited to the newest MAX_PER_USER per person
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { hashUserId, encryptString, decryptString, isEncryptionConfigured } = require("./privacy");
const { EXPORT_DIR } = require("./pdfexport");

// FAIDA_FORM_STORE_DIR moves it (tests use a temporary folder)
const STORE_DIR = process.env.FAIDA_FORM_STORE_DIR || path.join(__dirname, "../../data/form-store");
const MAX_PER_USER = 5;

function retentionDays() {
  const n = Number(process.env.FAIDA_FORM_RETENTION_DAYS);
  return Number.isFinite(n) && n > 0 ? n : 30;
}

const userDir = (userId) => path.join(STORE_DIR, hashUserId(userId));

/** Saved files, newest first: { file, savedAt }. The time is in the name, so expiry needs no decryption. */
function entries(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .map((file) => ({ file, savedAt: Number(file.split("-")[0]) }))
    .filter((e) => Number.isFinite(e.savedAt))
    .sort((a, b) => b.savedAt - a.savedAt);
}

const expired = (savedAt, now = Date.now()) => now - savedAt > retentionDays() * 86400000;

/**
 * Keeps an encrypted copy of a filled form. Returns true if saved.
 * `meta`: { fileName, title }.
 */
function saveForm(userId, bytes, meta) {
  if (!isEncryptionConfigured()) return false;
  const payload = encryptString(JSON.stringify({ ...meta, pdf: Buffer.from(bytes).toString("base64") }));
  if (!payload) return false;
  const dir = userDir(userId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${Date.now()}-${crypto.randomBytes(4).toString("hex")}.enc`), payload);
  // Oldest beyond the limit, and anything expired, go
  entries(dir).forEach((e, i) => {
    if (i >= MAX_PER_USER || expired(e.savedAt)) fs.rmSync(path.join(dir, e.file), { force: true });
  });
  return true;
}

/** The user's saved forms, newest first: [{ title, fileName, savedAt, expiresAt }]. */
function listForms(userId) {
  return entries(userDir(userId))
    .filter((e) => !expired(e.savedAt))
    .map((e) => {
      const data = JSON.parse(decryptString(fs.readFileSync(path.join(userDir(userId), e.file), "utf8")) || "null");
      return data && { title: data.title, fileName: data.fileName, savedAt: e.savedAt, expiresAt: e.savedAt + retentionDays() * 86400000, file: e.file };
    })
    .filter(Boolean);
}

/**
 * Writes the nth newest saved form (1 = newest) to a temporary file for
 * sending; index.js deletes it after delivery. Returns { path, fileName,
 * title, savedAt } or null.
 */
function exportForm(userId, n = 1) {
  const entry = listForms(userId)[n - 1];
  if (!entry) return null;
  const data = JSON.parse(decryptString(fs.readFileSync(path.join(userDir(userId), entry.file), "utf8")));
  if (!fs.existsSync(EXPORT_DIR)) fs.mkdirSync(EXPORT_DIR, { recursive: true });
  const out = path.join(EXPORT_DIR, `resend-${Date.now()}-${crypto.randomBytes(3).toString("hex")}.pdf`);
  fs.writeFileSync(out, Buffer.from(data.pdf, "base64"));
  return { path: out, fileName: entry.fileName, title: entry.title, savedAt: entry.savedAt };
}

/** DELETE MY DATA: removes every saved form for this user. */
function deleteForms(userId) {
  fs.rmSync(userDir(userId), { recursive: true, force: true });
}

/** Removes expired copies for everyone. Returns how many were deleted. */
function sweepExpiredForms() {
  if (!fs.existsSync(STORE_DIR)) return 0;
  let removed = 0;
  for (const user of fs.readdirSync(STORE_DIR)) {
    const dir = path.join(STORE_DIR, user);
    for (const e of entries(dir)) {
      if (expired(e.savedAt)) {
        fs.rmSync(path.join(dir, e.file), { force: true });
        removed++;
      }
    }
    if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
  }
  return removed;
}

module.exports = { saveForm, listForms, exportForm, deleteForms, sweepExpiredForms, retentionDays, STORE_DIR };
