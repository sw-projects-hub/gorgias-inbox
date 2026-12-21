import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { getProfileScope } from "@/lib/profiles";
import { isTestMode } from "@/lib/test-mode";
import { noiseSql } from "@/lib/inbox/queries";
import { scopeWhere } from "@/lib/ai/assistant";

/*
 * The bell's feed (Facebook-style): what happened lately that the team should know about. It is read from the
 * data the app already has (no separate event log), so it's always in step with the inbox. What was read is
 * kept per browser (and synced like the other settings).
 */

export type NotifKind = "new" | "reply" | "angry" | "return" | "reminder" | "deliveries" | "failed" | "address";
export type Notif = {
  /** Stable per event, for the "read" marks. */
  key: string;
  kind: NotifKind;
  at: string;
  /** Who, in bold. */
  who: string;
  /** What happened. */
  text: string;
  /** A line of the message or a detail. */
  preview: string | null;
  href: string;
  channelType: string | null;
  store: string | null;
  storeColor: string | null;
  /** Кейси found the customer angry ("angry") or furious: shown on the case's own item. */
  hot?: "angry" | "furious" | null;
  /** Needs the agent (an angry customer, a failed send, a due reminder, a return to approve). */
  urgent?: boolean;
};

const DAYS = 7;
type Row = Record<string, unknown>;
const rowsOf = (r: unknown) => ((r as { rows?: Row[] }).rows ?? (r as Row[])) as Row[];
const iso = (v: unknown) => (v instanceof Date ? v : new Date(String(v))).toISOString();
const str = (v: unknown) => (v == null ? null : String(v));
const clip = (s: string | null, n = 140) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Just what the customer wrote now: no quoted earlier emails, signatures or line breaks. */
const fresh = (body: string | null) => {
  if (!body) return null;
  const cut = body.split(/\n?\s*(?:-{4,}|_{4,}|On .{0,80}wrote:|На .{0,80}написа:|Le .{0,80}a écrit|Am .{0,80}schrieb|Dne .{0,80}napsal|W dniu .{0,80}napisał|From: |>\s)/)[0];
  return cut.replace(/\s+/g, " ").trim() || null;
};

export async function notificationFeed(): Promise<Notif[]> {
  const [scope, test] = await Promise.all([getProfileScope(), isTestMode()]);
  const inScope = scopeWhere(scope) ?? sql`true`;
  // Delivery notices belong to a store: only the chosen profile's.
  const noticeScope = scope
    ? scope.storeIds.size
      ? sql`store_id in (${sql.join([...scope.storeIds].map((id) => sql`${id}::uuid`), sql`, `)})`
      : sql`false`
    : sql`true`;
  const since = sql`now() - make_interval(days => ${DAYS})`;
  const base = sql`conversations.status <> 'closed' and not conversations.spam and conversations.channel_id is not null and ${inScope} and not ${noiseSql}`;

  const [convEvents, angry, returns, reminders, deliveries, failed, addresses] = await Promise.all([
    // New cases, and customers writing again after our reply (the newest such message per case).
    db.execute(sql`
      with m as (
        select m.conversation_id, m.created_at, m.kind, m.body,
               lag(m.kind) over (partition by m.conversation_id order by m.created_at) as prev
        from messages m
        join conversations on conversations.id = m.conversation_id
        where conversations.last_message_at > ${since} and ${base}
      ), ev as (
        select distinct on (m.conversation_id) m.conversation_id, m.created_at, m.body,
               case when m.prev is null then 'new' else 'reply' end as kind
        from m
        where m.kind = 'inbound' and m.created_at > ${since} and (m.prev is null or m.prev = 'outbound')
        order by m.conversation_id, m.created_at desc
      )
      select ev.*, cu.name as who, ch.type as channel_type, s.name as store, s.color as store_color, conversations.subject
      from ev
      join conversations on conversations.id = ev.conversation_id
      join customers cu on cu.id = conversations.customer_id
      join channels ch on ch.id = conversations.channel_id
      left join stores s on s.id = ch.store_id
      order by ev.created_at desc
      limit 60`),
    // Customers Кейси found angry.
    db.execute(sql`
      select i.conversation_id, i.created_at, i.mood, i.summary, cu.name as who, ch.type as channel_type, s.name as store, s.color as store_color
      from conversation_insights i
      join conversations on conversations.id = i.conversation_id
      join customers cu on cu.id = conversations.customer_id
      join channels ch on ch.id = conversations.channel_id
      left join stores s on s.id = ch.store_id
      where i.created_at > ${since} and i.mood in ('furious', 'angry') and conversations.status = 'open' and conversations.waiting_since is not null and ${base}
      order by i.created_at desc
      limit 15`),
    // Return forms the customer filled in.
    db.execute(sql`
      select id, submitted_at, customer_name, order_name, conversation_id
      from return_requests
      where test = ${test} and submitted_at > now() - make_interval(days => 14) and status = 'submitted'
      order by submitted_at desc
      limit 15`),
    // Cases put off in Кейси mode whose time has come.
    db.execute(sql`
      select r.id, r.remind_at, r.conversation_id, cu.name as who, ch.type as channel_type, s.name as store, s.color as store_color, conversations.subject
      from casey_reminders r
      join conversations on conversations.id = r.conversation_id
      join customers cu on cu.id = conversations.customer_id
      join channels ch on ch.id = conversations.channel_id
      left join stores s on s.id = ch.store_id
      where r.remind_at <= now() and r.remind_at > ${since} and ${inScope}
      order by r.remind_at desc
      limit 15`),
    // Delivery notices waiting for "Изпрати", per day they were found.
    db.execute(sql`
      select date_trunc('day', created_at) as day, max(created_at) as at, count(*)::int as n,
             count(*) filter (where kind = 'arriving')::int as arriving,
             count(*) filter (where kind = 'at_pickup')::int as at_pickup,
             count(*) filter (where kind = 'pickup_reminder')::int as reminder
      from delivery_notices
      where status = 'pending' and test = ${test} and created_at > ${since} and ${noticeScope}
      group by 1
      order by 1 desc
      limit 7`),
    // Delivery notices that failed to send.
    db.execute(sql`
      select id, decided_at, customer_name, order_name, error
      from delivery_notices
      where status = 'failed' and test = ${test} and decided_at > ${since} and ${noticeScope}
      order by decided_at desc
      limit 15`),
    // Мапи: confirmed orders whose address waits for a look, by the day they were found.
    db.execute(sql`
      select date_trunc('day', checked_at) as day, max(checked_at) as at, count(*)::int as n,
             string_agg(order_name, ', ' order by checked_at desc) as orders
      from address_checks
      where status = 'issue' and test = ${test} and checked_at > ${since}
        and (shop_id is null or shop_id::text not in (
          select jsonb_array_elements_text(coalesce((select value->'excludedShops' from sync_state where key = 'mapcho_settings'), '[]'::jsonb))))
      group by 1
      order by 1 desc
      limit 7`),
  ]);

  const out: Notif[] = [];
  for (const r of rowsOf(convEvents)) {
    const isNew = r.kind === "new";
    out.push({
      key: `${r.kind}:${r.conversation_id}:${iso(r.created_at)}`,
      kind: isNew ? "new" : "reply",
      at: iso(r.created_at),
      who: String(r.who),
      text: isNew ? "написа нов кейс" : "отговори на твоя отговор",
      preview: clip(fresh(str(r.body)) || str(r.subject)),
      href: `/inbox?view=all&c=${r.conversation_id}`,
      channelType: str(r.channel_type),
      store: str(r.store),
      storeColor: str(r.store_color),
    });
  }
  for (const r of rowsOf(angry))
    out.push({
      key: `angry:${r.conversation_id}:${iso(r.created_at)}`,
      kind: "angry",
      at: iso(r.created_at),
      who: String(r.who),
      text: r.mood === "furious" ? "е бесен 😡 Кейси предлага да отговориш първо на него" : "е ядосан 😠 по-добре отговори скоро",
      preview: clip(str(r.summary)),
      href: `/inbox?view=all&c=${r.conversation_id}`,
      channelType: str(r.channel_type),
      store: str(r.store),
      storeColor: str(r.store_color),
    });
  for (const r of rowsOf(returns))
    out.push({
      key: `return:${r.id}`,
      kind: "return",
      at: iso(r.submitted_at),
      who: String(r.customer_name),
      text: `попълни формата за връщане на ${r.order_name}`,
      preview: "Чака твоето одобрение",
      href: "/returns",
      channelType: null,
      store: null,
      storeColor: null,
    });
  for (const r of rowsOf(reminders))
    out.push({
      key: `reminder:${r.id}`,
      kind: "reminder",
      at: iso(r.remind_at),
      who: String(r.who),
      text: "· време е да се върнеш към този кейс ⏰",
      preview: clip(str(r.subject)),
      href: `/inbox?view=all&c=${r.conversation_id}`,
      channelType: str(r.channel_type),
      store: str(r.store),
      storeColor: str(r.store_color),
    });
  for (const r of rowsOf(deliveries)) {
    const parts = [
      Number(r.arriving) ? `${r.arriving} пристигат` : "",
      Number(r.at_pickup) ? `${r.at_pickup} чакат в офис` : "",
      Number(r.reminder) ? `${r.reminder} напомняния` : "",
    ].filter(Boolean);
    out.push({
      key: `deliveries:${iso(r.day).slice(0, 10)}`,
      kind: "deliveries",
      at: iso(r.at),
      who: "Кейси",
      text: `намери ${r.n} ${Number(r.n) === 1 ? "известие" : "известия"} за доставка за изпращане`,
      preview: parts.join(" · ") || null,
      href: "/assistant#deliveries",
      channelType: null,
      store: null,
      storeColor: null,
    });
  }
  for (const r of rowsOf(failed))
    out.push({
      key: `failed:${r.id}`,
      kind: "failed",
      at: iso(r.decided_at),
      who: String(r.customer_name),
      text: `· известието за ${r.order_name} не се изпрати`,
      preview: clip(str(r.error)),
      href: "/assistant#deliveries",
      channelType: null,
      store: null,
      storeColor: null,
    });

  for (const r of rowsOf(addresses))
    out.push({
      key: `address:${iso(r.day).slice(0, 10)}:${r.n}`,
      kind: "address",
      at: iso(r.at),
      who: "Мапи",
      text: `намери ${r.n} ${Number(r.n) === 1 ? "адрес" : "адреса"} за преглед`,
      preview: clip(str(r.orders)),
      href: "/mapcho",
      channelType: null,
      store: null,
      storeColor: null,
    });

  // One item per case: an angry customer's new message carries the mood instead of a second line.
  const byCase = new Map<string, Notif>();
  for (const n of out) if (n.kind === "new" || n.kind === "reply") byCase.set(n.href, n);
  const merged: Notif[] = [];
  for (const n of out) {
    if (n.kind === "angry") {
      const mood = n.text.startsWith("е бесен") ? "furious" : "angry";
      const own = byCase.get(n.href);
      if (own) {
        own.hot = mood;
        own.urgent = true;
        continue;
      }
      n.hot = mood;
    }
    merged.push(n);
  }
  for (const n of merged) if (n.kind === "angry" || n.kind === "failed" || n.kind === "reminder" || n.kind === "return" || n.kind === "address") n.urgent = true;
  return merged.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
}
