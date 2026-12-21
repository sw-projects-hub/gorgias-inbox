import type { CaseyPlanItem } from "@/lib/ai/assistant";
import { STALE_DAYS } from "@/lib/inbox/filters";

/* Кейси's plan of action: the agent picks what they want to get done, Кейси turns it into steps. */

export type PlanGoal =
  "urgent" | "fresh" | "shipping" | "returns" | "rest" | "stale" | "inDates";
export type PlanStep = {
  key: PlanGoal;
  emoji: string;
  title: string;
  why: string;
  ids: string[];
};
export type PlanTime = 30 | 60 | 120 | 0;

const HOUR = 3_600_000;
/** Roughly how long one case takes with Кейси's ready answers. */
export const MIN_PER_CASE = 2.5;

const angry = (i: CaseyPlanItem) =>
  i.mood === "furious" || i.mood === "angry" || i.mood === "upset";
const startOfYesterday = (now: number) => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - 1);
  return d.getTime();
};
const waited = (i: CaseyPlanItem) =>
  new Date(i.waitingSince ?? i.lastMessageAt).getTime();
/** Not older than 30 days; with days picked by hand the days decide instead. */
const recent = (i: CaseyPlanItem, now: number, ranged: boolean) =>
  ranged || waited(i) >= now - STALE_DAYS * 24 * HOUR;

/** The goals, in the order the plan runs them (most pressing first). */
export const GOALS: {
  key: PlanGoal;
  emoji: string;
  title: string;
  hint: string;
  /** What the step tells the agent when it starts. */
  why: string;
  match: (i: CaseyPlanItem, now: number, ranged: boolean) => boolean;
  /** "age": about how old the case is (hidden when days are picked by hand); "range": only then. */
  only?: "age" | "range";
  /** Who goes first inside the step. */
  sort: (a: CaseyPlanItem, b: CaseyPlanItem) => number;
}[] = [
  {
    key: "urgent",
    emoji: "🔥",
    title: "Спешните",
    hint: "сърдити клиенти и спешни случаи",
    why: "Първо гасим пожарите: сърдитите и спешните.",
    match: (i, now, ranged) =>
      recent(i, now, ranged) && ((i.urgency ?? 0) >= 4 || angry(i)),
    sort: (a, b) => b.score - a.score,
  },
  {
    key: "fresh",
    emoji: "🆕",
    title: "От вчера и днес",
    hint: "новите, докато са топли",
    why: "Новите отговаряме, докато клиентът още чака на телефона.",
    only: "age",
    match: (i, now) =>
      new Date(i.lastMessageAt).getTime() >= startOfYesterday(now),
    sort: (a, b) => waited(a) - waited(b),
  },
  {
    key: "shipping",
    emoji: "📦",
    title: "Къде ми е пратката",
    hint: "бързи: проверка и отговор",
    why: "Бързите: проверяваш пратката и отговаряш.",
    match: (i, now, ranged) =>
      i.intent === "where_is_order" && recent(i, now, ranged),
    sort: (a, b) => waited(a) - waited(b),
  },
  {
    key: "returns",
    emoji: "↩️",
    title: "Връщания, замени, откази",
    hint: "по-дълги, с поръчка в Shopify",
    why: "Връщания и замени: отвори поръчката до разговора.",
    match: (i, now, ranged) =>
      (i.intent === "return" ||
        i.intent === "exchange" ||
        i.intent === "cancel") &&
      recent(i, now, ranged),
    sort: (a, b) => waited(a) - waited(b),
  },
  {
    key: "rest",
    emoji: "📅",
    title: "Останалите до 30 дни",
    hint: "всичко друго, което чака",
    why: "Останалите, които чакат: най-старите първо.",
    only: "age",
    match: (i, now) => waited(i) >= now - STALE_DAYS * 24 * HOUR,
    sort: (a, b) => waited(a) - waited(b),
  },
  {
    key: "stale",
    emoji: "⏳",
    title: "Стари (30+ дни)",
    hint: "отговори или затвори",
    why: "Старите: кратък отговор или затваряне. Най-скорошните първо, те още имат шанс.",
    only: "age",
    match: (i, now) => waited(i) < now - STALE_DAYS * 24 * HOUR,
    sort: (a, b) => waited(b) - waited(a),
  },
  {
    key: "inDates",
    emoji: "📆",
    title: "Всички останали в датите",
    hint: "всичко друго от избраните дни",
    why: "Останалите от избраните дни: най-дълго чакащите първо.",
    only: "range",
    match: () => true,
    sort: (a, b) => waited(a) - waited(b),
  },
];

/** The goals that make sense with or without days picked by hand. */
export const goalsFor = (ranged: boolean) =>
  GOALS.filter((g) => (ranged ? g.only !== "age" : g.only !== "range"));

/** How many cases each goal would take on its own (a case can count for more than one goal). */
export function goalCounts(
  items: CaseyPlanItem[],
  now: number,
  ranged = false,
) {
  return Object.fromEntries(
    GOALS.map((g) => [
      g.key,
      items.filter((i) => g.match(i, now, ranged)).length,
    ]),
  ) as Record<PlanGoal, number>;
}

/**
 * The plan: one step per chosen goal, in GOALS order. Every case goes to the first step it fits, so nothing
 * comes twice. With a time limit the plan stops where the time runs out; the rest is `left`.
 */
export function buildPlan(
  items: CaseyPlanItem[],
  goals: PlanGoal[],
  minutes: PlanTime,
  now: number,
  ranged = false,
) {
  const taken = new Set<string>();
  let room = minutes
    ? Math.max(1, Math.floor(minutes / MIN_PER_CASE))
    : Infinity;
  let left = 0;
  const steps: PlanStep[] = [];
  for (const g of goalsFor(ranged)) {
    if (!goals.includes(g.key)) continue;
    const mine = items
      .filter((i) => !taken.has(i.id) && g.match(i, now, ranged))
      .sort(g.sort);
    mine.forEach((i) => taken.add(i.id));
    const fit = mine.slice(0, Math.max(0, Math.min(mine.length, room)));
    room -= fit.length;
    left += mine.length - fit.length;
    if (fit.length)
      steps.push({
        key: g.key,
        emoji: g.emoji,
        title: g.title,
        why: g.why,
        ids: fit.map((i) => i.id),
      });
  }
  return { steps, left, total: steps.reduce((n, s) => n + s.ids.length, 0) };
}

export function minutesLabel(cases: number) {
  const m = Math.round(cases * MIN_PER_CASE);
  if (m < 60) return `≈ ${Math.max(5, Math.round(m / 5) * 5)} мин`;
  const h = m / 60;
  return `≈ ${h < 3 ? h.toFixed(1).replace(".0", "").replace(".", ",") : Math.round(h)} ч`;
}
