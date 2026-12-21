import "server-only";
import { and, eq, inArray, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { channels, conversations, customerLinks, customers, linkScans, messages, shopifyShops, type LinkSource, type LinkStatus } from "@/db/schema";
import { shopifyQuery } from "@/lib/shopify/client";
import { ORDER_FIELDS, ordersIn, orderNamesIn, type ShopOrder } from "@/lib/shopify/orders";

/**
 * Кейси ties chats to orders and to each other when the customer gives a clue: an order number, an
 * email or phone in an Instagram message, or the name the order was placed under. Order numbers,
 * emails and phones that match are linked at once (the customer said so); a name is only ever a
 * suggestion for the team to confirm. Everything here stays in the app (Gorgias is not changed).
 */

export type CustomerLink = typeof customerLinks.$inferSelect;

const fold = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const bare = (name: string) => name.replace(/^#/, "").toUpperCase();

/** What counts for this customer beyond their own email: linked orders (by name) and other emails. */
export async function linkedFor(customerId: string) {
  const rows = await db.select().from(customerLinks).where(and(eq(customerLinks.customerId, customerId), eq(customerLinks.status, "linked")));
  const emails = new Set<string>();
  const names = new Set<string>();
  for (const r of rows) {
    if (r.kind === "email") emails.add(r.value);
    else {
      names.add(r.value);
      if (r.orderEmail) emails.add(r.orderEmail);
    }
  }
  return { emails: [...emails], names: [...names], rows };
}

/** All links of a customer (linked and suggested), for the orders panel. */
export async function linksOf(customerId: string) {
  return db
    .select()
    .from(customerLinks)
    .where(and(eq(customerLinks.customerId, customerId), ne(customerLinks.status, "rejected")));
}

/**
 * Other customers who are the same person: the email chat of someone who wrote on Instagram with
 * their order number, and the other way round.
 */
export async function relatedCustomerIds(customerId: string): Promise<string[]> {
  const [me] = await db.select({ email: customers.email }).from(customers).where(eq(customers.id, customerId));
  if (!me) return [];
  const mine = await linkedFor(customerId);
  const emails = [...new Set([...(me.email ? [me.email.toLowerCase()] : []), ...mine.emails])];
  const ids = new Set<string>();
  if (emails.length) {
    // Customers who wrote from one of these emails…
    for (const r of await db.select({ id: customers.id }).from(customers).where(inArray(customers.email, emails))) ids.add(r.id);
    // …and customers linked to one of them (by email or by an order with that email).
    for (const r of await db
      .select({ id: customerLinks.customerId })
      .from(customerLinks)
      .where(and(eq(customerLinks.status, "linked"), or(and(eq(customerLinks.kind, "email"), inArray(customerLinks.value, emails)), inArray(customerLinks.orderEmail, emails)))))
      ids.add(r.id);
  }
  if (mine.names.length)
    for (const r of await db
      .select({ id: customerLinks.customerId })
      .from(customerLinks)
      .where(and(eq(customerLinks.status, "linked"), eq(customerLinks.kind, "order"), inArray(customerLinks.value, mine.names))))
      ids.add(r.id);
  ids.delete(customerId);
  return [...ids];
}

type Found = { order: ShopOrder; shopId: string | null };

async function testMode() {
  const t = await import("@/lib/test-mode");
  return t;
}

/** Orders by their numbers, in every shop (or the fake ones in test mode). */
async function ordersByNames(names: string[], test: boolean): Promise<Map<string, Found[]>> {
  const out = new Map<string, Found[]>();
  if (!names.length) return out;
  const found: Found[] = [];
  if (test) {
    const { testOrdersFor } = await testMode();
    found.push(...(await testOrdersFor([], names)).orders.map((order) => ({ order, shopId: null })));
  } else {
    const shops = await db.select().from(shopifyShops);
    const res = await Promise.all(shops.map((s) => ordersIn(s, [], names)));
    for (const r of res) found.push(...r.orders.map((order) => ({ order, shopId: r.shop.id })));
  }
  for (const n of names) {
    const hits = found.filter((f) => bare(f.order.name) === bare(n));
    if (hits.length) out.set(n, hits);
  }
  return out;
}

/** Whether the CRM (when connected) has an order with this number. Errors count as no. */
async function crmKnows(number: string) {
  const { crmOrder, crmSettings } = await import("@/lib/crm/client");
  if (!(await crmSettings().catch(() => null))) return false;
  return !!(await crmOrder(number, null).catch(() => null));
}

async function ordersByEmail(email: string, test: boolean) {
  if (test) {
    const { testOrdersFor } = await testMode();
    return (await testOrdersFor([email], [])).orders.length;
  }
  const shops = await db.select().from(shopifyShops);
  const res = await Promise.all(shops.map((s) => ordersIn(s, [email], [])));
  return res.reduce((n, r) => n + r.orders.length, 0);
}

type ShopCustomer = { legacyResourceId: string; displayName: string; email: string | null };

/** Shopify customers found by a search ("phone:+359…" or a name), in every shop. */
async function shopCustomers(query: string) {
  const shops = await db.select().from(shopifyShops);
  const res = await Promise.all(
    shops.map(async (shop) => {
      try {
        const d = await shopifyQuery<{ customers: { nodes: ShopCustomer[] } }>(
          shop,
          `query($q: String!) { customers(first: 5, query: $q) { nodes { legacyResourceId displayName email } } }`,
          { q: query },
        );
        return d.customers.nodes.map((c) => ({ shop, c }));
      } catch {
        return [];
      }
    }),
  );
  return res.flat();
}

/** Recent orders (90 days) placed under a name the customer gave. */
async function ordersByPerson(name: string, test: boolean): Promise<Found[]> {
  if (test) {
    const { testOrdersFor } = await testMode();
    return (await testOrdersFor([], [], [name])).orders.map((order) => ({ order, shopId: null }));
  }
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const people = (await shopCustomers(`"${name.replace(/"/g, "")}"`)).filter(({ c }) => fold(c.displayName) === fold(name)).slice(0, 4);
  const out: Found[] = [];
  for (const { shop, c } of people) {
    try {
      const d = await shopifyQuery<{ orders: { nodes: ShopOrder[] } }>(
        shop,
        `query($q: String!) { orders(first: 3, sortKey: CREATED_AT, reverse: true, query: $q) { nodes { ${ORDER_FIELDS} } } }`,
        { q: `customer_id:${c.legacyResourceId} created_at:>=${since}` },
      );
      out.push(...d.orders.nodes.map((order) => ({ order, shopId: shop.id })));
    } catch {
      /* this shop is skipped */
    }
  }
  return out;
}

const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE_RE = /(?:\+|00)?\d[\d\s().-]{7,16}\d/g;

/** Digits of a phone number in international form, or null when it doesn't look like one. */
function phoneOf(raw: string) {
  let d = raw.replace(/[^\d+]/g, "").replace(/^00/, "+");
  if (d.startsWith("+")) d = d.slice(1);
  if (d.length < 9 || d.length > 13) return null;
  // Order numbers and dates are not phones.
  if (/^(19|20)\d{6}$/.test(d)) return null;
  return `+${d}`;
}

/**
 * Looks at what the customer wrote in a conversation and links what it can. `holder` is the name the
 * customer said the order is under (found by Кейси's analysis). Runs once per new message, unless
 * a holder name comes with it.
 */
export async function detectLinks(conversationId: string, opts: { holder?: string | null; imageOrders?: string[] | null } = {}) {
  const conv = await db.query.conversations.findFirst({
    where: eq(conversations.id, conversationId),
    with: { customer: true, channel: { columns: { storeId: true } } },
  });
  if (!conv) return 0;
  const [scan] = await db.select().from(linkScans).where(eq(linkScans.conversationId, conversationId));
  // Order numbers Кейси read in the customer's images, checked against the same pattern as typed ones.
  const seen = [...new Set((opts.imageOrders ?? []).flatMap((n) => orderNamesIn(` ${n.trim().toUpperCase()} `)))].slice(0, 5);
  if (!opts.holder && !seen.length && scan && scan.basis.getTime() >= conv.lastMessageAt.getTime()) return 0;
  await db
    .insert(linkScans)
    .values({ conversationId, basis: conv.lastMessageAt })
    .onConflictDoUpdate({ target: linkScans.conversationId, set: { basis: conv.lastMessageAt } });

  const { TEST_STORE_ID } = await testMode();
  const test = conv.channel.storeId === TEST_STORE_ID;
  const inbound = await db
    .select({ body: messages.body, fullText: messages.fullText })
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.kind, "inbound")));
  const text = [conv.subject ?? "", ...inbound.map((m) => (m.fullText ?? m.body).slice(0, 4000))].join("\n");
  const own = conv.customer.email?.toLowerCase() ?? null;
  const existing = await db.select().from(customerLinks).where(eq(customerLinks.customerId, conv.customerId));
  const known = (kind: string, value: string) => existing.some((e) => e.kind === kind && e.value.toLowerCase() === value.toLowerCase());
  const type = await channelType(conv.channelId);
  const via = type.startsWith("instagram") ? "в Instagram" : type.startsWith("facebook") ? "във Facebook" : type === "email" ? "в имейла" : "в чата";

  let made = 0;
  const add = async (row: { kind: "order" | "email"; value: string; status: LinkStatus; source: LinkSource; reason: string; shopId?: string | null; orderEmail?: string | null; orderCustomer?: string | null }) => {
    const [r] = await db
      .insert(customerLinks)
      .values({ customerId: conv.customerId, conversationId, ...row })
      .onConflictDoNothing()
      .returning({ id: customerLinks.id });
    if (r) made++;
  };

  // 1. Order numbers: linked when exactly one order has that number.
  const names = orderNamesIn(text).filter((n) => !known("order", n));
  for (const [n, hits] of await ordersByNames(names, test)) {
    const mineAlready = hits.every((h) => own && h.order.email?.toLowerCase() === own);
    if (mineAlready) continue;
    for (const h of hits)
      await add({
        kind: "order",
        value: bare(h.order.name),
        status: hits.length === 1 ? "linked" : "suggested",
        source: "order_number",
        reason: hits.length === 1 ? `Клиентът написа номера на поръчката ${via}` : `Клиентът написа номер ${n}, но има няколко поръчки с него`,
        shopId: h.shopId,
        orderEmail: h.order.email?.toLowerCase() ?? null,
        orderCustomer: h.order.customer?.displayName ?? null,
      });
  }

  // 1b. Order numbers seen in an image (a screenshot of the order): only ever a suggestion, since Кейси read them.
  const typed = new Set(orderNamesIn(text).map(bare));
  const fromImages = seen.filter((n) => !typed.has(bare(n)) && !known("order", bare(n)));
  if (fromImages.length) {
    const byName = await ordersByNames(fromImages, test);
    for (const n of fromImages) {
      const hits = byName.get(n) ?? [];
      if (hits.every((h) => own && h.order.email?.toLowerCase() === own) && hits.length) continue;
      for (const h of hits)
        await add({
          kind: "order",
          value: bare(h.order.name),
          status: "suggested",
          source: "image",
          reason: `Кейси видя номер ${n} на снимката, която клиентът прати`,
          shopId: h.shopId,
          orderEmail: h.order.email?.toLowerCase() ?? null,
          orderCustomer: h.order.customer?.displayName ?? null,
        });
      // Not in any connected shop: still worth it when the CRM knows the order.
      if (!hits.length && !test && (await crmKnows(n)))
        await add({ kind: "order", value: bare(n), status: "suggested", source: "image", reason: `Кейси видя номер ${n} на снимката; в Shopify го няма, но CRM-ът го знае` });
    }
  }

  // 2. An email the customer gave (e.g. on Instagram): linked when it has orders.
  const ours = new Set((await db.select({ a: channels.address }).from(channels)).map((c) => c.a.toLowerCase()));
  const emails = [...new Set([...text.matchAll(EMAIL_RE)].map((m) => m[0].toLowerCase().replace(/\.$/, "")))].filter(
    (e) => e !== own && !ours.has(e) && !known("email", e) && !/noreply|no-reply|example\.(com|org)$/.test(e),
  );
  for (const e of emails.slice(0, 3)) {
    const n = await ordersByEmail(e, test);
    if (n) await add({ kind: "email", value: e, status: "linked", source: "email_in_text", reason: `Клиентът даде имейла си ${via}: ${n} ${n === 1 ? "поръчка" : "поръчки"} с него` });
  }

  // 3. A phone number: linked when exactly one Shopify customer has it.
  if (!test) {
    const phones = [...new Set([...text.matchAll(PHONE_RE)].map((m) => phoneOf(m[0])).filter((p): p is string => !!p))];
    for (const p of phones.slice(0, 2)) {
      const hits = (await shopCustomers(`phone:${p}`)).filter((h) => h.c.email);
      const emailsFound = [...new Set(hits.map((h) => h.c.email!.toLowerCase()))].filter((e) => e !== own && !known("email", e));
      if (emailsFound.length === 1)
        await add({ kind: "email", value: emailsFound[0], status: "linked", source: "phone_in_text", reason: `Клиентът даде телефона си ${p} ${via}; в Shopify той е на ${hits[0].c.displayName}` });
    }
  }

  // 4. The name the order is under: only ever a suggestion.
  const holder = opts.holder?.trim();
  if (holder && holder.split(/\s+/).length >= 2) {
    const found = (await ordersByPerson(holder, test)).filter((f) => !known("order", bare(f.order.name)) && !(own && f.order.email?.toLowerCase() === own));
    for (const f of found.slice(0, 3))
      await add({
        kind: "order",
        value: bare(f.order.name),
        status: "suggested",
        source: "name",
        reason: `Клиентът каза, че поръчката е на името на ${holder}; в Shopify има поръчка на това име`,
        shopId: f.shopId,
        orderEmail: f.order.email?.toLowerCase() ?? null,
        orderCustomer: f.order.customer?.displayName ?? holder,
      });
  }
  return made;
}

async function channelType(channelId: string) {
  const [c] = await db.select({ type: channels.type }).from(channels).where(eq(channels.id, channelId));
  return c?.type ?? "";
}

/** The team's answer to a suggestion, or taking a link back (it is then never suggested again). */
export async function setLinkStatus(id: string, status: LinkStatus) {
  await db.update(customerLinks).set({ status }).where(eq(customerLinks.id, id));
}

/** The team links an order by its number by hand. */
export async function linkOrderByHand(conversationId: string, orderName: string) {
  const conv = await db.query.conversations.findFirst({ where: eq(conversations.id, conversationId), with: { channel: { columns: { storeId: true } } } });
  if (!conv) return { ok: false as const, error: "Разговорът не е намерен" };
  const { TEST_STORE_ID } = await testMode();
  const n = bare(orderName.trim());
  const hits = (await ordersByNames([n], conv.channel.storeId === TEST_STORE_ID)).get(n) ?? [];
  if (!hits.length) {
    // Not in a connected shop, but the CRM has it: linked by number, the panel shows the CRM's view.
    if (await crmKnows(n)) {
      await db
        .insert(customerLinks)
        .values({ customerId: conv.customerId, conversationId, kind: "order", value: n, status: "linked", source: "manual", reason: "Свързана ръчно (само в CRM-а)" })
        .onConflictDoUpdate({ target: [customerLinks.customerId, customerLinks.kind, customerLinks.value], set: { status: "linked", source: "manual", reason: "Свързана ръчно (само в CRM-а)" } });
      return { ok: true as const, order: n };
    }
    return { ok: false as const, error: `Няма поръчка ${n}` };
  }
  const h = hits.find((x) => x.shopId === null) ?? hits[0];
  const row = {
    customerId: conv.customerId,
    conversationId,
    kind: "order" as const,
    value: bare(h.order.name),
    status: "linked" as const,
    source: "manual" as const,
    reason: "Свързана ръчно",
    shopId: h.shopId,
    orderEmail: h.order.email?.toLowerCase() ?? null,
    orderCustomer: h.order.customer?.displayName ?? null,
  };
  await db.insert(customerLinks).values(row).onConflictDoUpdate({ target: [customerLinks.customerId, customerLinks.kind, customerLinks.value], set: { status: "linked", source: "manual", reason: "Свързана ръчно" } });
  return { ok: true as const, order: row.value };
}

export type LinkedIdentity = {
  /** Orders and emails tied to this customer, each with why. */
  ties: { order: string | null; email: string | null; name: string | null; reason: string | null; source: LinkSource }[];
  /** The same person under other profiles: their email chat, Instagram, Facebook… */
  profiles: { id: string; name: string; contact: string | null; channelType: string | null; conversationId: string | null }[];
};

/** Who this customer is linked to, for the badge in the chat header and the box in the customer panel. */
export async function linkedIdentity(customerId: string): Promise<LinkedIdentity> {
  const [{ rows }, related] = await Promise.all([linkedFor(customerId), relatedCustomerIds(customerId)]);
  const ties = rows.map((r) => ({
    order: r.kind === "order" ? r.value : null,
    email: r.kind === "email" ? r.value : r.orderEmail,
    name: r.orderCustomer,
    reason: r.reason,
    source: r.source,
  }));
  if (!related.length) return { ties, profiles: [] };
  const people = await db.select().from(customers).where(inArray(customers.id, related));
  const convs = await db.query.conversations.findMany({
    where: inArray(conversations.customerId, related),
    orderBy: (c, { desc }) => [desc(c.lastMessageAt)],
    with: { channel: { columns: { type: true } } },
    columns: { id: true, customerId: true },
  });
  return {
    ties,
    profiles: people.map((p) => {
      const c = convs.find((x) => x.customerId === p.id);
      return {
        id: p.id,
        name: p.name,
        contact: p.email ?? (p.instagramHandle ? `@${p.instagramHandle.replace(/^@/, "")}` : null) ?? p.facebookName ?? p.phone,
        channelType: c?.channel.type ?? null,
        conversationId: c?.id ?? null,
      };
    }),
  };
}
