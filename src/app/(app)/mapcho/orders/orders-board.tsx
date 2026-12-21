"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Check,
  CircleDashed,
  ExternalLink,
  History,
  Loader2,
  PenLine,
  RefreshCw,
  Search,
  Sparkles,
  ThumbsUp,
  TriangleAlert,
  Undo2,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MapiIcon } from "@/components/mapcho/mapi-icon";
import type { AddressFields } from "@/db/schema";
import type { ManualOrderItem } from "@/lib/mapcho/service";
import { cn } from "@/lib/utils";
import { loadTeamOrders, revertToOriginal, saveByHand } from "../actions";
import { flag, MapPreview } from "../mapcho-parts";

type View = "todo" | "mapi" | "unchecked" | "done" | "all";
const VIEWS: {
  id: View;
  label: string;
  hint: string;
  match: (o: ManualOrderItem) => boolean;
}[] = [
  {
    id: "todo",
    label: "За обработка",
    hint: "Още никой не е решил",
    match: (o) => !decided(o),
  },
  {
    id: "mapi",
    label: "Мапи намери проблем",
    hint: "С предложение за поправка",
    match: (o) => !decided(o) && o.check?.status === "issue",
  },
  {
    id: "unchecked",
    label: "Без проверка от Мапи",
    hint: "Мапи още не ги е гледал",
    match: (o) => !decided(o) && (!o.check || o.check.status === "failed"),
  },
  {
    id: "done",
    label: "Обработени",
    hint: "Поправени или потвърдени",
    match: (o) => decided(o),
  },
  { id: "all", label: "Всички", hint: "", match: () => true },
];
const decided = (o: ManualOrderItem) =>
  o.check?.status === "applied" || o.check?.status === "dismissed";

const FIELDS: { key: keyof AddressFields; label: string; span?: boolean }[] = [
  { key: "firstName", label: "Име" },
  { key: "lastName", label: "Фамилия" },
  { key: "address1", label: "Адрес", span: true },
  { key: "address2", label: "Адрес 2", span: true },
  { key: "city", label: "Град" },
  { key: "zip", label: "Пощ. код" },
  { key: "province", label: "Област" },
  { key: "phone", label: "Телефон" },
  { key: "company", label: "Фирма", span: true },
];
const EMPTY: AddressFields = {
  firstName: "",
  lastName: "",
  company: "",
  address1: "",
  address2: "",
  city: "",
  zip: "",
  province: "",
  provinceCode: "",
  countryCode: "",
  phone: "",
};
const same = (a: AddressFields, b: AddressFields) =>
  FIELDS.every((f) => (a[f.key] ?? "").trim() === (b[f.key] ?? "").trim());
const shopKey = (o: ManualOrderItem) => o.shopId ?? o.storeId ?? "";
const ago = (iso: string | null) => {
  if (!iso) return "";
  const h = (Date.now() - Date.parse(iso)) / 3_600_000;
  return h < 1
    ? "преди малко"
    : h < 24
      ? `преди ${Math.round(h)} ч`
      : `преди ${Math.round(h / 24)} д`;
};

export function OrdersBoard({
  look,
  tag,
  test,
}: {
  look: "mapcho" | "google";
  tag: string;
  test: boolean;
}) {
  const [data, setData] = useState<{
    orders: ManualOrderItem[];
    shops: { id: string; name: string; color: string | null }[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("todo");
  const [shop, setShop] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, startLoad] = useTransition();

  const load = (fresh: boolean) =>
    startLoad(async () => {
      const r = await loadTeamOrders(fresh);
      if (!r.ok) return void setError(r.error);
      setError(null);
      setData({ orders: r.orders, shops: r.shops });
    });
  useEffect(() => {
    let live = true;
    void loadTeamOrders(false).then((r) => {
      if (!live) return;
      if (!r.ok) setError(r.error);
      else setData({ orders: r.orders, shops: r.shops });
    });
    return () => {
      live = false;
    };
  }, []);

  const orders = useMemo(() => data?.orders ?? [], [data]);
  const inView = VIEWS.find((v) => v.id === view)!.match;
  const q = query.trim().toLowerCase();
  const shown = orders.filter(
    (o) =>
      inView(o) &&
      (!shop || shopKey(o) === shop) &&
      (!q ||
        [
          o.orderName,
          o.customerName,
          o.address?.city,
          o.address?.address1,
        ].some((x) => x?.toLowerCase().includes(q))),
  );
  const current = orders.find((o) => o.orderId === openId) ?? null;
  const byShop = (id: string) =>
    orders.filter((o) => shopKey(o) === id && inView(o)).length;

  // After a decision: mark it here at once, then move on to the next order of the same list.
  const onDecided = (
    o: ManualOrderItem,
    final: AddressFields | null,
    saved: { id: string; original: AddressFields },
  ) => {
    const next =
      shown[shown.findIndex((x) => x.orderId === o.orderId) + 1] ?? null;
    setData(
      (d) =>
        d && {
          ...d,
          orders: d.orders.map((x) =>
            x.orderId === o.orderId
              ? {
                  ...x,
                  address: final ?? x.address,
                  check: {
                    id: saved.id,
                    status: final ? "applied" : "dismissed",
                    manual: true,
                    issues: x.check?.issues ?? [],
                    suggested: x.check?.suggested ?? null,
                    final,
                    original: saved.original,
                    note: null,
                    decidedAt: new Date().toISOString(),
                  },
                }
              : x,
          ),
        },
    );
    if (view !== "all" && view !== "done") setOpenId(next?.orderId ?? null);
  };

  // After "Върни оригинала": the order shows its first address again and stays open.
  const onReverted = (o: ManualOrderItem) =>
    setData(
      (d) =>
        d && {
          ...d,
          orders: d.orders.map((x) =>
            x.orderId === o.orderId && x.check
              ? {
                  ...x,
                  address: x.check.original,
                  check: {
                    ...x.check,
                    status: "dismissed",
                    final: null,
                    note: "Върнат е оригиналният адрес.",
                    decidedAt: new Date().toISOString(),
                  },
                }
              : x,
          ),
        },
    );

  return (
    <div className="flex min-w-0 flex-1 overflow-hidden">
      {/* Left: views and stores, as in Входящи */}
      <aside className="flex w-60 shrink-0 flex-col border-r bg-zinc-50/60">
        <div className="flex items-center gap-2 px-4 pt-5 pb-3">
          <MapiIcon className="size-5 text-teal-700" />
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold">Поръчки</div>
            <div className="truncate text-[11px] text-muted-foreground">
              с таг „{tag}“, неизпратени
            </div>
          </div>
        </div>
        <nav className="space-y-0.5 px-2">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              title={v.hint}
              className={cn(
                "flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px] transition-colors",
                view === v.id
                  ? "bg-white font-medium text-foreground shadow-sm ring-1 ring-black/5"
                  : "text-zinc-600 hover:bg-black/[0.04]",
              )}
            >
              <span className="min-w-0 flex-1 truncate">{v.label}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {data ? orders.filter(v.match).length : ""}
              </span>
            </button>
          ))}
        </nav>
        <div className="mt-4 px-4 pb-1 text-[10.5px] font-semibold tracking-wider text-zinc-400 uppercase">
          Магазини
        </div>
        <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-4">
          <button
            type="button"
            onClick={() => setShop(null)}
            className={cn(
              "flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px]",
              !shop
                ? "bg-white font-medium shadow-sm ring-1 ring-black/5"
                : "text-zinc-600 hover:bg-black/[0.04]",
            )}
          >
            <span className="min-w-0 flex-1">Всички магазини</span>
          </button>
          {data?.shops.map((s) => {
            const n = byShop(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setShop(shop === s.id ? null : s.id)}
                className={cn(
                  "flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px]",
                  shop === s.id
                    ? "bg-white font-medium shadow-sm ring-1 ring-black/5"
                    : "text-zinc-600 hover:bg-black/[0.04]",
                  !n && shop !== s.id && "opacity-50",
                )}
              >
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: s.color ?? "#a1a1aa" }}
                />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {n || ""}
                </span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Middle: the list */}
      <section className="flex w-[380px] shrink-0 flex-col border-r">
        <div className="flex items-center gap-2 border-b p-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поръчка, клиент, град…"
              className="h-8 w-full rounded-lg border bg-background pr-2 pl-8 text-sm outline-none focus:border-teal-400"
            />
          </div>
          <Button
            size="icon-sm"
            variant="outline"
            onClick={() => load(true)}
            disabled={loading}
            aria-label="Зареди наново от Shopify"
            title="Зареди наново от Shopify"
          >
            <RefreshCw className={cn(loading && "animate-spin")} />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!data && !error && (
            <div className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Чета поръчките от
              Shopify…
            </div>
          )}
          {error && (
            <p className="m-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {error}
            </p>
          )}
          {data && !shown.length && (
            <p className="p-10 text-center text-sm text-muted-foreground">
              Няма поръчки тук.
            </p>
          )}
          {shown.map((o) => (
            <button
              key={o.orderId}
              type="button"
              onClick={() => setOpenId(o.orderId)}
              className={cn(
                "flex w-full items-start gap-3 border-b px-3 py-2.5 text-left transition",
                openId === o.orderId ? "bg-teal-50/70" : "hover:bg-muted/40",
              )}
            >
              <span className="mt-0.5 text-base leading-none">
                {flag(o.address?.countryCode ?? null)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">
                    {o.customerName}
                  </span>
                  <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                    {ago(o.orderedAt)}
                  </span>
                </span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="font-mono">{o.orderName}</span>
                  <span
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ background: o.storeColor ?? "#a1a1aa" }}
                  />
                  <span className="truncate">{o.shopName}</span>
                </span>
                <span className="block truncate text-xs text-zinc-500">
                  {o.address
                    ? [o.address.address1, o.address.city]
                        .filter(Boolean)
                        .join(", ")
                    : "Няма адрес"}
                </span>
              </span>
              <StatusPill o={o} />
            </button>
          ))}
        </div>
      </section>

      {/* Right: the order */}
      <section className="min-w-0 flex-1 overflow-y-auto bg-zinc-50/40">
        {current ? (
          <Editor
            key={current.orderId + (current.check?.decidedAt ?? "")}
            o={current}
            look={look}
            test={test}
            onDecided={onDecided}
            onReverted={onReverted}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-10 text-center text-sm text-muted-foreground">
            <MapiIcon className="size-10 text-zinc-300" />
            Избери поръчка отляво. Можеш да поправиш адреса сам, с или без Мапи.
          </div>
        )}
      </section>
    </div>
  );
}

function StatusPill({ o }: { o: ManualOrderItem }) {
  const c = o.check;
  const [label, tone, Icon] =
    c?.status === "applied"
      ? [
          c.manual ? "Поправен ръчно" : "Поправен",
          "bg-emerald-50 text-emerald-700",
          Check,
        ]
      : c?.status === "dismissed"
        ? [
            c.manual ? "Потвърден ръчно" : "Наред",
            "bg-sky-50 text-sky-700",
            ThumbsUp,
          ]
        : c?.status === "issue"
          ? ["Мапи: проблем", "bg-rose-50 text-rose-700", TriangleAlert]
          : c?.status === "ok"
            ? ["Мапи: наред", "bg-teal-50 text-teal-700", Sparkles]
            : ["Без проверка", "bg-zinc-100 text-zinc-500", CircleDashed];
  return (
    <span
      className={cn(
        "mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
        tone,
      )}
    >
      <Icon className="size-3" />
      {label}
    </span>
  );
}

function Editor({
  o,
  look,
  test,
  onDecided,
  onReverted,
}: {
  o: ManualOrderItem;
  look: "mapcho" | "google";
  test: boolean;
  onDecided: (
    o: ManualOrderItem,
    final: AddressFields | null,
    saved: { id: string; original: AddressFields },
  ) => void;
  onReverted: (o: ManualOrderItem) => void;
}) {
  const now = o.address ?? { ...EMPTY };
  const [draft, setDraft] = useState<AddressFields>(now);
  const [mapAt, setMapAt] = useState<AddressFields>(now);
  const [note, setNote] = useState("");
  const [saving, start] = useTransition();
  const changed = !same(draft, now);
  const tip = o.check?.status === "issue" ? o.check : null;

  // The map follows the draft once typing stops (OpenStreetMap allows one look-up a second).
  useEffect(() => {
    const t = setTimeout(() => setMapAt(draft), 900);
    return () => clearTimeout(t);
  }, [draft]);

  const decide = (final: AddressFields | null) =>
    start(async () => {
      const r = await saveByHand(o.orderId, final, note || null);
      if (!r.ok) return void toast.error(r.error);
      toast.success(
        final
          ? test
            ? "Записано (тест: нищо не е пратено в Shopify)"
            : "Адресът е записан в Shopify"
          : "Отбелязано: адресът е наред",
      );
      onDecided(o, final, { id: r.id, original: r.original });
    });

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <div className="flex items-start gap-3">
        <span className="text-2xl leading-none">
          {flag(now.countryCode || null)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-lg font-semibold">
            {o.orderName}
            {o.orderUrl && (
              <a
                href={o.orderUrl}
                target="_blank"
                rel="noreferrer"
                className="text-muted-foreground hover:text-foreground"
                aria-label="Отвори в Shopify"
              >
                <ExternalLink className="size-4" />
              </a>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
            {o.customerName}
            <span
              className="size-1.5 rounded-full"
              style={{ background: o.storeColor ?? "#a1a1aa" }}
            />
            {o.shopName} · поръчана {ago(o.orderedAt)}
          </div>
        </div>
        <StatusPill o={o} />
      </div>

      {o.check?.status === "applied" && o.check.final && (
        <OriginalBox o={o} test={test} onReverted={onReverted} />
      )}

      {tip && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-sm">
          <div className="flex items-center gap-2 font-medium text-rose-800">
            <MapiIcon className="size-4" /> Мапи намери:
          </div>
          <ul className="mt-1 space-y-0.5 text-rose-900/90">
            {tip.issues
              // Small name/phone fixes stay quiet, as on Мапи's cards.
              .filter(
                (i) =>
                  !(
                    ["firstName", "lastName", "phone"].includes(i.field) &&
                    i.level !== "problem"
                  ),
              )
              .slice(0, 4)
              .map((i, k) => (
                <li key={k}>• {i.problem}</li>
              ))}
          </ul>
          {tip.suggested && (
            <Button
              size="sm"
              variant="outline"
              className="mt-2 border-rose-200 bg-white"
              onClick={() =>
                setDraft({ ...tip.suggested!, countryCode: now.countryCode })
              }
            >
              <Wand2 /> Попълни предложението на Мапи
            </Button>
          )}
        </div>
      )}

      <MapPreview
        now={now}
        fix={same(mapAt, now) ? null : mapAt}
        look={look}
        className="h-80 bg-[#0f2b2a]! shadow-sm"
      />

      <div className="rounded-xl border bg-background p-4">
        <div className="mb-3 flex items-center gap-2 text-sm font-medium">
          <PenLine className="size-4 text-muted-foreground" /> Адрес за доставка
          {changed && (
            <button
              type="button"
              onClick={() => setDraft(now)}
              className="ml-auto text-xs font-normal text-muted-foreground hover:text-foreground"
            >
              Върни както е в Shopify
            </button>
          )}
        </div>
        <div className="grid gap-x-3 gap-y-2.5 sm:grid-cols-2">
          {FIELDS.map((f) => {
            const diff =
              (draft[f.key] ?? "").trim() !== (now[f.key] ?? "").trim();
            return (
              <label
                key={f.key}
                className={cn("block", f.span && "sm:col-span-2")}
              >
                <span className="mb-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  {f.label}
                  {diff && (
                    <span className="text-[10.5px] text-zinc-400 line-through">
                      {now[f.key] || "празно"}
                    </span>
                  )}
                </span>
                <input
                  value={draft[f.key]}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, [f.key]: e.target.value }))
                  }
                  className={cn(
                    "h-9 w-full rounded-lg border bg-background px-2.5 text-sm outline-none focus:border-teal-400",
                    diff && "border-emerald-300 bg-emerald-50/50",
                  )}
                />
              </label>
            );
          })}
        </div>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Бележка за Мапи (по желание): защо така, за да се учи"
          className="mt-3 h-9 w-full rounded-lg border bg-background px-2.5 text-sm outline-none focus:border-teal-400"
        />
      </div>

      <div className="sticky bottom-0 -mx-6 flex items-center gap-2 border-t bg-background/95 px-6 py-3 backdrop-blur">
        <span className="text-xs text-muted-foreground">
          {changed
            ? "Промените се записват в Shopify само с бутона."
            : "Нищо не е променено."}
        </span>
        <Button
          variant="outline"
          className="ml-auto"
          disabled={saving || changed}
          onClick={() => decide(null)}
          title={changed ? "Първо върни промените" : ""}
        >
          <ThumbsUp /> Адресът е наред
        </Button>
        <Button
          className="bg-teal-600 hover:bg-teal-700"
          disabled={saving || !changed}
          onClick={() => decide(draft)}
        >
          {saving ? <Loader2 className="animate-spin" /> : <Check />}{" "}
          {test ? "Запиши (тест)" : "Запиши в Shopify"}
        </Button>
      </div>
    </div>
  );
}

/** The address before the app changed it, with a way back (written to Shopify, with a line in the order's note). */
function OriginalBox({
  o,
  test,
  onReverted,
}: {
  o: ManualOrderItem;
  test: boolean;
  onReverted: (o: ManualOrderItem) => void;
}) {
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  const a = o.check!.original;
  const line = [
    [a.firstName, a.lastName].filter(Boolean).join(" "),
    a.address1,
    a.address2,
    [a.zip, a.city].filter(Boolean).join(" "),
    a.phone,
  ]
    .filter(Boolean)
    .join(", ");
  const revert = () =>
    start(async () => {
      const r = await revertToOriginal(o.check!.id);
      if (!r.ok) return void toast.error(r.error);
      toast.success(
        test
          ? "Върнат (тест: Shopify не е пипан)"
          : "Оригиналният адрес е върнат в Shopify",
      );
      onReverted(o);
    });
  return (
    <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-sm">
      <History className="mt-0.5 size-4 shrink-0 text-amber-700" />
      <div className="min-w-0 flex-1">
        <div className="font-medium text-amber-900">
          Оригинален адрес (преди промяната)
        </div>
        <div className="mt-0.5 text-amber-900/80">{line || "—"}</div>
      </div>
      {sure ? (
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => setSure(false)}
          >
            Отказ
          </Button>
          <Button
            size="sm"
            className="bg-amber-600 hover:bg-amber-700"
            disabled={pending}
            onClick={revert}
          >
            {pending ? <Loader2 className="animate-spin" /> : <Undo2 />}
            {test ? "Да, върни (тест)" : "Да, върни в Shopify"}
          </Button>
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="shrink-0 border-amber-200 bg-white"
          onClick={() => setSure(true)}
        >
          <Undo2 /> Върни оригинала
        </Button>
      )}
    </div>
  );
}
