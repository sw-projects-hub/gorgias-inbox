"use client";

import { useState, useTransition } from "react";
import { Check, ChevronDown, Plus, Store, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { createStore, deleteStore, moveChannels, updateStore } from "./actions";
import { ChannelIcon } from "@/components/channel-icon";
import { ColorPicker, PICK_COLORS } from "@/components/color-picker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { ChannelType } from "@/db/schema";

type StoreRow = { id: string; name: string; color: string; fromGorgias: boolean; account: string | null; profile: string | null };
type ChannelRow = { id: string; type: ChannelType; name: string; address: string; storeId: string | null; open: number };
type Result = { ok: true } | { ok: false; error: string };
type Run = (fn: () => Promise<Result>, ok?: string) => void;

export function StoresSettings({ stores, channels }: { stores: StoreRow[]; channels: ChannelRow[] }) {
  const [creating, setCreating] = useState(false);
  const [, start] = useTransition();
  const run: Run = (fn, ok) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error);
      else if (ok) toast.success(ok);
    });

  const known = new Set(stores.map((s) => s.id));
  const loose = channels.filter((c) => !c.storeId || !known.has(c.storeId));

  return (
    <div className="space-y-4">
      {creating ? (
        <NewStore stores={stores} channels={channels} onClose={() => setCreating(false)} />
      ) : (
        <Button variant="outline" onClick={() => setCreating(true)}>
          <Plus /> Нов магазин
        </Button>
      )}

      {stores.map((s) => (
        <StoreCard key={s.id} store={s} stores={stores} channels={channels} run={run} />
      ))}

      {loose.length > 0 && (
        <section className="rounded-xl border border-dashed bg-background/60 p-4">
          <div className="text-sm font-semibold">Канали без магазин · {loose.length}</div>
          <p className="mb-3 text-xs text-muted-foreground">Във входящите са под „Без магазин“.</p>
          <div className="divide-y">
            {loose.map((c) => (
              <ChannelLine key={c.id} channel={c}>
                <MoveTo stores={stores} onPick={(sid) => run(() => moveChannels([c.id], sid))} />
              </ChannelLine>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function ChannelLine({ channel, children }: { channel: ChannelRow; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 py-1.5">
      <ChannelIcon type={channel.type} boxed className="size-6" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px]">{channel.address || channel.name}</div>
        {channel.address && channel.name !== channel.address && <div className="truncate text-[11px] text-muted-foreground">{channel.name}</div>}
      </div>
      {channel.open > 0 && <span className="text-[11px] text-muted-foreground tabular-nums">{channel.open} отворени</span>}
      {children}
    </div>
  );
}

function MoveTo({ stores, current, onPick }: { stores: StoreRow[]; current?: string; onPick: (storeId: string | null) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="xs" variant="ghost" className="text-muted-foreground">
          Премести <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-60 overflow-y-auto">
        <DropdownMenuLabel className="text-[11px] text-muted-foreground">Премести в магазин</DropdownMenuLabel>
        {stores
          .filter((s) => s.id !== current)
          .map((s) => (
            <DropdownMenuItem key={s.id} onSelect={() => onPick(s.id)} className="gap-2">
              <span className="size-2 shrink-0 rounded-full" style={{ background: s.color }} />
              <span className="truncate">{s.name}</span>
            </DropdownMenuItem>
          ))}
        {current && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onPick(null)} className="text-muted-foreground">
              Без магазин
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StoreCard({ store, stores, channels, run }: { store: StoreRow; stores: StoreRow[]; channels: ChannelRow[]; run: Run }) {
  const [name, setName] = useState(store.name);
  const [colors, setColors] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const mine = channels.filter((c) => c.storeId === store.id);
  const others = channels.filter((c) => c.storeId !== store.id);
  const nameOf = new Map(stores.map((s) => [s.id, s.name]));

  const saveName = () => {
    const n = name.trim();
    if (!n) return setName(store.name);
    if (n !== store.name) run(() => updateStore(store.id, { name: n }));
  };

  return (
    <section className="space-y-3 rounded-xl border bg-background p-4 shadow-xs">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setColors((v) => !v)}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-black/5 hover:bg-muted"
          aria-label="Смени цвета"
        >
          <Store className="size-4" style={{ color: store.color }} />
        </button>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="h-8 max-w-72 border-transparent px-2 text-[14px] font-semibold shadow-none hover:border-input focus-visible:border-input"
          aria-label="Име на магазина"
          maxLength={60}
        />
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {store.profile && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-700">{store.profile}</span>}
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
            {store.fromGorgias ? "от Gorgias" : "създаден тук"}
          </span>
          {confirmDelete ? (
            <>
              <Button size="sm" variant="destructive" onClick={() => run(() => deleteStore(store.id), "Магазинът е изтрит")}>
                Изтрий
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                Отказ
              </Button>
            </>
          ) : (
            <Button size="icon-sm" variant="ghost" onClick={() => setConfirmDelete(true)} aria-label="Изтрий магазина">
              <Trash2 className="text-muted-foreground" />
            </Button>
          )}
        </div>
      </div>
      {confirmDelete && (
        <p className="text-xs text-muted-foreground">
          Каналите му отиват в „Без магазин“, разговорите остават. Изтрива се само тук, в Gorgias нищо не се променя
          {store.fromGorgias && " и синхронизацията няма да го върне"}.
        </p>
      )}
      {colors && <ColorPicker value={store.color} onChange={(c) => run(() => updateStore(store.id, { color: c }))} />}

      <div className="divide-y">
        {mine.map((c) => (
          <ChannelLine key={c.id} channel={c}>
            <MoveTo stores={stores} current={store.id} onPick={(sid) => run(() => moveChannels([c.id], sid))} />
            <button
              type="button"
              onClick={() => run(() => moveChannels([c.id], null))}
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={`Махни ${c.address || c.name} от магазина`}
            >
              <X className="size-3.5" />
            </button>
          </ChannelLine>
        ))}
        {!mine.length && <p className="py-1.5 text-xs text-muted-foreground">Няма канали.</p>}
      </div>

      {others.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-lg border border-dashed px-2 py-1 text-[12.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Plus className="size-3.5" /> Добави канал
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-96 w-80 overflow-y-auto">
            <DropdownMenuLabel className="text-[11px] text-muted-foreground">Каналът се мести, ако е в друг магазин</DropdownMenuLabel>
            {others.map((c) => (
              <DropdownMenuItem key={c.id} onSelect={() => run(() => moveChannels([c.id], store.id))} className="gap-2">
                <ChannelIcon type={c.type} className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{c.address || c.name}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {c.storeId && nameOf.has(c.storeId) ? nameOf.get(c.storeId) : "без магазин"}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </section>
  );
}

function NewStore({ stores, channels, onClose }: { stores: StoreRow[]; channels: ChannelRow[]; onClose: () => void }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(PICK_COLORS[0]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, start] = useTransition();

  const groups = [
    ...stores.map((s) => ({ key: s.id, label: s.name, color: s.color, items: channels.filter((c) => c.storeId === s.id) })),
    { key: "none", label: "Без магазин", color: "#a1a1aa", items: channels.filter((c) => !c.storeId || !stores.some((s) => s.id === c.storeId)) },
  ].filter((g) => g.items.length);

  const toggle = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const save = () =>
    start(async () => {
      const r = await createStore({ name, color, channelIds: [...picked] });
      if (!r.ok) return void toast.error(r.error);
      toast.success(`Магазинът „${name.trim()}“ е създаден`);
      onClose();
    });

  return (
    <section className="space-y-4 rounded-xl border bg-background p-4 shadow-xs ring-2 ring-indigo-100">
      <div className="text-sm font-semibold">Нов магазин</div>
      <div className="flex items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-black/5">
          <Store className="size-4" style={{ color }} />
        </span>
        <Input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && name.trim() && save()}
          placeholder="Име, напр. Boraggo - Italy"
          className="max-w-72"
          maxLength={60}
        />
      </div>
      <ColorPicker value={color} onChange={setColor} />

      <div className="space-y-3">
        <div className="text-[12px] font-medium text-muted-foreground">
          Канали · {picked.size} избрани <span className="font-normal">(преместват се от сегашния си магазин)</span>
        </div>
        {groups.map((g) => (
          <div key={g.key}>
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              <span className="size-1.5 rounded-full" style={{ background: g.color }} />
              {g.label}
            </div>
            <div className="grid gap-0.5 sm:grid-cols-2">
              {g.items.map((c) => (
                <label key={c.id} className={cn("flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] hover:bg-muted")}>
                  <Checkbox checked={picked.has(c.id)} onCheckedChange={(v) => toggle(c.id, v === true)} />
                  <ChannelIcon type={c.type} className="size-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{c.address || c.name}</span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <Button onClick={save} disabled={busy || !name.trim()}>
          <Check /> Създай магазина
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Отказ
        </Button>
      </div>
    </section>
  );
}
