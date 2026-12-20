import "server-only";
import type { ShopifyShop } from "@/db/schema";
import { shopifyQuery, ShopifyError } from "./client";
import type { Money } from "./orders";

/** Every write here lands in the real store: callers confirm with the user first. */

type UserError = { field?: string[] | null; message: string };

function check(errors: UserError[] | undefined, what: string) {
  if (errors?.length) throw new ShopifyError(422, `${what}: ${errors.map((e) => e.message).join("; ")}`);
}

const gidNum = (gid: string) => gid.split("/").pop() ?? gid;

/* ───────────── Contact, address, note, tags ───────────── */

export interface AddressInput {
  firstName: string;
  lastName: string;
  company: string;
  address1: string;
  address2: string;
  city: string;
  zip: string;
  provinceCode: string;
  countryCode: string;
  phone: string;
}

export async function updateOrder(
  shop: ShopifyShop,
  orderId: string,
  input: { email?: string; phone?: string; note?: string; tags?: string[]; shippingAddress?: AddressInput },
) {
  const { shippingAddress, ...rest } = input;
  // The address is replaced as a whole; an empty province code would be rejected, so leave it out.
  const address = shippingAddress
    ? Object.fromEntries(Object.entries(shippingAddress).map(([k, v]) => [k, v.trim()]).filter(([k, v]) => !(k === "provinceCode" && !v)))
    : undefined;
  const r = await shopifyQuery<{ orderUpdate: { userErrors: UserError[] } }>(
    shop,
    `mutation($input: OrderInput!) { orderUpdate(input: $input) { order { id } userErrors { field message } } }`,
    { input: { id: orderId, ...rest, ...(address ? { shippingAddress: address } : {}) } },
  );
  check(r.orderUpdate.userErrors, "Shopify не прие промяната");
}

/* ───────────── Cancel ───────────── */

export type CancelReason = "CUSTOMER" | "DECLINED" | "FRAUD" | "INVENTORY" | "OTHER" | "STAFF";

export async function cancelOrder(
  shop: ShopifyShop,
  orderId: string,
  o: { reason: CancelReason; restock: boolean; notify: boolean; refund: boolean; staffNote?: string },
) {
  const r = await shopifyQuery<{ orderCancel: { job: { id: string } | null; orderCancelUserErrors: UserError[] } }>(
    shop,
    `mutation($id: ID!, $reason: OrderCancelReason!, $restock: Boolean!, $notify: Boolean, $refund: OrderCancelRefundMethodInput, $note: String) {
      orderCancel(orderId: $id, reason: $reason, restock: $restock, notifyCustomer: $notify, refundMethod: $refund, staffNote: $note) {
        job { id } orderCancelUserErrors { field message }
      }
    }`,
    {
      id: orderId,
      reason: o.reason,
      restock: o.restock,
      notify: o.notify,
      refund: o.refund ? { originalPaymentMethodsRefund: true } : null,
      note: o.staffNote?.slice(0, 255) || null,
    },
  );
  check(r.orderCancel.orderCancelUserErrors, "Отказът не мина");
}

/* ───────────── Variants (size/colour) ───────────── */

export interface VariantOption {
  id: string;
  title: string;
  price: string;
  available: boolean;
  stock: number | null;
  options: { name: string; value: string }[];
  image: string | null;
}

export async function productVariants(shop: ShopifyShop, productId: string) {
  const r = await shopifyQuery<{
    product: {
      title: string;
      featuredMedia: { preview: { image: { url: string } | null } | null } | null;
      variants: {
        nodes: {
          id: string;
          title: string;
          price: string;
          availableForSale: boolean;
          inventoryQuantity: number | null;
          selectedOptions: { name: string; value: string }[];
          image: { url: string } | null;
        }[];
      };
    } | null;
  }>(
    shop,
    `query($id: ID!) { product(id: $id) {
      title
      featuredMedia { preview { image { url(transform: { maxWidth: 120, maxHeight: 120 }) } } }
      variants(first: 100) { nodes { id title price availableForSale inventoryQuantity selectedOptions { name value } image { url(transform: { maxWidth: 120, maxHeight: 120 }) } } }
    } }`,
    { id: productId },
  );
  if (!r.product) throw new ShopifyError(404, "Продуктът вече не съществува в магазина.");
  const fallback = r.product.featuredMedia?.preview?.image?.url ?? null;
  return {
    title: r.product.title,
    variants: r.product.variants.nodes.map(
      (v): VariantOption => ({
        id: v.id,
        title: v.title,
        price: v.price,
        available: v.availableForSale,
        stock: v.inventoryQuantity,
        options: v.selectedOptions,
        image: v.image?.url ?? fallback,
      }),
    ),
  };
}

/* ───────────── Line edits (swap variant / change quantity) ───────────── */

export interface LineEdit {
  lineItemId: string;
  /** Replace the item with this variant (same quantity unless `quantity` is given). */
  variantId?: string | null;
  quantity: number;
  restock: boolean;
}

export interface EditPreview {
  calculatedOrderId: string;
  total: Money;
  outstanding: Money;
  originalTotal: Money;
}

const CALC = `id totalPriceSet { shopMoney { amount currencyCode } } totalOutstandingSet { shopMoney { amount currencyCode } }
  originalOrder { totalPriceSet { shopMoney { amount currencyCode } } }`;
type Calc = {
  id: string;
  totalPriceSet: { shopMoney: Money };
  totalOutstandingSet: { shopMoney: Money };
  originalOrder: { totalPriceSet: { shopMoney: Money } };
};

/**
 * Stages the change in a Shopify edit session and returns the new totals. Nothing changes on the
 * order until `commitEdit`; an uncommitted session simply expires.
 */
export async function previewEdit(shop: ShopifyShop, orderId: string, e: LineEdit): Promise<EditPreview> {
  const begin = await shopifyQuery<{
    orderEditBegin: { calculatedOrder: { id: string; lineItems: { nodes: { id: string; quantity: number; variant: { id: string } | null }[] } } | null; userErrors: UserError[] };
  }>(
    shop,
    `mutation($id: ID!) { orderEditBegin(id: $id) { calculatedOrder { id lineItems(first: 50) { nodes { id quantity variant { id } } } } userErrors { field message } } }`,
    { id: orderId },
  );
  check(begin.orderEditBegin.userErrors, "Поръчката не може да се редактира");
  const calc = begin.orderEditBegin.calculatedOrder!;
  // An existing line keeps its number as a CalculatedLineItem.
  const line = calc.lineItems.nodes.find((l) => gidNum(l.id) === gidNum(e.lineItemId));
  if (!line) throw new ShopifyError(404, "Не намерих този продукт в поръчката.");

  let last: Calc | null = null;
  const swap = e.variantId && e.variantId !== line.variant?.id;
  const setQty = await shopifyQuery<{ orderEditSetQuantity: { calculatedOrder: Calc | null; userErrors: UserError[] } }>(
    shop,
    `mutation($id: ID!, $line: ID!, $q: Int!, $restock: Boolean) { orderEditSetQuantity(id: $id, lineItemId: $line, quantity: $q, restock: $restock) {
      calculatedOrder { ${CALC} } userErrors { field message } } }`,
    { id: calc.id, line: line.id, q: swap ? 0 : e.quantity, restock: e.restock },
  );
  check(setQty.orderEditSetQuantity.userErrors, "Бройката не може да се смени");
  last = setQty.orderEditSetQuantity.calculatedOrder;

  if (swap && e.quantity > 0) {
    const add = await shopifyQuery<{ orderEditAddVariant: { calculatedOrder: Calc | null; userErrors: UserError[] } }>(
      shop,
      `mutation($id: ID!, $v: ID!, $q: Int!) { orderEditAddVariant(id: $id, variantId: $v, quantity: $q, allowDuplicates: true) {
        calculatedOrder { ${CALC} } userErrors { field message } } }`,
      { id: calc.id, v: e.variantId, q: e.quantity },
    );
    check(add.orderEditAddVariant.userErrors, "Новият вариант не може да се добави");
    last = add.orderEditAddVariant.calculatedOrder;
  }
  if (!last) throw new ShopifyError(500, "Shopify не върна изчислената поръчка.");
  return {
    calculatedOrderId: last.id,
    total: last.totalPriceSet.shopMoney,
    outstanding: last.totalOutstandingSet.shopMoney,
    originalTotal: last.originalOrder.totalPriceSet.shopMoney,
  };
}

export async function commitEdit(shop: ShopifyShop, calculatedOrderId: string, notify: boolean, staffNote: string) {
  const r = await shopifyQuery<{ orderEditCommit: { userErrors: UserError[] } }>(
    shop,
    `mutation($id: ID!, $notify: Boolean, $note: String) { orderEditCommit(id: $id, notifyCustomer: $notify, staffNote: $note) { order { id } userErrors { field message } } }`,
    { id: calculatedOrderId, notify, note: staffNote.slice(0, 255) },
  );
  check(r.orderEditCommit.userErrors, "Промяната не се записа");
}
