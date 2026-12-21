"use client";

import { useState, useTransition } from "react";
import { Check, Layers, Plus, Store, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { createProfile, deleteProfile, setStoreInProfile, switchProfile, updateProfile } from "@/app/(app)/profile-actions";
import { ProfileBadge, type ProfileOption } from "@/components/layout/profile-switcher";
import { Button } from "@/components/ui/button";
import { ColorPicker, PICK_COLORS } from "@/components/color-picker";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

type StoreRow = { id: string; name: string; color: string; profileIds: string[]; account: string; channels: number };

type Result = { ok: true } | { ok: false; error: string };

export function ProfilesSettings({ profiles, stores, activeId }: { profiles: ProfileOption[]; stores: StoreRow[]; activeId: string | null }) {
  const [creating, setCreating] = useState(profiles.length === 0);
  const [, start] = useTransition();
  const run = (fn: () => Promise<Result>, ok?: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error);
      else if (ok) toast.success(ok);
    });

  const nameOf = new Map(profiles.map((p) => [p.id, p.name]));
  const loose = stores.filter((s) => !s.profileIds.some((id) => nameOf.has(id)));

  return (
    <div className="space-y-4">
      {profiles.map((p) => (
        <ProfileCard
          key={p.id}
          profile={p}
          active={p.id === activeId}
          stores={stores}
          nameOf={nameOf}
          run={run}
        />
      ))}

      {creating || !profiles.length ? (
        <NewProfile stores={stores} nameOf={nameOf} first={!profiles.length} onCancel={profiles.length ? () => setCreating(false) : undefined} onDone={() => setCreating(false)} />
      ) : (
        <Button variant="outline" onClick={() => setCreating(true)}>
          <Plus /> Нов профил
        </Button>
      )}

      {profiles.length > 0 && loose.length > 0 && (
        <section className="rounded-xl border border-dashed bg-background/60 p-4">
          <div className="mb-2 text-sm font-semibold">Магазини без профил</div>
          <p className="mb-3 text-xs text-muted-foreground">Виждат се само в „Всички профили“.</p>
          <div className="flex flex-wrap gap-1.5">
            {loose.map((s) => (
              <StoreChip key={s.id} store={s} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function StoreChip({ store, onRemove }: { store: StoreRow; onRemove?: () => void }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border bg-background py-1 pr-1.5 pl-2 text-[12.5px]">
      <span className="size-2 shrink-0 rounded-full" style={{ background: store.color }} />
      {store.name}
      <span className="text-[11px] text-muted-foreground">{store.channels} кан.</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label={`Махни ${store.name} от профила`}
        >
          <X className="size-3" />
        </button>
      )}
    </span>
  );
}

function ProfileCard({
  profile,
  active,
  stores,
  nameOf,
  run,
}: {
  profile: ProfileOption;
  active: boolean;
  stores: StoreRow[];
  nameOf: Map<string, string>;
  run: (fn: () => Promise<Result>, ok?: string) => void;
}) {
  const [name, setName] = useState(profile.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const mine = stores.filter((s) => s.profileIds.includes(profile.id));
  const others = stores.filter((s) => !s.profileIds.includes(profile.id));
  const elsewhere = (s: StoreRow) =>
    s.profileIds
      .filter((id) => id !== profile.id && nameOf.has(id))
      .map((id) => nameOf.get(id))
      .join(", ");

  const saveName = () => {
    const n = name.trim();
    if (!n) return setName(profile.name);
    if (n !== profile.name) run(() => updateProfile(profile.id, { name: n }));
  };

  return (
    <section className={cn("space-y-4 rounded-xl border bg-background p-4 shadow-xs", active && "ring-2 ring-indigo-200")}>
      <div className="flex items-center gap-3">
        <ProfileBadge name={name || "?"} color={profile.color} />
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="h-8 max-w-64 border-transparent px-2 text-[15px] font-semibold shadow-none hover:border-input focus-visible:border-input"
          aria-label="Име на профила"
          maxLength={40}
        />
        <div className="ml-auto flex items-center gap-1.5">
          {active ? (
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">Избран</span>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => run(() => switchProfile(profile.id), `Профил: ${profile.name}`)}>
              Превключи
            </Button>
          )}
          {confirmDelete ? (
            <>
              <Button size="sm" variant="destructive" onClick={() => run(() => deleteProfile(profile.id), "Профилът е изтрит")}>
                Изтрий
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                Отказ
              </Button>
            </>
          ) : (
            <Button size="icon-sm" variant="ghost" onClick={() => setConfirmDelete(true)} aria-label="Изтрий профила">
              <Trash2 className="text-muted-foreground" />
            </Button>
          )}
        </div>
      </div>
      {confirmDelete && (
        <p className="-mt-2 text-xs text-muted-foreground">Магазините остават, само излизат от профила. Разговорите не се пипат.</p>
      )}

      <ColorPicker value={profile.color} onChange={(c) => run(() => updateProfile(profile.id, { color: c }))} />

      <div>
        <div className="mb-2 text-[12px] font-medium text-muted-foreground">Магазини · {mine.length}</div>
        <div className="flex flex-wrap items-center gap-1.5">
          {mine.map((s) => (
            <StoreChip key={s.id} store={s} onRemove={() => run(() => setStoreInProfile(s.id, profile.id, false))} />
          ))}
          {others.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed px-2 py-1 text-[12.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Plus className="size-3.5" /> Добави магазин
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-h-80 w-72 overflow-y-auto">
                <DropdownMenuLabel className="text-[11px] text-muted-foreground">Остава и в другите си профили</DropdownMenuLabel>
                {others.map((s) => (
                  <DropdownMenuItem key={s.id} onSelect={() => run(() => setStoreInProfile(s.id, profile.id, true))} className="gap-2">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: s.color }} />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    {elsewhere(s) && <span className="max-w-28 shrink-0 truncate text-[11px] text-muted-foreground">и в {elsewhere(s)}</span>}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {!mine.length && !others.length && <span className="text-xs text-muted-foreground">Още няма магазини.</span>}
        </div>
      </div>
    </section>
  );
}

function NewProfile({
  stores,
  nameOf,
  first,
  onCancel,
  onDone,
}: {
  stores: StoreRow[];
  nameOf: Map<string, string>;
  first: boolean;
  onCancel?: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(PICK_COLORS[0]);
  // Stores without a profile start ticked: the usual case is "put the rest in a new profile".
  const [picked, setPicked] = useState(() => new Set(stores.filter((s) => !s.profileIds.some((id) => nameOf.has(id))).map((s) => s.id)));
  const [busy, start] = useTransition();

  const accounts = [...new Set(stores.map((s) => s.account))];
  const toggle = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const save = () =>
    start(async () => {
      const r = await createProfile({ name, color, storeIds: [...picked] });
      if (!r.ok) return void toast.error(r.error);
      toast.success(`Профилът „${name.trim()}“ е създаден`);
      onDone();
    });

  return (
    <section className="space-y-4 rounded-xl border bg-background p-4 shadow-xs">
      <div className="flex items-center gap-2">
        <Layers className="size-4 text-indigo-600" />
        <div className="text-sm font-semibold">{first ? "Създай първия профил" : "Нов профил"}</div>
      </div>
      {first && (
        <p className="-mt-2 text-xs text-muted-foreground">
          Например „Дрехи“ за всички магазини с едни и същи продукти в различните държави.
        </p>
      )}
      <div className="flex items-center gap-3">
        <ProfileBadge name={name || "?"} color={color} />
        <Input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && name.trim() && save()}
          placeholder="Име на профила, напр. Дрехи"
          className="max-w-72"
          maxLength={40}
        />
      </div>
      <ColorPicker value={color} onChange={setColor} />

      <div className="space-y-3">
        <div className="text-[12px] font-medium text-muted-foreground">Магазини · {picked.size} избрани</div>
        {stores.length === 0 && <p className="text-xs text-muted-foreground">Още няма магазини. Свържи Gorgias от Интеграции.</p>}
        {accounts.map((acc) => (
          <div key={acc}>
            {accounts.length > 1 && <div className="mb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{acc}</div>}
            <div className="grid gap-1 sm:grid-cols-2">
              {stores
                .filter((s) => s.account === acc)
                .map((s) => (
                  <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-muted">
                    <Checkbox checked={picked.has(s.id)} onCheckedChange={(v) => toggle(s.id, v === true)} />
                    <Store className="size-3.5 shrink-0" style={{ color: s.color }} />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    {s.profileIds.some((id) => nameOf.has(id)) && (
                      <span className="max-w-32 shrink-0 truncate text-[11px] text-muted-foreground">
                        и в {s.profileIds.filter((id) => nameOf.has(id)).map((id) => nameOf.get(id)).join(", ")}
                      </span>
                    )}
                  </label>
                ))}
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <Button onClick={save} disabled={busy || !name.trim()}>
          <Check /> Създай профила
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Отказ
          </Button>
        )}
      </div>
    </section>
  );
}
