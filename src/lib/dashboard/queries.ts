import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";

/** Days and hours are counted in the shop's time zone. */
const TZ = "Europe/Sofia";
const HOUR = 3_600_000;

type Row = Record<string, unknown>;
const rows = async <T extends Row>(q: SQL) => (await db.execute(q)) as unknown as T[];
const num = (v: unknown) => Number(v ?? 0);
/** A timestamp parameter for raw SQL (the driver doesn't serialize Date there). */
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

/**
 * Everything the start page shows, from the local copy of Gorgias (no API calls, so it's instant).
 * `storeId` narrows it to one store's channels.
 */
export async function getDashboard(storeId?: string, profileId?: string) {
  const now = Date.now();
  const d1 = new Date(now - 24 * HOUR);
  const d2 = new Date(now - 48 * HOUR);
  const d7 = new Date(now - 7 * 24 * HOUR);
  const d14 = new Date(now - 14 * 24 * HOUR);
  const valid = storeId && /^[0-9a-f-]{36}$/i.test(storeId) ? storeId : undefined;
  // Only Gorgias data, optionally one store.
  const inScope = (alias: string) =>
    sql.join(
      [
        sql.raw(`${alias}.account_id is not null`),
        valid ? sql`${sql.raw(alias)}.channel_id in (select id from channels where store_id = ${valid})` : sql`true`,
        profileId
          ? sql`${sql.raw(alias)}.channel_id in (select ch.id from channels ch join profile_stores ps on ps.store_id = ch.store_id where ps.profile_id = ${profileId})`
          : sql`true`,
      ],
      sql` and `,
    );

  const [
    [totals],
    [waiting],
    [firstResponse],
    hourly,
    daily,
    byStore,
    byType,
    tagsTop,
    agentReplies,
    longest,
  ] = await Promise.all([
    rows<Row>(sql`
      select
        count(*) filter (where m.kind = 'inbound' and m.created_at >= ${ts(d1)}) as inbound,
        count(*) filter (where m.kind = 'inbound' and m.created_at >= ${ts(d2)} and m.created_at < ${ts(d1)}) as inbound_prev,
        count(*) filter (where m.kind = 'outbound' and m.created_at >= ${ts(d1)}) as replies,
        count(*) filter (where m.kind = 'outbound' and m.created_at >= ${ts(d2)} and m.created_at < ${ts(d1)}) as replies_prev,
        (select count(*) from conversations c where ${inScope("c")} and c.created_at >= ${ts(d1)}) as new_convs,
        (select count(*) from conversations c where ${inScope("c")} and c.created_at >= ${ts(d2)} and c.created_at < ${ts(d1)}) as new_convs_prev,
        (select count(*) from conversations c where ${inScope("c")} and c.status = 'closed' and c.gorgias_updated_at >= ${ts(d1)}) as closed
      from messages m join conversations c on c.id = m.conversation_id
      where ${inScope("c")} and m.created_at >= ${ts(d2)}`),
    rows<Row>(sql`
      select
        count(*) filter (where c.status in ('open', 'pending')) as open_total,
        count(*) filter (where c.status = 'open' and c.waiting_since is not null) as waiting,
        count(*) filter (where c.status = 'open' and c.waiting_since < ${ts(new Date(now - 4 * HOUR))}) as waiting_4h,
        count(*) filter (where c.status in ('open', 'pending') and c.assignee_id is null) as unassigned
      from conversations c where ${inScope("c")}`),
    // First reply: first agent message after the first customer message, for conversations started in 7 days.
    rows<Row>(sql`
      with f as (
        select
          (select min(m.created_at) from messages m where m.conversation_id = c.id and m.kind = 'inbound') as first_in,
          (select min(m.created_at) from messages m where m.conversation_id = c.id and m.kind = 'outbound') as first_out
        from conversations c where ${inScope("c")} and c.created_at >= ${ts(d7)}
      )
      select
        percentile_cont(0.5) within group (order by extract(epoch from first_out - first_in)) as median_s,
        count(*) filter (where first_out > first_in) as answered,
        count(*) filter (where first_in is not null) as total
      from f where first_in is not null and (first_out is null or first_out > first_in)`),
    rows<Row>(sql`
      select date_trunc('hour', m.created_at) as h, count(*) as n
      from messages m join conversations c on c.id = m.conversation_id
      where ${inScope("c")} and m.kind = 'inbound' and m.created_at >= ${ts(new Date(Math.floor((now - 23 * HOUR) / HOUR) * HOUR))}
      group by 1`),
    rows<Row>(sql`
      select to_char(c.created_at at time zone ${TZ}, 'YYYY-MM-DD') as d, count(*) as n
      from conversations c where ${inScope("c")} and c.created_at >= ${ts(d14)}
      group by 1`),
    rows<Row>(sql`
      select s.id, s.name, s.color,
        count(m.id) filter (where m.kind = 'inbound' and m.created_at >= ${ts(d1)}) as inbound,
        (select count(*) from conversations c2 join channels ch2 on ch2.id = c2.channel_id
          where ch2.store_id = s.id and c2.status = 'open' and c2.waiting_since is not null) as waiting
      from stores s
      left join channels ch on ch.store_id = s.id
      left join conversations c on c.channel_id = ch.id
      left join messages m on m.conversation_id = c.id and m.created_at >= ${ts(d1)}
      where ${profileId ? sql`s.id in (select store_id from profile_stores where profile_id = ${profileId})` : sql`true`}
      group by s.id, s.name, s.color, s.position
      order by s.position, s.name`),
    rows<Row>(sql`
      select ch.type, count(*) as n
      from messages m join conversations c on c.id = m.conversation_id join channels ch on ch.id = c.channel_id
      where ${inScope("c")} and m.kind = 'inbound' and m.created_at >= ${ts(d1)}
      group by ch.type order by n desc`),
    rows<Row>(sql`
      select t.id, t.name, t.color, count(*) as n
      from conversation_tags ct join tags t on t.id = ct.tag_id join conversations c on c.id = ct.conversation_id
      where ${inScope("c")} and c.created_at >= ${ts(d7)}
      group by t.id, t.name, t.color order by n desc limit 8`),
    rows<Row>(sql`
      select a.id, a.name, a.color, count(*) as n
      from messages m join agents a on a.id = m.agent_id join conversations c on c.id = m.conversation_id
      where ${inScope("c")} and m.kind = 'outbound' and m.created_at >= ${ts(d1)}
      group by a.id, a.name, a.color order by n desc limit 8`),
    rows<Row>(sql`
      select c.id, c.waiting_since, c.subject, c.last_message_preview, cu.name as customer, ch.type, s.name as store
      from conversations c
      join customers cu on cu.id = c.customer_id
      join channels ch on ch.id = c.channel_id
      left join stores s on s.id = ch.store_id
      where ${inScope("c")} and c.status = 'open' and c.waiting_since is not null
      order by c.waiting_since asc limit 6`),
  ]);

  // 24 hourly slots ending with the current hour, empty ones included.
  const hourCounts = new Map(hourly.map((r) => [new Date(r.h as string).getTime(), num(r.n)]));
  const thisHour = Math.floor(now / HOUR) * HOUR;
  const hours = Array.from({ length: 24 }, (_, i) => {
    const t = thisHour - (23 - i) * HOUR;
    return { at: new Date(t).toISOString(), n: hourCounts.get(t) ?? 0 };
  });

  // 14 daily slots (shop time zone), oldest first.
  const dayCounts = new Map(daily.map((r) => [r.d as string, num(r.n)]));
  const fmtDay = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  const days = Array.from({ length: 14 }, (_, i) => {
    const key = fmtDay.format(new Date(now - (13 - i) * 24 * HOUR));
    return { day: key, n: dayCounts.get(key) ?? 0 };
  });

  return {
    generatedAt: new Date(now).toISOString(),
    inbound: { now: num(totals.inbound), prev: num(totals.inbound_prev) },
    replies: { now: num(totals.replies), prev: num(totals.replies_prev) },
    newConversations: { now: num(totals.new_convs), prev: num(totals.new_convs_prev) },
    closed: num(totals.closed),
    openTotal: num(waiting.open_total),
    waiting: num(waiting.waiting),
    waitingOver4h: num(waiting.waiting_4h),
    unassigned: num(waiting.unassigned),
    firstResponse: {
      medianSeconds: firstResponse?.median_s == null ? null : num(firstResponse.median_s),
      answered: num(firstResponse?.answered),
      total: num(firstResponse?.total),
    },
    hours,
    days,
    stores: byStore.map((r) => ({ id: r.id as string, name: r.name as string, color: r.color as string, inbound: num(r.inbound), waiting: num(r.waiting) })),
    channelTypes: byType.map((r) => ({ type: r.type as string, n: num(r.n) })),
    tags: tagsTop.map((r) => ({ id: r.id as string, name: r.name as string, color: r.color as string, n: num(r.n) })),
    agents: agentReplies.map((r) => ({ id: r.id as string, name: r.name as string, color: r.color as string, n: num(r.n) })),
    longestWaiting: longest.map((r) => ({
      id: r.id as string,
      since: new Date(r.waiting_since as string).toISOString(),
      subject: (r.subject as string | null) ?? null,
      preview: (r.last_message_preview as string | null) ?? "",
      customer: r.customer as string,
      type: r.type as string,
      store: (r.store as string | null) ?? null,
    })),
  };
}
export type Dashboard = Awaited<ReturnType<typeof getDashboard>>;
