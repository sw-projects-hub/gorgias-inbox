"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { format } from "date-fns";
import { bg } from "date-fns/locale";
import { useRouter } from "next/navigation";
import {
  ArrowDownUp,
  Check,
  CheckCheck,
  ChevronsDown,
  History,
  Inbox as InboxIcon,
  Loader2,
  ListFilter,
  MailOpen,
  Search,
  Star,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { ago, fullTime, waitDuration } from "@/lib/format";
import {
  inboxHref,
  listLimit,
  PAGE_SIZE,
  PRIORITY_LABELS,
  SORT_KEYS,
  SORT_LABELS,
  VIEW_LABELS,
  type InboxFilters,
} from "@/lib/inbox/filters";
import type { ConversationListItem, SidebarData } from "@/lib/inbox/queries";
import type { Priority } from "@/db/schema";
import { ChannelIcon } from "@/components/channel-icon";
import { loadOlder, setStarred, setStatus, setUnread } from "@/app/(app)/inbox/actions";
import { AgentDot, PersonAvatar, PriorityIcon, UnreadIcon } from "./bits";
import { getKeptUnread, subscribeKeptUnread } from "@/lib/inbox/kept-unread";
import { AssignMenu, PriorityMenu, SnoozeMenu, TagMenu, useRun } from "./action-menus";

export function ConversationList({
  items,
  filters,
  sidebar,
  title,
  history,
}: {
  items: ConversationListItem[];
  filters: InboxFilters;
  sidebar: SidebarData;
  title: string;
  /** Gorgias history window; null without a connected account. */
  history: { from: string; loading: boolean; end: boolean } | null;
}) {
  const router = useRouter();
  const [run] = useRun();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [q, setQ] = useState(filters.q ?? "");
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Drop selections that left the list (e.g. after closing them).
  const visible = useMemo(() => new Set(items.map((i) => i.id)), [items]);
  const sel = [...selected].filter((id) => visible.has(id));

  // An empty list for a channel or store whose sidebar count says it has open cases: they are in another view.
  const plainFilter = !filters.q && !filters.tag && !filters.priority && !filters.assignee;
  const elsewhere =
    items.length === 0 && plainFilter && filters.view !== "inbox" && filters.view !== "all"
      ? filters.channel && !filters.channel.startsWith("type:")
        ? (sidebar.channelCounts[filters.channel] ?? 0)
        : filters.store && !filters.channel
          ? (sidebar.storeCounts[filters.store] ?? 0)
          : 0
      : 0;
  const go = (patch: Parameters<typeof inboxHref>[1]) => router.push(inboxHref(filters, patch), { scroll: false });

  // Debounced search into the URL.
  useEffect(() => {
    if ((filters.q ?? "") === q.trim()) return;
    const t = setTimeout(() => router.replace(inboxHref(filters, { q: q.trim() || undefined }), { scroll: false }), 300);
    return () => clearTimeout(t);
  }, [q, filters, router]);

  // Keyboard: j/k move, x select, e close, s star, / search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, [contenteditable=true], [role=menu]") || e.metaKey || e.ctrlKey || e.altKey) return;
      const idx = items.findIndex((i) => i.id === filters.c);
      if (e.key === "Escape" && selected.size) {
        setSelected(new Set());
        anchor.current = null;
      } else if (e.key === "j" || e.key === "ArrowDown") {
        const next = items[Math.min(items.length - 1, idx + 1)];
        if (next) go({ c: next.id });
        e.preventDefault();
      } else if (e.key === "k" || e.key === "ArrowUp") {
        const prev = items[Math.max(0, idx - 1)];
        if (prev) go({ c: prev.id });
        e.preventDefault();
      } else if (e.key === "/") {
        searchRef.current?.focus();
        e.preventDefault();
      } else if (e.key === "x" && filters.c) {
        toggle(filters.c);
      } else if (e.key === "e" && filters.c) {
        const next = items[idx + 1] ?? items[idx - 1];
        run(() => setStatus([filters.c!], "closed"), "Затворен");
        go({ c: next?.id });
      } else if (e.key === "s" && filters.c) {
        const cur = items[idx];
        if (cur) run(() => setStarred([cur.id], !cur.starred));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Keep the active row in view when moving with the keyboard.
  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [filters.c]);

  // The last row clicked: Shift+click selects everything between it and the clicked row.
  const anchor = useRef<string | null>(null);
  function toggle(id: string) {
    anchor.current = id;
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }
  function selectRange(id: string) {
    const from = items.findIndex((i) => i.id === (anchor.current ?? filters.c));
    const to = items.findIndex((i) => i.id === id);
    if (from < 0 || to < 0) return toggle(id);
    const [a, b] = from < to ? [from, to] : [to, from];
    setSelected((s) => {
      const n = new Set(s);
      for (const i of items.slice(a, b + 1)) n.add(i.id);
      return n;
    });
    anchor.current = id;
  }

  const allSelected = sel.length > 0 && sel.length === items.length;
  const selectedItems = items.filter((i) => sel.includes(i.id));
  const commonTags = sidebar.tags
    .filter((t) => selectedItems.length > 0 && selectedItems.every((i) => i.conversationTags.some((ct) => ct.tagId === t.id)))
    .map((t) => t.id);

  const chips: { label: string; clear: Parameters<typeof inboxHref>[1] }[] = [];
  if (filters.priority) chips.push({ label: `Приоритет: ${PRIORITY_LABELS[filters.priority]}`, clear: { priority: undefined } });
  if (filters.assignee) {
    const a = sidebar.agents.find((x) => x.id === filters.assignee);
    chips.push({ label: filters.assignee === "none" ? "Без отговорник" : `Отговорник: ${a?.name ?? "?"}`, clear: { assignee: undefined } });
  }

  return (
    <section className="flex w-full min-w-0 flex-col border-r bg-background md:w-[380px] md:shrink-0 xl:w-[400px]">
      {/* Header */}
      <div className="shrink-0 space-y-2.5 border-b px-3 pt-3 pb-2.5">
        <div className="flex items-center gap-2 px-1">
          <h2 className="truncate text-[15px] font-semibold tracking-tight">{title}</h2>
          <span className="text-xs text-muted-foreground tabular-nums">{items.length}</span>
          <div className="ml-auto flex items-center gap-0.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Филтри" className={cn(chips.length && "text-indigo-600")}>
                  <ListFilter />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>Приоритет</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {(["urgent", "high", "normal", "low"] as Priority[]).map((p) => (
                      <DropdownMenuItem key={p} onSelect={() => go({ priority: p, c: undefined })}>
                        <PriorityIcon value={p} />
                        {PRIORITY_LABELS[p]}
                        {filters.priority === p && <Check className="ml-auto" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>Отговорник</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {sidebar.agents.map((a) => (
                      <DropdownMenuItem key={a.id} onSelect={() => go({ assignee: a.id, c: undefined })}>
                        <AgentDot name={a.name} color={a.color} />
                        {a.name}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => go({ assignee: "none", c: undefined })}>Без отговорник</DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                {chips.length > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => go({ priority: undefined, assignee: undefined })}>Изчисти филтрите</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="gap-1 text-xs text-muted-foreground">
                  <ArrowDownUp className="size-3.5" />
                  {SORT_LABELS[filters.sort]}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel>Подреди по</DropdownMenuLabel>
                {SORT_KEYS.map((s) => (
                  <DropdownMenuItem key={s} onSelect={() => go({ sort: s })}>
                    {SORT_LABELS[s]}
                    {filters.sort === s && <Check className="ml-auto" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && (setQ(""), e.currentTarget.blur())}
            placeholder="Търси клиент, тема, съобщение…"
            className="h-8 w-full rounded-lg border-0 bg-muted/70 pr-8 pl-8 text-[13px] outline-none placeholder:text-muted-foreground focus:bg-background focus:ring-2 focus:ring-indigo-500/30"
          />
          <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border bg-background px-1 font-mono text-[10px] text-muted-foreground">
            /
          </kbd>
        </div>

        {chips.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {chips.map((c) => (
              <button
                key={c.label}
                onClick={() => go(c.clear)}
                className="inline-flex h-6 items-center gap-1 rounded-full bg-indigo-50 px-2 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
              >
                {c.label}
                <X className="size-3" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bulk action bar */}
      {sel.length > 0 && (
        <div className="flex shrink-0 items-center gap-1 border-b bg-indigo-50/60 px-3 py-1.5">
          <Checkbox
            checked={allSelected ? true : "indeterminate"}
            onCheckedChange={() => setSelected(allSelected ? new Set() : new Set(items.map((i) => i.id)))}
            aria-label="Избери всички"
          />
          <span className="ml-1.5 text-xs font-medium whitespace-nowrap text-indigo-900" title="Shift + клик избира няколко наведнъж · Esc отказва избора">
            {sel.length} избрани
          </span>
          <div className="ml-auto flex items-center">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Затвори избраните"
              title="Затвори"
              onClick={() => run(async () => (await setStatus(sel, "closed"), setSelected(new Set())), `${sel.length} затворени`)}
            >
              <CheckCheck />
            </Button>
            <AssignMenu ids={sel} agents={sidebar.agents} />
            <TagMenu ids={sel} tags={sidebar.tags} applied={commonTags} />
            <PriorityMenu ids={sel} />
            <SnoozeMenu ids={sel} onDone={() => setSelected(new Set())} />
            <Button
              variant="ghost"
              size="icon-sm"
              title="Маркирай като непрочетени"
              aria-label="Маркирай като непрочетени"
              onClick={() => run(async () => (await setUnread(sel, true), setSelected(new Set())), `${sel.length} маркирани като непрочетени`)}
            >
              <UnreadIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              title="Маркирай като прочетени"
              aria-label="Маркирай като прочетени"
              onClick={() => run(async () => (await setUnread(sel, false), setSelected(new Set())), `${sel.length} маркирани като прочетени`)}
            >
              <MailOpen />
            </Button>
            <Button variant="ghost" size="icon-sm" title="Със звезда" onClick={() => run(() => setStarred(sel, true))}>
              <Star />
            </Button>
            <Button variant="ghost" size="icon-sm" title="Откажи избора (Esc)" onClick={() => setSelected(new Set())}>
              <X />
            </Button>
          </div>
        </div>
      )}

      {/* Rows */}
      <div ref={listRef} className="flex-1 overflow-y-auto">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-muted">
              <InboxIcon className="size-5 text-muted-foreground" />
            </div>
            <p className="text-sm font-medium">Няма разговори тук</p>
            {elsewhere > 0 ? (
              <>
                <p className="max-w-64 text-xs text-muted-foreground">
                  {elsewhere === 1 ? "Има 1 отворен кейс" : `Има ${elsewhere} отворени кейса`}, които не са в „{VIEW_LABELS[filters.view]}“: например чакат
                  повече от 30 дни (те са в „Стари без отговор“) или вече си отговорил.
                </p>
                <Button size="sm" variant="outline" className="mt-1" onClick={() => go({ view: "inbox", c: undefined })}>
                  Покажи {elsewhere === 1 ? "го" : "ги"}
                </Button>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Пробвай друг изглед или изчисти филтрите.</p>
            )}
          </div>
        ) : (
          <ul>
            {items.map((c) => (
              <Row
                key={c.id}
                c={c}
                active={filters.c === c.id}
                checked={selected.has(c.id)}
                selecting={sel.length > 0}
                onToggle={() => toggle(c.id)}
                onRange={() => selectRange(c.id)}
                onOpen={() => go({ c: c.id })}
                onStar={() => run(() => setStarred([c.id], !c.starred))}
              />
            ))}
          </ul>
        )}
        <ListFooter shown={items.length} filters={filters} history={history} />
      </div>
    </section>
  );
}

function Row({
  c,
  active,
  checked,
  selecting,
  onToggle,
  onRange,
  onOpen,
  onStar,
}: {
  c: ConversationListItem;
  active: boolean;
  checked: boolean;
  selecting: boolean;
  onToggle: () => void;
  onRange: () => void;
  onOpen: () => void;
  onStar: () => void;
}) {
  const type = c.channel.type;
  const title = c.subject ?? (c.post ? `Коментар под „${c.post.caption}“` : null);
  const kept = useSyncExternalStore(subscribeKeptUnread, getKeptUnread, () => null);
  // The open row reads as read, unless it was just marked unread (shown before the server answers).
  const unread = active ? kept === c.id : c.unread;

  return (
    <li
      data-active={active}
      data-selected={checked}
      // Shift+click shouldn't highlight text across rows.
      onMouseDown={(e) => e.shiftKey && e.preventDefault()}
      onClick={(e) => (e.shiftKey ? onRange() : e.metaKey || e.ctrlKey || selecting ? onToggle() : onOpen())}
      className={cn(
        "group relative flex cursor-pointer gap-3 border-b border-border/60 px-3 py-3 transition-colors select-none",
        checked
          ? "bg-indigo-100/60 hover:bg-indigo-100/80"
          : active
            ? "bg-indigo-50/70"
            : "hover:bg-muted/50",
      )}
    >
      {(active || checked) && <span className={cn("absolute inset-y-0 left-0 w-[3px]", checked ? "bg-indigo-500" : "bg-indigo-600")} />}

      {/* The avatar is the checkbox: it flips to a check when selected, other rows keep their faces. */}
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label="Избери"
        title="Избери (Shift + клик за няколко)"
        onMouseDown={(e) => e.shiftKey && e.preventDefault()}
        onClick={(e) => (e.stopPropagation(), e.shiftKey ? onRange() : onToggle())}
        className="group/av relative shrink-0 self-start rounded-full outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
      >
        <div className={cn("relative transition-[opacity,transform] duration-200", checked ? "scale-75 opacity-0" : "opacity-100")}>
          <PersonAvatar name={c.customer.name} />
          {/* Hover hint: a soft check over the face. */}
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-indigo-600/0 text-white opacity-0 transition-all group-hover/av:bg-indigo-600/75 group-hover/av:opacity-100">
            <Check className="size-4" strokeWidth={3} />
          </span>
          <span className="absolute -right-1 -bottom-1 rounded-full bg-background p-[2px] leading-none">
            <ChannelIcon type={type} boxed className="size-[18px] rounded-full [&>svg]:size-2.5" />
          </span>
        </div>
        <span
          className={cn(
            "absolute inset-0 flex size-9 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm ring-2 ring-white transition-[opacity,transform] duration-200",
            checked ? "scale-100 opacity-100" : "pointer-events-none scale-50 opacity-0",
          )}
        >
          <Check className="size-[18px]" strokeWidth={3} />
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {unread && <span className="size-2 shrink-0 rounded-full bg-red-500" />}
          <span className={cn("truncate text-[13.5px]", unread ? "font-semibold text-indigo-900" : "font-medium text-slate-500")}>
            {c.customer.name}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[11.5px] text-muted-foreground tabular-nums">
            {/* Same look on every row: age of the last message (the list's sort key). */}
            {/* Relative times move on between the server render and the browser's: that's expected. */}
            <span
              suppressHydrationWarning
              className="text-muted-foreground"
              title={
                c.waitingSince && c.status === "open"
                  ? `Чака отговор от ${waitDuration(c.waitingSince)} · ${fullTime(c.lastMessageAt)}`
                  : fullTime(c.lastMessageAt)
              }
            >
              {ago(c.lastMessageAt)}
            </span>
          </span>
        </div>
        {title && (
          <div className={cn("mt-0.5 truncate text-[13px]", unread ? "font-medium text-foreground" : "text-foreground/80")}>{title}</div>
        )}
        <div className={cn("mt-0.5 text-[12.5px] text-muted-foreground", title ? "line-clamp-1" : "line-clamp-2")}>
          {c.lastMessagePreview}
        </div>
        {(c.priority === "urgent" || c.priority === "high" || c.assignee || c.starred) && (
          <div className="mt-2 flex items-center gap-1.5">
            {(c.priority === "urgent" || c.priority === "high") && <PriorityIcon value={c.priority} className="mr-0.5" />}
            <div className="flex-1" />
            <button
              onClick={(e) => (e.stopPropagation(), onStar())}
              className={cn("shrink-0", c.starred ? "text-amber-400" : "hidden text-muted-foreground/50 group-hover:block")}
              aria-label="Звезда"
            >
              <Star className="size-3.5" fill={c.starred ? "currentColor" : "none"} />
            </button>
            {c.assignee && <AgentDot name={c.assignee.name} color={c.assignee.color} className="size-[18px] shrink-0" />}
          </div>
        )}
      </div>
    </li>
  );
}

function ListFooter({
  shown,
  filters,
  history,
}: {
  shown: number;
  filters: InboxFilters;
  history: { from: string; loading: boolean; end: boolean } | null;
}) {
  const router = useRouter();
  const [asked, setAsked] = useState(false);
  const [pending, start] = useTransition();
  const limit = listLimit(filters);

  // More rows are already here: just show them.
  if (shown >= limit) {
    return (
      <div className="p-3">
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          onClick={() => router.push(inboxHref(filters, { n: String(limit + PAGE_SIZE) }), { scroll: false })}
        >
          <ChevronsDown /> Покажи още
        </Button>
      </div>
    );
  }
  if (!history) return null;

  const from = format(new Date(history.from), "d MMMM yyyy", { locale: bg });
  const loading = history.loading || pending || asked;
  return (
    <div className="space-y-2 px-4 py-5 text-center">
      <p className="text-xs text-muted-foreground">
        {history.end ? "Това са всички разговори от Gorgias." : `Показани са разговорите от ${from} насам.`}
      </p>
      {!history.end && (
        <Button
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={() =>
            start(async () => {
              await loadOlder();
              setAsked(true);
              window.dispatchEvent(new Event("gorgias:sync"));
              router.refresh();
            })
          }
        >
          {loading ? <Loader2 className="animate-spin" /> : <History />}
          {loading ? "Тегля по-стари разговори…" : "Зареди по-стари (още 30 дни)"}
        </Button>
      )}
    </div>
  );
}
