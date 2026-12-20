"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { aiSettings } from "@/db/schema";
import { encrypt, decrypt } from "@/lib/crypto";
import { AI_MODELS, aiErrorMessage, getAiSettings, verifyKey } from "@/lib/ai/client";

type Result = { ok: true; name: string } | { ok: false; error: string };
const model = z.enum(AI_MODELS.map((m) => m.id) as [string, ...string[]]);

/** Saves the key (and model) after checking it with Anthropic. An empty key keeps the saved one. */
export async function saveAiSettings(input: { apiKey: string; model: string }): Promise<Result> {
  const m = model.safeParse(input.model);
  if (!m.success) return { ok: false, error: "Непознат модел." };
  const current = await getAiSettings();
  const key = input.apiKey.trim() || (current ? decrypt(current.apiKeyEnc) : "");
  if (!key) return { ok: false, error: "Постави API ключа." };
  if (!/^sk-ant-/.test(key)) return { ok: false, error: "Това не прилича на Claude API ключ (започва с sk-ant-)." };
  try {
    const info = await verifyKey(key, m.data);
    const values = { apiKeyEnc: encrypt(key), model: m.data, lastError: null, verifiedAt: new Date() };
    if (current) await db.update(aiSettings).set(values).where(eq(aiSettings.id, current.id));
    else await db.insert(aiSettings).values(values);
    revalidatePath("/settings/integrations");
    return { ok: true, name: info.name };
  } catch (e) {
    return { ok: false, error: aiErrorMessage(e) };
  }
}

export async function testAiSettings(): Promise<Result> {
  const s = await getAiSettings();
  if (!s) return { ok: false, error: "Claude не е свързан." };
  try {
    const info = await verifyKey(decrypt(s.apiKeyEnc), s.model);
    await db.update(aiSettings).set({ lastError: null, verifiedAt: new Date() }).where(eq(aiSettings.id, s.id));
    revalidatePath("/settings/integrations");
    return { ok: true, name: info.name };
  } catch (e) {
    const error = aiErrorMessage(e);
    await db.update(aiSettings).set({ lastError: error }).where(eq(aiSettings.id, s.id));
    revalidatePath("/settings/integrations");
    return { ok: false, error };
  }
}

/** The model for routine work (analysis, reading translations, the greeting). Checked for free first. */
export async function setFastModel(input: string): Promise<Result> {
  const m = model.safeParse(input);
  if (!m.success) return { ok: false, error: "Непознат модел." };
  const s = await getAiSettings();
  if (!s) return { ok: false, error: "Claude не е свързан." };
  try {
    const info = await verifyKey(decrypt(s.apiKeyEnc), m.data);
    await db.update(aiSettings).set({ fastModel: m.data }).where(eq(aiSettings.id, s.id));
    revalidatePath("/settings/integrations");
    return { ok: true, name: info.name };
  } catch (e) {
    return { ok: false, error: aiErrorMessage(e) };
  }
}

export async function removeAiSettings() {
  await db.delete(aiSettings);
  revalidatePath("/settings/integrations");
}
