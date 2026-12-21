import type { ConversationStatus, Priority } from "@/db/schema";

export const VIEW_KEYS = ["inbox", "mine", "unassigned", "waiting", "urgent", "starred", "snoozed", "closed", "all", "stale", "noise"] as const;
export type ViewKey = (typeof VIEW_KEYS)[number];

export const VIEW_LABELS: Record<ViewKey, string> = {
  inbox: "Входящи",
  mine: "Мои",
  unassigned: "Неразпределени",
  waiting: "Чакат отговор",
  urgent: "Висок приоритет",
  starred: "Със звезда",
  snoozed: "Отложени",
  closed: "Затворени",
  all: "Всички",
  stale: "Стари без отговор",
  noise: "Не са клиенти",
};

/** A customer waiting longer than this is "old": it leaves "Чакат отговор" for its own view. */
export const STALE_DAYS = 30;

export const SORT_KEYS = ["newest", "oldest", "waiting", "priority", "unread"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export const SORT_LABELS: Record<SortKey, string> = {
  newest: "Най-нови първо",
  oldest: "Най-стари първо",
  waiting: "Чакат най-дълго",
  priority: "По приоритет",
  unread: "Непрочетени първо",
};

export const STATUS_LABELS: Record<ConversationStatus, string> = {
  open: "Отворен",
  pending: "Изчакване",
  snoozed: "Отложен",
  closed: "Затворен",
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  urgent: "Спешен",
  high: "Висок",
  normal: "Нормален",
  low: "Нисък",
};

export const PRIORITY_STYLES: Record<Priority, string> = {
  urgent: "text-red-600 bg-red-500/10",
  high: "text-orange-600 bg-orange-500/10",
  normal: "text-muted-foreground bg-muted",
  low: "text-muted-foreground/70 bg-muted/60",
};

export interface InboxFilters {
  view: ViewKey;
  sort: SortKey;
  /** Channel id, or a channel type prefixed with "type:". */
  channel?: string;
  tag?: string;
  /** Store id (a group of channels, e.g. "CavoWear - Slovakia"). */
  store?: string;
  priority?: Priority;
  assignee?: string;
  q?: string;
  /** How many rows the list shows ("Покажи още" raises it). */
  n?: string;
  /** Selected conversation id. */
  c?: string;
}

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

export function parseFilters(sp: Raw): InboxFilters {
  const view = one(sp.view) as ViewKey | undefined;
  const sort = one(sp.sort) as SortKey | undefined;
  const priority = one(sp.priority) as Priority | undefined;
  return {
    view: view && VIEW_KEYS.includes(view) ? view : "waiting",
    sort: sort && SORT_KEYS.includes(sort) ? sort : "newest",
    channel: one(sp.channel),
    tag: one(sp.tag),
    store: one(sp.store),
    priority: priority && priority in PRIORITY_LABELS ? priority : undefined,
    assignee: one(sp.assignee),
    q: one(sp.q)?.trim() || undefined,
    n: one(sp.n),
    c: one(sp.c),
  };
}

/** Build an /inbox URL from the current filters plus overrides (undefined/"" removes a key). */
export function inboxHref(current: InboxFilters, patch: Partial<Record<keyof InboxFilters, string | undefined>>) {
  const merged: Record<string, string | undefined> = { ...current, ...patch };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) {
    if (!v) continue;
    if (k === "view" && v === "waiting") continue;
    if (k === "sort" && v === "newest") continue;
    params.set(k, v);
  }
  const s = params.toString();
  return s ? `/inbox?${s}` : "/inbox";
}

/** Which sidebar store groups are collapsed; read on the server so a refresh keeps them as they were. */
export const COLLAPSED_COOKIE = "sidebar_collapsed";
/** Sidebar sections the user opened (they start closed). */
export const OPEN_SECTIONS_COOKIE = "sidebar_open";

/** Whether a sidebar section starts open: the user's last choice ("id" open, "!id" closed), else the default. */
export function isSectionOpen(saved: string[], id: string, byDefault: boolean) {
  if (saved.includes(id)) return true;
  if (saved.includes(`!${id}`)) return false;
  return byDefault;
}

export const PAGE_SIZE = 200;
export const listLimit = (f: InboxFilters) => Math.min(Math.max(Number(f.n) || PAGE_SIZE, PAGE_SIZE), 5000);
