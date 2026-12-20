import "server-only";
import type { GorgiasSource } from "@/db/schema";
import type { GorgiasConfig } from "./accounts";

/* ───────────── Types (only the fields we use) ───────────── */

export interface GUserRef {
  id: number;
  email?: string | null;
  name?: string | null;
  firstname?: string | null;
  lastname?: string | null;
}

export interface GTag {
  id: number;
  name: string;
  decoration?: { color?: string | null } | null;
}

export interface GTicket {
  id: number;
  subject: string | null;
  status: string | null; // "open" | "closed"
  priority: string | null;
  channel: string | null;
  via: string | null;
  spam: boolean | null;
  is_unread: boolean | null;
  excerpt: string | null;
  customer: (GUserRef & { meta?: { location_info?: { city?: string; country_name?: string } | null } | null }) | null;
  assignee_user: GUserRef | null;
  tags: GTag[] | null;
  snooze_datetime: string | null;
  last_message_datetime: string | null;
  last_received_message_datetime: string | null;
  created_datetime: string | null;
  updated_datetime: string;
  messages_count: number | null;
  integrations?: { id?: number; address?: string | null; name?: string | null; type?: string | null }[] | null;
}

export interface GMessage {
  id: number;
  ticket_id: number;
  channel: string | null;
  via: string | null;
  from_agent: boolean | null;
  public: boolean | null;
  subject: string | null;
  body_text: string | null;
  body_html: string | null;
  stripped_text: string | null;
  sender: GUserRef | null;
  receiver: GUserRef | null;
  source: GorgiasSource | null;
  integration_id: number | null;
  attachments: { name?: string | null; url?: string | null; size?: number | null; content_type?: string | null }[] | null;
  created_datetime: string;
  sent_datetime: string | null;
  /** The id on the source network (e.g. the Facebook/Instagram comment id). */
  message_id?: string | null;
  meta?: { hidden_datetime?: string | null; deleted_datetime?: string | null } | null;
}

export interface GIntegration {
  id: number;
  type: string;
  name: string | null;
  deactivated_datetime: string | null;
  meta: { address?: string | null; name?: string | null; page_id?: string | null; instagram?: { username?: string | null } | null } | null;
}

export interface GUser extends GUserRef {
  active?: boolean | null;
}

interface Page<T> {
  data: T[];
  meta?: { next_cursor?: string | null; prev_cursor?: string | null } | null;
}

export class GorgiasError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

/* ───────────── Rate limiting: Gorgias allows 40 requests / 20 s per API key ───────────── */

const WINDOW_MS = 20_000;
const MAX_IN_WINDOW = 36; // stay a little under 40, the budget is shared with other apps on the key
const callsByAccount = new Map<string, number[]>();

async function throttle(accountKey: string) {
  const calls = callsByAccount.get(accountKey) ?? [];
  callsByAccount.set(accountKey, calls);
  for (;;) {
    const now = Date.now();
    while (calls.length && now - calls[0] > WINDOW_MS) calls.shift();
    if (calls.length < MAX_IN_WINDOW) {
      calls.push(now);
      return;
    }
    await new Promise((r) => setTimeout(r, WINDOW_MS - (now - calls[0]) + 50));
  }
}

/* ───────────── Core request ───────────── */

export async function gorgias<T>(
  cfg: GorgiasConfig,
  path: string,
  init: { method?: string; query?: Record<string, string | number | undefined>; body?: unknown } = {},
): Promise<T> {
  const url = new URL(cfg.baseUrl + path);
  for (const [k, v] of Object.entries(init.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
  const auth = "Basic " + Buffer.from(`${cfg.email}:${cfg.apiKey}`).toString("base64");

  for (let attempt = 0; ; attempt++) {
    await throttle(cfg.domain);
    const res = await fetch(url, {
      method: init.method ?? "GET",
      headers: {
        Authorization: auth,
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });

    if (res.status === 429 && attempt < 4) {
      const wait = Number(res.headers.get("retry-after")) || 5;
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    if (res.status >= 500 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      continue;
    }
    const text = await res.text();
    const json = text ? safeJson(text) : null;
    if (!res.ok) {
      const detail =
        json && typeof json === "object" && "error" in json
          ? JSON.stringify((json as { error: unknown }).error)
          : typeof json === "string"
            ? json.slice(0, 120)
            : "";
      const msg =
        res.status === 401
          ? `Gorgias не прие имейла и ключа (401). В Gorgias → Settings → REST API копирай точно „Username“ (имейла на потребителя, чийто е ключът) и „API Key“.`
          : res.status === 403
            ? `Gorgias разпозна ключа, но потребителят няма достъп до API (403). Нужна е роля Admin. ${detail}`.trim()
            : res.status === 404
              ? `Няма такъв Gorgias акаунт: ${cfg.domain}.gorgias.com (404).`
              : `Gorgias върна ${res.status}${detail ? `: ${detail}` : ""}`;
      throw new GorgiasError(res.status, msg, json ?? text);
    }
    return json as T;
  }
}

function safeJson(t: string) {
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
}

/** Walk a cursor-paginated list. `stop` lets the caller end early (e.g. older than the sync cursor). */
export async function paginate<T>(
  cfg: GorgiasConfig,
  path: string,
  query: Record<string, string | number | undefined>,
  onPage: (items: T[]) => Promise<boolean | void> | boolean | void,
  maxPages = 1000,
) {
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const page = await gorgias<Page<T>>(cfg, path, { query: { limit: 100, ...query, cursor } });
    const stop = await onPage(page.data ?? []);
    cursor = page.meta?.next_cursor ?? undefined;
    if (stop === true || !cursor || !page.data?.length) return;
  }
}

/** One page of tickets, newest update first; for walks that stop and resume across runs. */
export function ticketPage(cfg: GorgiasConfig, cursor?: string) {
  return gorgias<Page<GTicket>>(cfg, "/tickets", { query: { limit: 100, order_by: "updated_datetime:desc", cursor } });
}

/** One page of messages across all tickets, newest first (100 per call instead of one ticket per call). */
export function messagePage(cfg: GorgiasConfig, cursor?: string) {
  return gorgias<Page<GMessage>>(cfg, "/messages", { query: { limit: 100, order_by: "created_datetime:desc", cursor } });
}

/* ───────────── Endpoints ───────────── */

export const gorgiasApi = {
  account: (cfg: GorgiasConfig) => gorgias<{ domain: string }>(cfg, "/account"),
  ticket: (cfg: GorgiasConfig, id: number) => gorgias<GTicket>(cfg, `/tickets/${id}`),
  ticketMessages: async (cfg: GorgiasConfig, ticketId: number) => {
    const out: GMessage[] = [];
    await paginate<GMessage>(cfg, `/tickets/${ticketId}/messages`, {}, (items) => void out.push(...items));
    return out;
  },
  updateTicket: (cfg: GorgiasConfig, id: number, body: Record<string, unknown>) =>
    gorgias<GTicket>(cfg, `/tickets/${id}`, { method: "PUT", body }),
  createTicket: (cfg: GorgiasConfig, body: Record<string, unknown>) => gorgias<GTicket>(cfg, "/tickets", { method: "POST", body }),
  createMessage: (cfg: GorgiasConfig, ticketId: number, body: Record<string, unknown>) =>
    gorgias<GMessage>(cfg, `/tickets/${ticketId}/messages`, { method: "POST", body }),
  /** Run a Gorgias action (like the agent buttons in their UI). It runs in the background; see `actionEvents`. */
  executeAction: (cfg: GorgiasConfig, body: { action_name: string; ticket_id: number; integration_id: number | null; payload: Record<string, unknown> }) =>
    gorgias<unknown>(cfg, "/actions/execute/", { method: "POST", body }),
  actionEvents: (cfg: GorgiasConfig, ticketId: number) =>
    gorgias<Page<{ created_datetime: string; data: { action_name?: string; status?: string; msg?: string; payload?: { comment_id?: string } } | null }>>(
      cfg,
      "/events",
      { query: { object_type: "Ticket", object_id: ticketId, types: "action-executed", limit: 5, order_by: "created_datetime:desc" } },
    ),
  createTag: (cfg: GorgiasConfig, name: string, color?: string) =>
    gorgias<GTag>(cfg, "/tags", { method: "POST", body: { name, decoration: color ? { color } : undefined } }),
};
