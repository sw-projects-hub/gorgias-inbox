import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/*
 * The sign-in cookie: "<agentId>.<sessionVersion>.<expires>.<hmac>", signed with a key derived from
 * APP_SECRET. The proxy checks only the signature and the date (no database); the app then checks the
 * agent and their session version (so a new password or "Изход от всички устройства" signs them out).
 * No "server-only" here: the proxy imports it too.
 */

export const SESSION_COOKIE = "gi_session";
export const SESSION_DAYS = 30;

function key() {
  const secret = process.env.APP_SECRET;
  if (!secret || secret.length < 16) throw new Error("APP_SECRET липсва или е твърде кратък.");
  // A separate key from the encryption one, so the two uses never share material.
  return createHash("sha256").update(`session:${secret}`).digest();
}

const sign = (payload: string) => createHmac("sha256", key()).update(payload).digest("base64url");

export function createSessionValue(agentId: string, version: number, now = Date.now()) {
  const payload = `${agentId}.${version}.${now + SESSION_DAYS * 86_400_000}`;
  return `${payload}.${sign(payload)}`;
}

export type SessionData = { agentId: string; version: number; expires: number };

/** The session in a cookie value, or null when it is missing, forged or expired. */
export function readSessionValue(value: string | undefined | null, now = Date.now()): SessionData | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const [agentId, v, exp, sig] = parts;
  if (!/^[0-9a-f-]{36}$/i.test(agentId) || !/^\d+$/.test(v) || !/^\d+$/.test(exp)) return null;
  let good: Buffer;
  try {
    good = Buffer.from(sign(`${agentId}.${v}.${exp}`));
  } catch {
    return null;
  }
  const given = Buffer.from(sig);
  if (given.length !== good.length || !timingSafeEqual(given, good)) return null;
  const expires = Number(exp);
  if (expires < now) return null;
  return { agentId, version: Number(v), expires };
}
