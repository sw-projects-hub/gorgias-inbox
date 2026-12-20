import Link from "next/link";
import { format } from "date-fns";
import { bg } from "date-fns/locale";
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, Clock, Inbox, MessageSquareReply, MessagesSquare, Minus, Timer, UserX } from "lucide-react";
import { getDashboard, type Dashboard } from "@/lib/dashboard/queries";
import { getActiveProfile } from "@/lib/profiles";
import { CHANNEL_META, ChannelIcon } from "@/components/channel-icon";
import { BarList, ColumnChart } from "@/components/dashboard/charts";
import { SyncButton } from "@/components/inbox/sync-button";
import { AutoRefresh } from "@/components/dashboard/auto-refresh";
import { waitDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ChannelType } from "@/db/schema";

const TZ = "Europe/Sofia";

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const sp = await searchParams;
  const store = typeof sp.store === "string" ? sp.store : undefined;
  const profile = await getActiveProfile();
  const d = await getDashboard(store, profile?.id);
  const storeName = d.stores.find((s) => s.id === store)?.name;
  const inboxHref = (q: string) => `/inbox${q ? `?${q}` : ""}${store ? `${q ? "&" : "?"}store=${store}` : ""}`;

  const hourNow = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const greeting = hourNow < 11 ? "Добро утро" : hourNow < 18 ? "Добър ден" : "Добър вечер";
  const today = new Intl.DateTimeFormat("bg-BG", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const hourFmt = new Intl.DateTimeFormat("bg-BG", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const weekdayFmt = new Intl.DateTimeFormat("bg-BG", { timeZone: "UTC", weekday: "short", day: "numeric", month: "long" });

  return (
    <div className="flex-1 overflow-y-auto bg-zinc-50/60">
      <AutoRefresh seconds={60} />
      <div className="mx-auto max-w-7xl px-6 py-7">
        {/* Header */}
        {/* Clear of the notification bell in the top right corner. */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 pr-10">
          <div>
            <p className="text-sm text-muted-foreground first-letter:uppercase">{today}</p>
            <h1 className="text-2xl font-semibold tracking-tight">
              {greeting}! {storeName ? <span className="text-muted-foreground">· {storeName}</span> : null}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Обновено {hourFmt.format(new Date(d.generatedAt))}</span>
            <SyncButton />
            <Link
              href={inboxHref("")}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-700"
            >
              <Inbox className="size-4" /> Към входящи
            </Link>
          </div>
        </div>

        {/* Store filter */}
        {d.stores.length > 1 && (
          <div className="mb-6 flex flex-wrap gap-1.5">
            <StorePill href="/dashboard" active={!store}>
              Всички магазини
            </StorePill>
            {d.stores.map((s) => (
              <StorePill key={s.id} href={`/dashboard?store=${s.id}`} active={store === s.id} color={s.color}>
                {s.name}
              </StorePill>
            ))}
          </div>
        )}

        {/* KPIs */}
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Stat
            icon={MessagesSquare}
            label="Входящи съобщения"
            hint="последните 24 ч"
            value={d.inbound.now}
            delta={<Delta now={d.inbound.now} prev={d.inbound.prev} />}
          />
          <Stat
            icon={Inbox}
            label="Нови разговори"
            hint="последните 24 ч"
            value={d.newConversations.now}
            delta={<Delta now={d.newConversations.now} prev={d.newConversations.prev} />}
          />
          <Stat
            icon={MessageSquareReply}
            label="Изпратени отговори"
            hint="последните 24 ч"
            value={d.replies.now}
            delta={<Delta now={d.replies.now} prev={d.replies.prev} upIsGood />}
          />
          <Stat
            icon={Clock}
            label="Чакат отговор"
            hint="в момента"
            value={d.waiting}
            href={inboxHref("view=waiting")}
            delta={
              d.waitingOver4h > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-1.5 py-0.5 font-medium text-amber-800">
                  <AlertTriangle className="size-3" /> {d.waitingOver4h} над 4 ч
                </span>
              ) : (
                <span className="text-muted-foreground">никой над 4 ч</span>
              )
            }
          />
          <Stat
            icon={Timer}
            label="Първи отговор"
            hint="медиана, 7 дни"
            value={d.firstResponse.medianSeconds == null ? "—" : duration(d.firstResponse.medianSeconds)}
            delta={
              <span className="text-muted-foreground">
                {d.firstResponse.answered} от {d.firstResponse.total} отговорени
              </span>
            }
          />
          <Stat
            icon={UserX}
            label="Неразпределени"
            hint="отворени без агент"
            value={d.unassigned}
            href={inboxHref("view=unassigned")}
            delta={
              <span className="text-muted-foreground">
                от {d.openTotal} отворени · {d.closed} затворени за 24 ч
              </span>
            }
          />
        </div>

        {/* Hourly + longest waiting */}
        <div className="mb-6 grid gap-4 lg:grid-cols-3">
          <Card title="Входящи съобщения по час" subtitle="последните 24 часа" className="lg:col-span-2">
            <ColumnChart
              unit="съобщения"
              data={d.hours.map((h, i) => {
                const at = new Date(h.at);
                const end = new Date(at.getTime() + 3_600_000);
                const hh = hourFmt.format(at);
                return {
                  key: h.at,
                  tick: i % 3 === 0 ? hh.slice(0, 2) + "ч" : "",
                  label: `${hh} – ${hourFmt.format(end)}`,
                  value: h.n,
                };
              })}
            />
          </Card>
          <Card
            title="Чакат най-дълго"
            subtitle="отворени, без отговор"
            action={
              <Link href={inboxHref("view=waiting&sort=waiting")} className="text-xs text-indigo-600 hover:underline">
                Всички →
              </Link>
            }
          >
            <LongestWaiting items={d.longestWaiting} />
          </Card>
        </div>

        {/* Daily + channels */}
        <div className="mb-6 grid gap-4 lg:grid-cols-3">
          <Card title="Нови разговори по ден" subtitle="последните 14 дни" className="lg:col-span-2">
            <ColumnChart
              unit="разговора"
              data={d.days.map((x, i) => {
                const date = new Date(`${x.day}T12:00:00Z`);
                return {
                  key: x.day,
                  tick: i % 2 === 1 || i === 13 ? format(date, "d MMM", { locale: bg }) : "",
                  label: weekdayFmt.format(date),
                  value: x.n,
                };
              })}
            />
          </Card>
          <Card title="По канали" subtitle="входящи съобщения, 24 ч">
            <BarList
              unit="съобщения"
              empty="Няма входящи за последните 24 ч."
              rows={d.channelTypes.map((c) => ({
                key: c.type,
                label: CHANNEL_META[c.type as ChannelType]?.label ?? c.type,
                value: c.n,
                icon: <ChannelIcon key="icon" type={c.type as ChannelType} className="size-3.5 opacity-70" />,
              }))}
            />
          </Card>
        </div>

        {/* Stores, tags, team */}
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title="По магазини" subtitle="входящи съобщения, 24 ч">
            <BarList
              unit="съобщения"
              empty="Още няма магазини."
              rows={[...d.stores]
                .sort((a, b) => b.inbound - a.inbound)
                .map((s) => ({
                  key: s.id,
                  label: s.name,
                  value: s.inbound,
                  swatch: s.color,
                  href: `/dashboard?store=${s.id}`,
                  note:
                    s.waiting > 0 ? (
                      <span key="note" className="shrink-0 text-[11px] text-muted-foreground">{s.waiting} чакат</span>
                    ) : null,
                }))}
            />
          </Card>
          <Card title="Най-чести тагове" subtitle="нови разговори, 7 дни">
            <BarList
              unit="разговора"
              empty="Няма тагнати разговори за 7 дни."
              rows={d.tags.map((t) => ({ key: t.id, label: t.name, value: t.n, swatch: t.color, href: inboxHref(`view=all&tag=${t.id}`) }))}
            />
          </Card>
          <Card title="Екип" subtitle="изпратени отговори, 24 ч">
            <BarList
              unit="отговора"
              empty="Никой не е отговарял за последните 24 ч."
              rows={d.agents.map((a) => ({ key: a.id, label: a.name, value: a.n, swatch: a.color }))}
            />
          </Card>
        </div>
      </div>
    </div>
  );
}

function duration(s: number) {
  const m = Math.round(s / 60);
  if (m < 1) return "< 1 мин";
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} ч ${m % 60} мин` : `${h} ч`;
  return `${Math.round(h / 24)} д`;
}

function StorePill({ href, active, color, children }: { href: string; active: boolean; color?: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors",
        active ? "border-zinc-900 bg-zinc-900 text-white" : "bg-white text-zinc-600 hover:border-zinc-300 hover:text-foreground",
      )}
    >
      {color && <span className="size-2 rounded-full" style={{ backgroundColor: color }} />}
      {children}
    </Link>
  );
}

function Stat({
  icon: Icon,
  label,
  hint,
  value,
  delta,
  href,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  hint: string;
  value: number | string;
  delta?: React.ReactNode;
  href?: string;
}) {
  const body = (
    <>
      <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-zinc-600">
        <Icon className="size-3.5 text-muted-foreground" />
        {label}
      </div>
      <div className="mt-2 text-[28px] leading-none font-semibold tracking-tight tabular-nums">
        {typeof value === "number" ? value.toLocaleString("bg-BG") : value}
      </div>
      <div className="mt-1 text-[11px] text-muted-foreground">{hint}</div>
      {delta && <div className="mt-2.5 text-[11px]">{delta}</div>}
    </>
  );
  const cls = "block rounded-xl border bg-white p-4 shadow-xs";
  return href ? (
    <Link href={href} className={cn(cls, "transition-colors hover:border-indigo-200")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Change vs the previous 24 h. Volume is neutral; only "up is good" metrics get green/red. */
function Delta({ now, prev, upIsGood }: { now: number; prev: number; upIsGood?: boolean }) {
  if (!prev && !now) return <span className="text-muted-foreground">като вчера</span>;
  const pct = prev ? Math.round(((now - prev) / prev) * 100) : null;
  const up = now > prev;
  const same = now === prev;
  const Icon = same ? Minus : up ? ArrowUp : ArrowDown;
  const tone = same || !upIsGood ? "text-muted-foreground" : up ? "text-emerald-700" : "text-red-700";
  return (
    <span className={cn("inline-flex items-center gap-0.5", tone)}>
      <Icon className="size-3" />
      {pct === null ? "ново" : `${Math.abs(pct)}%`}
      <span className="ml-1 text-muted-foreground">спрямо предходните 24 ч ({prev.toLocaleString("bg-BG")})</span>
    </span>
  );
}

function Card({
  title,
  subtitle,
  action,
  className,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("rounded-xl border bg-white p-5 shadow-xs", className)}>
      <div className="mb-4 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function LongestWaiting({ items }: { items: Dashboard["longestWaiting"] }) {
  if (!items.length) return <p className="py-6 text-center text-xs text-muted-foreground">Никой не чака. 🎉</p>;
  return (
    <ul className="-mx-2 space-y-0.5">
      {items.map((c) => (
        <li key={c.id}>
          <Link href={`/inbox?c=${c.id}`} className="flex items-start gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-black/[0.03]">
            <ChannelIcon type={c.type as ChannelType} className="mt-0.5 size-3.5 shrink-0 opacity-70" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-[13px] font-medium">{c.customer}</span>
                <span className="ml-auto shrink-0 text-[11px] font-medium text-amber-800 tabular-nums">{waitDuration(c.since)}</span>
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {c.store && <span className="text-zinc-500">{c.store} · </span>}
                {c.subject || c.preview}
              </p>
            </div>
            <ArrowRight className="mt-1 size-3 shrink-0 text-muted-foreground/50" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
