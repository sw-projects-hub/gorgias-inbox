"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentAgent, requireAdmin } from "@/lib/current-agent";
import { kbVersion, revokeKbToken, rotateKbToken, saveKb, type KbTokenKind } from "@/lib/kb/service";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function saveKnowledge(content: string, note: string): Promise<Result> {
  try {
    const me = await getCurrentAgent();
    if (!me) return { ok: false, error: "Не си влязъл." };
    await saveKb(content, note, me.name);
    revalidatePath("/settings/knowledge");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function restoreKnowledge(id: string): Promise<Result> {
  try {
    const me = await getCurrentAgent();
    if (!me) return { ok: false, error: "Не си влязъл." };
    const v = await kbVersion(z.uuid().parse(id));
    if (!v) return { ok: false, error: "Няма такава версия." };
    await saveKb(v.content, `Върната версията от ${v.createdAt.toLocaleString("bg-BG")}`, me.name);
    revalidatePath("/settings/knowledge");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function loadKnowledgeVersion(id: string): Promise<Result<{ content: string }>> {
  try {
    if (!(await getCurrentAgent())) return { ok: false, error: "Не си влязъл." };
    const v = await kbVersion(z.uuid().parse(id));
    return v ? { ok: true, content: v.content } : { ok: false, error: "Няма такава версия." };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

/** A new token for n8n, shown once. */
export async function newKbToken(kind: KbTokenKind): Promise<Result<{ token: string }>> {
  try {
    await requireAdmin();
    const token = await rotateKbToken(z.enum(["read", "write"]).parse(kind));
    revalidatePath("/settings/knowledge");
    return { ok: true, token };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function removeKbToken(kind: KbTokenKind): Promise<Result> {
  try {
    await requireAdmin();
    await revokeKbToken(z.enum(["read", "write"]).parse(kind));
    revalidatePath("/settings/knowledge");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}
