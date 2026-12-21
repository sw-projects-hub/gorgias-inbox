import "server-only";
import { getConversation } from "@/lib/inbox/queries";
import { findCustomerOrders, type ShopOrder } from "@/lib/shopify/orders";
import { readTracking, trackingText, type Tracking } from "@/lib/tracking";
import { estimate, transitFor, transitStats, transitText, type StoreTransit } from "@/lib/tracking/transit";
import { db } from "@/db";
import { shopifyShops } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getAi, logUsage } from "./client";
import { customerImages, imageBlocks } from "./images";
import { customerHistory } from "./history";
import { crmOrder, crmOrderText, crmSettings, crmStock, crmStockText } from "@/lib/crm/client";
import { kbSystemBlock } from "@/lib/kb/service";

const CHAT = new Set<string>(["facebook_messenger", "instagram_dm", "facebook_comments", "instagram_comments"]);
const MAX_MESSAGES = 20;

const SYSTEM = `You are the customer support agent of an online store and write a draft reply to the customer. A human agent reviews and edits the draft before it is sent, and it is then translated into the customer's language, so:

- Write the draft in Bulgarian, whatever language the customer used.
- Answer what the customer actually asked in their latest messages, using the conversation and the order data from Shopify. Be specific: order number, items, sizes, delivery status, tracking number and link when they help.
- The customer's latest images (screenshots, product photos, photos of damaged items) come with the conversation: use what they show, e.g. name the product from a screenshot.
- You also get the customer's other conversations with the team: if they already asked the same thing or were promised something, keep to it and don't make them repeat themselves.
- Delivery questions ("where is my parcel", "when will it arrive", "it hasn't come"): read the tracking history under the order. Say in plain words where the parcel is now and what happens next, the way a person who just checked the tracking would; translate the courier's terms (hub, depot, PUDO, parcel terminal). Don't paste the raw history.
  · On the way: say where it is and that it is moving, and give the ESTIMATE window under the tracking as "most likely between … and …" (it comes from this store's real deliveries). Never promise an exact date unless it is out for delivery today.
  · Not shipped yet, or no tracking: use <delivery_times> for this store (e.g. "usually about N days from the order") without promising a date.
  · Out for delivery: it should arrive today; ask them to keep the phone close.
  · Waiting at a pickup point / parcel terminal / office (often after a missed delivery): say so clearly, where if the history names it, that they need to collect it, and that it goes back to us if not collected in time ([срок за взимане] if unknown).
  · Missed delivery / failed attempt: explain what the courier wrote and how to get it delivered again (the courier's page link).
  · No movement for 4+ days: reassure them, say we are checking with the courier and will write back; don't blame the customer.
  · Shown as delivered but the customer says it didn't come: give the delivery date, ask them to check with neighbours / the mailbox / the pickup point, and say we will open a claim with the courier if it doesn't turn up.
  · Returning to us: say so and that the team will contact them about re-sending or a refund.
  Give the store's tracking link for the customer (the "Tracking page for the customer" line) when it helps.
- Never invent facts. If something the reply needs is not in the data (a return address, a refund amount, a date), put a short placeholder in square brackets, e.g. [адрес за връщане], so the agent fills it in.
- Don't promise refunds, discounts, exchanges or cancellations unless the agent's instructions say so or the order data shows it already happened; otherwise say the team will check and get back.
- Friendly, warm and short. Address the customer politely by first name. No marketing language, no emojis unless the customer uses them.
- Email: greeting, the answer in a few short paragraphs, sign-off "Поздрави,\\nЕкипът на {store}". Chat or comment: one to three short sentences, no greeting line or sign-off.
- If the agent gave instructions, follow them: they decide what the reply says.
- <crm> is the fulfillment CRM: the real state at the warehouse and the courier, and stock per SKU. For "where is my order" and "is it in stock" it is more exact than Shopify: prefer it. Say "back in stock" only when available > 0; for an expected delivery give its ETA as approximate. Never promise a cancellation the CRM says is not possible.
- An INTERNAL NOTE starting with "AI SUGGESTED REPLY" is the team's n8n bot analysis of this ticket under the team's rules (damage triage, voucher ladder, authenticity, returns). Keep to its decision and offer unless the agent's instructions or newer messages say otherwise; write it as the Bulgarian draft.

Return only the reply text, with no notes or explanations.`;

const money = (m: { amount: string; currencyCode: string }) => `${Number(m.amount).toFixed(2)} ${m.currencyCode}`;

function orderText(o: ShopOrder, tracks: Map<string, Tracking>, transit: StoreTransit | null) {
  const lines = [
    `Order ${o.name} — placed ${o.createdAt.slice(0, 10)}${o.cancelledAt ? `, CANCELLED ${o.cancelledAt.slice(0, 10)}` : ""}`,
    `Payment: ${o.displayFinancialStatus ?? "?"}; fulfillment: ${o.displayFulfillmentStatus}; total ${money(o.totalPriceSet.shopMoney)}` +
      (Number(o.totalRefundedSet.shopMoney.amount) ? `; refunded ${money(o.totalRefundedSet.shopMoney)}` : "") +
      (Number(o.totalOutstandingSet.shopMoney.amount) ? `; still to pay ${money(o.totalOutstandingSet.shopMoney)}` : ""),
    "Items: " +
      o.lineItems.nodes
        .map((l) => `${l.currentQuantity}× ${l.title}${l.variantTitle ? ` (${l.variantTitle})` : ""} ${money(l.originalUnitPriceSet.shopMoney)}${l.currentQuantity < l.quantity ? ` [${l.quantity - l.currentQuantity} removed]` : ""}`)
        .join("; "),
  ];
  const a = o.shippingAddress;
  if (a) lines.push(`Ship to: ${[a.name, a.address1, a.address2, a.zip, a.city, a.country].filter(Boolean).join(", ")}`);
  for (const f of o.fulfillments) {
    const t = f.trackingInfo.map((t) => [t.company, t.number, t.url].filter(Boolean).join(" ")).join("; ");
    lines.push(`Shipment ${f.createdAt.slice(0, 10)}: ${f.displayStatus ?? f.status}${t ? ` — tracking ${t}` : ""}`);
    for (const ti of f.trackingInfo) {
      const tr = ti.number ? tracks.get(ti.number.trim()) : undefined;
      if (!tr) continue;
      lines.push(trackingText(tr).replace(/^/gm, "  "));
      const eta = transit ? estimate(tr, Date.parse(o.createdAt), transit, o.shippingAddress?.countryCodeV2 ?? null) : null;
      if (eta)
        lines.push(
          eta.late
            ? `  ESTIMATE: the parcel is ${eta.stage} and is already later than 80% of this store's deliveries; expect it soon but don't promise a day, and say we're checking with the courier.`
            : `  ESTIMATE (from this store's recent deliveries; the parcel is ${eta.stage}): first delivery attempt / ready for pickup most likely ${eta.from === eta.to ? eta.from : `between ${eta.from} and ${eta.to}`}.`,
        );
    }
  }
  if (o.statusPageUrl) lines.push(`Order status page: ${o.statusPageUrl}`);
  if (o.note) lines.push(`Staff note: ${o.note}`);
  return lines.join("\n");
}

/** The CRM's view of the customer's latest orders and the stock of their items (null when the CRM isn't connected). */
async function crmContext(orders: ShopOrder[], onlyNumbers: string[] = []) {
  if ((!orders.length && !onlyNumbers.length) || !(await crmSettings().catch(() => null))) return null;
  const recent = orders.slice(0, 3);
  // Numbers the customer gave that Shopify didn't find (another shop, a typo there): asked from the CRM by number alone.
  const extra = onlyNumbers.slice(0, 3);
  const [found, more] = await Promise.all([
    Promise.all(recent.map((o) => crmOrder(o.name, o.email).catch(() => null))),
    Promise.all(extra.map((n) => crmOrder(n, null).catch(() => null))),
  ]);
  const skus = [
    ...new Set([
      ...recent.flatMap((o) => o.lineItems.nodes.map((l) => l.sku ?? "").filter(Boolean)),
      ...more.flatMap((o) => (o?.items ?? []).map((i) => i.sku ?? "").filter(Boolean)),
    ]),
  ];
  const stock = await crmStock(skus).catch(() => null);
  const parts = [...found, ...more].filter((o) => !!o).map(crmOrderText);
  if (stock) for (const sku of skus) parts.push(crmStockText(sku, stock.get(sku) ?? []));
  return parts.length ? `<crm>\n${parts.join("\n")}\n</crm>` : null;
}

/**
 * What Claude needs to know about a case: the context line, the customer's Shopify orders and the
 * thread (inbound messages in their Bulgarian translation when there is one).
 */
export async function caseContext(conversationId: string, agentName: string | null) {
  const conv = await getConversation(conversationId);
  if (!conv) throw new Error("Разговорът не е намерен.");
  const store = conv.channel.store?.name ?? conv.channel.name;
  const chat = CHAT.has(conv.channel.type);
  const thread = conv.messages
    .filter((m) => m.body.trim() && m.body !== "(празно съобщение)")
    .slice(-MAX_MESSAGES)
    .map((m) => {
      const who = m.kind === "inbound" ? "CUSTOMER" : m.kind === "note" ? "INTERNAL NOTE (team only)" : `AGENT${m.agent ? ` ${m.agent.name}` : ""}`;
      const shown = (m.kind === "inbound" && m.translation) || m.body;
      // The inbox shows a shortened email; the quoted earlier mail often says what it's really about.
      const text = m.fullText ? `${shown}\n[The whole email, with the quoted earlier text:]\n${m.fullText.slice(0, 5000)}` : shown;
      const files = m.attachments.length ? ` [${m.attachments.length} attachment(s); the customer's latest images are shown with this message]` : "";
      return `<message from="${who}" at="${m.createdAt.toISOString().slice(0, 16).replace("T", " ")}">\n${text.slice(0, 6000)}${files}\n</message>`;
    })
    .join("\n");

  const lookupText = [conv.subject ?? "", ...conv.messages.filter((m) => m.kind === "inbound").map((m) => m.body.slice(0, 2000))].join("\n");
  const orders = await findCustomerOrders({ email: conv.customer.email, text: lookupText, storeId: conv.channel.store?.id ?? null, customerId: conv.customer.id }).catch(() => null);
  const shown = orders?.connected ? orders.results.flatMap((r) => r.orders.slice(0, 5).map((o) => ({ shop: r.shop.name, o }))) : [];
  // The live tracking of recent shipments (the courier's own history, not just Shopify's status).
  const recent = Date.now() - 120 * 86_400_000;
  const numbers = shown.flatMap(({ o }) =>
    o.cancelledAt ? [] : o.fulfillments.filter((f) => Date.parse(f.createdAt) > recent).flatMap((f) => f.trackingInfo.map((t) => t.number ?? "")),
  );
  const [tracks, stats, storeShops] = await Promise.all([
    readTracking(numbers).catch(() => new Map<string, Tracking>()),
    transitStats().catch(() => null),
    conv.channel.store?.id ? db.select({ name: shopifyShops.name }).from(shopifyShops).where(eq(shopifyShops.storeId, conv.channel.store.id)) : Promise.resolve([]),
  ]);
  const orderList = shown.map(({ shop, o }) => `[${shop}]\n${orderText(o, tracks, transitFor(stats, shop))}`);
  // How long this store's deliveries take, for "when will it come" (also before anything has shipped).
  const transitNames = [...new Set([...shown.map((x) => x.shop), ...storeShops.map((s) => s.name)])];
  const transitBlock = transitNames
    .map((n) => transitFor(stats, n))
    .filter((t): t is StoreTransit => !!t)
    .map(transitText)
    .join("\n");

  const context = [
    `Store: ${store}`,
    `Channel: ${chat ? "chat / social message" : "email"} (${conv.channel.type})`,
    `Today: ${new Date().toISOString().slice(0, 10)}`,
    `Customer: ${conv.customer.name}${conv.customer.email ? ` <${conv.customer.email}>` : ""}`,
    conv.subject ? `Subject: ${conv.subject}` : "",
    agentName ? `Agent writing the reply: ${agentName}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const ordersBlock =
    `<shopify_orders>\n${orderList.length ? orderList.join("\n\n") : orders?.connected ? "No orders found for this customer." : "Shopify is not connected."}\n</shopify_orders>` +
    (transitBlock ? `\n<delivery_times>\n${transitBlock}\n</delivery_times>` : "");
  const [images, history, crmBlock] = await Promise.all([customerImages(conv.messages), customerHistory(conversationId), crmContext(
      shown.map((x) => x.o),
      (orders?.names ?? []).filter((n) => !shown.some((x) => x.o.name.replace(/^#/, "").toUpperCase() === n.replace(/^#/, "").toUpperCase())),
    ),
  ]);
  return { conv, store, chat, context, ordersBlock: ordersBlock + (crmBlock ? `\n${crmBlock}` : ""), historyBlock: history.block, pastCases: history.cases, thread, images };
}

/** A Bulgarian draft reply for a conversation, from the thread and the customer's Shopify orders. */
export async function draftReply(conversationId: string, instructions: string, agentName: string | null) {
  const ai = await getAi();
  if (!ai) throw new Error("Claude не е свързан. Добави ключа в Настройки → Интеграции.");
  const { store, context, ordersBlock, historyBlock, thread, images } = await caseContext(conversationId, agentName);

  const prompt = [
    `<context>\n${context}\n</context>`,
    ordersBlock,
    historyBlock,
    `<conversation>\n${thread}\n</conversation>`,
    instructions.trim() ? `<agent_instructions>\n${instructions.trim()}\n</agent_instructions>` : "",
    "Write the draft reply to the customer's latest message.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const kb = await kbSystemBlock();
  const res = await ai.client.messages.create({
    model: ai.model,
    max_tokens: 16000,
    output_config: { effort: "medium" },
    system: [{ type: "text", text: SYSTEM.replace("{store}", store) }, ...(kb ? [{ type: "text" as const, text: kb, cache_control: { type: "ephemeral" as const } }] : [])],
    messages: [{ role: "user", content: [...imageBlocks(images), { type: "text", text: prompt }] }],
  });
  logUsage("draft", res);
  if (res.stop_reason === "refusal") throw new Error("Claude отказа да напише отговор за този разговор.");
  const text = res.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
  if (!text) throw new Error("Claude не върна текст. Опитай пак.");
  return text;
}
