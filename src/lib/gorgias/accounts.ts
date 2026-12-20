import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { gorgiasAccounts, type GorgiasAccount } from "@/db/schema";
import { decrypt, encrypt } from "@/lib/crypto";

export type GorgiasConfig = { accountId: string; domain: string; email: string; apiKey: string; baseUrl: string };

/** "https://acme.gorgias.com/app" → "acme" */
export const normalizeDomain = (d: string) =>
  d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\.gorgias\.com.*$/, "").replace(/\/.*$/, "");

export const buildConfig = (accountId: string, domain: string, email: string, apiKey: string): GorgiasConfig => ({
  accountId,
  domain,
  email,
  apiKey,
  baseUrl: `https://${domain}.gorgias.com/api`,
});

export const STORE_COLORS = ["#6366f1", "#ec4899", "#14b8a6", "#f97316", "#0ea5e9", "#8b5cf6", "#10b981", "#ef4444"];

export async function listAccounts() {
  return db.select().from(gorgiasAccounts).orderBy(asc(gorgiasAccounts.createdAt), asc(gorgiasAccounts.name));
}

export function configOf(a: GorgiasAccount): GorgiasConfig {
  let key: string;
  try {
    key = decrypt(a.apiKeyEnc);
  } catch {
    throw new Error("Запазеният API ключ не може да се разчете (сменен APP_SECRET?). Въведи ключа отново от Редактирай.");
  }
  return buildConfig(a.id, a.domain, a.email, key);
}

export async function getAccountConfig(accountId: string) {
  const [a] = await db.select().from(gorgiasAccounts).where(eq(gorgiasAccounts.id, accountId));
  if (!a) throw new Error("Този Gorgias акаунт вече не е свързан.");
  return configOf(a);
}

export async function hasAccounts() {
  const [a] = await db.select({ id: gorgiasAccounts.id }).from(gorgiasAccounts).limit(1);
  return !!a;
}

/** Safe for the UI: no key, only its last 4 characters. */
export async function listAccountsPublic() {
  const rows = await listAccounts();
  return rows.map((a) => {
    let keyHint = "••••";
    try {
      keyHint = `••••${decrypt(a.apiKeyEnc).slice(-4)}`;
    } catch {
      keyHint = "не може да се разчете";
    }
    return {
      id: a.id,
      name: a.name,
      domain: a.domain,
      email: a.email,
      color: a.color,
      keyHint,
      lastSuccessAt: a.lastSuccessAt?.toISOString() ?? null,
      lastError: a.lastError,
      running: !!a.syncRunningSince && Date.now() - a.syncRunningSince.getTime() < 2 * 60_000,
      historyFrom: a.historyFrom?.toISOString() ?? null,
      historyReached: a.historyReached?.toISOString() ?? null,
      historyDone: a.historyDone,
      historyEnd: a.historyEnd,
    };
  });
}
export type PublicAccount = Awaited<ReturnType<typeof listAccountsPublic>>[number];

export async function insertAccount(v: { name: string; domain: string; email: string; apiKey: string }) {
  const n = (await listAccounts()).length;
  const [row] = await db
    .insert(gorgiasAccounts)
    .values({ name: v.name, domain: v.domain, email: v.email, apiKeyEnc: encrypt(v.apiKey), color: STORE_COLORS[n % STORE_COLORS.length] })
    .returning({ id: gorgiasAccounts.id });
  return row.id;
}

export async function updateAccount(id: string, v: { name: string; email: string; apiKey?: string }) {
  await db
    .update(gorgiasAccounts)
    .set({ name: v.name, email: v.email, ...(v.apiKey ? { apiKeyEnc: encrypt(v.apiKey) } : {}), lastError: null })
    .where(eq(gorgiasAccounts.id, id));
}
