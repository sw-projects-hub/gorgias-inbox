"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { gorgiasAccounts } from "@/db/schema";
import { gorgiasApi } from "@/lib/gorgias/client";
import { buildConfig, getAccountConfig, insertAccount, normalizeDomain, updateAccount } from "@/lib/gorgias/accounts";
import { clearDemoData, runGorgiasSync } from "@/lib/gorgias/sync";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const refresh = () => {
  revalidatePath("/settings", "layout");
  revalidatePath("/inbox");
};

const errMsg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function validate(input: { name?: string; domain?: string; email: string; apiKey?: string }, requireKey: boolean) {
  const email = (input.email ?? "").trim().toLowerCase();
  const apiKey = (input.apiKey ?? "").trim();
  if (!z.email().safeParse(email).success) return { error: "Невалиден имейл." };
  if ((requireKey || apiKey) && apiKey.length < 10) return { error: "API ключът изглежда непълен." };
  if (input.domain !== undefined) {
    const domain = normalizeDomain(input.domain);
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain)) return { error: "Невалиден акаунт. Пример: mystore (от mystore.gorgias.com)." };
    return { email, apiKey, domain, name: (input.name ?? "").trim() || domain };
  }
  return { email, apiKey, domain: "", name: (input.name ?? "").trim() };
}

/** Checks the keys against Gorgias and only saves the account if they work. */
export async function addGorgiasAccount(input: { name: string; domain: string; email: string; apiKey: string }): Promise<Result<{ id: string }>> {
  const v = validate(input, true);
  if ("error" in v) return { ok: false, error: v.error! };
  const [dupe] = await db.select({ id: gorgiasAccounts.id }).from(gorgiasAccounts).where(eq(gorgiasAccounts.domain, v.domain));
  if (dupe) return { ok: false, error: `${v.domain}.gorgias.com вече е добавен.` };

  try {
    await gorgiasApi.account(buildConfig("new", v.domain, v.email, v.apiKey));
  } catch (e) {
    return { ok: false, error: errMsg(e, "Gorgias не отговори.") };
  }
  try {
    const id = await insertAccount({ name: v.name, domain: v.domain, email: v.email, apiKey: v.apiKey });
    refresh();
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: errMsg(e, "Акаунтът не можа да се запише.") };
  }
}

/** Rename, or change the user / key (checked against Gorgias before saving). */
export async function editGorgiasAccount(id: string, input: { name: string; email: string; apiKey?: string }): Promise<Result> {
  z.uuid().parse(id);
  const v = validate(input, false);
  if ("error" in v) return { ok: false, error: v.error! };
  try {
    const current = await getAccountConfig(id);
    if (v.apiKey || v.email !== current.email) {
      await gorgiasApi.account(buildConfig(id, current.domain, v.email, v.apiKey || current.apiKey));
    }
    await updateAccount(id, { name: v.name || current.domain, email: v.email, apiKey: v.apiKey || undefined });
  } catch (e) {
    return { ok: false, error: errMsg(e, "Неуспешна промяна.") };
  }
  refresh();
  return { ok: true };
}

/** Removes the account and its synced conversations from this app. Nothing changes in Gorgias. */
export async function removeGorgiasAccount(id: string) {
  await db.delete(gorgiasAccounts).where(eq(gorgiasAccounts.id, z.uuid().parse(id)));
  refresh();
}

export async function testGorgiasAccount(id: string): Promise<Result<{ domain: string }>> {
  try {
    const acc = await gorgiasApi.account(await getAccountConfig(z.uuid().parse(id)));
    return { ok: true, domain: acc.domain };
  } catch (e) {
    return { ok: false, error: errMsg(e, "Gorgias не отговори.") };
  }
}

export async function syncGorgias(accountId?: string) {
  const res = await runGorgiasSync({ force: true, accountId: accountId ? z.uuid().parse(accountId) : undefined });
  refresh();
  return res;
}

export async function clearDemo() {
  await clearDemoData();
  refresh();
}
