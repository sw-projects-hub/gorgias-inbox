import "server-only";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  channels,
  conversations,
  customers,
  messages,
  returnPhotos,
  returnRequests,
  shopifyShops,
  stores,
  type ReturnChoice,
  type ReturnLine,
  type ReturnRequest,
  type ReturnStatus,
} from "@/db/schema";
import { findCustomerOrders, type ShopOrder } from "@/lib/shopify/orders";
import { readTracking } from "@/lib/tracking";
import { productVariants } from "@/lib/shopify/order-edit";
import { TEST_STORE_ID, testVariants } from "@/lib/test-mode";
import {
  LINK_MESSAGE,
  asFormLang,
  fill,
  storeLang,
  type FormLang,
} from "./i18n";
import {
  LINK_DAYS,
  REASONS,
  blockedReason,
  deadlineFrom,
  needsPhoto,
  shippingPayer,
  windowState,
} from "./rules";

/** Short number the customer and the team quote, e.g. "R-7F3A2C". */
export const requestNumber = (id: string) =>
  `R-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

/** When the carrier confirmed delivery (the latest delivered fulfillment). */
function deliveredOf(o: ShopOrder) {
  const ds = o.fulfillments
    .map((f) => f.deliveredAt)
    .filter((d): d is string => !!d);
  return ds.length ? new Date(ds.sort().at(-1)!) : null;
}

/** Shopify's delivery date, or the courier's when Shopify never got it (Speedy, DPD, Venipak often don't report it). */
async function deliveredWithTracking(o: ShopOrder) {
  const fromShopify = deliveredOf(o);
  if (
    fromShopify ||
    o.cancelledAt ||
    Date.now() - Date.parse(o.createdAt) > 90 * 86_400_000
  )
    return fromShopify;
  const numbers = o.fulfillments.flatMap((f) =>
    f.trackingInfo.map((t) => t.number ?? ""),
  );
  const found = await readTracking(numbers).catch(() => null);
  const ds = [...(found?.values() ?? [])]
    .map((t) => t.facts.deliveredAt)
    .filter((d): d is string => !!d);
  return ds.length ? new Date(ds.sort().at(-1)!.replace(" ", "T")) : null;
}

async function conversationContext(conversationId: string) {
  const [c] = await db
    .select({
      email: customers.email,
      name: customers.name,
      customerId: customers.id,
      storeId: channels.storeId,
      storeName: stores.name,
    })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .innerJoin(channels, eq(channels.id, conversations.channelId))
    .leftJoin(stores, eq(stores.id, channels.storeId))
    .where(eq(conversations.id, conversationId));
  if (!c) throw new Error("Разговорът не е намерен.");
  const msgs = await db
    .select({ body: messages.body, lang: messages.lang, kind: messages.kind })
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(desc(messages.createdAt))
    .limit(30);
  const text = msgs.map((m) => m.body).join("\n");
  const lang =
    asFormLang(msgs.find((m) => m.kind === "inbound" && m.lang)?.lang) ??
    storeLang(c.storeName) ??
    "en";
  return { ...c, text, lang };
}

export type ReturnOrderOption = {
  id: string;
  name: string;
  shopName: string;
  createdAt: string;
  deliveredAt: string | null;
  deadline: string | null;
  window: "open" | "closed" | "not_delivered";
  items: number;
  blocked: number;
  existing: { number: string; status: ReturnStatus } | null;
};

/** The customer's orders a form can be sent for, newest first, with their return window. */
export async function returnOrders(
  conversationId: string,
): Promise<ReturnOrderOption[]> {
  const c = await conversationContext(conversationId);
  const found = await findCustomerOrders({
    email: c.email,
    text: c.text,
    storeId: c.storeId,
    customerId: c.customerId,
  });
  const orders = found.results.flatMap((r) =>
    r.orders.filter((o) => !o.cancelledAt).map((o) => ({ o, shop: r.shop })),
  );
  const existing = orders.length
    ? await db
        .select({
          id: returnRequests.id,
          orderId: returnRequests.orderId,
          status: returnRequests.status,
        })
        .from(returnRequests)
        .where(
          inArray(
            returnRequests.orderId,
            orders.map((x) => x.o.id),
          ),
        )
        .orderBy(desc(returnRequests.createdAt))
    : [];
  const recent = orders
    .sort((a, b) => b.o.createdAt.localeCompare(a.o.createdAt))
    .slice(0, 8);
  const deliveries = await Promise.all(
    recent.map(({ o }) => deliveredWithTracking(o)),
  );
  return recent.map(({ o, shop }, k) => {
    const delivered = deliveries[k];
    const ex = existing.find((e) => e.orderId === o.id);
    return {
      id: o.id,
      name: o.name,
      shopName: shop.name,
      createdAt: o.createdAt,
      deliveredAt: delivered?.toISOString() ?? null,
      deadline: deadlineFrom(delivered)?.toISOString() ?? null,
      window: windowState(delivered),
      items: o.lineItems.nodes.filter((l) => l.currentQuantity > 0).length,
      blocked: o.lineItems.nodes.filter((l) =>
        blockedReason({
          title: l.title,
          productType: l.variant?.product.productType,
          tags: l.variant?.product.tags,
        }),
      ).length,
      existing: ex ? { number: requestNumber(ex.id), status: ex.status } : null,
    };
  });
}

/** Makes the customer's form link for an order and the sentence to send with it, in their language. */
export async function createReturnLink(
  conversationId: string,
  orderId: string,
  origin: string,
) {
  const c = await conversationContext(conversationId);
  const found = await findCustomerOrders({
    email: c.email,
    text: c.text,
    storeId: c.storeId,
    customerId: c.customerId,
  });
  const hit = found.results
    .flatMap((r) => r.orders.map((o) => ({ o, shop: r.shop })))
    .find((x) => x.o.id === orderId);
  if (!hit) throw new Error("Поръчката не е намерена.");
  const { o, shop } = hit;
  const test = c.storeId === TEST_STORE_ID;

  const lines = linesOf(o);
  const delivered = await deliveredWithTracking(o);
  const token = randomBytes(18).toString("base64url");
  const [row] = await db
    .insert(returnRequests)
    .values({
      token,
      conversationId,
      storeId: c.storeId,
      shopId: test ? null : shop.id,
      test,
      orderId: o.id,
      orderName: o.name,
      customerName: o.customer?.displayName ?? c.name,
      customerEmail: o.email ?? c.email,
      lang: c.lang,
      currency: o.totalPriceSet.shopMoney.currencyCode,
      lines,
      deliveredAt: delivered,
      deadline: deadlineFrom(delivered),
      expiresAt: new Date(Date.now() + LINK_DAYS * 86_400_000),
    })
    .returning({ id: returnRequests.id });
  const url = `${origin}/r/${token}`;
  return {
    id: row.id,
    url,
    lang: c.lang as FormLang,
    message: fill(LINK_MESSAGE[c.lang as FormLang], { url, order: o.name }),
  };
}

/** The order's lines as the return form shows them; swimwear and such can't come back. */
function linesOf(o: ShopOrder): ReturnLine[] {
  return o.lineItems.nodes
    .filter((l) => l.currentQuantity > 0)
    .map((l) => {
      const blocked = blockedReason({
        title: l.title,
        productType: l.variant?.product.productType,
        tags: l.variant?.product.tags,
      });
      return {
        id: l.id,
        title: l.title,
        variantTitle: l.variantTitle,
        quantity: l.currentQuantity,
        image: l.image?.url ?? null,
        price: l.originalUnitPriceSet.shopMoney.amount,
        productId: l.variant?.product.id ?? null,
        variantId: l.variant?.id ?? null,
        returnable: !blocked,
        blocked,
      };
    });
}

export async function requestByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  const [row] = await db
    .select()
    .from(returnRequests)
    .where(eq(returnRequests.token, token));
  return row ?? null;
}

export type VariantChoice = {
  id: string;
  title: string;
  available: boolean;
  image: string | null;
};

/** The sizes and colors each returnable product comes in, for exchanges. */
export async function exchangeOptions(
  r: ReturnRequest,
): Promise<Record<string, VariantChoice[]>> {
  const ids = [
    ...new Set(
      r.lines
        .filter((l) => l.returnable && l.productId)
        .map((l) => l.productId!),
    ),
  ].slice(0, 10);
  const [shop] = r.shopId
    ? await db.select().from(shopifyShops).where(eq(shopifyShops.id, r.shopId))
    : [];
  const out: Record<string, VariantChoice[]> = {};
  await Promise.all(
    ids.map(async (pid) => {
      const p = r.test
        ? testVariants(pid)
        : shop
          ? await productVariants(shop, pid).catch(() => null)
          : null;
      if (p)
        out[pid] = p.variants.map((v) => ({
          id: v.id,
          title: v.title,
          available: v.available && (v.stock === null || v.stock > 0),
          image: v.image,
        }));
    }),
  );
  return out;
}

/** Why a request can't be filled in any more, or null when it can. */
export function closedReason(
  r: ReturnRequest,
): "already" | "expired" | "closed" | null {
  if (r.status !== "sent") return "already";
  if (r.expiresAt.getTime() < Date.now()) return "expired";
  if (windowState(r.deliveredAt) === "closed") return "closed";
  return null;
}

const MAX_PHOTOS = 6;

/** Saves the customer's answers (checked against the order and the rules) and tells the team in the conversation. */
export async function submitReturn(
  token: string,
  choice: ReturnChoice,
  photos: { lineId: string; file: File }[],
) {
  const r = await requestByToken(token);
  if (!r) throw new Error("not_found");
  const closed = closedReason(r);
  if (closed) throw new Error(closed);

  const lines = new Map(r.lines.map((l) => [l.id, l]));
  const options = await exchangeOptions(r);
  const items = choice.items.filter((i) => {
    const l = lines.get(i.lineId);
    return (
      l?.returnable &&
      i.quantity >= 1 &&
      i.quantity <= l.quantity &&
      (REASONS as readonly string[]).includes(i.reason)
    );
  });
  if (!items.length) throw new Error("errPick");
  for (const i of items) {
    if (i.action === "exchange") {
      const l = lines.get(i.lineId)!;
      const v = options[l.productId ?? ""]?.find(
        (x) => x.id === i.exchange?.variantId,
      );
      if (!v?.available) throw new Error("errVariant");
      i.exchange = { variantId: v.id, title: v.title };
    } else i.exchange = null;
    if (needsPhoto(i.reason) && !photos.some((p) => p.lineId === i.lineId))
      throw new Error("errPhoto");
    i.note = i.note?.trim().slice(0, 600) || null;
  }
  const s = choice.shipping;
  if (s.method === "courier" && (!s.address?.trim() || !s.phone?.trim()))
    throw new Error("errCourier");
  const clean: ReturnChoice = {
    items,
    shipping: {
      method: s.method === "courier" ? "courier" : "locker",
      address: s.method === "courier" ? s.address!.trim().slice(0, 300) : null,
      phone: s.method === "courier" ? s.phone!.trim().slice(0, 40) : null,
      date:
        s.method === "courier" && /^\d{4}-\d{2}-\d{2}$/.test(s.date ?? "")
          ? s.date
          : null,
    },
    comment: choice.comment?.trim().slice(0, 1000) || null,
  };

  const jpegs = await Promise.all(
    photos.slice(0, MAX_PHOTOS).map(async (p) => ({
      lineId: p.lineId,
      data: (
        await sharp(Buffer.from(await p.file.arrayBuffer()), {
          animated: false,
        })
          .rotate()
          .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 80 })
          .toBuffer()
      ).toString("base64"),
    })),
  );

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(returnRequests)
      .set({
        choice: clean,
        status: "submitted",
        submittedAt: now,
        shippingPaidBy: shippingPayer(clean),
      })
      .where(
        and(eq(returnRequests.id, r.id), eq(returnRequests.status, "sent")),
      );
    if (jpegs.length)
      await tx
        .insert(returnPhotos)
        .values(
          jpegs.map((j) => ({
            requestId: r.id,
            lineId: j.lineId,
            data: j.data,
          })),
        );
    if (r.conversationId) {
      await tx
        .insert(messages)
        .values({
          conversationId: r.conversationId,
          kind: "note",
          authorType: "system",
          body: noteText(r, clean, jpegs.length),
          createdAt: now,
        });
    }
  });
  return { number: requestNumber(r.id) };
}

const REASON_BG: Record<string, string> = {
  size: "не става размерът",
  fit: "не стои добре",
  changed_mind: "промяна на решението",
  defect: "дефект",
  wrong_item: "грешен артикул",
  not_as_pictured: "не е като на снимката",
  other: "друго",
};

/** The internal note the conversation gets when the customer sends the form (Bulgarian, for the team). */
function noteText(r: ReturnRequest, c: ReturnChoice, photos: number) {
  const lines = new Map(r.lines.map((l) => [l.id, l]));
  return [
    `📦 Заявка за връщане/замяна ${requestNumber(r.id)} · поръчка ${r.orderName}`,
    ...c.items.map((i) => {
      const l = lines.get(i.lineId)!;
      const what =
        i.action === "exchange"
          ? `замяна с ${i.exchange?.title}`
          : "връщане на парите";
      return `• ${i.quantity}× ${l.title}${l.variantTitle ? ` (${l.variantTitle})` : ""}: ${what}; причина: ${REASON_BG[i.reason]}${i.note ? ` („${i.note}“)` : ""}`;
    }),
    `Изпращане: ${c.shipping.method === "courier" ? `куриер от ${c.shipping.address}, тел. ${c.shipping.phone}${c.shipping.date ? `, на ${c.shipping.date}` : ""}` : "от локър"}. Доставката е за сметка на ${shippingPayer(c) === "store" ? "магазина" : "клиента"}.`,
    photos ? `Снимки: ${photos}` : "",
    c.comment ? `Коментар: ${c.comment}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/* ───────────── The team's side ───────────── */

export type ReturnListItem = Omit<ReturnRequest, "token"> & {
  number: string;
  storeName: string | null;
  storeColor: string | null;
  photos: { id: string; lineId: string | null }[];
};

export async function listReturns(test: boolean): Promise<ReturnListItem[]> {
  const rows = await db
    .select({
      r: returnRequests,
      storeName: stores.name,
      storeColor: stores.color,
    })
    .from(returnRequests)
    .leftJoin(stores, eq(stores.id, returnRequests.storeId))
    .where(eq(returnRequests.test, test))
    .orderBy(desc(returnRequests.createdAt))
    .limit(300);
  const ids = rows.map((x) => x.r.id);
  const photos = ids.length
    ? await db
        .select({
          id: returnPhotos.id,
          requestId: returnPhotos.requestId,
          lineId: returnPhotos.lineId,
        })
        .from(returnPhotos)
        .where(inArray(returnPhotos.requestId, ids))
        .orderBy(asc(returnPhotos.createdAt))
    : [];
  return rows.map(({ r, storeName, storeColor }) => {
    const { token: _token, ...rest } = r;
    void _token;
    return {
      ...rest,
      number: requestNumber(r.id),
      storeName,
      storeColor,
      photos: photos
        .filter((p) => p.requestId === r.id)
        .map((p) => ({ id: p.id, lineId: p.lineId })),
    };
  });
}

export async function returnPhoto(id: string) {
  const [p] = await db
    .select({ data: returnPhotos.data })
    .from(returnPhotos)
    .where(eq(returnPhotos.id, id));
  return p ? Buffer.from(p.data, "base64") : null;
}

/** Moves a request along: approved / rejected / received / done. */
export async function setReturnStatus(
  id: string,
  status: Exclude<ReturnStatus, "sent" | "submitted">,
  note: string | null,
) {
  await db
    .update(returnRequests)
    .set({
      status,
      ...(note !== null
        ? { agentNote: note.trim().slice(0, 600) || null }
        : {}),
      ...(status === "approved" || status === "rejected"
        ? { decidedAt: new Date() }
        : {}),
    })
    .where(eq(returnRequests.id, id));
}

/* ───────────── Made by the team, by hand ───────────── */

export type ManualOrder = {
  shopId: string;
  shopName: string;
  storeId: string | null;
  id: string;
  name: string;
  createdAt: string;
  customerName: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  currency: string;
  deliveredAt: string | null;
  deadline: string | null;
  window: "open" | "closed" | "not_delivered";
  lines: ReturnLine[];
  options: Record<string, VariantChoice[]>;
  existing: { number: string; status: ReturnStatus } | null;
};

/** Orders found by number, email or customer name, in every shop (test orders in test mode). Nothing changes in Shopify. */
export async function searchOrdersForReturn(query: string, test: boolean): Promise<ManualOrder[]> {
  const { ordersIn } = await import("@/lib/shopify/orders");
  const { testOrdersFor } = await import("@/lib/test-mode");
  const q = query.trim();
  if (q.length < 3) return [];
  const isEmail = /@/.test(q);
  const isNumber = /\d{3,}/.test(q) && !/\s/.test(q.replace(/^#/, ""));
  const name = q.replace(/^#/, "");
  let found: { o: ShopOrder; shop: { id: string; name: string; storeId: string | null } }[];
  if (test) {
    const r = await testOrdersFor(isEmail ? [q.toLowerCase()] : [], isNumber ? [name] : [], !isEmail && !isNumber ? [q] : []);
    found = r.orders.map((o) => ({ o, shop: r.shop }));
  } else {
    const shops = await db.select().from(shopifyShops).orderBy(asc(shopifyShops.createdAt));
    const results = await Promise.all(
      shops.map((s) => ordersIn(s, isEmail ? [q.toLowerCase()] : [], isNumber ? [name] : [], !isEmail && !isNumber ? [`"${q.replace(/"/g, "")}"`] : [])),
    );
    found = results.flatMap((r) => r.orders.map((o) => ({ o, shop: r.shop })));
  }
  const recent = found
    .filter((x) => !x.o.cancelledAt)
    .sort((a, b) => b.o.createdAt.localeCompare(a.o.createdAt))
    .slice(0, 8);
  const existing = recent.length
    ? await db
        .select({ id: returnRequests.id, orderId: returnRequests.orderId, status: returnRequests.status })
        .from(returnRequests)
        .where(inArray(returnRequests.orderId, recent.map((x) => x.o.id)))
        .orderBy(desc(returnRequests.createdAt))
    : [];
  return Promise.all(
    recent.map(async ({ o, shop }) => {
      const delivered = await deliveredWithTracking(o);
      const lines = linesOf(o);
      const a = o.shippingAddress;
      const options = await exchangeOptions({ lines, shopId: test ? null : shop.id, test } as ReturnRequest);
      const ex = existing.find((e) => e.orderId === o.id);
      return {
        shopId: shop.id,
        shopName: shop.name,
        storeId: shop.storeId,
        id: o.id,
        name: o.name,
        createdAt: o.createdAt,
        customerName: o.customer?.displayName ?? ([a?.firstName, a?.lastName].filter(Boolean).join(" ") || o.name),
        email: o.email,
        phone: a?.phone ?? o.phone,
        address: a ? [a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") : null,
        currency: o.totalPriceSet.shopMoney.currencyCode,
        deliveredAt: delivered?.toISOString() ?? null,
        deadline: deadlineFrom(delivered)?.toISOString() ?? null,
        window: windowState(delivered),
        lines,
        options,
        existing: ex ? { number: requestNumber(ex.id), status: ex.status } : null,
      };
    }),
  );
}

/** A request the team fills in itself (phone call, chat elsewhere): saved straight as a new request, no link to the customer. */
export async function createManualReturn(input: { query: string; orderId: string; choice: ReturnChoice; status: "submitted" | "approved" }, test: boolean) {
  const order = (await searchOrdersForReturn(input.query, test)).find((o) => o.id === input.orderId);
  if (!order) throw new Error("Поръчката не е намерена.");
  const lines = new Map(order.lines.map((l) => [l.id, l]));
  const items = input.choice.items.filter((i) => {
    const l = lines.get(i.lineId);
    return l && i.quantity >= 1 && i.quantity <= l.quantity && (REASONS as readonly string[]).includes(i.reason);
  });
  if (!items.length) throw new Error("Избери поне един артикул.");
  for (const i of items) {
    if (i.action === "exchange") {
      const l = lines.get(i.lineId)!;
      const v = order.options[l.productId ?? ""]?.find((x) => x.id === i.exchange?.variantId);
      if (!v) throw new Error(`Избери с какво да се замени „${l.title}“.`);
      i.exchange = { variantId: v.id, title: v.title };
    } else i.exchange = null;
    i.note = i.note?.trim().slice(0, 600) || null;
  }
  const s = input.choice.shipping;
  const choice: ReturnChoice = {
    items,
    shipping: {
      method: s.method === "courier" ? "courier" : "locker",
      address: s.method === "courier" ? s.address?.trim().slice(0, 300) || null : null,
      phone: s.method === "courier" ? s.phone?.trim().slice(0, 40) || null : null,
      date: s.method === "courier" && /^\d{4}-\d{2}-\d{2}$/.test(s.date ?? "") ? s.date : null,
    },
    comment: input.choice.comment?.trim().slice(0, 1000) || null,
  };
  const now = new Date();
  const [row] = await db
    .insert(returnRequests)
    .values({
      token: randomBytes(18).toString("base64url"),
      conversationId: null,
      storeId: test ? TEST_STORE_ID : order.storeId,
      shopId: test ? null : order.shopId,
      test,
      orderId: order.id,
      orderName: order.name,
      customerName: order.customerName,
      customerEmail: order.email,
      lang: storeLang(order.shopName) ?? "en",
      currency: order.currency,
      lines: order.lines,
      deliveredAt: order.deliveredAt ? new Date(order.deliveredAt) : null,
      deadline: order.deadline ? new Date(order.deadline) : null,
      status: input.status,
      choice,
      shippingPaidBy: shippingPayer(choice),
      agentNote: "Създадена ръчно от екипа.",
      // The customer never gets a link to it: it can't be filled in from outside.
      expiresAt: now,
      submittedAt: now,
      decidedAt: input.status === "approved" ? now : null,
    })
    .returning({ id: returnRequests.id });
  return { id: row.id, number: requestNumber(row.id) };
}
