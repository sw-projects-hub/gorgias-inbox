"use server";

import { revalidatePath } from "next/cache";
import Anthropic from "@anthropic-ai/sdk";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { aiAccounts, aiSettings } from "@/db/schema";
import { encrypt, decrypt } from "@/lib/crypto";
import { AI_MODELS, explain, getAiSettings, verifyKey } from "@/lib/ai/client";

type Result = { ok: true; name: string } | { ok: false; error: string };
type Done = { ok: true } | { ok: false; error: string };
const model = z.enum(AI_MODELS.map((m) => m.id) as [string, ...string[]]);
const PATH = "/settings/integrations";

/** The settings row, created on first use. */
async function settingsRow() {
  const s = await getAiSettings();
  if (s) return s;
  const [row] = await db.insert(aiSettings).values({}).returning();
  return row;
}

async function account(id: string) {
  const [a] = await db.select().from(aiAccounts).where(eq(aiAccounts.id, id)).limit(1);
  return a ?? null;
}

/** A model the account can't use is not a broken account: only key/credit problems are saved on it. */
const accountError = (e: unknown) =>
  e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError || (e instanceof Anthropic.APIError && /credit balance/i.test(e.message));

/** Connects one more Claude Console account after checking its key (free check, nothing is spent). */
export async function addAiAccount(input: { label: string; apiKey: string }): Promise<Result> {
  const label = input.label.trim() || "Claude акаунт";
  const key = input.apiKey.trim();
  if (!key) return { ok: false, error: "Постави API ключа." };
  if (!/^sk-ant-/.test(key)) return { ok: false, error: "Това не прилича на Claude API ключ (започва с sk-ant-)." };
  if (/^sk-ant-admin/.test(key)) return { ok: false, error: "Това е Admin ключ. Трябва обикновен API ключ от Console → API keys." };
  const s = await settingsRow();
  try {
    const info = await verifyKey(key, s.model);
    const [{ n }] = await db.select({ n: sql<number>`coalesce(max(${aiAccounts.position}), -1)::int` }).from(aiAccounts);
    const [a] = await db
      .insert(aiAccounts)
      .values({ label: label.slice(0, 60), apiKeyEnc: encrypt(key), verifiedAt: new Date(), position: n + 1 })
      .returning();
    // The first account takes both roles.
    if (!s.mainAccountId || !s.fastAccountId)
      await db
        .update(aiSettings)
        .set({ mainAccountId: s.mainAccountId ?? a.id, fastAccountId: s.fastAccountId ?? a.id })
        .where(eq(aiSettings.id, s.id));
    revalidatePath(PATH);
    return { ok: true, name: info.name };
  } catch (e) {
    return { ok: false, error: explain(e) };
  }
}

/** Checks an account's key against the main model, for free, and saves what it finds. */
export async function testAiAccount(id: string): Promise<Result> {
  const [a, s] = await Promise.all([account(id), settingsRow()]);
  if (!a) return { ok: false, error: "Акаунтът вече го няма." };
  try {
    const info = await verifyKey(decrypt(a.apiKeyEnc), s.model);
    await db.update(aiAccounts).set({ lastError: null, verifiedAt: new Date() }).where(eq(aiAccounts.id, id));
    revalidatePath(PATH);
    return { ok: true, name: info.name };
  } catch (e) {
    const error = explain(e);
    if (accountError(e)) await db.update(aiAccounts).set({ lastError: error }).where(eq(aiAccounts.id, id));
    revalidatePath(PATH);
    return { ok: false, error };
  }
}

/** Replaces an account's key (e.g. after it was revoked), keeping its name, roles and costs. */
export async function replaceAiKey(input: { id: string; apiKey: string }): Promise<Result> {
  const key = input.apiKey.trim();
  if (!/^sk-ant-/.test(key)) return { ok: false, error: "Това не прилича на Claude API ключ (започва с sk-ant-)." };
  const s = await settingsRow();
  try {
    const info = await verifyKey(key, s.model);
    await db.update(aiAccounts).set({ apiKeyEnc: encrypt(key), lastError: null, verifiedAt: new Date() }).where(eq(aiAccounts.id, input.id));
    revalidatePath(PATH);
    return { ok: true, name: info.name };
  } catch (e) {
    return { ok: false, error: explain(e) };
  }
}

export async function renameAiAccount(input: { id: string; label: string }): Promise<Done> {
  const label = input.label.trim();
  if (!label) return { ok: false, error: "Дай име на акаунта." };
  await db.update(aiAccounts).set({ label: label.slice(0, 60) }).where(eq(aiAccounts.id, input.id));
  revalidatePath(PATH);
  return { ok: true };
}

/** Switched off: kept with its key and costs, but never called, not even as a fallback. */
export async function setAiAccountDisabled(input: { id: string; disabled: boolean }): Promise<Done> {
  await db.update(aiAccounts).set({ disabled: input.disabled }).where(eq(aiAccounts.id, input.id));
  revalidatePath(PATH);
  return { ok: true };
}

/** Disconnects an account: its key is deleted from the app (it still exists in Console until revoked there). */
export async function removeAiAccount(id: string): Promise<Done> {
  await db.delete(aiAccounts).where(eq(aiAccounts.id, id));
  revalidatePath(PATH);
  return { ok: true };
}

/** Sets the account and model for a role. The pair is checked for free before saving. */
export async function setAiRole(input: { role: "main" | "fast"; accountId: string | null; model: string }): Promise<Result> {
  const m = model.safeParse(input.model);
  if (!m.success) return { ok: false, error: "Непознат модел." };
  const s = await settingsRow();
  const accounts = await db.select().from(aiAccounts).where(eq(aiAccounts.disabled, false));
  const a = accounts.find((x) => x.id === input.accountId) ?? accounts[0];
  if (!a) return { ok: false, error: "Първо свържи Claude акаунт." };
  try {
    const info = await verifyKey(decrypt(a.apiKeyEnc), m.data);
    await db
      .update(aiSettings)
      .set(input.role === "main" ? { mainAccountId: a.id, model: m.data } : { fastAccountId: a.id, fastModel: m.data })
      .where(eq(aiSettings.id, s.id));
    revalidatePath(PATH);
    return { ok: true, name: info.name };
  } catch (e) {
    return { ok: false, error: `${a.label}: ${explain(e)}` };
  }
}

/** When a role's account fails for good, use the next working account instead of stopping. */
export async function setAiFallback(on: boolean): Promise<Done> {
  const s = await settingsRow();
  await db.update(aiSettings).set({ fallback: on }).where(eq(aiSettings.id, s.id));
  revalidatePath(PATH);
  return { ok: true };
}
