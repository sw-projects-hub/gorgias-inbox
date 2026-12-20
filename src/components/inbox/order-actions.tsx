"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, ChevronDown, Loader2, MapPin, Minus, PenLine, Plus, Repeat, StickyNote, Tag, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  cancelShopifyOrder,
  commitLineEdit,
  loadVariants,
  previewLineEdit,
  saveOrderContact,
  saveOrderNoteTags,
} from "@/app/(app)/inbox/order-actions";
import type { Money, ShopAddress } from "@/lib/shopify/orders";
import type { EditPreview, VariantOption } from "@/lib/shopify/order-edit";

/** What the order card hands to its edit controls (plain data from the server component). */
export interface EditableOrder {
  shopId: string;
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  note: string | null;
  tags: string[];
  address: ShopAddress | null;
  cancelled: boolean;
  /** Something has shipped already: item edits are off and address changes may not reach the courier. */
  shipped: boolean;
  paid: boolean;
  /** The conversation, shown beside the form. */
  thread: ThreadMessage[];
  subject: string | null;
  customerName: string;
}

export interface ThreadMessage {
  id: string;
  inbound: boolean;
  author: string;
  at: string;
  body: string;
}

export interface EditableLine {
  id: string;
  title: string;
  variantTitle: string | null;
  quantity: number;
  unfulfilled: number;
  productId: string | null;
  variantId: string | null;
  image: string | null;
  price: Money;
}

const money = (m: { amount: string | number; currencyCode: string }) =>
  new Intl.NumberFormat("bg-BG", { style: "currency", currency: m.currencyCode, maximumFractionDigits: 2 }).format(Number(m.amount));

function useSave() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const save = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, ok: string, done: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(ok);
      done();
      router.refresh();
    });
  return [save, pending] as const;
}

/* ───────────── Pop-up: conversation on the left, the form on the right ───────────── */

function EditorModal({ order, onClose, title, hint, children }: { order: EditableOrder; onClose: () => void; title: React.ReactNode; hint: React.ReactNode; children: React.ReactNode }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 md:h-[min(720px,86vh)] sm:max-w-[min(1100px,94vw)] md:flex-row">
        <ThreadPane order={order} />
        <div className="flex min-h-0 w-full flex-col md:w-[460px] md:shrink-0">
          <DialogHeader className="border-b px-5 pt-5 pb-3 pr-12">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{hint}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The conversation, read-only, so the agent can copy an address or check a size while editing. */
function ThreadPane({ order }: { order: EditableOrder }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, []);
  const lastIn = [...order.thread].reverse().find((m) => m.inbound)?.id;
  return (
    <div className="hidden min-h-0 min-w-0 flex-1 flex-col border-r bg-zinc-50/80 md:flex">
      <div className="border-b px-5 pt-5 pb-3">
        <div className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Разговор</div>
        <div className="truncate text-[14px] font-semibold">{order.thread.length ? (order.subject ?? order.customerName) : "Няма съобщения"}</div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {order.thread.map((m) => (
          <div
            key={m.id}
            className={cn(
              "rounded-xl border bg-background p-3.5 text-[13px] shadow-xs",
              !m.inbound && "ml-8 border-indigo-100 bg-indigo-50/50",
              m.id === lastIn && "ring-2 ring-indigo-200",
            )}
          >
            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[12px]">
              <span className="truncate font-semibold">{m.author}</span>
              <span className="shrink-0 text-muted-foreground">{m.at}</span>
            </div>
            <div className="leading-relaxed break-words whitespace-pre-line select-text">{m.body}</div>
          </div>
        ))}
        <div ref={end} />
      </div>
    </div>
  );
}

/* ───────────── The menu under the order ───────────── */

export function OrderActions({ order }: { order: EditableOrder }) {
  const [open, setOpen] = useState<null | "contact" | "note" | "cancel">(null);
  const close = () => setOpen(null);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="h-7 w-full justify-between text-[12px]">
            <span className="flex items-center gap-1.5">
              <PenLine className="size-3.5" /> Промени поръчката
            </span>
            <ChevronDown className="size-3.5 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuItem onSelect={() => setOpen("contact")}>
            <MapPin /> Адрес и контакти
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setOpen("note")}>
            <StickyNote /> Бележка и тагове
          </DropdownMenuItem>
          {!order.cancelled && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setOpen("cancel")}>
                <Ban /> Откажи поръчката
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {open === "contact" && <ContactDialog order={order} onClose={close} />}
      {open === "note" && <NoteTagsDialog order={order} onClose={close} />}
      {open === "cancel" && <CancelDialog order={order} onClose={close} />}
    </>
  );
}

function ShippedWarning({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-md bg-amber-50 p-2.5 text-[12px] text-amber-900">
      <TriangleAlert className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

function Field({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("space-y-1", className)}>
      <Label className="text-[12px] text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

/* ───────────── Address & contacts ───────────── */

const COUNTRIES = ["BG", "RO", "GR", "HR", "HU", "CZ", "SK", "PL", "SI", "RS", "IT", "AT", "DE", "FR", "ES", "PT", "NL", "BE", "LT", "LV", "EE", "IE", "DK", "SE", "FI", "CY", "MT", "LU", "GB", "CH", "NO", "MK", "AL", "BA", "ME", "TR", "US"];
const countryName = (() => {
  let names: Intl.DisplayNames | null = null;
  return (code: string) => {
    names ??= new Intl.DisplayNames(["bg"], { type: "region" });
    return names.of(code) ?? code;
  };
})();

function ContactDialog({ order, onClose }: { order: EditableOrder; onClose: () => void }) {
  const a = order.address;
  const [save, pending] = useSave();
  const [email, setEmail] = useState(order.email ?? "");
  const [phone, setPhone] = useState(order.phone ?? "");
  const [addr, setAddr] = useState({
    firstName: a?.firstName ?? "",
    lastName: a?.lastName ?? "",
    company: a?.company ?? "",
    address1: a?.address1 ?? "",
    address2: a?.address2 ?? "",
    city: a?.city ?? "",
    zip: a?.zip ?? "",
    provinceCode: a?.provinceCode ?? "",
    countryCode: a?.countryCodeV2 ?? "BG",
    phone: a?.phone ?? "",
  });
  const set = (k: keyof typeof addr) => (e: React.ChangeEvent<HTMLInputElement>) => setAddr({ ...addr, [k]: e.target.value });
  const countries = COUNTRIES.includes(addr.countryCode) ? COUNTRIES : [addr.countryCode, ...COUNTRIES];
  const addressChanged =
    !a ||
    (Object.keys(addr) as (keyof typeof addr)[]).some((k) => (k === "countryCode" ? a.countryCodeV2 ?? "" : (a[k] ?? "")) !== addr[k]);

  return (
    <EditorModal order={order} onClose={onClose} title={<>Адрес и контакти · {order.name}</>} hint={<>Промените се записват директно в Shopify.</>}>
        <div className="space-y-3">
          {order.shipped && (
            <ShippedWarning>Поръчката вече е изпратена. Новият адрес ще се запише в Shopify, но няма да стигне до куриера сам — свържи се с тях.</ShippedWarning>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Имейл на поръчката">
              <Input value={email} onChange={(e) => setEmail(e.target.value)} type="email" />
            </Field>
            <Field label="Телефон на поръчката">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" />
            </Field>
          </div>
          <div className="space-y-3 rounded-lg border p-3">
            <div className="text-[12px] font-semibold">Адрес за доставка</div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Име">
                <Input value={addr.firstName} onChange={set("firstName")} />
              </Field>
              <Field label="Фамилия">
                <Input value={addr.lastName} onChange={set("lastName")} />
              </Field>
              <Field label="Адрес / офис на куриер" className="col-span-2">
                <Input value={addr.address1} onChange={set("address1")} />
              </Field>
              <Field label="Апартамент, етаж, вход" className="col-span-2">
                <Input value={addr.address2} onChange={set("address2")} />
              </Field>
              <Field label="Град">
                <Input value={addr.city} onChange={set("city")} />
              </Field>
              <Field label="Пощенски код">
                <Input value={addr.zip} onChange={set("zip")} />
              </Field>
              <Field label="Държава">
                <Select value={addr.countryCode} onValueChange={(v) => setAddr({ ...addr, countryCode: v, provinceCode: v === a?.countryCodeV2 ? addr.provinceCode : "" })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {countries.map((c) => (
                      <SelectItem key={c} value={c}>
                        {countryName(c)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Телефон за доставка">
                <Input value={addr.phone} onChange={set("phone")} type="tel" />
              </Field>
              <Field label="Фирма" className="col-span-2">
                <Input value={addr.company} onChange={set("company")} />
              </Field>
            </div>
          </div>
        </div>
        <div className="sticky bottom-0 -mx-5 -mb-4 flex justify-end gap-2 border-t bg-background px-5 py-3">
          <Button variant="ghost" onClick={onClose}>
            Откажи
          </Button>
          <Button
            disabled={pending}
            onClick={() =>
              save(
                () => saveOrderContact(order.shopId, order.id, { email, phone, shippingAddress: addressChanged ? addr : null }),
                `${order.name}: адресът и контактите са обновени`,
                onClose,
              )
            }
          >
            {pending && <Loader2 className="animate-spin" />} Запази в Shopify
          </Button>
        </div>
    </EditorModal>
  );
}

/* ───────────── Note & tags ───────────── */

function NoteTagsDialog({ order, onClose }: { order: EditableOrder; onClose: () => void }) {
  const [save, pending] = useSave();
  const [note, setNote] = useState(order.note ?? "");
  const [tags, setTags] = useState(order.tags);
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const next = raw.split(",").map((t) => t.trim()).filter((t) => t && !tags.includes(t));
    if (next.length) setTags([...tags, ...next]);
    setDraft("");
  };
  return (
    <EditorModal order={order} onClose={onClose} title={<>Бележка и тагове · {order.name}</>} hint={<>Бележката се вижда в Shopify от екипа и склада, не от клиента.</>}>
        <div className="space-y-3">
          <Field label="Бележка">
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} placeholder="Напр. Клиентът поиска размер L вместо M" />
          </Field>
          <Field label="Тагове">
            <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring/30">
              {tags.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-0.5 text-[12px]">
                  {t}
                  <button type="button" onClick={() => setTags(tags.filter((x) => x !== t))} className="text-muted-foreground hover:text-foreground" aria-label={`Махни ${t}`}>
                    <X className="size-3" />
                  </button>
                </span>
              ))}
              <input
                value={draft}
                onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value) : setDraft(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    add(draft);
                  } else if (e.key === "Backspace" && !draft && tags.length) setTags(tags.slice(0, -1));
                }}
                onBlur={() => draft && add(draft)}
                placeholder={tags.length ? "" : "Напиши таг и Enter"}
                className="min-w-24 flex-1 bg-transparent text-[13px] outline-none"
              />
            </div>
          </Field>
        </div>
        <div className="sticky bottom-0 -mx-5 -mb-4 flex justify-end gap-2 border-t bg-background px-5 py-3">
          <Button variant="ghost" onClick={onClose}>
            Откажи
          </Button>
          <Button
            disabled={pending}
            onClick={() => save(() => saveOrderNoteTags(order.shopId, order.id, note, draft.trim() ? [...tags, draft] : tags), `${order.name}: бележката и таговете са записани`, onClose)}
          >
            {pending && <Loader2 className="animate-spin" />} Запази в Shopify
          </Button>
        </div>
    </EditorModal>
  );
}

/* ───────────── Cancel ───────────── */

const REASONS = [
  ["CUSTOMER", "Клиентът се отказа"],
  ["INVENTORY", "Няма наличност"],
  ["STAFF", "Грешка на екипа"],
  ["DECLINED", "Отказано плащане"],
  ["FRAUD", "Измама"],
  ["OTHER", "Друго"],
] as const;

function CancelDialog({ order, onClose }: { order: EditableOrder; onClose: () => void }) {
  const [save, pending] = useSave();
  const [reason, setReason] = useState<(typeof REASONS)[number][0]>("CUSTOMER");
  const [restock, setRestock] = useState(true);
  const [notify, setNotify] = useState(false);
  const [refund, setRefund] = useState(order.paid);
  const [note, setNote] = useState("");
  return (
    <EditorModal order={order} onClose={onClose} title={<>Откажи {order.name}?</>} hint={<>Отказът е окончателен: поръчката не може да се върне след това.</>}>
        <div className="space-y-3">
          {order.shipped && <ShippedWarning>Поръчката вече е изпратена. Shopify може да откаже, ако пратката не може да се анулира.</ShippedWarning>}
          <Field label="Причина">
            <Select value={reason} onValueChange={(v) => setReason(v as typeof reason)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REASONS.map(([v, l]) => (
                  <SelectItem key={v} value={v}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="space-y-2.5">
            <Toggle checked={restock} onChange={setRestock} label="Върни продуктите в наличност" />
            {order.paid && <Toggle checked={refund} onChange={setRefund} label="Възстанови парите на клиента" hint="Към картата или метода, с който е платил" />}
            <Toggle checked={notify} onChange={setNotify} label="Изпрати имейл на клиента за отказа" />
          </div>
          <Field label="Вътрешна бележка (по желание)">
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Напр. Отказа по имейл" />
          </Field>
        </div>
        <div className="sticky bottom-0 -mx-5 -mb-4 flex justify-end gap-2 border-t bg-background px-5 py-3">
          <Button variant="ghost" onClick={onClose}>
            Назад
          </Button>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() => save(() => cancelShopifyOrder(order.shopId, order.id, { reason, restock, notify, refund, staffNote: note }), `${order.name} е отказана`, onClose)}
          >
            {pending && <Loader2 className="animate-spin" />} Да, откажи {order.name}
          </Button>
        </div>
    </EditorModal>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5" />
      <span className="text-[13px] leading-tight">
        {label}
        {hint && <span className="block text-[11.5px] text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

/* ───────────── Swap size / colour, change quantity ───────────── */

export function LineEditButton({ order, line }: { order: EditableOrder; line: EditableLine }) {
  const [open, setOpen] = useState(false);
  const blocked = order.cancelled ? "Поръчката е отказана" : line.unfulfilled === 0 ? "Изпратен е — не може да се сменя" : null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={!!blocked}
        title={blocked ?? "Смени размер, цвят или бройка"}
        className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium text-indigo-600 opacity-0 transition-opacity group-hover/line:opacity-100 hover:bg-indigo-50 focus-visible:opacity-100 disabled:hidden"
      >
        <Repeat className="size-3" /> Смени
      </button>
      {open && <LineDialog order={order} line={line} onClose={() => setOpen(false)} />}
    </>
  );
}

type Loaded = { title: string; variants: VariantOption[] };

function LineDialog({ order, line, onClose }: { order: EditableOrder; line: EditableLine; onClose: () => void }) {
  const [save, pending] = useSave();
  const [data, setData] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [qty, setQty] = useState(line.quantity);
  const [restock, setRestock] = useState(true);
  const [notify, setNotify] = useState(false);
  const [preview, setPreview] = useState<{ key: string; result: EditPreview | { error: string } } | null>(null);

  useEffect(() => {
    if (!line.productId) return;
    let alive = true;
    loadVariants(order.shopId, line.productId).then((r) => {
      if (!alive) return;
      if (!r.ok) return setLoadError(r.error);
      setData(r.data);
      const current = r.data.variants.find((v) => v.id === line.variantId);
      if (current) setChoice(Object.fromEntries(current.options.map((o) => [o.name, o.value])));
    });
    return () => {
      alive = false;
    };
  }, [order.shopId, line.productId, line.variantId]);

  const optionNames = useMemo(() => {
    const names: string[] = [];
    for (const v of data?.variants ?? []) for (const o of v.options) if (!names.includes(o.name)) names.push(o.name);
    // "Title" alone means the product has no real options.
    return names.filter((n) => !(n === "Title" && data?.variants.length === 1));
  }, [data]);
  const valuesOf = (name: string) => [...new Set((data?.variants ?? []).flatMap((v) => v.options.filter((o) => o.name === name).map((o) => o.value)))];
  const match = (c: Record<string, string>) => data?.variants.find((v) => v.options.every((o) => c[o.name] === o.value)) ?? null;
  const selected = match(choice);
  const changed = (selected && selected.id !== line.variantId) || qty !== line.quantity;
  const key = `${selected?.id}|${qty}|${restock}`;

  // Ask Shopify for the new totals once the choice settles (nothing is saved by this).
  useEffect(() => {
    if (!changed || !selected) return;
    let alive = true;
    const t = setTimeout(async () => {
      const r = await previewLineEdit(order.shopId, order.id, {
        lineItemId: line.id,
        variantId: selected.id === line.variantId ? null : selected.id,
        quantity: qty,
        restock,
      });
      if (alive) setPreview({ key, result: r.ok ? r.data : { error: r.error } });
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [changed, selected, qty, restock, key, order.shopId, order.id, line.id, line.variantId]);

  const current = preview?.key === key ? preview.result : null;
  const ready = current && "calculatedOrderId" in current ? current : null;
  const diff = ready ? Number(ready.total.amount) - Number(ready.originalTotal.amount) : 0;
  const outstanding = ready ? Number(ready.outstanding.amount) : 0;

  return (
    <EditorModal order={order} onClose={onClose} title={<>Смени продукт · {order.name}</>} hint={<>Сменяш размер, цвят или бройка. Shopify преизчислява сумата преди да запишеш.</>}>

        <div className="flex gap-3 rounded-lg border bg-muted/30 p-2.5">
          {selected?.image || line.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- Shopify CDN, already resized
            <img src={selected?.image ?? line.image!} alt="" className="size-14 shrink-0 rounded-md border object-cover" />
          ) : null}
          <div className="min-w-0 text-[13px] leading-snug">
            <div className="font-medium">{line.title}</div>
            <div className="text-muted-foreground">
              Сега: {line.variantTitle ? `${line.variantTitle} · ` : ""}{line.quantity} бр. × {money(line.price)}
            </div>
          </div>
        </div>

        {!line.productId ? (
          <p className="text-[13px] text-muted-foreground">Продуктът вече го няма в магазина, затова не може да се сменя.</p>
        ) : loadError ? (
          <p className="rounded-md bg-red-50 p-2.5 text-[12px] text-red-800">{loadError}</p>
        ) : !data ? (
          <div className="flex items-center gap-2 py-6 text-[13px] text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Зареждам вариантите…
          </div>
        ) : (
          <div className="space-y-3">
            {optionNames.map((name) => (
              <div key={name} className="space-y-1.5">
                <div className="text-[12px] font-medium text-muted-foreground">{name}</div>
                <div className="flex flex-wrap gap-1.5">
                  {valuesOf(name).map((value) => {
                    const v = match({ ...choice, [name]: value });
                    const active = choice[name] === value;
                    const out = !v || !v.available;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setChoice({ ...choice, [name]: value })}
                        className={cn(
                          "min-w-10 rounded-md border px-2.5 py-1.5 text-[12.5px] transition-colors",
                          active ? "border-indigo-500 bg-indigo-50 font-medium text-indigo-900 ring-1 ring-indigo-300" : "hover:bg-muted",
                          out && !active && "text-muted-foreground line-through decoration-muted-foreground/60",
                        )}
                        title={!v ? "Няма такава комбинация" : v.stock !== null ? `${v.stock} бр. в наличност` : undefined}
                      >
                        {value}
                        {v && v.stock !== null && v.stock <= 3 && v.stock > 0 && <span className="ml-1 text-[10.5px] text-amber-700">{v.stock}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {selected ? (
              <div className="text-[12px] text-muted-foreground">
                {optionNames.length ? (
                  <>
                    Избрано: <b className="font-medium text-foreground">{selected.title}</b>
                  </>
                ) : (
                  "Продуктът няма размери и цветове"
                )} · {money({ amount: selected.price, currencyCode: line.price.currencyCode })}
                {selected.stock !== null && <> · {selected.stock > 0 ? `${selected.stock} бр. в наличност` : <span className="text-red-700">няма наличност</span>}</>}
              </div>
            ) : (
              <div className="text-[12px] text-red-700">Тази комбинация не съществува.</div>
            )}

            <div className="flex items-center gap-3">
              <span className="text-[12px] font-medium text-muted-foreground">Бройка</span>
              <div className="flex items-center rounded-md border">
                <button type="button" className="flex size-8 items-center justify-center hover:bg-muted disabled:opacity-40" onClick={() => setQty(Math.max(0, qty - 1))} disabled={qty === 0} aria-label="По-малко">
                  <Minus className="size-3.5" />
                </button>
                <span className="w-8 text-center text-[13px] tabular-nums">{qty}</span>
                <button type="button" className="flex size-8 items-center justify-center hover:bg-muted" onClick={() => setQty(Math.min(99, qty + 1))} aria-label="Повече">
                  <Plus className="size-3.5" />
                </button>
              </div>
              {qty === 0 && <span className="text-[12px] text-red-700">Продуктът ще се махне от поръчката</span>}
            </div>

            <div className="space-y-2">
              <Toggle checked={restock} onChange={setRestock} label="Върни стария продукт в наличност" />
              <Toggle checked={notify} onChange={setNotify} label="Изпрати имейл на клиента за промяната" />
            </div>

            {changed && selected && (
              <div className="rounded-lg border p-2.5 text-[12.5px]">
                {!current ? (
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> Изчислявам новата сума…
                  </span>
                ) : "error" in current ? (
                  <span className="text-red-800">{current.error}</span>
                ) : (
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Сума преди</span>
                      <span className="tabular-nums">{money(current.originalTotal)}</span>
                    </div>
                    <div className="flex justify-between font-medium">
                      <span>Нова сума</span>
                      <span className="tabular-nums">
                        {money(current.total)}
                        {diff !== 0 && (
                          <span className={cn("ml-1.5 text-[11.5px]", diff > 0 ? "text-amber-700" : "text-emerald-700")}>
                            ({diff > 0 ? "+" : "−"}
                            {money({ amount: Math.abs(diff), currencyCode: current.total.currencyCode })})
                          </span>
                        )}
                      </span>
                    </div>
                    {order.paid && outstanding !== 0 && (
                      <div className={cn("text-[11.5px]", outstanding > 0 ? "text-amber-700" : "text-emerald-700")}>
                        {outstanding > 0
                          ? `Клиентът ще дължи още ${money(current.outstanding)}`
                          : `За връщане на клиента: ${money({ amount: -outstanding, currencyCode: current.outstanding.currencyCode })}`}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="sticky bottom-0 -mx-5 -mb-4 flex justify-end gap-2 border-t bg-background px-5 py-3">
          <Button variant="ghost" onClick={onClose}>
            Откажи
          </Button>
          <Button
            disabled={!ready || pending}
            onClick={() =>
              ready &&
              save(() => commitLineEdit(order.shopId, ready.calculatedOrderId, notify), `${order.name}: продуктът е сменен`, onClose)
            }
          >
            {pending && <Loader2 className="animate-spin" />} Запази в Shopify
          </Button>
        </div>
    </EditorModal>
  );
}

/** Tags on the card (read-only; edited in the dialog). */
export function OrderTags({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Tag className="size-3 text-muted-foreground" />
      {tags.map((t) => (
        <span key={t} className="rounded bg-zinc-100 px-1.5 py-px text-[10.5px] text-zinc-700">
          {t}
        </span>
      ))}
    </div>
  );
}
