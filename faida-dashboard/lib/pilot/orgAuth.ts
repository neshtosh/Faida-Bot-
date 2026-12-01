/**
 * Organisation staff accounts: password hashing and the signed-in member.
 * Server only (Node crypto). Passwords are hashed with scrypt.
 */
import crypto from "crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getPilotStore, type Row } from "./store";
import { ORG_COOKIE, verifyOrgSessionToken } from "./orgSession";
import { can, type Permission } from "./roles";

const N = 16384;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32, { N });
  return `scrypt$${N}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, n, saltB64, hashB64] = String(stored || "").split("$");
  if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, "base64"), expected.length, { N: Number(n) });
  return crypto.timingSafeEqual(actual, expected);
}

/** A temporary password for a new account, shown once to whoever creates it. */
export function generateTempPassword(): string {
  const words = ["mango", "baobab", "simba", "jua", "mvua", "nyota", "maji", "pwani", "mlima", "ziwa", "kahawa", "chai"];
  const pick = () => words[crypto.randomInt(words.length)];
  return `${pick()}-${pick()}-${crypto.randomInt(100, 999)}-${pick()}`;
}

export type OrgContext = { member: Row; org: Row };

/** The signed-in, active staff member and their organisation, or null. */
export async function getOrgContext(): Promise<OrgContext | null> {
  const claims = await verifyOrgSessionToken(cookies().get(ORG_COOKIE)?.value);
  const store = getPilotStore();
  if (!claims || !store) return null;
  const member = await store.get("org_members", claims.m);
  if (!member || !member.active || member.org_id !== claims.o) return null;
  const org = await store.get("organisations", member.org_id);
  if (!org || org.status === "suspended") return null;
  return { member, org };
}

/** For pages and actions: the signed-in member, or a redirect to the login page. */
export async function requireOrgContext(permission?: Permission): Promise<OrgContext> {
  const ctx = await getOrgContext();
  if (!ctx) redirect("/org/login");
  if (permission && !can(ctx.member.role, permission)) {
    redirect(`/org?err=${encodeURIComponent("Your role can't do that.")}`);
  }
  return ctx;
}
