"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

const Id = z.uuid();

type Fail = { ok: false; error: string };

async function errorOf(e: unknown): Promise<Fail> {
  const { aiErrorMessage } = await import("@/lib/ai/client");
  console.error("[assistant]", e);
  return { ok: false, error: aiErrorMessage(e) };
}

/** Lets Claude read the new or changed waiting cases. */
export async function analyzeCases(): Promise<{ ok: true; analyzed: number } | Fail> {
  try {
    const { analyzeQueue } = await import("@/lib/ai/assistant");
    const r = await analyzeQueue();
    if (r.analyzed) revalidatePath("/assistant");
    return { ok: true, analyzed: r.analyzed };
  } catch (e) {
    return errorOf(e);
  }
}

/** What the assistant says when the page opens. */
export async function briefing(): Promise<{ ok: true; text: string } | Fail> {
  try {
    const [{ assistantBriefing }, { getCurrentAgent }] = await Promise.all([import("@/lib/ai/assistant"), import("@/lib/current-agent")]);
    const me = await getCurrentAgent();
    return { ok: true, text: await assistantBriefing(me?.name?.split(" ")[0] ?? null) };
  } catch (e) {
    return errorOf(e);
  }
}

/** Кейси's view of one conversation (analyzed now if missing or out of date). */
export async function caseyInsight(conversationId: string) {
  if (!Id.safeParse(conversationId).success) return { ok: false as const, error: "Невалиден разговор." };
  try {
    const { caseInsight } = await import("@/lib/ai/assistant");
    return { ok: true as const, insight: await caseInsight(conversationId) };
  } catch (e) {
    return errorOf(e);
  }
}

/** A question to Кейси about one conversation; `history` is the chat so far, ending with the question. */
export async function askCaseyAbout(conversationId: string, history: { role: "user" | "assistant"; content: string }[]) {
  const parsed = z
    .object({
      id: z.uuid(),
      history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(4000) })).min(1).max(40),
    })
    .safeParse({ id: conversationId, history });
  if (!parsed.success || parsed.data.history.at(-1)?.role !== "user") return { ok: false as const, error: "Невалиден въпрос." };
  try {
    const [{ askCasey }, { getCurrentAgent }] = await Promise.all([import("@/lib/ai/assistant"), import("@/lib/current-agent")]);
    const me = await getCurrentAgent();
    return { ok: true as const, text: await askCasey(parsed.data.id, parsed.data.history, me?.name ?? null) };
  } catch (e) {
    return errorOf(e);
  }
}

/** Кейси mode: the analysis plus three ways to answer. */
export async function caseyMode(conversationId: string) {
  if (!Id.safeParse(conversationId).success) return { ok: false as const, error: "Невалиден разговор." };
  try {
    const { caseOptions } = await import("@/lib/ai/assistant");
    return { ok: true as const, ...(await caseOptions(conversationId)) };
  } catch (e) {
    return errorOf(e);
  }
}

/** Кейси mode: what the agent chose (Кейси learns from it). */
export async function caseyChose(conversationId: string, chosen: string, custom: boolean) {
  const parsed = z.object({ id: z.uuid(), chosen: z.string().trim().min(1).max(500), custom: z.boolean() }).safeParse({ id: conversationId, chosen, custom });
  if (!parsed.success) return { ok: false as const, error: "Невалиден избор." };
  const { recordChoice } = await import("@/lib/ai/assistant");
  await recordChoice({ conversationId: parsed.data.id, chosen: parsed.data.chosen, custom: parsed.data.custom });
  return { ok: true as const };
}

const QueueOpts = z.object({
  order: z.enum(["urgent", "stores", "oldest", "newest"]),
  since: z.iso.datetime().nullable(),
  /** The end of a range picked by hand (exclusive). */
  until: z.iso.datetime().nullable().optional(),
  storeOrder: z.array(z.string().max(40)).max(100),
  analyze: z.boolean(),
  /** Just one store ("none" for cases without one). */
  only: z.string().max(40).nullable().optional(),
});

/** Кейси mode: the cases for a run, in the chosen order. */
export async function caseyRun(opts: z.input<typeof QueueOpts>) {
  const parsed = QueueOpts.safeParse(opts);
  if (!parsed.success) return { ok: false as const, error: "Невалидни настройки." };
  try {
    const { caseyQueue } = await import("@/lib/ai/assistant");
    const r = await caseyQueue({ ...parsed.data, since: parsed.data.since ? new Date(parsed.data.since) : null, until: parsed.data.until ? new Date(parsed.data.until) : null });
    return { ok: true as const, ...r };
  } catch (e) {
    return errorOf(e);
  }
}

/** Кейси mode's plan of action: every waiting customer, to build the plan from. */
export async function caseyPlan(opts: { only?: string | null; analyze: boolean }) {
  const parsed = z.object({ only: z.string().max(40).nullable().optional(), analyze: z.boolean() }).safeParse(opts);
  if (!parsed.success) return { ok: false as const, error: "Невалидни настройки." };
  try {
    const { caseyPlanPool } = await import("@/lib/ai/assistant");
    return { ok: true as const, ...(await caseyPlanPool(parsed.data)) };
  } catch (e) {
    return errorOf(e);
  }
}

/** Кейси mode: put the case off until `at` (snoozed in Gorgias too) and remind the agent then. */
export async function caseySnooze(conversationId: string, at: string) {
  const parsed = z.object({ id: z.uuid(), at: z.iso.datetime() }).safeParse({ id: conversationId, at });
  if (!parsed.success) return { ok: false as const, error: "Невалидно време." };
  const until = new Date(parsed.data.at);
  if (until.getTime() < Date.now()) return { ok: false as const, error: "Времето е минало." };
  const { snooze } = await import("@/app/(app)/inbox/actions");
  await snooze([parsed.data.id], until.toISOString());
  const { addReminder } = await import("@/lib/ai/assistant");
  await addReminder(parsed.data.id, until);
  return { ok: true as const };
}

/** Reminders whose time has come (the app checks every so often). */
export async function caseyDueReminders() {
  const { takeDueReminders } = await import("@/lib/ai/assistant");
  return takeDueReminders();
}
