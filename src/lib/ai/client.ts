import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { aiSettings, aiUsage, type AiSettings } from "@/db/schema";
import { decrypt } from "@/lib/crypto";

/** Models offered in settings; the first is the default. */
export const AI_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", hint: "Най-добро качество на отговорите (препоръчан)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", hint: "По-бърз и по-евтин, много добър за поддръжка" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", hint: "Най-бърз и най-евтин, за превод и тагове" },
] as const;
export type AiModelId = (typeof AI_MODELS)[number]["id"];

export async function getAiSettings(): Promise<AiSettings | null> {
  const [row] = await db.select().from(aiSettings).limit(1);
  return row ?? null;
}

export const anthropicFor = (apiKey: string) => new Anthropic({ apiKey });

/** The connected client and model, or null when Claude isn't set up yet. */
export async function getAi() {
  const s = await getAiSettings();
  if (!s) return null;
  return { client: anthropicFor(decrypt(s.apiKeyEnc)), model: s.model, fastModel: s.fastModel, settings: s };
}

/** What each call is for, as shown in the cost breakdown. */
export type AiFeature = "analysis" | "translate" | "reply_translate" | "draft" | "options" | "ask" | "briefing" | "address" | "shipments";

/** $ per million tokens: input, output, cache read. A cache write costs 1.25× input. */
const PRICES: Record<string, [number, number, number]> = {
  "claude-opus-5-5": [4, 20, 0.2],
  "claude-sonnet-5-5": [2, 10, 0.1],
  "claude-haiku-5-5": [0.1, 0.5, 0.01],
};

type Usage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
};
/** Web search: $10 per 1,000 searches, on top of tokens. */
const SEARCH_USD = 0.01;

export function costOf(model: string, u: Usage) {
  const [inp, out, read] = PRICES[model] ?? PRICES["claude-opus-5-5"];
  const r = u.cache_read_input_tokens ?? 0;
  const w = u.cache_creation_input_tokens ?? 0;
  return (u.input_tokens * inp + w * inp * 1.25 + r * read + u.output_tokens * out) / 1_000_000 + (u.server_tool_use?.web_search_requests ?? 0) * SEARCH_USD;
}

/** Records what a call cost. Never fails the call it measures. */
export function logUsage(feature: AiFeature, res: { model: string; usage: Usage }) {
  const u = res.usage;
  // The response names the model with a date suffix sometimes; match the known ids by prefix.
  const model = Object.keys(PRICES).find((m) => res.model.startsWith(m)) ?? res.model;
  void db
    .insert(aiUsage)
    .values({
      feature,
      model,
      inputTokens: u.input_tokens,
      outputTokens: u.output_tokens,
      cacheReadTokens: u.cache_read_input_tokens ?? 0,
      cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
      costUsd: costOf(model, u).toFixed(6),
    })
    .catch((e) => console.warn("[ai:usage] not saved", e));
  // A call went through, so the connection works again.
  void db.update(aiSettings).set({ lastError: null }).where(isNotNull(aiSettings.lastError)).catch(() => {});
}

/** Problems that stop every call (key, access, model, credit), as opposed to a busy moment. */
function isBroken(e: unknown) {
  return (
    e instanceof Anthropic.AuthenticationError ||
    e instanceof Anthropic.PermissionDeniedError ||
    e instanceof Anthropic.NotFoundError ||
    (e instanceof Anthropic.APIError && /credit balance/i.test(e.message))
  );
}

/** Bulgarian message for an API error. A broken connection is also saved, for the rail's status. */
export function aiErrorMessage(e: unknown) {
  const msg = explain(e);
  if (isBroken(e)) void db.update(aiSettings).set({ lastError: msg }).catch(() => {});
  return msg;
}

function explain(e: unknown) {
  if (e instanceof Anthropic.AuthenticationError) return "Ключът не е валиден. Провери дали е копиран целият (започва с sk-ant-).";
  if (e instanceof Anthropic.PermissionDeniedError) return "Ключът няма достъп до този модел или работно пространство.";
  if (e instanceof Anthropic.NotFoundError) return "Моделът не е наличен за този акаунт.";
  if (e instanceof Anthropic.RateLimitError) return "Твърде много заявки в момента. Опитай пак след малко.";
  if (e instanceof Anthropic.APIConnectionError) return "Няма връзка с Claude API. Провери интернета.";
  if (e instanceof Anthropic.APIError) {
    if (/credit balance/i.test(e.message)) return "Няма кредит в акаунта. Добави от Billing в console.anthropic.com.";
    return `Claude API върна грешка ${e.status ?? ""}: ${e.message}`.trim();
  }
  return e instanceof Error ? e.message : String(e);
}

/** Checks the key and the model without spending anything (the Models API is free). */
export async function verifyKey(apiKey: string, model: string) {
  const info = await anthropicFor(apiKey).models.retrieve(model);
  return { model: info.id, name: info.display_name };
}
