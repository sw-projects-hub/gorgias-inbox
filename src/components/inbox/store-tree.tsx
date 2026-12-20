"use client";

import { useLayoutEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronDown, GripVertical } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { ChannelIcon } from "@/components/channel-icon";
import type { ChannelType } from "@/db/schema";
import { saveSidebarOrder } from "@/app/(app)/inbox/actions";
import { COLLAPSED_COOKIE } from "@/lib/inbox/filters";

export interface TreeStore {
  id: string;
  name: string;
  color: string;
  href: string;
  active: boolean;
  count?: number;
}
export interface TreeChannel {
  id: string;
  /** null = "Без магазин" */
  storeId: string | null;
  type: ChannelType;
  label: string;
  title: string;
  href: string;
  active: boolean;
  count?: number;
}

const NONE = "none";

type Drag = { kind: "store" | "channel"; id: string };
type Drop = { kind: "store" | "channel" | "group"; id: string; pos: "before" | "after" | "inside" };

/**
 * Stores with their channels, reorderable by drag & drop: drag a store to reorder stores, a channel to
 * reorder it, or drop a channel on another store to move it there. The order is saved right away.
 */
export function StoreTree({
  stores,
  channels,
  initialCollapsed,
}: {
  stores: TreeStore[];
  channels: TreeChannel[];
  /** null = nothing saved yet (default: all stores open, "Без магазин" closed). */
  initialCollapsed: string[] | null;
}) {
  const [storeIds, setStoreIds] = useState(() => stores.map((s) => s.id));
  const [groups, setGroups] = useState<Record<string, string[]>>(() => {
    const g: Record<string, string[]> = { [NONE]: [] };
    for (const s of stores) g[s.id] = [];
    for (const c of channels) g[c.storeId ?? NONE].push(c.id);
    return g;
  });
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(initialCollapsed ?? [NONE]));
  const [drag, setDrag] = useState<Drag | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [, start] = useTransition();

  /* ── FLIP: rows glide to their new place after a drop instead of jumping. ── */
  const rowEls = useRef(new Map<string, HTMLElement>());
  const before = useRef<Map<string, number> | null>(null);
  const landed = useRef<string | null>(null);
  const rowRef = (key: string) => (el: HTMLElement | null) => {
    if (el) rowEls.current.set(key, el);
    else rowEls.current.delete(key);
  };
  const snapshot = () => {
    before.current = new Map([...rowEls.current].map(([k, el]) => [k, el.getBoundingClientRect().top]));
  };
  useLayoutEffect(() => {
    const prev = before.current;
    if (!prev) return;
    before.current = null;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const [key, el] of rowEls.current) {
      const top = prev.get(key);
      const dy = top === undefined ? 0 : top - el.getBoundingClientRect().top;
      if (dy) el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" });
    }
    const key = landed.current;
    landed.current = null;
    const el = key ? rowEls.current.get(key) : undefined;
    el?.animate([{ backgroundColor: "rgb(224 231 255)" }, { backgroundColor: "transparent" }], { duration: 900, easing: "ease-out" });
  }, [storeIds, groups]);

  const storeById = new Map(stores.map((s) => [s.id, s]));
  const channelById = new Map(channels.map((c) => [c.id, c]));

  const updateCollapsed = (next: Set<string>) => {
    setCollapsed(next);
    saveCollapsed(next);
  };

  const toggle = (id: string) => {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    updateCollapsed(next);
  };

  const half = (e: React.DragEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientY < r.top + r.height / 2 ? "before" : "after";
  };

  const over = (target: Omit<Drop, "pos">, e: React.DragEvent) => {
    if (!drag) return;
    let pos: Drop["pos"];
    if (drag.kind === "store") {
      if (target.kind !== "store") return;
      pos = half(e);
    } else {
      if (target.kind === "channel") pos = half(e);
      else pos = "inside";
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (drop?.id !== target.id || drop.pos !== pos || drop.kind !== target.kind) setDrop({ ...target, pos });
  };

  /** Saves only what this drop changed, so an older open tab can't overwrite the rest. */
  const persist = (change: { storeIds?: string[]; groups?: Record<string, string[]> }) =>
    start(async () => {
      try {
        await saveSidebarOrder({
          storeIds: change.storeIds ?? [],
          groups: Object.entries(change.groups ?? {}).map(([k, ids]) => ({ storeId: k === NONE ? null : k, channelIds: ids })),
        });
      } catch {
        toast.error("Подредбата не се запази. Опитай пак.");
      }
    });

  const finish = () => {
    setDrag(null);
    setDrop(null);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (!drag || !drop) return finish();

    if (drag.kind === "store" && drop.kind === "store" && drag.id !== drop.id) {
      const rest = storeIds.filter((id) => id !== drag.id);
      const at = rest.indexOf(drop.id) + (drop.pos === "after" ? 1 : 0);
      const next = [...rest.slice(0, at), drag.id, ...rest.slice(at)];
      snapshot();
      landed.current = `s:${drag.id}`;
      setStoreIds(next);
      persist({ storeIds: next });
    }

    if (drag.kind === "channel") {
      const from = Object.keys(groups).find((k) => groups[k].includes(drag.id))!;
      let to: string;
      let at: number;
      const next = Object.fromEntries(Object.entries(groups).map(([k, ids]) => [k, ids.filter((id) => id !== drag.id)]));
      if (drop.kind === "channel") {
        if (drop.id === drag.id) return finish();
        to = Object.keys(groups).find((k) => groups[k].includes(drop.id))!;
        at = next[to].indexOf(drop.id) + (drop.pos === "after" ? 1 : 0);
      } else {
        to = drop.kind === "group" ? NONE : drop.id;
        at = next[to].length;
      }
      next[to] = [...next[to].slice(0, at), drag.id, ...next[to].slice(at)];
      snapshot();
      landed.current = `c:${drag.id}`;
      setGroups(next);
      if (to !== from) {
        if (collapsed.has(to)) {
          const s = new Set(collapsed);
          s.delete(to);
          updateCollapsed(s);
        }
        const name = to === NONE ? "Без магазин" : storeById.get(to)?.name;
        toast.success(`${channelById.get(drag.id)?.label} → ${name}`);
      }
      persist({ groups: to === from ? { [to]: next[to] } : { [from]: next[from], [to]: next[to] } });
    }
    finish();
  };

  const indicator = (kind: Drop["kind"], id: string) =>
    drop && drop.kind === kind && drop.id === id
      ? drop.pos === "before"
        ? "shadow-[inset_0_2px_0_0_var(--color-indigo-500)]"
        : drop.pos === "after"
          ? "shadow-[inset_0_-2px_0_0_var(--color-indigo-500)]"
          : "bg-indigo-50 ring-2 ring-indigo-300"
      : undefined;

  const dragProps = (d: Drag) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.stopPropagation();
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", d.id);
      setDrag(d);
    },
    onDragEnd: finish,
  });

  const channelRow = (id: string) => {
    const c = channelById.get(id);
    if (!c) return null;
    return (
      <div
        key={id}
        ref={rowRef(`c:${id}`)}
        {...dragProps({ kind: "channel", id })}
        onDragOver={(e) => over({ kind: "channel", id }, e)}
        onDrop={onDrop}
        className={cn(
          "group/row relative rounded-lg transition-[opacity,scale,box-shadow,background-color] duration-150",
          indicator("channel", id),
          drag?.id === id && "scale-[0.97] opacity-40",
        )}
      >
        <Row href={c.href} active={c.active} count={c.count}>
          <Grip />
          <ChannelIcon type={c.type} className="ml-4 size-3.5 opacity-70" />
          <span className="truncate text-[12.5px]" title={c.title}>
            {c.label}
          </span>
        </Row>
      </div>
    );
  };

  return (
    <div onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDrop(null)}>
      {storeIds.map((sid) => {
        const st = storeById.get(sid);
        if (!st) return null;
        const open = !collapsed.has(sid);
        return (
          <div
            key={sid}
            ref={rowRef(`s:${sid}`)}
            className={cn("rounded-lg transition-[opacity,scale] duration-150", drag?.id === sid && "scale-[0.98] opacity-40")}
          >
            <div
              {...dragProps({ kind: "store", id: sid })}
              onDragOver={(e) => over({ kind: "store", id: sid }, e)}
              onDrop={onDrop}
              className={cn(
                "group/row relative flex items-center rounded-lg transition-[box-shadow,background-color] duration-150",
                indicator("store", sid),
              )}
            >
              <div className="min-w-0 flex-1">
                <Row href={st.href} active={st.active} count={st.count}>
                  <Grip />
                  <span
                    className="flex size-4 shrink-0 items-center justify-center rounded text-[9px] font-bold text-white"
                    style={{ backgroundColor: st.color }}
                  >
                    {st.name[0]?.toUpperCase()}
                  </span>
                  <span className="truncate font-medium">{st.name}</span>
                </Row>
              </div>
              <button
                type="button"
                onClick={() => toggle(sid)}
                className="mx-0.5 rounded p-0.5 text-muted-foreground transition-colors hover:bg-black/5 hover:text-foreground"
                aria-label={open ? "Свий" : "Разгъни"}
              >
                <ChevronDown className={cn("size-3.5 transition-transform duration-200 ease-out", open && "rotate-180")} />
              </button>
            </div>
            <Collapse open={open}>{groups[sid]?.map(channelRow)}</Collapse>
          </div>
        );
      })}

      {(groups[NONE].length > 0 || drag?.kind === "channel") && (
        <div>
          <button
            type="button"
            onClick={() => toggle(NONE)}
            onDragOver={(e) => over({ kind: "group", id: NONE }, e)}
            onDrop={onDrop}
            className={cn(
              "flex w-full items-center rounded-lg px-2.5 py-1 text-left text-[12.5px] text-muted-foreground transition-[box-shadow,background-color] duration-150",
              indicator("group", NONE),
            )}
          >
            <span className="flex-1">Без магазин ({groups[NONE].length})</span>
            <ChevronDown className={cn("mx-1 size-3.5 transition-transform duration-200 ease-out", !collapsed.has(NONE) && "rotate-180")} />
          </button>
          <Collapse open={!collapsed.has(NONE)}>{groups[NONE].map(channelRow)}</Collapse>
        </div>
      )}
      <p className="px-2.5 pt-1 text-[10.5px] text-muted-foreground/70">Влачи, за да подредиш или преместиш канал в друг магазин.</p>
    </div>
  );
}

/** Height + fade animation. Closed content stays mounted but inert, so it can't be tabbed into. */
export function Collapse({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div
      inert={!open}
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-250 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
      )}
    >
      {/* -mx/px gives the active row's ring room inside the clipping box */}
      <div className="-mx-1 min-h-0 overflow-hidden px-1">
        <div className={cn("space-y-0.5 pb-1 transition-transform duration-250 ease-out", !open && "-translate-y-1")}>{children}</div>
      </div>
    </div>
  );
}

function saveCollapsed(next: Set<string>) {
  document.cookie = `${COLLAPSED_COOKIE}=${encodeURIComponent([...next].join(","))}; path=/; max-age=31536000; samesite=lax`;
}

function Grip() {
  return (
    <GripVertical className="absolute left-0 size-3 shrink-0 cursor-grab text-muted-foreground/60 opacity-0 transition-opacity group-hover/row:opacity-100" />
  );
}

function Row({ href, active, count, children }: { href: string; active: boolean; count?: number; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      draggable={false}
      className={cn(
        "flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors",
        active ? "bg-white font-medium text-foreground shadow-sm ring-1 ring-black/5" : "text-zinc-600 hover:bg-black/[0.04] hover:text-foreground",
      )}
    >
      {children}
      {count ? <span className="ml-auto text-xs text-muted-foreground tabular-nums">{count}</span> : null}
    </Link>
  );
}
