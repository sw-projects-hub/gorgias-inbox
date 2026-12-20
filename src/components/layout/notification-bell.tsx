"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { AlarmClock, Bell, Bot, CheckCheck, CircleAlert, Flame, MapPin, MessageCircleReply, PackageOpen, Sparkles, Truck, type LucideIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ChannelIcon } from "@/components/channel-icon";
import { notifications } from "@/lib/notify/actions";
import type { Notif, NotifKind } from "@/lib/notify/feed";
import { pushPref } from "@/lib/prefs-sync";
import { cn } from "@/lib/utils";
import { MapchoRobot } from "@/components/mapcho/mapcho-robot";

/* ───────────── Read state (per browser, synced like other settings) ───────────── */

const KEY = "notif-state";
type State = { seenAt: string | null; read: string[] };
const EMPTY: State = { seenAt: null, read: [] };

function subscribe(cb: () => void) {
  window.addEventListener(KEY, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(KEY, cb);
    window.removeEventListener("storage", cb);
  };
}
const readRaw = () => localStorage.getItem(KEY);
function parse(raw: string | null): State {
  try {
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<State>) } : EMPTY;
  } catch {
    return EMPTY;
  }
}
function save(fn: (s: State) => State) {
  const next = fn(parse(readRaw()));
  // Old marks fall off; the feed only goes back a week or two.
  localStorage.setItem(KEY, JSON.stringify({ ...next, read: next.read.slice(-400) }));
  window.dispatchEvent(new Event(KEY));
  pushPref("notif-state");
}

/* ───────────── Look ───────────── */

const KIND: Record<NotifKind, { icon: LucideIcon; tint: string; label: string }> = {
  new: { icon: Sparkles, tint: "bg-indigo-500", label: "Нов кейс" },
  reply: { icon: MessageCircleReply, tint: "bg-sky-500", label: "Отговор от клиент" },
  angry: { icon: Flame, tint: "bg-rose-500", label: "Ядосан клиент" },
  return: { icon: PackageOpen, tint: "bg-amber-500", label: "Връщане" },
  reminder: { icon: AlarmClock, tint: "bg-violet-500", label: "Напомняне" },
  deliveries: { icon: Truck, tint: "bg-cyan-500", label: "Доставки" },
  failed: { icon: CircleAlert, tint: "bg-red-600", label: "Грешка" },
  address: { icon: MapPin, tint: "bg-emerald-500", label: "Адреси" },
};

function ago(iso: string, now: number) {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (m < 1) return "току-що";
  if (m < 60) return `преди ${m} мин`;
  const h = Math.floor(m / 60);
  if (h < 24) return `преди ${h} ч`;
  const d = Math.floor(h / 24);
  return d === 1 ? "вчера" : `преди ${d} дни`;
}

const POLL_MS = 30_000;

/** The bell in the rail: a red count of what's new, and a Facebook-style list of what happened. */
export function NotificationBell() {
  const router = useRouter();
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const state = useMemo(() => parse(raw), [raw]);
  const [items, setItems] = useState<Notif[] | null>(null);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"all" | "unread">("all");
  const [now, setNow] = useState(0);
  const [ring, setRing] = useState(0);
  const newest = useRef<string | null>(null);

  const load = useCallback(async () => {
    const r = await notifications().catch(() => null);
    if (!r?.ok) return;
    setItems(r.items);
    setNow(Date.now());
    const top = r.items[0]?.at ?? null;
    // Something newer came in: the bell rings once.
    if (newest.current && top && top > newest.current) setRing((n) => n + 1);
    newest.current = top;
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  const read = useMemo(() => new Set(state.read), [state.read]);
  // The first time ever, only the last day counts as new (not a week of history at once).
  const seenAt = state.seenAt ?? (now ? new Date(now - 24 * 3_600_000).toISOString() : null);
  const unseen = items && seenAt ? items.filter((n) => n.at > seenAt && !read.has(n.key)).length : 0;
  const shown = (items ?? []).filter((n) => tab === "all" || !read.has(n.key));
  const sections = useMemo(() => group(shown, read, now), [shown, read, now]);

  const onOpen = (v: boolean) => {
    setOpen(v);
    if (v) {
      void load();
      // Opening the list clears the red count; each item stays highlighted until it's clicked.
      save((s) => ({ ...s, seenAt: new Date().toISOString() }));
    }
  };
  const go = (n: Notif) => {
    save((s) => ({ ...s, read: s.read.includes(n.key) ? s.read : [...s.read, n.key] }));
    setOpen(false);
    router.push(n.href);
  };
  const readAll = () => save((s) => ({ ...s, read: [...new Set([...s.read, ...(items ?? []).map((n) => n.key)])] }));

  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger
        aria-label={unseen ? `Известия · ${unseen} нови` : "Известия"}
        title="Известия"
        // Top right of every page, over the page's own header.
        className={cn(
          "fixed top-2.5 right-3 z-40 flex size-9 items-center justify-center rounded-full bg-white text-zinc-700 shadow-md ring-1 ring-black/5 transition hover:bg-zinc-50 hover:text-zinc-950",
          open && "bg-indigo-50 text-indigo-700 ring-indigo-200",
        )}
      >
        <Bell key={ring} className="size-[18px]" style={ring ? { animation: "bell-ring 0.9s ease-in-out both" } : undefined} />
        {unseen > 0 && (
          <span
            key={`b${unseen}`}
            className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10.5px] font-bold text-white ring-2 ring-white tabular-nums"
            style={{ animation: "chat-pop 0.4s cubic-bezier(.3,1.6,.5,1) both" }}
          >
            {unseen > 99 ? "99+" : unseen}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent side="bottom" align="end" sideOffset={8} collisionPadding={12} className="flex max-h-[var(--radix-popover-content-available-height)] w-[400px] flex-col p-0">
        <div className="flex items-center gap-2 px-4 pt-3.5 pb-2">
          <h2 className="text-[17px] font-bold tracking-tight">Известия</h2>
          <button
            type="button"
            onClick={readAll}
            className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-medium text-indigo-600 hover:bg-indigo-50"
            title="Отбележи всички като прочетени"
          >
            <CheckCheck className="size-3.5" /> Прочетени
          </button>
        </div>
        <div className="flex gap-1 px-4 pb-2">
          {(
            [
              ["all", "Всички"],
              ["unread", "Непрочетени"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cn("rounded-full px-3 py-1 text-[12.5px] font-semibold transition", tab === id ? "bg-indigo-50 text-indigo-700" : "text-zinc-600 hover:bg-zinc-100")}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {!items ? (
            <div className="space-y-2 p-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex gap-3">
                  <div className="size-11 shrink-0 animate-pulse rounded-full bg-zinc-100" />
                  <div className="flex-1 space-y-1.5 py-1">
                    <div className="h-3 w-4/5 animate-pulse rounded bg-zinc-100" />
                    <div className="h-3 w-1/3 animate-pulse rounded bg-zinc-100" />
                  </div>
                </div>
              ))}
            </div>
          ) : shown.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-zinc-500">{tab === "unread" ? "Всичко е прочетено 🎉" : "Няма известия от последната седмица."}</div>
          ) : (
            sections.map((sec) => (
              <section key={sec.title} className="pt-1">
                <h3 className={cn("flex items-center gap-1.5 px-2 pt-2 pb-1 text-[13px] font-semibold", sec.tone ?? "text-zinc-900")}>
                  {sec.title}
                  <span className="text-[11.5px] font-normal text-zinc-400 tabular-nums">{sec.items.length}</span>
                </h3>
                <ul>
                  {sec.items.map((n) => (
                    <Row key={n.key} n={n} unread={!read.has(n.key)} now={now} onClick={() => go(n)} />
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Unread things that need the agent first (most pressing on top), then the rest by day, newest first. */
const WEIGHT: Partial<Record<NotifKind, number>> = { failed: 5, reminder: 3, address: 2.5, return: 2 };
const weight = (n: Notif) => (n.hot === "furious" ? 4.5 : n.hot === "angry" ? 4 : (WEIGHT[n.kind] ?? 0));

function group(items: Notif[], read: Set<string>, now: number) {
  const urgent = items.filter((n) => n.urgent && !read.has(n.key)).sort((a, b) => weight(b) - weight(a) || b.at.localeCompare(a.at));
  const rest = items.filter((n) => !urgent.includes(n));
  const day = new Date(now || 0);
  day.setHours(0, 0, 0, 0);
  const today = day.toISOString();
  day.setDate(day.getDate() - 1);
  const yesterday = day.toISOString();
  const sections: { title: string; tone?: string; items: Notif[] }[] = [
    { title: "Изисква внимание", tone: "text-rose-700", items: urgent },
    { title: "Днес", items: rest.filter((n) => n.at >= today) },
    { title: "Вчера", items: rest.filter((n) => n.at < today && n.at >= yesterday) },
    { title: "По-рано", items: rest.filter((n) => n.at < yesterday) },
  ];
  return sections.filter((s) => s.items.length);
}

function Row({ n, unread, now, onClick }: { n: Notif; unread: boolean; now: number; onClick: () => void }) {
  const k = KIND[n.hot && n.kind !== "angry" ? "angry" : n.kind];
  return (
    <li>
      <button type="button" onClick={onClick} className={cn("flex w-full items-start gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-zinc-100", unread && "bg-indigo-50/60 hover:bg-indigo-50")}>
        <span className="relative mt-0.5 shrink-0">
          <span className="flex size-11 items-center justify-center rounded-full bg-zinc-100 text-[15px] font-semibold text-zinc-600">
            {n.who === "Кейси" ? (
              <Bot className="size-5 text-violet-600" />
            ) : n.who === "Мапи" ? (
              <MapchoRobot mood="idle" className="w-8" />
            ) : n.channelType ? (
              <ChannelIcon type={n.channelType as never} className="size-5" />
            ) : (
              n.who.slice(0, 1).toUpperCase()
            )}
          </span>
          <span className={cn("absolute -right-1 -bottom-1 flex size-[22px] items-center justify-center rounded-full text-white ring-2 ring-white", k.tint)} title={k.label}>
            <k.icon className="size-3" />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[13px] leading-snug text-zinc-800">
            <b className="font-semibold text-zinc-950">{n.who}</b> {n.text}
            {n.hot && n.kind !== "angry" && (
              <span className="ml-1 inline-flex items-center rounded-full bg-rose-100 px-1.5 py-px align-[1px] text-[11px] font-semibold text-rose-700">
                {n.hot === "furious" ? "😡 бесен" : "😠 ядосан"}
              </span>
            )}
          </span>
          {n.preview && <span className="mt-0.5 line-clamp-1 text-[12px] text-zinc-500">„{n.preview}“</span>}
          <span className={cn("mt-0.5 flex items-center gap-1.5 text-[11.5px]", unread ? "font-semibold text-indigo-600" : "text-zinc-500")}>
            {now ? ago(n.at, now) : ""}
            {n.store && (
              <>
                <span className="size-1.5 rounded-full" style={{ background: n.storeColor ?? "#a1a1aa" }} />
                <span className="truncate font-normal text-zinc-500">{n.store}</span>
              </>
            )}
          </span>
        </span>
        {unread && <span className="mt-4 size-2.5 shrink-0 rounded-full bg-indigo-600" />}
      </button>
    </li>
  );
}
