"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, ArrowRight, Check, CircleCheck, CircleX, CornerRightUp, ExternalLink, Loader2, MapPin, ShoppingBag, ThumbsUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AddressCheckItem, AddressFields, AddressIssue } from "@/db/schema";
import { cn } from "@/lib/utils";
import { MapchoMap } from "@/components/mapcho/mapcho-map";
import { nameTrouble, phoneTrouble } from "@/lib/mapcho/rules";
import { applyFix, loadOrderSummary, locateAddress, markFine } from "./actions";
import type { MapchoItem } from "./page";

/* Pieces shared by Мапи's page and Мапи mode. */

export const ROWS: { key: keyof AddressFields; label: string; wide?: boolean }[] = [
  { key: "firstName", label: "Име" },
  { key: "lastName", label: "Фамилия" },
  { key: "company", label: "Фирма" },
  { key: "address1", label: "Адрес", wide: true },
  { key: "address2", label: "Адрес 2", wide: true },
  { key: "city", label: "Град" },
  { key: "zip", label: "Пощ. код" },
  { key: "province", label: "Област" },
  { key: "phone", label: "Телефон" },
];


export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const flag = (cc: string | null) => (cc && /^[A-Z]{2}$/i.test(cc) ? String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 127397 + c.charCodeAt(0))) : "🌍");

export function ago(iso: string | null, now: number) {
  if (!iso || !now) return "";
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (m < 1) return "току-що";
  if (m < 60) return `преди ${m} мин`;
  const h = Math.round(m / 60);
  if (h < 24) return `преди ${h} ч`;
  return `преди ${Math.round(h / 24)} д`;
}


/* Name and phone stay hidden unless something is really wrong with them (not casing, not a missing +39). */
const QUIET = new Set<string>(["firstName", "lastName", "phone"]);
/** Who gets it, shown apart from where it goes. */
const CUSTOMER = new Set<string>(["firstName", "lastName", "company", "phone"]);
/** The address itself: always on screen. */
const ALWAYS = new Set<string>(["address1", "address2", "city", "zip", "province"]);
export function loudFields(it: MapchoItem): Set<string> {
  const out = new Set<string>();
  for (const i of it.issues) if (QUIET.has(i.field) && i.level !== "format") out.add(i.field);
  const o = it.original;
  if (nameTrouble(o.firstName, o.lastName)) out.add("firstName").add("lastName");
  if (phoneTrouble(o.phone, o.countryCode)) out.add("phone");
  if (out.has("firstName") || out.has("lastName")) out.add("firstName").add("lastName");
  return out;
}
/** What the team sees: everything but small name/phone notes. Rule findings Мапи didn't phrase are added. */
export function shownIssues(it: MapchoItem): AddressIssue[] {
  const loud = loudFields(it);
  const list = it.issues.filter((i) => !QUIET.has(i.field) || (loud.has(i.field) && i.level !== "format"));
  const o = it.original;
  const name = nameTrouble(o.firstName, o.lastName);
  if (name && !list.some((i) => i.field === "firstName" || i.field === "lastName")) list.unshift({ field: "firstName", level: "problem", problem: name });
  const phone = phoneTrouble(o.phone, o.countryCode);
  if (phone && !list.some((i) => i.field === "phone")) list.push({ field: "phone", level: "problem", problem: phone });
  return list;
}

/** Most pressing first: problems a courier would hit, then the sure ones. */
export const weight = (it: MapchoItem) =>
  (it.status === "failed" ? 1 : 0) + shownIssues(it).filter((i) => i.level !== "format").length * 2 + (it.confidence === "high" ? 1 : 0);


export function OrderHead({ it, now }: { it: MapchoItem; now: number }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
      <span className="text-lg leading-none">{flag(it.countryCode)}</span>
      {it.orderUrl ? (
        <a href={it.orderUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-zinc-950 hover:text-indigo-700 hover:underline dark:text-white dark:hover:text-teal-200">
          {it.orderName} <ExternalLink className="size-3 opacity-50" />
        </a>
      ) : (
        <span className="font-semibold text-zinc-950 dark:text-white">{it.orderName}</span>
      )}
      <span className="truncate text-sm text-zinc-600 dark:text-white/75">{it.customerName}</span>
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <span className="size-1.5 rounded-full" style={{ backgroundColor: it.storeColor ?? "#a1a1aa" }} />
        {it.shopName}
      </span>
      {it.orderedAt && <span className="text-xs text-zinc-400 dark:text-white/40">поръчана {ago(it.orderedAt, now)}</span>}
    </div>
  );
}

export function IssueCard({
  it,
  now,
  test,
  flat,
  hotkeys,
  onDecided,
}: {
  it: MapchoItem;
  now: number;
  test: boolean;
  flat?: boolean;
  /** Мапи mode: A applies, N says "fine" (outside text fields). */
  hotkeys?: boolean;
  onDecided: (it: MapchoItem, kind: "applied" | "fine", edited: boolean, noted: boolean) => void;
}) {
  const router = useRouter();
  const start = it.suggested ?? it.original;
  const [draft, setDraft] = useState<AddressFields>(start);
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();
  const [gone, setGone] = useState<null | "applied" | "fine">(null);
  const [allRows, setAllRows] = useState(false);

  const rows = ROWS.filter((r) => it.original[r.key] || start[r.key] || ALWAYS.has(r.key) || r.key === "phone");
  const changed = (k: keyof AddressFields) => (draft[k] ?? "").trim() !== (it.original[k] ?? "").trim();
  const anyChange = ROWS.some((r) => changed(r.key));
  const edited = ROWS.some((r) => (draft[r.key] ?? "") !== (start[r.key] ?? ""));
  const loud = loudFields(it);
  const issues = shownIssues(it);
  const problems = issues.filter((i) => i.level !== "format");
  const format = issues.filter((i) => i.level === "format");
  const hidden = (k: string) => QUIET.has(k) && !loud.has(k);
  // Small name/phone fixes that go along with "Приложи" without being shown.
  // Address 2 emptied: did its text move into Address 1, or was it only a repeat of what Address 1 had?
  const tokens = (t: string) => t.toLowerCase().split(/[\s,;/.\-–]+/).filter(Boolean);
  const has = (line: string, t: string) => tokens(line).some((x) => x === t || (/^\d+$/.test(t) && /^\d+$/.test(x) && Number(x) === Number(t)));
  const a2 = tokens(it.original.address2);
  const a2Gone = a2.length > 0 && !(draft.address2 ?? "").trim();
  const move: null | "moved" | "repeat" = !a2Gone
    ? null
    : a2.every((t) => has(it.original.address1, t))
      ? "repeat"
      : a2.every((t) => has(draft.address1, t))
        ? "moved"
        : null;
  // On screen: the address always; the customer (name, phone) when it matters or all fields are open. Customer first, apart.
  const visible = rows
    .filter(
      (r) =>
        allRows ||
        ALWAYS.has(r.key) ||
        ((changed(r.key) || (start[r.key] ?? "") !== (it.original[r.key] ?? "")) && !hidden(r.key)) ||
        (loud.has(r.key) && QUIET.has(r.key)),
    )
    .sort((a, b) => Number(!CUSTOMER.has(a.key)) - Number(!CUSTOMER.has(b.key)));
  const hasBoth = visible.some((r) => CUSTOMER.has(r.key)) && visible.some((r) => !CUSTOMER.has(r.key));
  const quietFixes = ROWS.filter((r) => hidden(r.key) && (start[r.key] ?? "").trim() !== (it.original[r.key] ?? "").trim()).map((r) => r.label.toLowerCase());

  const act = (kind: "applied" | "fine") =>
    startTransition(async () => {
      const r = kind === "applied" ? await applyFix(it.id, draft, note.trim() || null) : await markFine(it.id, note.trim() || null);
      if (!r.ok) return void toast.error(r.error);
      setGone(kind);
      onDecided(it, kind, edited, !!note.trim());
      toast.success(kind === "applied" ? (test ? "Готово (тест: Shopify не е пипан)" : `Адресът на ${it.orderName} е сменен в Shopify`) : "Отбелязано като наред · Мапи ще го запомни");
      setTimeout(() => router.refresh(), 700);
    });
  const actRef = useRef(act);
  const canApply = useRef(false);
  useEffect(() => {
    actRef.current = act;
    canApply.current = anyChange && !pending && !gone;
  });
  useEffect(() => {
    if (!hotkeys) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || el?.closest?.("input, textarea")) return;
      if (e.key === "a" || e.key === "A" || e.key === "а" || e.key === "А") {
        e.preventDefault();
        if (canApply.current) actRef.current("applied");
      } else if (e.key === "n" || e.key === "N" || e.key === "н" || e.key === "Н") {
        e.preventDefault();
        actRef.current("fine");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hotkeys]);

  return (
    <div
      className={cn(
        "transition-all duration-500",
        flat ? "border-b border-zinc-100 last:border-0" : "overflow-clip rounded-xl bg-white shadow-sm ring-1 ring-zinc-200 dark:bg-[#0f2b2a]/90 dark:shadow-xl dark:shadow-black/20 dark:ring-white/10 dark:backdrop-blur",
        gone && "pointer-events-none scale-[0.98] opacity-40",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-teal-100/70 px-5 pt-4 pb-3 dark:border-white/10">
        <OrderHead it={it} now={now} />
        {it.confidence && it.suggested && (
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ring-1",
              it.confidence === "high"
                ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-400/15 dark:text-emerald-300 dark:ring-emerald-400/30"
                : it.confidence === "medium"
                  ? "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-400/15 dark:text-amber-200 dark:ring-amber-400/30"
                  : "bg-zinc-100 text-zinc-600 ring-zinc-200 dark:bg-white/10 dark:text-white/70 dark:ring-white/15",
            )}
          >
            {it.confidence === "high" ? "Сигурен" : it.confidence === "medium" ? "Почти сигурен" : "Не съм сигурен"}
          </span>
        )}
      </div>
      <OrderStrip it={it} />

      <div className="px-5 py-4">
        {it.status === "failed" ? (
          <p className="mb-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-400/12 dark:text-amber-100">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            Мапи не успя да провери този адрес: {it.error ?? "неизвестна грешка"}. Ще опита пак при следващата проверка.
          </p>
        ) : (
          <ul className="mb-4 space-y-1.5">
            {problems.map((p, i) => (
              <li key={`p${i}`} className="flex items-start gap-2.5 text-[15px] leading-snug text-zinc-900 dark:text-white">
                <span className="mt-[7px] size-2 shrink-0 rounded-full bg-rose-500 ring-4 ring-rose-500/15" />
                {p.problem}
              </li>
            ))}
            {format.map((p, i) => (
              <li key={`f${i}`} className="flex items-start gap-2.5 text-sm leading-snug text-zinc-600 dark:text-white/60">
                <span className="mt-[6px] size-2 shrink-0 rounded-full bg-amber-400" />
                {p.problem}
              </li>
            ))}
            {problems.length + format.length === 0 && quietFixes.length > 0 && (
              <li className="flex items-start gap-2.5 text-sm text-zinc-600 dark:text-white/60">
                <span className="mt-[6px] size-2 shrink-0 rounded-full bg-emerald-400" />
                Адресът е наред. Само дребни поправки ({quietFixes.join(", ")}), които ще се приложат заедно.
              </li>
            )}
            {!it.suggested && issues.length > 0 && (
              <li className="pl-4 text-xs text-muted-foreground dark:text-white/50">Мапи няма сигурна поправка: попитай клиента или поправи сам отдолу.</li>
            )}
          </ul>
        )}
        {it.checks.length > 0 && <CheckList checks={it.checks.filter((c) => c.ok || !hidden(c.field))} folded className="mb-4" />}

        {/* Now vs. the fix, field by field */}
        <div className="overflow-hidden rounded-xl ring-1 ring-zinc-200 dark:ring-white/10">
          <div className="grid grid-cols-[100px_1fr_28px_1fr] px-3 py-2 text-[11px] font-medium tracking-wide text-zinc-400 uppercase dark:text-white/40">
            <span />
            <span>Сега</span>
            <span />
            <span>{it.suggested ? "Става (можеш да го промениш)" : "Поправи тук"}</span>
          </div>
          {visible.map((r, idx) => {
              const diff = changed(r.key);
              const group = CUSTOMER.has(r.key) ? "Клиент" : "Адрес";
              const firstOfGroup = idx === 0 || (CUSTOMER.has(visible[idx - 1].key) ? "Клиент" : "Адрес") !== group;
              const head = firstOfGroup && hasBoth && (
                <div key={`h-${group}`} className="border-t border-zinc-100 bg-zinc-50/60 px-3 pt-2.5 pb-1 text-[10.5px] font-semibold tracking-wider text-zinc-400 uppercase dark:border-white/[0.06] dark:bg-white/[0.025] dark:text-white/35">
                  {group === "Клиент" ? "Клиент" : "Адрес за доставка"}
                </div>
              );
              return [
                head,
                <div key={r.key} className="grid grid-cols-[100px_1fr_28px_1fr] items-center border-t border-zinc-100 px-3 py-1.5 dark:border-white/[0.06]">
                  <span className={cn("text-xs", diff ? "font-medium text-zinc-700 dark:text-white/80" : "text-zinc-400 dark:text-white/35")}>
                    {r.label}
                    {r.key === "address1" && move === "moved" && (
                      <span className="mt-0.5 flex items-center gap-0.5 text-[10.5px] font-medium text-sky-600 dark:text-sky-300">
                        <CornerRightUp className="size-3" /> + от Адрес 2
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "pr-2 text-sm break-words",
                      !it.original[r.key] ? "text-zinc-300 dark:text-white/25" : diff ? "text-rose-600/80 line-through decoration-1 dark:text-rose-300/70" : "text-zinc-500 dark:text-white/55",
                    )}
                  >
                    {it.original[r.key] || "—"}
                  </span>
                  {r.key === "address2" && move ? (
                    <span
                      title={move === "moved" ? "Отива в Адрес 1" : "Повтаря Адрес 1: махнато"}
                      className={cn(
                        "flex size-5 items-center justify-center rounded-full",
                        move === "moved" ? "bg-sky-500/15 text-sky-600 dark:bg-sky-400/20 dark:text-sky-300" : "bg-zinc-500/10 text-zinc-400 dark:bg-white/10 dark:text-white/50",
                      )}
                    >
                      {move === "moved" ? <CornerRightUp className="size-3.5" /> : <X className="size-3.5" />}
                    </span>
                  ) : (
                    <ArrowRight className={cn("size-3.5", diff ? "text-emerald-500 dark:text-emerald-400" : "text-zinc-200 dark:text-white/15")} />
                  )}
                  {r.key === "address2" && move ? (
                    <span
                      className={cn(
                        "inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] font-medium",
                        move === "moved" ? "bg-sky-500/10 text-sky-700 dark:bg-sky-400/15 dark:text-sky-200" : "bg-zinc-500/10 text-zinc-500 dark:bg-white/[0.07] dark:text-white/60",
                      )}
                    >
                      {move === "moved" ? (
                        <>
                          <CornerRightUp className="size-3.5" /> „{it.original.address2.trim()}“ се мести в Адрес 1
                        </>
                      ) : (
                        <>Повтаря Адрес 1 · махнато</>
                      )}
                    </span>
                  ) : (
                  <textarea
                    rows={1}
                    value={draft[r.key] ?? ""}
                    onChange={(e) => setDraft((d) => ({ ...d, [r.key]: e.target.value }))}
                    placeholder="—"
                    className={cn(
                      "field-sizing-content min-h-7 w-full resize-none rounded-md border border-transparent bg-transparent px-1.5 py-1 text-sm leading-snug outline-none hover:border-zinc-200 focus:border-emerald-400 focus:bg-white dark:hover:border-white/15 dark:focus:bg-white/10",
                      diff ? "font-semibold text-emerald-700 dark:text-emerald-300" : "text-zinc-600 dark:text-white/60",
                    )}
                  />
                  )}
                </div>,
              ];
            })}
          <button
            type="button"
            onClick={() => setAllRows((v) => !v)}
            className="w-full border-t border-zinc-100 px-3 py-1.5 text-left text-xs text-zinc-400 hover:text-zinc-700 dark:border-white/[0.06] dark:text-white/40 dark:hover:text-white/80"
          >
            {allRows ? "Само промените ▴" : `Всички полета (${rows.length}) ▾`}
          </button>
        </div>

        <div className="sticky bottom-0 z-10 -mx-5 -mb-4 mt-3 flex flex-wrap items-center gap-2 rounded-b-xl border-t border-zinc-100 bg-white/95 px-5 py-3 backdrop-blur dark:border-white/10 dark:bg-[#0f2b2a]/95">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={edited ? "Защо го промени? Мапи ще се научи (по желание)" : "Бележка за Мапи (по желание), напр. „Вход и етаж пиши след номера“"}
            className="h-8 min-w-[240px] flex-1 rounded-md bg-zinc-50 px-2.5 text-[13px] ring-1 ring-zinc-200 outline-none placeholder:text-zinc-400 focus:bg-white focus:ring-violet-300 dark:bg-white/5 dark:text-white dark:ring-white/15 dark:placeholder:text-white/35 dark:focus:bg-white/10 dark:focus:ring-teal-400/50"
          />
          <Button size="sm" variant="outline" disabled={pending} onClick={() => act("fine")} className="dark:border-white/20! dark:bg-white/10! dark:text-white! dark:hover:bg-white/20!">
            <ThumbsUp /> Адресът е наред
            {hotkeys && <Kbd>N</Kbd>}
          </Button>
          <Button size="sm" disabled={pending || !anyChange} onClick={() => act("applied")} className="bg-emerald-600 hover:bg-emerald-700">
            {pending ? <Loader2 className="animate-spin" /> : <Check />} {test ? "Приложи (тест)" : "Приложи в Shopify"}
            {hotkeys && <Kbd dark>A</Kbd>}
          </Button>
        </div>
        {edited && it.suggested && <p className="mt-1.5 text-[11.5px] text-violet-700 dark:text-violet-300">✎ Промени предложението: Мапи ще запомни как го поправи.</p>}
      </div>
    </div>
  );
}


/** A checked address that needs nothing: the same "now → becomes" table as a fix, read only. */
export function FieldsTable({ it }: { it: MapchoItem }) {
  const [allRows, setAllRows] = useState(false);
  const a = it.original;
  const rows = ROWS.filter((r) => a[r.key] || ALWAYS.has(r.key) || r.key === "phone");
  const visible = rows.filter((r) => allRows || ALWAYS.has(r.key)).sort((x, y) => Number(!CUSTOMER.has(x.key)) - Number(!CUSTOMER.has(y.key)));
  const hasBoth = visible.some((r) => CUSTOMER.has(r.key)) && visible.some((r) => !CUSTOMER.has(r.key));
  return (
    <div className="overflow-hidden rounded-xl ring-1 ring-zinc-200 dark:ring-white/10">
      <div className="grid grid-cols-[100px_1fr_28px_1fr] px-3 py-2 text-[11px] font-medium tracking-wide text-zinc-400 uppercase dark:text-white/40">
        <span />
        <span>Сега</span>
        <span />
        <span>Става</span>
      </div>
      {visible.map((r, idx) => {
        const group = CUSTOMER.has(r.key) ? "Клиент" : "Адрес";
        const firstOfGroup = idx === 0 || (CUSTOMER.has(visible[idx - 1].key) ? "Клиент" : "Адрес") !== group;
        return [
          firstOfGroup && hasBoth && (
            <div
              key={`h-${group}`}
              className="border-t border-zinc-100 bg-zinc-50/60 px-3 pt-2.5 pb-1 text-[10.5px] font-semibold tracking-wider text-zinc-400 uppercase dark:border-white/[0.06] dark:bg-white/[0.025] dark:text-white/35"
            >
              {group === "Клиент" ? "Клиент" : "Адрес за доставка"}
            </div>
          ),
          <div key={r.key} className="grid grid-cols-[100px_1fr_28px_1fr] items-center border-t border-zinc-100 px-3 py-1.5 dark:border-white/[0.06]">
            <span className="text-xs text-zinc-400 dark:text-white/35">{r.label}</span>
            <span className={cn("pr-2 text-sm break-words", a[r.key] ? "text-zinc-500 dark:text-white/55" : "text-zinc-300 dark:text-white/25")}>{a[r.key] || "—"}</span>
            <ArrowRight className="size-3.5 text-zinc-200 dark:text-white/15" />
            <span className={cn("px-1.5 py-1 text-sm leading-snug break-words", a[r.key] ? "text-zinc-600 dark:text-white/60" : "text-zinc-300 dark:text-white/25")}>{a[r.key] || "—"}</span>
          </div>,
        ];
      })}
      <button
        type="button"
        onClick={() => setAllRows((v) => !v)}
        className="w-full border-t border-zinc-100 px-3 py-1.5 text-left text-xs text-zinc-400 hover:text-zinc-700 dark:border-white/[0.06] dark:text-white/40 dark:hover:text-white/80"
      >
        {allRows ? "Само адреса ▴" : `Всички полета (${rows.length}) ▾`}
      </button>
    </div>
  );
}

export function Kbd({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return <kbd className={cn("ml-1 rounded px-1 font-mono text-[10px]", dark ? "bg-white/20" : "bg-zinc-100 text-zinc-500 dark:bg-white/10 dark:text-white/60")}>{children}</kbd>;
}

/** What Мапи verified: shown for every address, fine ones too, as proof it was really checked. Folded: one line, opens on click. */
export function CheckList({ checks, className, dark, folded }: { checks: AddressCheckItem[]; className?: string; dark?: boolean; folded?: boolean }) {
  const [open, setOpen] = useState(!folded);
  const sorted = [...checks].sort((a, b) => Number(a.ok) - Number(b.ok));
  const good = checks.filter((c) => c.ok).length;
  const bad = checks.length - good;
  return (
    <div className={cn("rounded-xl px-3.5 py-2.5", dark ? "bg-white/[0.05]" : "bg-zinc-50 dark:bg-white/[0.04]", className)}>
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 text-left">
        <span className={cn("text-[11px] font-medium tracking-wide uppercase", dark ? "text-teal-200/70" : "text-teal-700 dark:text-teal-200/70")}>Какво провери Мапи</span>
        <span className={cn("text-xs", dark ? "text-white/50" : "text-zinc-500 dark:text-white/50")}>
          <span className="text-emerald-600 dark:text-emerald-400">✓ {good}</span>
          {bad > 0 && <span className="ml-1.5 text-rose-500 dark:text-rose-400">✗ {bad}</span>}
        </span>
        <span className={cn("ml-auto text-xs", dark ? "text-white/40" : "text-zinc-400 dark:text-white/40")}>{open ? "Скрий ▴" : "Виж ▾"}</span>
      </button>
      {open && (
        <ul className="mt-2 grid gap-x-6 gap-y-1.5 md:grid-cols-2">
          {sorted.map((c, i) => (
            <li key={i} className={cn("flex items-start gap-2 text-[13px] leading-snug", dark ? "text-white/75" : "text-zinc-600 dark:text-white/70")}>
              {c.ok ? <CircleCheck className="mt-px size-4 shrink-0 text-emerald-500" /> : <CircleX className="mt-px size-4 shrink-0 text-rose-500" />}
              {c.note}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const COUNTRY: Record<string, string> = { BG: "Bulgaria", GR: "Greece", CZ: "Czechia", SK: "Slovakia", PL: "Poland", HU: "Hungary", HR: "Croatia", LT: "Lithuania", IT: "Italy", RO: "Romania", SI: "Slovenia", AT: "Austria", DE: "Germany" };
export const mapQuery = (a: AddressFields) =>
  [a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(" "), a.province, COUNTRY[a.countryCode] ?? a.countryCode].filter((x) => x && x.trim()).join(", ");

/**
 * A small Google Maps view of the address (the public embed, no key): where Google puts it, so the
 * team can see the street exists. The browser asks Google directly; nothing goes through the app.
 */
type Spot = { lat: number; lon: number; label: string; precise: boolean } | null;

export function MapPreview({ now, fix, className, look = "google" }: { now: AddressFields; fix: AddressFields | null; className?: string; look?: "mapcho" | "google" }) {
  const differs = !!fix && mapQuery(fix) !== mapQuery(now);
  const [which, setWhich] = useState<"fix" | "now">("fix");
  const shown = differs && which === "fix" ? fix! : now;
  const q = mapQuery(shown);
  // Мапи's own map: where OpenStreetMap puts the address (asked through the app, remembered).
  const [spots, setSpots] = useState<Record<string, Spot | "none">>({});
  const spot = spots[q];
  useEffect(() => {
    if (look !== "mapcho" || spot !== undefined) return;
    let live = true;
    void locateAddress(shown).then((r) => live && setSpots((m) => ({ ...m, [q]: r.ok && r.spot ? r.spot : "none" })));
    return () => {
      live = false;
    };
  }, [look, q, shown, spot]);
  return (
    <div className={cn("flex flex-col overflow-hidden rounded-2xl bg-white/[0.06] ring-1 ring-white/10", className)}>
      <div className="flex shrink-0 items-center gap-1 px-2.5 py-1.5 text-[11.5px] text-white/70">
        <MapPin className="size-3.5 text-rose-300" />
        <span className="mr-auto font-medium text-white/85">{look === "mapcho" ? "Карта" : "Google Maps"}</span>
        {differs &&
          (["fix", "now"] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWhich(w)}
              className={cn("rounded-md px-1.5 py-0.5 transition", which === w ? "bg-white/15 text-white" : "hover:bg-white/10")}
            >
              {w === "fix" ? "Предложение" : "Сега"}
            </button>
          ))}
      </div>
      {look === "mapcho" ? (
        spot && spot !== "none" ? (
          <MapchoMap lat={spot.lat} lon={spot.lon} label={spot.label} precise={spot.precise} className="min-h-52 w-full flex-1 bg-[#0d2322]" />
        ) : (
          <div className="flex min-h-52 w-full flex-1 flex-col items-center justify-center gap-2 bg-[#0d2322] text-sm text-white/60">
            {spot === "none" ? (
              <>
                <MapPin className="size-6 text-amber-300" />
                Не намерих адреса на картата. Виж го в Google с „Отвори“.
              </>
            ) : (
              <>
                <Loader2 className="size-5 animate-spin text-teal-300" />
                Търся адреса…
              </>
            )}
          </div>
        )
      ) : (
      <iframe
        key={q}
        title={`Карта: ${q}`}
        src={`https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=16&output=embed`}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
        className="block min-h-52 w-full flex-1 border-0 bg-zinc-800"
      />
      )}
      <div className="flex shrink-0 items-center justify-between gap-3 px-3.5 py-2.5">
        <span className="min-w-0">
          <span className="block text-[11px] tracking-wide text-white/45 uppercase">{differs && which === "fix" ? "Търсен адрес · предложението на Мапи" : "Търсен адрес · както е в Shopify"}</span>
          <span className="block text-[15px] leading-snug font-medium text-white" title={q}>
            {q}
          </span>
        </span>
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-[13px] text-teal-100 hover:bg-white/20 hover:text-white"
        >
          {look === "mapcho" ? "Отвори в Google" : "Отвори"} <ExternalLink className="size-3.5" />
        </a>
      </div>
    </div>
  );
}

type Summary = Awaited<ReturnType<typeof loadOrderSummary>> extends infer R ? (R extends { ok: true; summary: infer S } ? S : never) : never;

const money = (amount: string | number, currency: string) =>
  new Intl.NumberFormat("bg-BG", { style: "currency", currency, maximumFractionDigits: 2 }).format(Number(amount));
const FINANCIAL: Record<string, string> = {
  PAID: "Платена",
  PENDING: "Чака плащане",
  AUTHORIZED: "Авторизирана",
  PARTIALLY_PAID: "Частично платена",
  REFUNDED: "Върната сума",
  PARTIALLY_REFUNDED: "Частично върната",
  VOIDED: "Анулирано плащане",
};
const payment = (s: NonNullable<Summary>) =>
  s.gateways.some((g) => /cash|\bcod\b|наложен|consegna|contrassegno|dobírk|dobierk|pobrani|utánvét|pouzeć|pouzec|ramburs|išperk|αντικαταβολ|nachnahme|povzet/i.test(g)) ? "Наложен платеж" : s.gateways[0] ? s.gateways[0].replace(/_/g, " ") : null;

/** The order in one line (items, total, payment); opens to the items. Read from Shopify, nothing written. */
export function OrderStrip({ it }: { it: MapchoItem }) {
  const [data, setData] = useState<Summary | "error" | undefined>(undefined);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    void loadOrderSummary(it.id).then((r) => live && setData(r.ok ? r.summary : "error"));
    return () => {
      live = false;
    };
  }, [it.id]);
  if (data === null) return null; // test orders
  const s = data && data !== "error" ? data : null;
  const count = s?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  const pay = s && payment(s);
  return (
    <div className="border-b border-zinc-100 px-5 py-2 dark:border-white/10">
      <button type="button" onClick={() => s && setOpen((v) => !v)} className="flex w-full items-center gap-2 text-left text-[13px] text-zinc-600 dark:text-white/65">
        <ShoppingBag className="size-3.5 shrink-0 text-zinc-400 dark:text-white/40" />
        {data === undefined ? (
          <span className="text-zinc-400 dark:text-white/35">Зареждам поръчката…</span>
        ) : !s ? (
          <span className="text-zinc-400 dark:text-white/35">Не успях да заредя поръчката от Shopify</span>
        ) : (
          <>
            <span className="font-semibold text-zinc-900 dark:text-white">{money(s.total.amount, s.total.currencyCode)}</span>
            <span className="text-zinc-300 dark:text-white/20">·</span>
            <span>{plural(count, "артикул", "артикула")}</span>
            {pay && (
              <>
                <span className="text-zinc-300 dark:text-white/20">·</span>
                <span className={cn(pay === "Наложен платеж" && "font-medium text-amber-700 dark:text-amber-200")}>{pay}</span>
              </>
            )}
            {s.financial && FINANCIAL[s.financial] && pay !== "Наложен платеж" && (
              <>
                <span className="text-zinc-300 dark:text-white/20">·</span>
                <span>{FINANCIAL[s.financial]}</span>
              </>
            )}
            {!open && s.items[0] && <span className="ml-1 min-w-0 flex-1 truncate text-zinc-400 dark:text-white/35">{s.items.map((i) => i.title).join(", ")}</span>}
            <span className="ml-auto shrink-0 text-xs text-zinc-400 dark:text-white/40">{open ? "Скрий ▴" : "Артикули ▾"}</span>
          </>
        )}
      </button>
      {open && s && (
        <div className="mt-2 mb-1 space-y-1.5">
          {s.items.map((i, k) => (
            <div key={k} className="flex items-center gap-3">
              {i.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={i.image} alt="" className="size-10 shrink-0 rounded-md bg-white object-cover ring-1 ring-zinc-200 dark:ring-white/10" />
              ) : (
                <span className="size-10 shrink-0 rounded-md bg-zinc-100 dark:bg-white/5" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-zinc-800 dark:text-white/90">{i.title}</span>
                <span className="block truncate text-xs text-zinc-500 dark:text-white/45">{[i.variant, i.sku].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="shrink-0 text-[13px] text-zinc-500 tabular-nums dark:text-white/55">
                {i.quantity} × {money(i.price, i.currency)}
              </span>
            </div>
          ))}
          <p className="pt-1 text-xs text-zinc-500 dark:text-white/45">
            {[s.shipping && `Доставка: ${s.shipping}`, s.customerOrders && s.customerOrders > 1 ? `${s.customerOrders}-та поръчка на клиента` : s.customerOrders === 1 ? "Първа поръчка на клиента" : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {s.note && <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:bg-amber-400/10 dark:text-amber-100">Бележка: {s.note}</p>}
        </div>
      )}
    </div>
  );
}
