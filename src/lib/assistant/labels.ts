/** Labels for the assistant's case analysis (shared by server and client). */

export const INTENTS = [
  "where_is_order",
  "return",
  "exchange",
  "cancel",
  "complaint",
  "product_question",
  "payment",
  "address_change",
  "other",
] as const;
export type Intent = (typeof INTENTS)[number];

export const INTENT_META: Record<Intent, { label: string; emoji: string; tint: string }> = {
  where_is_order: { label: "Къде ми е пратката", emoji: "📦", tint: "bg-sky-50 text-sky-700 ring-sky-200" },
  return: { label: "Връщане", emoji: "↩️", tint: "bg-amber-50 text-amber-800 ring-amber-200" },
  exchange: { label: "Замяна / размер", emoji: "🔁", tint: "bg-violet-50 text-violet-700 ring-violet-200" },
  cancel: { label: "Отказ на поръчка", emoji: "✋", tint: "bg-rose-50 text-rose-700 ring-rose-200" },
  complaint: { label: "Оплакване", emoji: "⚠️", tint: "bg-red-50 text-red-700 ring-red-200" },
  product_question: { label: "Въпрос за продукт", emoji: "👕", tint: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  payment: { label: "Плащане", emoji: "💳", tint: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  address_change: { label: "Смяна на адрес", emoji: "🏠", tint: "bg-teal-50 text-teal-700 ring-teal-200" },
  other: { label: "Друго", emoji: "💬", tint: "bg-zinc-100 text-zinc-700 ring-zinc-200" },
};

export const MOODS = ["furious", "angry", "upset", "neutral", "happy"] as const;
export type Mood = (typeof MOODS)[number];

export const MOOD_META: Record<Mood, { label: string; emoji: string; cls: string }> = {
  furious: { label: "Много бесен", emoji: "🤬", cls: "bg-red-100 text-red-800 ring-1 ring-red-300" },
  angry: { label: "Ядосан", emoji: "😠", cls: "bg-red-50 text-red-700" },
  upset: { label: "Разстроен", emoji: "😟", cls: "bg-amber-50 text-amber-800" },
  neutral: { label: "Спокоен", emoji: "🙂", cls: "bg-zinc-100 text-zinc-600" },
  happy: { label: "Доволен", emoji: "😊", cls: "bg-emerald-50 text-emerald-700" },
};

export const intentOf = (s: string): Intent => ((INTENTS as readonly string[]).includes(s) ? (s as Intent) : "other");
/**
 * How the customer feels, from their tone; our delay only makes an already unhappy customer angrier.
 * A calm or happy customer stays calm or happy, however many times they wrote.
 */
export function withDelay(mood: Mood, unanswered: number, hours: number): Mood {
  if (mood === "neutral" || mood === "happy" || mood === "furious") return mood;
  const rank: Mood[] = ["upset", "angry", "furious"];
  let at = rank.indexOf(mood);
  if (unanswered >= 3 || (unanswered >= 2 && hours >= 48)) at = Math.max(at, 2);
  else if (unanswered >= 2 || hours >= 72) at = Math.max(at, 1);
  return rank[at];
}

export const moodOf = (s: string): Mood => ((MOODS as readonly string[]).includes(s) ? (s as Mood) : "neutral");
