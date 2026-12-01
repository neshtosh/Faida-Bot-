/**
 * Organisation staff sessions: a signed cookie, verified in middleware (Edge)
 * and in server code. Web Crypto only, so it runs in both. Separate from
 * Faida's own admin login (lib/auth.ts).
 *
 * Token: base64url(JSON {m, o, r, e}) + "." + HMAC-SHA256
 */

export const ORG_COOKIE = "faida_org";
export const ORG_SESSION_TTL_SECONDS = 60 * 60 * 12;

export type OrgSessionClaims = { m: string; o: string; r: string; e: number };

const encoder = new TextEncoder();

function secret(): string | null {
  return (
    process.env.ORG_SESSION_SECRET ||
    process.env.ADMIN_SESSION_SECRET ||
    (process.env.ADMIN_PASSWORD ? `faida-org:${process.env.ADMIN_PASSWORD}` : null)
  );
}

export function isOrgAuthConfigured(): boolean {
  return !!secret();
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): string {
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  return atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
}

async function sign(message: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", encoder.encode(secret() || ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", k, encoder.encode(`org:${message}`))));
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function createOrgSessionToken(memberId: string, orgId: string, role: string): Promise<string> {
  const claims: OrgSessionClaims = { m: memberId, o: orgId, r: role, e: Math.floor(Date.now() / 1000) + ORG_SESSION_TTL_SECONDS };
  const body = b64url(encoder.encode(JSON.stringify(claims)));
  return `${body}.${await sign(body)}`;
}

/** Returns the claims if the token is correctly signed and not expired. */
export async function verifyOrgSessionToken(token: string | undefined): Promise<OrgSessionClaims | null> {
  if (!token || !secret()) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  if (!safeEqual(sig, await sign(body))) return null;
  try {
    const claims = JSON.parse(fromB64url(body)) as OrgSessionClaims;
    if (!claims.m || !claims.o || claims.e < Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}
