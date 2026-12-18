/**
 * Pilot data store (docs/PILOT.md), server only.
 *
 * TypeScript twin of faida-export/src/lib/pilot-store.js: the same tables,
 * defaults and unique keys over Supabase (production) or a local JSON file
 * shared with the bot (development). Keep the two in step.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/lib/supabase";

export type Row = Record<string, any> & { id: string };
export type Where = Record<string, unknown>;
export type ListOpts = { orderBy?: string; desc?: boolean; limit?: number };

export interface PilotStore {
  kind: "file" | "supabase";
  insert(table: string, row: Record<string, unknown>): Promise<Row>;
  update(table: string, id: string, patch: Record<string, unknown>): Promise<Row>;
  get(table: string, id: string): Promise<Row | null>;
  list(table: string, where?: Where, opts?: ListOpts): Promise<Row[]>;
  /** Deletes a row; rows that reference it go too, as the database's foreign keys do. */
  remove(table: string, id: string): Promise<void>;
  readDocument(ref: string): Promise<{ buffer: Buffer; mimetype: string } | null>;
}

export const TABLES = [
  "organisations", "org_members", "programmes", "people", "participations",
  "consents", "programme_applications", "decisions", "programme_sessions",
  "attendance", "cases", "participation_events", "outbox", "programme_enquiries",
  "session_rsvps", "org_info", "surveys", "survey_responses",
  "org_invites",
];

function defaultsFor(table: string, now: string): Record<string, unknown> {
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

const UNIQUE: Record<string, string[][]> = {
  org_members: [["email"], ["auth_user_id"]],
  people: [["org_id", "user_id_hash"]],
  participations: [["programme_id", "person_id"], ["reference_code"]],
  programme_applications: [["participation_id"]],
  attendance: [["session_id", "participation_id"]],
  session_rsvps: [["session_id", "participation_id"]],
  survey_responses: [["survey_id", "participation_id"]],
  cases: [["reference"]],
};

const TOUCH = new Set(["programmes", "participations", "programme_applications", "cases", "programme_enquiries", "organisations", "org_invites", "org_info", "surveys"]);

/**
 * What the database does when a row is deleted, for the file store:
 * rows pointing at it through these columns are deleted, or the column set to null.
 */
const CASCADE: Record<string, { column: string; setNull?: string[] }> = {
  organisations: { column: "org_id", setNull: ["programme_enquiries"] },
  programmes: { column: "programme_id", setNull: ["programme_enquiries"] },
  org_members: { column: "member_id" },
};

function cascadeDelete(data: Record<string, Row[]>, table: string, id: string) {
  data[table] = data[table].filter((r) => r.id !== id);
  const rule = CASCADE[table];
  if (!rule) return;
  for (const t of TABLES) {
    if (t === table) continue;
    if (rule.setNull?.includes(t)) {
      data[t] = data[t].map((r) => (r[rule.column] === id ? { ...r, [rule.column]: null } : r));
    } else {
      for (const r of data[t].filter((x) => x[rule.column] === id)) cascadeDelete(data, t, r.id);
    }
  }
}

export class DuplicateError extends Error {
  code = "23505";
}

function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([k, v]) => (Array.isArray(v) ? v.includes(row[k]) : row[k] === v));
}

function sortRows(rows: Row[], opts: ListOpts = {}): Row[] {
  if (!opts.orderBy) return rows;
  const dir = opts.desc ? -1 : 1;
  const k = opts.orderBy;
  return rows.slice().sort((a, b) => {
    const x = a[k], y = b[k];
    if (x === y) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return x < y ? -dir : dir;
  });
}

export function pilotStoreFilePath(): string {
  return process.env.PILOT_STORE_FILE || path.join(process.cwd(), "../faida-export/data/pilot-store.json");
}

function createFileStore(filePath: string): PilotStore {
  const docsDir = path.join(path.dirname(filePath), "pilot-documents");
  type Data = Record<string, Row[]>;

  const load = (): Data => {
    try {
      const data = JSON.parse(fs.readFileSync(filePath, "utf8")) as Data;
      for (const t of TABLES) if (!Array.isArray(data[t])) data[t] = [];
      return data;
    } catch {
      return Object.fromEntries(TABLES.map((t) => [t, []]));
    }
  };
  const save = (data: Data) => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
    fs.renameSync(tmp, filePath);
  };
  const checkUnique = (table: string, rows: Row[], candidate: Row) => {
    for (const cols of UNIQUE[table] || []) {
      if (cols.some((c) => candidate[c] == null)) continue;
      const key = (r: Row) => cols.map((c) => String(r[c]).toLowerCase()).join("|");
      if (rows.some((r) => r.id !== candidate.id && key(r) === key(candidate))) {
        throw new DuplicateError(`duplicate key value violates unique constraint on ${table}(${cols.join(", ")})`);
      }
    }
  };

  return {
    kind: "file",
    async insert(table, row) {
      const data = load();
      const now = new Date().toISOString();
      const full = { id: crypto.randomUUID(), ...defaultsFor(table, now), ...row } as Row;
      checkUnique(table, data[table], full);
      data[table].push(full);
      save(data);
      return full;
    },
    async update(table, id, patch) {
      const data = load();
      const i = data[table].findIndex((r) => r.id === id);
      if (i < 0) throw new Error(`${table} ${id} not found`);
      const next = { ...data[table][i], ...patch } as Row;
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

function createSupabaseStore(client: SupabaseClient): PilotStore {
  const fail = (error: { message: string; code?: string }, what: string): never => {
    if (error.code === "23505") throw new DuplicateError(`${what}: ${error.message}`);
    throw new Error(`${what}: ${error.message}`);
  };
  const applyWhere = (q: any, where: Where) => {
    for (const [k, v] of Object.entries(where)) {
      if (Array.isArray(v)) q = q.in(k, v);
      else if (v === null) q = q.is(k, null);
      else q = q.eq(k, v);
    }
    return q;
  };
  const bucket = process.env.PILOT_DOCUMENTS_BUCKET || "pilot-documents";
  return {
    kind: "supabase",
    async insert(table, row) {
      const { data, error } = await client.from(table).insert(row).select().single();
      if (error) fail(error, `insert ${table}`);
      return data as Row;
    },
    async update(table, id, patch) {
      const body = TOUCH.has(table) ? { ...patch, updated_at: new Date().toISOString() } : patch;
      const { data, error } = await client.from(table).update(body).eq("id", id).select().single();
      if (error) fail(error, `update ${table}`);
      return data as Row;
    },
    async get(table, id) {
      const { data, error } = await client.from(table).select("*").eq("id", id).maybeSingle();
      if (error) fail(error, `get ${table}`);
      return (data as Row) || null;
    },
    async list(table, where = {}, opts = {}) {
      let q = applyWhere(client.from(table).select("*"), where);
      if (opts.orderBy) q = q.order(opts.orderBy, { ascending: !opts.desc });
      if (opts.limit) q = q.limit(opts.limit);
      const { data, error } = await q;
      if (error) fail(error, `list ${table}`);
      return (data as Row[]) || [];
    },
    async remove(table, id) {
      const { error } = await client.from(table).delete().eq("id", id);
      if (error) fail(error, `delete ${table}`);
    },
    async readDocument(ref) {
      const name = String(ref || "").replace(/^sb:/, "");
      const { data, error } = await client.storage.from(bucket).download(name);
      if (error || !data) return null;
      return { buffer: Buffer.from(await data.arrayBuffer()), mimetype: data.type || "image/jpeg" };
    },
  };
}

let store: PilotStore | null = null;

/**
 * Supabase when configured (or PILOT_STORE=supabase); otherwise the local file,
 * except in production, where the pilot needs Supabase (returns null).
 */
export function getPilotStore(): PilotStore | null {
  if (store) return store;
  const forced = (process.env.PILOT_STORE || "").toLowerCase();
  const client = forced === "file" ? null : getSupabaseAdmin();
  if (client) store = createSupabaseStore(client);
  else if (forced === "file" || process.env.NODE_ENV !== "production") store = createFileStore(pilotStoreFilePath());
  return store;
}

/** The store, or an error the pages turn into a setup notice. */
export function requirePilotStore(): PilotStore {
  const s = getPilotStore();
  if (!s) throw new Error("The pilot needs Supabase (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY) with migration 09_pilot.sql.");
  return s;
}
