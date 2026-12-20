"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Camera, Check, CheckCircle2, Globe, Loader2, Lock, MapPin, Minus, PackageOpen, Plus, RefreshCw, Truck, Wallet, X } from "lucide-react";
import type { ReturnLine } from "@/db/schema";
import { FORM_LANGS, LANG_NAMES, fill, type FormDict, type FormLang } from "@/lib/returns/i18n";
import { REASONS, needsPhoto, storePays, type Reason } from "@/lib/returns/rules";
import type { VariantChoice } from "@/lib/returns/service";
import { cn } from "@/lib/utils";

type Pick = { qty: number; reason: Reason | null; note: string; action: "refund" | "exchange"; variantId: string | null };
type Photo = { lineId: string; file: File; url: string };

const STEPS = ["stepItems", "stepDetails", "stepShipping", "stepConfirm"] as const;

export function ReturnForm(props: {
  token: string;
  initialLang: FormLang;
  dicts: Record<FormLang, FormDict>;
  days: number;
  closed: "already" | "expired" | "closed" | null;
  number: string;
  test: boolean;
  store: { name: string; color: string };
  order: { name: string; customer: string; currency: string };
  deliveredAt: string | null;
  deadline: string | null;
  lines: ReturnLine[];
  options: Record<string, VariantChoice[]>;
}) {
  const [lang, setLang] = useState<FormLang>(props.initialLang);
  const t = props.dicts[lang];
  const [step, setStep] = useState(0);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [shipping, setShipping] = useState<{ method: "locker" | "courier" | null; address: string; phone: string; date: string }>({ method: null, address: "", phone: "", date: "" });
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [dir, setDir] = useState<1 | -1>(1);

  const date = (iso: string) => new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { day: "numeric", month: "long" }).format(new Date(iso));
  const money = (a: string, q = 1) => new Intl.NumberFormat(lang === "en" ? "en-GB" : lang, { style: "currency", currency: props.order.currency }).format(Number(a) * q);
  const accent = props.store.color;

  const chosen = props.lines.filter((l) => picks[l.id]);
  const storeCovers = chosen.some((l) => picks[l.id].reason && storePays(picks[l.id].reason!));

  const toggle = (l: ReturnLine) =>
    setPicks((p) => {
      const next = { ...p };
      if (next[l.id]) delete next[l.id];
      else next[l.id] = { qty: 1, reason: null, note: "", action: "refund", variantId: null };
      return next;
    });
  const patch = (id: string, v: Partial<Pick>) => setPicks((p) => ({ ...p, [id]: { ...p[id], ...v } }));

  /** What's missing on the current step, in the customer's language, or null. */
  const problem = useMemo(() => {
    if (step === 0) return chosen.length ? null : t.errPick;
    if (step === 1) {
      for (const l of chosen) {
        const p = picks[l.id];
        if (!p.reason) return t.why;
        if (p.action === "exchange" && !p.variantId) return t.errVariant;
        if (needsPhoto(p.reason) && !photos.some((ph) => ph.lineId === l.id)) return t.errPhoto;
      }
      return null;
    }
    if (step === 2) {
      if (!shipping.method) return t.howBack;
      if (shipping.method === "courier" && (!shipping.address.trim() || !shipping.phone.trim())) return t.errCourier;
    }
    return null;
  }, [step, chosen, picks, photos, shipping, t]);

  const go = (d: 1 | -1) => {
    if (d === 1 && problem) return setError(problem);
    setError(null);
    setDir(d);
    setStep((s) => s + d);
    document.getElementById("rf-scroll")?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async () => {
    setSending(true);
    setError(null);
    const fd = new FormData();
    fd.set(
      "choice",
      JSON.stringify({
        items: chosen.map((l) => {
          const p = picks[l.id];
          const v = (props.options[l.productId ?? ""] ?? []).find((x) => x.id === p.variantId);
          return { lineId: l.id, quantity: p.qty, reason: p.reason, note: p.note || null, action: p.action, exchange: p.action === "exchange" && v ? { variantId: v.id, title: v.title } : null };
        }),
        shipping: { method: shipping.method, address: shipping.address || null, phone: shipping.phone || null, date: shipping.date || null },
        comment: comment || null,
      }),
    );
    for (const ph of photos) if (picks[ph.lineId]) fd.append(`photo:${ph.lineId}`, ph.file, ph.file.name);
    const res = await fetch(`/api/returns/${props.token}`, { method: "POST", body: fd }).catch(() => null);
    setSending(false);
    const j = (await res?.json().catch(() => null)) as { number?: string; error?: string } | null;
    if (res?.ok && j?.number) return setDone(j.number);
    const code = j?.error ?? "error";
    setError(code in t ? (t[code as keyof FormDict] as string) : code === "already" ? t.already : code === "expired" ? t.expired : "Error. Please try again.");
  };

  const closedText =
    props.closed === "already" ? t.already : props.closed === "expired" ? t.expired : props.closed === "closed" ? fill(t.closed, { days: props.days, date: props.deadline ? date(props.deadline) : "" }) : null;

  return (
    <div id="rf-scroll" className="h-dvh overflow-y-auto bg-zinc-50" style={{ ["--accent" as string]: accent }}>
      {props.test && <div className="bg-amber-400 py-1 text-center text-[12px] font-medium text-amber-950">ТЕСТ · фалшива поръчка, нищо не се праща наистина</div>}
      <div className="mx-auto max-w-xl px-4 pt-6 pb-16">
        {/* header */}
        <header className="mb-5 flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-2xl text-white shadow-lg" style={{ background: `linear-gradient(135deg, ${accent}, color-mix(in oklab, ${accent} 60%, black))` }}>
            <PackageOpen className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold">{props.store.name}</div>
            <div className="text-xs text-zinc-500">
              {t.title} · {t.orderLabel} {props.order.name}
            </div>
          </div>
          <label className="relative flex items-center gap-1 rounded-full border bg-white px-2.5 py-1 text-xs text-zinc-600 shadow-xs">
            <Globe className="size-3.5" />
            <select value={lang} onChange={(e) => setLang(e.target.value as FormLang)} className="appearance-none bg-transparent pr-1 outline-none" aria-label="Language">
              {FORM_LANGS.map((l) => (
                <option key={l} value={l}>
                  {LANG_NAMES[l]}
                </option>
              ))}
            </select>
          </label>
        </header>

        {done ? (
          <Done t={t} number={done} accent={accent} />
        ) : closedText ? (
          <div className="rounded-3xl border bg-white p-6 text-center shadow-sm">
            <Lock className="mx-auto mb-3 size-8 text-zinc-400" />
            <p className="text-sm text-zinc-700">{closedText}</p>
          </div>
        ) : (
          <>
            <div className="mb-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5">
              <h1 className="text-xl font-semibold tracking-tight">{fill(t.hello, { name: props.order.customer })}</h1>
              <p className="mt-1 text-sm text-zinc-600">{fill(t.intro, { order: props.order.name })}</p>
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-2.5 py-1 text-xs text-zinc-600">
                {props.deadline ? fill(t.until, { date: date(props.deadline) }) : t.notDelivered}
              </p>
            </div>

            {/* steps */}
            <ol className="mb-4 grid grid-cols-4 gap-1.5">
              {STEPS.map((s, i) => (
                <li key={s} className="min-w-0">
                  <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200">
                    <div className="h-full rounded-full transition-all duration-500" style={{ width: i < step ? "100%" : i === step ? "50%" : "0%", background: accent }} />
                  </div>
                  <div className={cn("mt-1 truncate text-[11px]", i === step ? "font-semibold text-zinc-900" : "text-zinc-400")}>{t[s]}</div>
                </li>
              ))}
            </ol>

            <div key={step} className={cn("animate-in fade-in duration-300", dir === 1 ? "slide-in-from-right-6" : "slide-in-from-left-6")}>
              {step === 0 && (
                <Section title={t.pickItems}>
                  {props.lines.map((l) => {
                    const p = picks[l.id];
                    return (
                      <div
                        key={l.id}
                        className={cn(
                          "flex items-center gap-3 rounded-2xl border bg-white p-3 transition",
                          !l.returnable ? "opacity-55" : p ? "border-[var(--accent)] ring-2 ring-[color-mix(in_oklab,var(--accent)_25%,transparent)]" : "hover:border-zinc-300",
                        )}
                      >
                        <button type="button" disabled={!l.returnable} onClick={() => toggle(l)} className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-not-allowed">
                          <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-md border-2 transition", p ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-zinc-300")}>
                            {p && <Check className="size-3.5" strokeWidth={3} />}
                          </span>
                          <Thumb src={l.image} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{l.title}</span>
                            <span className="block truncate text-xs text-zinc-500">
                              {l.variantTitle} · {money(l.price)}
                              {l.quantity > 1 ? ` · ×${l.quantity}` : ""}
                            </span>
                            {!l.returnable && <span className="mt-0.5 inline-block rounded bg-zinc-100 px-1.5 py-px text-[11px] text-zinc-500">{t.notReturnable}</span>}
                          </span>
                        </button>
                        {p && l.quantity > 1 && (
                          <div className="flex items-center gap-1 rounded-full bg-zinc-100 p-0.5">
                            <button type="button" aria-label="-" className="flex size-7 items-center justify-center rounded-full hover:bg-white" onClick={() => patch(l.id, { qty: Math.max(1, p.qty - 1) })}>
                              <Minus className="size-3.5" />
                            </button>
                            <span className="w-4 text-center text-sm tabular-nums">{p.qty}</span>
                            <button type="button" aria-label="+" className="flex size-7 items-center justify-center rounded-full hover:bg-white" onClick={() => patch(l.id, { qty: Math.min(l.quantity, p.qty + 1) })}>
                              <Plus className="size-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </Section>
              )}

              {step === 1 &&
                chosen.map((l) => {
                  const p = picks[l.id];
                  const variants = props.options[l.productId ?? ""] ?? [];
                  const mine = photos.filter((ph) => ph.lineId === l.id);
                  return (
                    <Section key={l.id} title={<span className="flex items-center gap-2"><Thumb src={l.image} small />{l.title}<span className="font-normal text-zinc-500">· {l.variantTitle}</span></span>}>
                      <div className="text-[13px] font-medium">{t.why}</div>
                      <div className="flex flex-wrap gap-1.5">
                        {REASONS.map((r) => (
                          <Chip key={r} on={p.reason === r} onClick={() => patch(l.id, { reason: r })}>
                            {t.reasons[r]}
                          </Chip>
                        ))}
                      </div>
                      <textarea
                        value={p.note}
                        onChange={(e) => patch(l.id, { note: e.target.value })}
                        placeholder={t.notePh}
                        rows={2}
                        className="w-full resize-none rounded-xl border bg-zinc-50 px-3 py-2 text-sm outline-none focus:border-[var(--accent)] focus:bg-white"
                      />
                      {p.reason && needsPhoto(p.reason) && (
                        <div>
                          <div className="mb-1.5 text-[13px] font-medium">{t.photos}</div>
                          <p className="mb-2 text-xs text-zinc-500">{t.photosNeeded}</p>
                          <div className="flex flex-wrap gap-2">
                            {mine.map((ph) => (
                              <div key={ph.url} className="relative">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={ph.url} alt="" className="size-20 rounded-xl object-cover ring-1 ring-black/10" />
                                <button
                                  type="button"
                                  aria-label="×"
                                  onClick={() => setPhotos((all) => all.filter((x) => x !== ph))}
                                  className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-zinc-900 text-white"
                                >
                                  <X className="size-3" />
                                </button>
                              </div>
                            ))}
                            {photos.length < 6 && <AddPhoto label={t.addPhoto} onAdd={(files) => setPhotos((all) => [...all, ...files.slice(0, 6 - all.length).map((file) => ({ lineId: l.id, file, url: URL.createObjectURL(file) }))])} />}
                          </div>
                        </div>
                      )}
                      <div className="text-[13px] font-medium">{t.want}</div>
                      <div className="grid grid-cols-2 gap-2">
                        <Option on={p.action === "refund"} onClick={() => patch(l.id, { action: "refund", variantId: null })} icon={<Wallet className="size-4" />} label={t.refund} />
                        <Option on={p.action === "exchange"} disabled={!variants.length} onClick={() => patch(l.id, { action: "exchange" })} icon={<RefreshCw className="size-4" />} label={t.exchange} />
                      </div>
                      {p.action === "exchange" && (
                        <div className="animate-in fade-in slide-in-from-top-1">
                          <div className="mb-1.5 text-[13px] font-medium">{t.pickVariant}</div>
                          <div className="flex flex-wrap gap-1.5">
                            {variants.map((v) => (
                              <Chip key={v.id} on={p.variantId === v.id} disabled={!v.available || v.title === l.variantTitle} onClick={() => patch(l.id, { variantId: v.id })}>
                                {v.title}
                                {!v.available && <span className="ml-1 text-[10px] opacity-70">· {t.soldOut}</span>}
                              </Chip>
                            ))}
                          </div>
                        </div>
                      )}
                    </Section>
                  );
                })}

              {step === 2 && (
                <Section title={t.howBack}>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Option big on={shipping.method === "locker"} onClick={() => setShipping((s) => ({ ...s, method: "locker" }))} icon={<MapPin className="size-5" />} label={t.locker} hint={t.lockerHint} />
                    <Option big on={shipping.method === "courier"} onClick={() => setShipping((s) => ({ ...s, method: "courier" }))} icon={<Truck className="size-5" />} label={t.courier} hint={t.courierHint} />
                  </div>
                  {shipping.method === "courier" && (
                    <div className="animate-in fade-in slide-in-from-top-1 space-y-2">
                      <Field label={t.address} value={shipping.address} onChange={(v) => setShipping((s) => ({ ...s, address: v }))} />
                      <div className="grid grid-cols-2 gap-2">
                        <Field label={t.phone} type="tel" value={shipping.phone} onChange={(v) => setShipping((s) => ({ ...s, phone: v }))} />
                        <Field label={t.date} type="date" value={shipping.date} onChange={(v) => setShipping((s) => ({ ...s, date: v }))} />
                      </div>
                    </div>
                  )}
                  <p className={cn("rounded-xl px-3 py-2 text-xs", storeCovers ? "bg-emerald-50 text-emerald-800" : "bg-zinc-100 text-zinc-600")}>{storeCovers ? t.wePay : t.youPay}</p>
                </Section>
              )}

              {step === 3 && (
                <Section title={t.summary}>
                  {chosen.map((l) => {
                    const p = picks[l.id];
                    const v = (props.options[l.productId ?? ""] ?? []).find((x) => x.id === p.variantId);
                    return (
                      <div key={l.id} className="flex items-center gap-3 rounded-2xl bg-zinc-50 p-2.5">
                        <Thumb src={l.image} />
                        <div className="min-w-0 flex-1 text-sm">
                          <div className="truncate font-medium">
                            {p.qty}× {l.title}
                          </div>
                          <div className="truncate text-xs text-zinc-500">
                            {p.reason ? t.reasons[p.reason] : ""} · {p.action === "exchange" ? `${t.exchange}: ${l.variantTitle} → ${v?.title}` : t.refund}
                          </div>
                        </div>
                        {p.action === "exchange" ? <RefreshCw className="size-4 text-zinc-400" /> : <Wallet className="size-4 text-zinc-400" />}
                      </div>
                    );
                  })}
                  <div className="flex items-center gap-2 rounded-2xl bg-zinc-50 p-3 text-sm">
                    {shipping.method === "courier" ? <Truck className="size-4 text-zinc-500" /> : <MapPin className="size-4 text-zinc-500" />}
                    <span className="min-w-0 flex-1">{shipping.method === "courier" ? `${t.courier}: ${shipping.address}` : t.locker}</span>
                  </div>
                  <p className={cn("rounded-xl px-3 py-2 text-xs", storeCovers ? "bg-emerald-50 text-emerald-800" : "bg-zinc-100 text-zinc-600")}>{storeCovers ? t.wePay : t.youPay}</p>
                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder={t.comment}
                    rows={2}
                    className="w-full resize-none rounded-xl border bg-zinc-50 px-3 py-2 text-sm outline-none focus:border-[var(--accent)] focus:bg-white"
                  />
                </Section>
              )}
            </div>

            {error && <p className="animate-in fade-in mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

            <div className="flex items-center gap-2">
              {step > 0 && (
                <button type="button" onClick={() => go(-1)} className="flex h-12 items-center gap-1.5 rounded-2xl border bg-white px-4 text-sm font-medium text-zinc-700 shadow-xs hover:bg-zinc-50">
                  <ArrowLeft className="size-4" /> {t.back}
                </button>
              )}
              <button
                type="button"
                disabled={sending}
                onClick={() => (step < 3 ? go(1) : void submit())}
                className={cn("flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold text-white shadow-lg transition active:scale-[0.99]", problem && step < 3 && "opacity-60")}
                style={{ background: `linear-gradient(135deg, ${accent}, color-mix(in oklab, ${accent} 65%, black))` }}
              >
                {sending ? <Loader2 className="size-4 animate-spin" /> : null}
                {step < 3 ? t.next : sending ? t.sending : t.send}
                {step < 3 && <ArrowRight className="size-4" />}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-4 space-y-3 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <h2 className="text-[15px] font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Thumb({ src, small }: { src: string | null; small?: boolean }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={cn("shrink-0 rounded-xl bg-zinc-100 object-cover", small ? "size-7 rounded-lg" : "size-14")} />
  ) : (
    <span className={cn("shrink-0 rounded-xl bg-zinc-100", small ? "size-7" : "size-14")} />
  );
}

function Chip({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1.5 text-[13px] transition",
        on ? "border-transparent bg-[var(--accent)] text-white shadow-sm" : "bg-white text-zinc-700 hover:border-zinc-300",
        disabled && "cursor-not-allowed opacity-40 line-through",
      )}
    >
      {children}
    </button>
  );
}

function Option({ on, disabled, onClick, icon, label, hint, big }: { on: boolean; disabled?: boolean; onClick: () => void; icon: React.ReactNode; label: string; hint?: string; big?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex items-center gap-2.5 rounded-2xl border bg-white text-left transition disabled:cursor-not-allowed disabled:opacity-40",
        big ? "p-3.5" : "p-3",
        on ? "border-[var(--accent)] ring-2 ring-[color-mix(in_oklab,var(--accent)_25%,transparent)]" : "hover:border-zinc-300",
      )}
    >
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", on ? "bg-[var(--accent)] text-white" : "bg-zinc-100 text-zinc-600")}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-zinc-500">{hint}</span>}
      </span>
    </button>
  );
}

function Field({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (v: string) => void; type?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-zinc-500">{label}</span>
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)} className="h-11 w-full rounded-xl border bg-zinc-50 px-3 text-sm outline-none focus:border-[var(--accent)] focus:bg-white" />
    </label>
  );
}

function AddPhoto({ label, onAdd }: { label: string; onAdd: (files: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.click()}
        className="flex size-20 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed text-[11px] text-zinc-500 hover:border-[var(--accent)] hover:text-[var(--accent)]"
      >
        <Camera className="size-5" />
        {label}
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          onAdd([...(e.target.files ?? [])].filter((f) => f.type.startsWith("image/")));
          e.target.value = "";
        }}
      />
    </>
  );
}

function Done({ t, number, accent }: { t: FormDict; number: string; accent: string }) {
  return (
    <div className="animate-in fade-in zoom-in-95 rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-black/5 duration-500">
      <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-full text-white shadow-lg" style={{ background: accent }}>
        <CheckCircle2 className="size-8" />
      </div>
      <h1 className="text-xl font-semibold">{t.doneTitle}</h1>
      <p className="mt-2 text-sm text-zinc-600">{fill(t.doneText, { n: number })}</p>
    </div>
  );
}
