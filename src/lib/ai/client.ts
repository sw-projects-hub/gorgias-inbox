import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { aiAccounts, aiSettings, aiUsage, type AiAccount, type AiSettings } from "@/db/schema";
import { decrypt } from "@/lib/crypto";

/**
 * Models offered in settings, cheapest last. Prices: $ per million tokens in / out.
 * Every request in this app works on all of them (no thinking or sampling settings are sent).
 */
export const AI_MODELS = [
  { id: "claude-opus-5-6", label: "Opus 5.6", hint: "Най-новият Opus: най-добро качество за тази цена ($4 / $20)" },
  { id: "claude-opus-5-5", label: "Opus 5.5", hint: "Предишният Opus, същата цена ($4 / $20)" },
  { id: "claude-sonnet-5-6", label: "Sonnet 5.6", hint: "Наполовина по-евтин от Opus, много добър за поддръжка ($2 / $10)" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", hint: "Предишният Sonnet, същата цена ($2 / $10)" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5", hint: "Най-бърз и 40× по-евтин от Opus: превод, тагове, адреси ($0.10 / $0.50)" },
  { id: "claude-fable-5-2", label: "Fable 5.2", hint: "Най-силният модел, но 2× по-скъп от Opus и по-бавен ($8 / $40)" },
] as const;
export type AiModelId = (typeof AI_MODELS)[number]["id"];

export async function getAiSettings(): Promise<AiSettings | null> {
  const [row] = await db.select().from(aiSettings).limit(1);
  return row ?? null;
}

export const anthropicFor = (apiKey: string) => new Anthropic({ apiKey });

/** Accounts that may be called, in the team's order. */
export async function enabledAccounts() {
  return db.select().from(aiAccounts).where(eq(aiAccounts.disabled, false)).orderBy(asc(aiAccounts.position), asc(aiAccounts.createdAt));
}

/** Whether any AI account is connected and switched on. */
export async function aiConnected() {
  const [row] = await db.select({ id: aiAccounts.id }).from(aiAccounts).where(eq(aiAccounts.disabled, false)).limit(1);
  return !!row;
}

/** request-id of a response → the account that answered it, for logUsage. Short-lived. */
const answeredBy = new Map<string, string>();
function remember(requestId: string | null, accountId: string) {
  if (!requestId) return;
  answeredBy.set(requestId, accountId);
  if (answeredBy.size > 500) answeredBy.delete(answeredBy.keys().next().value!);
}

/** Problems that stop an account for good (key, access, credit), not a busy moment or a bad request. */
async function accountProblem(res: Response): Promise<string | null> {
  if (res.status === 401) return "Ключът не е валиден или е изтрит в Console.";
  if (res.status === 403) return "Ключът няма достъп (изключен акаунт или работно пространство).";
  if (res.status === 400) {
    const body = await res.clone().text().catch(() => "");
    if (/credit balance/i.test(body)) return "Няма кредит в акаунта. Добави от Billing в console.anthropic.com.";
  }
  return null;
}

/**
 * A client for one role. It calls the role's account; if that account fails for good (no credit, revoked key)
 * and fallback is on, the same request goes to the next working account. Each account's status is saved.
 */
function routedClient(order: AiAccount[]) {
  const keys = order.map((a) => ({ id: a.id, key: decrypt(a.apiKeyEnc), hadError: !!a.lastError }));
  const routedFetch: typeof fetch = async (input, init) => {
    let last: Response | undefined;
    for (const [i, acc] of keys.entries()) {
      // The SDK sends the key as a Bearer token (older versions as x-api-key): swap whichever is there.
      const headers = new Headers(init?.headers);
      headers.set("authorization", `Bearer ${acc.key}`);
      if (headers.has("x-api-key")) headers.set("x-api-key", acc.key);
      const res = await fetch(input, { ...init, headers });
      const problem = res.ok ? null : await accountProblem(res);
      if (problem) {
        void db.update(aiAccounts).set({ lastError: problem }).where(eq(aiAccounts.id, acc.id)).catch(() => {});
        acc.hadError = true;
        last = res;
        // Only a body we can send again may go to the next account.
        const body = init?.body;
        if (i < keys.length - 1 && (body == null || typeof body === "string")) continue;
        return res;
      }
      if (res.ok) {
        remember(res.headers.get("request-id"), acc.id);
        // parse() results don't carry the request id; the message id is in the JSON body.
        if (res.headers.get("content-type")?.includes("application/json")) {
          const j = (await res.clone().json().catch(() => null)) as { id?: string } | null;
          remember(j?.id ?? null, acc.id);
        }
        void db
          .update(aiAccounts)
          .set(acc.hadError ? { lastError: null, lastUsedAt: new Date() } : { lastUsedAt: new Date() })
          .where(eq(aiAccounts.id, acc.id))
          .catch(() => {});
        acc.hadError = false;
      }
      return res;
    }
    return last!;
  };
  return new Anthropic({ apiKey: keys[0].key, fetch: routedFetch });
}

/**
 * The connected clients and models, or null when no AI account is on.
 * `client` + `model` do the main work (replies, analysis); `fastClient` + `fastModel` the quick jobs.
 */
export async function getAi() {
  const [s, accounts] = await Promise.all([getAiSettings(), enabledAccounts()]);
  if (!accounts.length) return null;
  const fallback = s?.fallback ?? true;
  const orderFor = (id: string | null | undefined) => {
    const first = accounts.find((a) => a.id === id) ?? accounts[0];
    return fallback ? [first, ...accounts.filter((a) => a !== first)] : [first];
  };
  return {
    client: routedClient(orderFor(s?.mainAccountId)),
    model: s?.model ?? AI_MODELS[0].id,
    fastClient: routedClient(orderFor(s?.fastAccountId)),
    fastModel: s?.fastModel ?? "claude-haiku-5-5",
    settings: s,
    accounts,
  };
}

/** What each call is for, as shown in the cost breakdown. */
export type AiFeature = "analysis" | "translate" | "reply_translate" | "draft" | "options" | "ask" | "briefing" | "address" | "shipments";

/** $ per million tokens: input, output, cache read. A cache write costs 1.25× input. */
const PRICES: Record<string, [number, number, number]> = {
  "claude-fable-5-2": [8, 40, 0.2],
  "claude-opus-5-6": [4, 20, 0.2],
  "claude-opus-5-5": [4, 20, 0.2],
  "claude-sonnet-5-6": [2, 10, 0.1],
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
export function logUsage(feature: AiFeature, res: { id?: string; model: string; usage: Usage; _request_id?: string | null }) {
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
      accountId: (res._request_id && answeredBy.get(res._request_id)) || (res.id && answeredBy.get(res.id)) || null,
    })
    .catch((e) => console.warn("[ai:usage] not saved", e));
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

/** Bulgarian message for an API error. (Each account's own status is saved by its client.) */
export function aiErrorMessage(e: unknown) {
  const msg = explain(e);
  return isBroken(e) ? `${msg} Виж Настройки → Интеграции → Claude AI.` : msg;
}

export function explain(e: unknown) {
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
