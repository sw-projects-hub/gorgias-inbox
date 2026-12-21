"use server";

import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { agents } from "@/db/schema";
import { getCurrentAgent, requireAdmin } from "@/lib/current-agent";
import { hashPassword, MIN_PASSWORD, verifyPassword } from "@/lib/auth/password";
import { forgetAgent } from "@/lib/auth/live";

type Result = { ok: true } | { ok: false; error: string };
const fail = (e: unknown): Result => ({ ok: false, error: e instanceof Error ? e.message : String(e) });
const pw = z.string().min(MIN_PASSWORD, `Паролата трябва да е поне ${MIN_PASSWORD} символа.`).max(200);

async function bump(id: string, set: Partial<typeof agents.$inferInsert> = {}) {
  await db.update(agents).set({ ...set, sessionVersion: sql`${agents.sessionVersion} + 1` }).where(eq(agents.id, id));
  forgetAgent(id);
}

export async function addAgent(input: { name: string; email: string; password: string; isAdmin: boolean }): Promise<Result> {
  try {
    await requireAdmin();
    const v = z
      .object({ name: z.string().trim().min(1, "Име?").max(80), email: z.email("Невалиден имейл.").transform((e) => e.trim().toLowerCase()), password: pw, isAdmin: z.boolean() })
      .parse(input);
    const [exists] = await db.select({ id: agents.id, hash: agents.passwordHash }).from(agents).where(eq(agents.email, v.email));
    if (exists?.hash) return { ok: false, error: "Има агент с този имейл. Смени му паролата от списъка." };
    const passwordHash = await hashPassword(v.password);
    if (exists) await bump(exists.id, { name: v.name, passwordHash, isAdmin: v.isAdmin, disabled: false });
    else await db.insert(agents).values({ name: v.name, email: v.email, passwordHash, isAdmin: v.isAdmin });
    revalidatePath("/settings/team");
    return { ok: true };
  } catch (e) {
    return fail(e instanceof z.ZodError ? new Error(e.issues[0]?.message) : e);
  }
}

/** An admin sets anyone's password (the agent is signed out everywhere). */
export async function setPassword(agentId: string, password: string): Promise<Result> {
  try {
    await requireAdmin();
    const p = pw.safeParse(password);
    if (!p.success) return { ok: false, error: p.error.issues[0].message };
    await bump(agentId, { passwordHash: await hashPassword(p.data) });
    revalidatePath("/settings/team");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Anyone changes their own password, with the current one. They stay signed in here only after signing in again. */
export async function changeOwnPassword(current: string, next: string): Promise<Result> {
  try {
    const me = await getCurrentAgent();
    if (!me) return { ok: false, error: "Не си влязъл." };
    if (me.passwordHash && !(await verifyPassword(current, me.passwordHash))) return { ok: false, error: "Сегашната парола не е вярна." };
    const p = pw.safeParse(next);
    if (!p.success) return { ok: false, error: p.error.issues[0].message };
    await bump(me.id, { passwordHash: await hashPassword(p.data) });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setAgentFlags(agentId: string, flags: { isAdmin?: boolean; disabled?: boolean }): Promise<Result> {
  try {
    const me = await requireAdmin();
    if (agentId === me.id && (flags.disabled || flags.isAdmin === false)) return { ok: false, error: "Не можеш да спреш или да махнеш админ правата на себе си." };
    if (flags.disabled) await bump(agentId, { disabled: true });
    else {
      await db.update(agents).set(flags).where(eq(agents.id, agentId));
      forgetAgent(agentId);
    }
    revalidatePath("/settings/team");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function signOutEverywhere(agentId: string): Promise<Result> {
  try {
    const me = await getCurrentAgent();
    if (!me) return { ok: false, error: "Не си влязъл." };
    if (agentId !== me.id && !me.isAdmin) return { ok: false, error: "Само администратор може да прави това." };
    await bump(agentId);
    revalidatePath("/settings/team");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
