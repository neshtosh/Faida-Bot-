/**
 * Faida Pilot Store
 * ──────────────────────────────────────────────────────────
 * Data access for the partner pilot (docs/PILOT.md, migration 09_pilot.sql).
 * Two adapters with the same small API:
 *   - Supabase (production): the tables in 09_pilot.sql, via the service role.
 *   - File (development and tests): one JSON file shared with the dashboard,
 *     so the whole journey runs locally without a database.
 *
 * The dashboard has a TypeScript twin of this module
 * (faida-dashboard/lib/pilot/store.ts). Keep the defaults and unique keys in step.
 *
 * API: insert(table, row) · update(table, id, patch) · get(table, id) · remove(table, id)
 *      list(table, where, { orderBy, desc, limit })
 *      saveDocument(buffer, mimetype) · readDocument(ref)
 * `where` holds equality filters; an array value means "one of".
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { getSupabaseClient } = require("./supabase");

const TABLES = [
  "organisations", "org_members", "programmes", "people", "participations",
  "consents", "programme_applications", "decisions", "programme_sessions",
  "attendance", "cases", "participation_events", "outbox", "programme_enquiries",
  "session_rsvps", "org_info", "surveys", "survey_responses",
  "org_invites",
];

/** Column defaults the database applies; the file store mirrors them. */
function defaultsFor(table, now) {
  switch (table) {
    case "organisations": return {
      kind: "ngo", verified_at: null, verified_by: null, status: "active", profile: {}, suspended_at: null,
      created_at: now, updated_at: now,
    };
    case "org_members": return { password_hash: null, auth_user_id: null, safeguarding: false, active: true, last_login_at: null, created_at: now };
    case "programmes": return {
      description: "", description_sw: "", eligibility: {}, questions: [], places: null,
      opens_at: null, closes_at: null, status: "draft", source: "partner_listing",
      verified_at: null, verified_by: null, created_by: null, created_at: now, updated_at: now,
    };
    case "people": return { name_enc: null, phone_enc: null, ward: null, language: "en", attrs_enc: null, created_by: "org", created_at: now };
    case "participations": return {
      source: "org_signup", status: "invited", reason: null, awaiting: null, awaiting_meta: {},
      reference_code: null, created_at: now, updated_at: now,
    };
    case "consents": return { programme_id: null, channel: "whatsapp", wording_version: 1, given_at: null, withdrawn_at: null, created_at: now };
    case "programme_applications": return { answers_enc: null, documents: [], checks: [], submitted_at: null, updated_at: now };
    case "decisions": return { reason: "", decided_by: null, decided_at: now };
    case "programme_sessions": return { place: "", bring: "", status: "planned", held_at: null, created_at: now };
    case "attendance": return { marked_by: null, marked_at: now };
    case "session_rsvps": return { note_enc: null, responded_at: now };
    case "org_info": return { programme_id: null, body: "", body_sw: "", status: "published", announced_at: null, created_by: null, created_at: now, updated_at: now };
    case "surveys": return {
      kind: "survey", intro: "", intro_sw: "", questions: [], audience: "taking_part", anonymous: false,
      status: "draft", closes_at: null, sent_at: null, created_by: null, created_at: now, updated_at: now,
    };
    case "survey_responses": return { answers_enc: null, status: "started", started_at: now, completed_at: null };
    case "cases": return {
      status: "open", visibility: "programme_team", assignee_id: null, summary: "", outcome: null,
      messages_enc: null, opened_at: now, resolved_at: null, closed_at: null, updated_at: now,
    };
    case "participation_events": return { summary: "", detail_enc: null, actor: "faida", created_at: now };
    case "outbox": return { participation_id: null, params: {}, status: "queued", attempts: 0, error: null, created_at: now, sent_at: null };
    case "programme_enquiries": return {
      status: "new", organisation_kind: "other", contact_role: "", contact_phone: "", details: {}, notes: "",
      org_id: null, programme_id: null, created_at: now, updated_at: now,
    };
    case "org_invites": return {
      kind: "org_invite", status: "scheduled", send_after: now, meta: {}, attempts: 0, error: null,
      sent_at: null, accepted_at: null, created_at: now, updated_at: now,
    };
    default: return {};
  }
}

/** Unique keys enforced by the database; the file store checks them too. */
const UNIQUE = {
  org_members: [["email"], ["auth_user_id"]],
  people: [["org_id", "user_id_hash"]],
  participations: [["programme_id", "person_id"], ["reference_code"]],
  programme_applications: [["participation_id"]],
  attendance: [["session_id", "participation_id"]],
  session_rsvps: [["session_id", "participation_id"]],
  survey_responses: [["survey_id", "participation_id"]],
  cases: [["reference"]],
};

/** Tables with an updated_at column the store keeps current. */
const TOUCH = new Set(["programmes", "participations", "programme_applications", "cases", "programme_enquiries", "organisations", "org_invites", "org_info", "surveys"]);

/**
 * What the database does when a row is deleted, for the file store:
 * rows pointing at it through these columns are deleted, or the column set to null.
 */
const CASCADE = {
  organisations: { column: "org_id", setNull: ["programme_enquiries"] },
  programmes: { column: "programme_id", setNull: ["programme_enquiries"] },
  org_members: { column: "member_id" },
};

function cascadeDelete(data, table, id) {
  data[table] = data[table].filter((r) => r.id !== id);
  const rule = CASCADE[table];
  if (!rule) return;
  for (const t of TABLES) {
    if (t === table) continue;
    if ((rule.setNull || []).includes(t)) {
      data[t] = data[t].map((r) => (r[rule.column] === id ? { ...r, [rule.column]: null } : r));
    } else {
      for (const r of data[t].filter((x) => x[rule.column] === id)) cascadeDelete(data, t, r.id);
    }
  }
}

function matches(row, where) {
  return Object.entries(where || {}).every(([k, v]) =>
    Array.isArray(v) ? v.includes(row[k]) : row[k] === v
  );
}

function sortRows(rows, opts = {}) {
  if (!opts.orderBy) return rows;
  const dir = opts.desc ? -1 : 1;
  return rows.slice().sort((a, b) => {
    const x = a[opts.orderBy], y = b[opts.orderBy];
    if (x === y) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return x < y ? -dir : dir;
  });
}

// ── File adapter ─────────────────────────────────────────────

function defaultFilePath() {
  return process.env.PILOT_STORE_FILE || path.join(__dirname, "../../data/pilot-store.json");
}

function createFileStore(filePath = defaultFilePath()) {
  const docsDir = path.join(path.dirname(filePath), "pilot-documents");

  function load() {
    try {
      const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
      for (const t of TABLES) if (!Array.isArray(data[t])) data[t] = [];
      return data;
    } catch (_) {
      return Object.fromEntries(TABLES.map((t) => [t, []]));
    }
  }

  function save(data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
    fs.renameSync(tmp, filePath);
  }

  function checkUnique(table, rows, candidate) {
    for (const cols of UNIQUE[table] || []) {
      if (cols.some((c) => candidate[c] == null)) continue;
      const key = (r) => cols.map((c) => String(r[c]).toLowerCase()).join("|");
      if (rows.some((r) => r.id !== candidate.id && key(r) === key(candidate))) {
        const err = new Error(`duplicate key value violates unique constraint on ${table}(${cols.join(", ")})`);
        err.code = "23505";
        throw err;
      }
    }
  }

  return {
    kind: "file",
    async insert(table, row) {
      const data = load();
      const now = new Date().toISOString();
      const full = { id: crypto.randomUUID(), ...defaultsFor(table, now), ...row };
      checkUnique(table, data[table], full);
      data[table].push(full);
      save(data);
      return full;
    },
    async update(table, id, patch) {
      const data = load();
      const i = data[table].findIndex((r) => r.id === id);
      if (i < 0) throw new Error(`${table} ${id} not found`);
      const next = { ...data[table][i], ...patch };
      if (TOUCH.has(table)) next.updated_at = new Date().toISOString();
      checkUnique(table, data[table], next);
      data[table][i] = next;
      save(data);
      return next;
    },
    async get(table, id) {
      return load()[table].find((r) => r.id === id) || null;
    },
    async list(table, where = {}, opts = {}) {
      const rows = sortRows(load()[table].filter((r) => matches(r, where)), opts);
      return opts.limit ? rows.slice(0, opts.limit) : rows;
    },
    async remove(table, id) {
      const data = load();
      cascadeDelete(data, table, id);
      save(data);
    },
    async saveDocument(buffer, mimetype) {
      fs.mkdirSync(docsDir, { recursive: true });
      const ext = (mimetype || "").includes("png") ? "png" : (mimetype || "").includes("pdf") ? "pdf" : "jpg";
      const name = `${crypto.randomUUID()}.${ext}`;
      fs.writeFileSync(path.join(docsDir, name), buffer);
      return `file:${name}`;
    },
    async readDocument(ref) {
      const name = String(ref || "").replace(/^file:/, "");
      if (!/^[\w-]+\.(png|jpg|pdf)$/.test(name)) return null;
      const p = path.join(docsDir, name);
      if (!fs.existsSync(p)) return null;
      const mimetype = name.endsWith(".png") ? "image/png" : name.endsWith(".pdf") ? "application/pdf" : "image/jpeg";
      return { buffer: fs.readFileSync(p), mimetype };
    },
  };
}

// ── Supabase adapter ─────────────────────────────────────────

const DOCS_BUCKET = process.env.PILOT_DOCUMENTS_BUCKET || "pilot-documents";

function createSupabaseStore(client) {
  function fail(error, what) {
    const err = new Error(`${what}: ${error.message}`);
    err.code = error.code;
    throw err;
  }
  function applyWhere(q, where) {
    for (const [k, v] of Object.entries(where || {})) {
      if (Array.isArray(v)) q = q.in(k, v);
      else if (v === null) q = q.is(k, null);
      else q = q.eq(k, v);
    }
    return q;
  }
  return {
    kind: "supabase",
    async insert(table, row) {
      const { data, error } = await client.from(table).insert(row).select().single();
      if (error) fail(error, `insert ${table}`);
      return data;
    },
    async update(table, id, patch) {
      const body = TOUCH.has(table) ? { ...patch, updated_at: new Date().toISOString() } : patch;
      const { data, error } = await client.from(table).update(body).eq("id", id).select().single();
      if (error) fail(error, `update ${table}`);
      return data;
    },
    async get(table, id) {
      const { data, error } = await client.from(table).select("*").eq("id", id).maybeSingle();
      if (error) fail(error, `get ${table}`);
      return data;
    },
    async list(table, where = {}, opts = {}) {
      let q = applyWhere(client.from(table).select("*"), where);
      if (opts.orderBy) q = q.order(opts.orderBy, { ascending: !opts.desc });
      if (opts.limit) q = q.limit(opts.limit);
      const { data, error } = await q;
      if (error) fail(error, `list ${table}`);
      return data || [];
    },
    async remove(table, id) {
      const { error } = await client.from(table).delete().eq("id", id);
      if (error) fail(error, `delete ${table}`);
    },
    async saveDocument(buffer, mimetype) {
      const ext = (mimetype || "").includes("png") ? "png" : (mimetype || "").includes("pdf") ? "pdf" : "jpg";
      const name = `${crypto.randomUUID()}.${ext}`;
      const { error } = await client.storage.from(DOCS_BUCKET).upload(name, buffer, { contentType: mimetype || "image/jpeg" });
      if (error) fail(error, "upload document");
      return `sb:${name}`;
    },
    async readDocument(ref) {
      const name = String(ref || "").replace(/^sb:/, "");
      const { data, error } = await client.storage.from(DOCS_BUCKET).download(name);
      if (error || !data) return null;
      return { buffer: Buffer.from(await data.arrayBuffer()), mimetype: data.type || "image/jpeg" };
    },
  };
}

// ── Selection ────────────────────────────────────────────────

let store = null;

/**
 * Returns the store for this process: Supabase when configured (or forced with
 * PILOT_STORE=supabase), otherwise the local file. PILOT_STORE=file forces the file.
 */
function getPilotStore() {
  if (store) return store;
  const forced = (process.env.PILOT_STORE || "").toLowerCase();
  const client = forced === "file" ? null : getSupabaseClient();
  store = client ? createSupabaseStore(client) : createFileStore();
  return store;
}

/** Tests: swap in a store (or reset with null). */
function setPilotStore(next) {
  store = next;
}

module.exports = { getPilotStore, setPilotStore, createFileStore, TABLES };
