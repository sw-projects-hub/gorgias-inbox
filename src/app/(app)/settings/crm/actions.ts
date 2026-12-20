"use server";

import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { syncState } from "@/db/schema";
import { decrypt, encrypt } from "@/lib/crypto";
import { requireAdmin } from "@/lib/current-agent";
import { CRM_KEY, CrmError, crmErrorText, crmFetch, crmSettings, type CrmSettings } from "@/lib/crm/client";

type Result = { ok: true; message: string } | { ok: false; error: string };

/** A read call that needs stock:read; a 404 / empty answer still proves the key works. */
async function check(url: string, key: string) {
  await crmFetch("/stock?sku=__connection_check__", { conf: { url, key } }).catch((e) => {
    if (e instanceof CrmError && e.status === 404) return null;
    throw e;
  });
  // orders:read: an unknown order answers 404 with a good key, 401/403 otherwise.
  await crmFetch("/orders/__connection_check__", { conf: { url, key } }).catch((e) => {
    if (e instanceof CrmError && (e.status === 404 || e.status === 400)) return null;
    throw e;
  });
}

async function save(v: CrmSettings) {
  await db
    .insert(syncState)
    .values({ key: CRM_KEY, value: v })
    .onConflictDoUpdate({ target: syncState.key, set: { value: v, updatedAt: sql`now()` } });
}

export async function saveCrm(input: { url: string; key: string }): Promise<Result> {
  try {
    await requireAdmin();
    let url: URL;
    try {
      url = new URL(input.url.trim());
    } catch {
      return { ok: false, error: "Адресът не е валиден (напр. https://crm.onrender.com)." };
    }
    if (url.protocol !== "https:" && url.hostname !== "localhost") return { ok: false, error: "Адресът трябва да е https://." };
    const base = url.origin;
    const current = await crmSettings();
    const key = input.key.trim() || (current ? decrypt(current.keyEnc) : "");
    if (!key) return { ok: false, error: "Постави API ключа от CRM-а." };
    await check(base, key);
    await save({ url: base, keyEnc: encrypt(key), savedAt: new Date().toISOString(), verifiedAt: new Date().toISOString(), lastError: null });
    revalidatePath("/settings/crm");
    return { ok: true, message: "CRM-ът е свързан." };
  } catch (e) {
    return { ok: false, error: crmErrorText(e) };
  }
}

export async function testCrm(): Promise<Result> {
  try {
    await requireAdmin();
    const s = await crmSettings();
    if (!s) return { ok: false, error: "CRM-ът не е свързан." };
    try {
      await check(s.url, decrypt(s.keyEnc));
      await save({ ...s, verifiedAt: new Date().toISOString(), lastError: null });
      revalidatePath("/settings/crm");
      return { ok: true, message: "Връзката работи." };
    } catch (e) {
      const error = crmErrorText(e);
      await save({ ...s, lastError: error });
      revalidatePath("/settings/crm");
      return { ok: false, error };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function removeCrm(): Promise<Result> {
  try {
    await requireAdmin();
    await db.delete(syncState).where(eq(syncState.key, CRM_KEY));
    revalidatePath("/settings/crm");
    return { ok: true, message: "CRM-ът е изключен." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
