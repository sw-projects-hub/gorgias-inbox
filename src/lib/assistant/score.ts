import type { QueueCase } from "@/lib/ai/assistant";

/** Higher = deal with it sooner: urgency and mood first, then how long they've waited. */
export function caseScore(c: QueueCase) {
  const hours = c.hours;
  const i = c.insight;
  const urgency = i?.urgency ?? 2;
  const mood = i?.mood === "furious" ? 4.5 : i?.mood === "angry" ? 3 : i?.mood === "upset" ? 1.5 : 0;
  const prio = c.priority === "urgent" ? 3 : c.priority === "high" ? 1.5 : 0;
  return urgency * 3 + mood + prio + Math.min(hours / 12, 4);
}
