import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { kbVersions, syncState } from "@/db/schema";

/*
 * One knowledge base for both bots: the n8n Gorgias bot's rules (0–26, protocols, templates, style)
 * and Кейси. The newest version is in use. n8n reads it (GET /api/kb) and can save a new one (PUT)
 * with its own token; the team edits it in Настройки → База знания.
 */

export const KB_MAX = 300_000;
const TOKENS_KEY = "kb_tokens";
export type KbTokenKind = "read" | "write";
type Tokens = Partial<Record<KbTokenKind, { hash: string; last4: string; createdAt: string }>>;

let memo: { at: number; value: typeof kbVersions.$inferSelect | null } | null = null;

export async function currentKb() {
  if (memo && Date.now() - memo.at < 30_000) return memo.value;
  const [row] = await db.select().from(kbVersions).orderBy(desc(kbVersions.createdAt)).limit(1);
  memo = { at: Date.now(), value: row ?? null };
  return memo.value;
}

export async function listKbVersions(limit = 30) {
  return db
    .select({ id: kbVersions.id, note: kbVersions.note, author: kbVersions.author, createdAt: kbVersions.createdAt, size: sql<number>`length(${kbVersions.content})` })
    .from(kbVersions)
    .orderBy(desc(kbVersions.createdAt))
    .limit(limit);
}

export async function kbVersion(id: string) {
  const [row] = await db.select().from(kbVersions).where(eq(kbVersions.id, id));
  return row ?? null;
}

export async function saveKb(content: string, note: string | null, author: string) {
  const text = content.replace(/\r\n?/g, "\n").trim();
  if (!text) throw new Error("Базата знания е празна.");
  if (text.length > KB_MAX) throw new Error(`Твърде дълга (над ${KB_MAX.toLocaleString("bg-BG")} символа).`);
  const cur = await currentKb();
  if (cur?.content === text) return cur;
  const [row] = await db.insert(kbVersions).values({ content: text, note: note?.trim() || null, author }).returning();
  memo = null;
  return row;
}

/** The block every Кейси prompt gets (cached by the API as part of the system prompt). */
export async function kbSystemBlock() {
  const kb = await currentKb().catch(() => null);
  if (!kb) return null;
  return `<team_knowledge_base>
This is the team's own knowledge base: who the stores are, the policies, the protocols (damage, authenticity, returns), the reply templates and style rules the owner confirmed. The same rules drive the team's n8n bot, so follow them exactly; where they differ from the general guidance above, these rules win. Rules about the bot's own output format (note layout, sections like AI SUGGESTED REPLY) don't apply to you.

${kb.content}
</team_knowledge_base>`;
}

/* ───── API tokens for n8n ───── */

const sha = (v: string) => createHash("sha256").update(v).digest("hex");

async function tokens(): Promise<Tokens> {
  const [row] = await db.select({ value: syncState.value }).from(syncState).where(eq(syncState.key, TOKENS_KEY));
  return (row?.value as Tokens | undefined) ?? {};
}

export async function kbTokenInfo() {
  const t = await tokens();
  return { read: t.read ? { last4: t.read.last4, createdAt: t.read.createdAt } : null, write: t.write ? { last4: t.write.last4, createdAt: t.write.createdAt } : null };
}

/** A new token (shown once); the old one of the same kind stops working. */
export async function rotateKbToken(kind: KbTokenKind) {
  const token = `kb_${kind === "write" ? "rw" : "ro"}_${randomBytes(24).toString("base64url")}`;
  const t = await tokens();
  t[kind] = { hash: sha(token), last4: token.slice(-4), createdAt: new Date().toISOString() };
  await db
    .insert(syncState)
    .values({ key: TOKENS_KEY, value: t })
    .onConflictDoUpdate({ target: syncState.key, set: { value: t, updatedAt: sql`now()` } });
  return token;
}

export async function revokeKbToken(kind: KbTokenKind) {
  const t = await tokens();
  delete t[kind];
  await db.update(syncState).set({ value: t, updatedAt: sql`now()` }).where(eq(syncState.key, TOKENS_KEY));
}

/** What a bearer token allows: "write" (read too), "read", or nothing. */
export async function kbAccess(token: string | null): Promise<KbTokenKind | null> {
  if (!token) return null;
  const t = await tokens();
  const h = Buffer.from(sha(token));
  const same = (x?: { hash: string }) => !!x && x.hash.length === h.length && timingSafeEqual(Buffer.from(x.hash), h);
  if (same(t.write)) return "write";
  if (same(t.read)) return "read";
  return null;
}
