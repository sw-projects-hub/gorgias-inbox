"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShop } from "@/lib/shopify/shops";
import { clearOrdersCache } from "@/lib/shopify/orders";
import {
  cancelOrder,
  commitEdit,
  previewEdit,
  productVariants,
  updateOrder,
  type EditPreview,
  type VariantOption,
} from "@/lib/shopify/order-edit";

/** Writes to Shopify from the inbox's order card. Each is confirmed in the UI first. */

type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };

const gid = (kind: string) => z.string().regex(new RegExp(`^gid://shopify/${kind}/\\d+$`));
const STAFF_NOTE = "Променено от Helpdesk";

async function withShop<T>(shopId: string, fn: (shop: NonNullable<Awaited<ReturnType<typeof getShop>>>) => Promise<T>, write = true): Promise<Result<T>> {
  try {
    const shop = await getShop(z.uuid().parse(shopId));
    if (!shop) return { ok: false, error: "Магазинът вече не е свързан." };
    const data = await fn(shop);
    if (write) {
      clearOrdersCache(shop.id);
      revalidatePath("/inbox");
    }
    return { ok: true, data };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: "Невалидни данни: " + e.issues.map((i) => i.message).join(", ") };
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

const address = z.object({
  firstName: z.string().max(100),
  lastName: z.string().max(100),
  company: z.string().max(100),
  address1: z.string().min(1, "адресът е задължителен").max(255),
  address2: z.string().max(255),
  city: z.string().min(1, "градът е задължителен").max(100),
  zip: z.string().max(20),
  provinceCode: z.string().max(10),
  countryCode: z.string().length(2),
  phone: z.string().max(40),
});

export async function saveOrderContact(
  shopId: string,
  orderId: string,
  input: { email: string; phone: string; shippingAddress: z.infer<typeof address> | null },
) {
  return withShop(shopId, async (shop) => {
    const email = z.union([z.literal(""), z.email("невалиден имейл")]).parse(input.email.trim());
    await updateOrder(shop, gid("Order").parse(orderId), {
      ...(email ? { email } : {}),
      phone: input.phone.trim(),
      ...(input.shippingAddress ? { shippingAddress: address.parse(input.shippingAddress) } : {}),
    });
    return null;
  });
}

export async function saveOrderNoteTags(shopId: string, orderId: string, note: string, tags: string[]) {
  return withShop(shopId, async (shop) => {
    const clean = z.array(z.string().trim().min(1).max(40)).max(50).parse([...new Set(tags.map((t) => t.trim()).filter(Boolean))]);
    await updateOrder(shop, gid("Order").parse(orderId), { note: z.string().max(5000).parse(note), tags: clean });
    return null;
  });
}

export async function cancelShopifyOrder(
  shopId: string,
  orderId: string,
  o: { reason: "CUSTOMER" | "DECLINED" | "FRAUD" | "INVENTORY" | "OTHER" | "STAFF"; restock: boolean; notify: boolean; refund: boolean; staffNote: string },
) {
  return withShop(shopId, async (shop) => {
    const reason = z.enum(["CUSTOMER", "DECLINED", "FRAUD", "INVENTORY", "OTHER", "STAFF"]).parse(o.reason);
    await cancelOrder(shop, gid("Order").parse(orderId), {
      reason,
      restock: !!o.restock,
      notify: !!o.notify,
      refund: !!o.refund,
      staffNote: [STAFF_NOTE, o.staffNote.trim()].filter(Boolean).join(": "),
    });
    return null;
  });
}

export async function loadVariants(shopId: string, productId: string): Promise<Result<{ title: string; variants: VariantOption[] }>> {
  return withShop(shopId, (shop) => productVariants(shop, gid("Product").parse(productId)), false);
}

const lineEdit = z.object({
  lineItemId: gid("LineItem"),
  variantId: gid("ProductVariant").nullable().optional(),
  quantity: z.number().int().min(0).max(99),
  restock: z.boolean(),
});

/** Stages the change and returns the new totals; the order itself doesn't change yet. */
export async function previewLineEdit(shopId: string, orderId: string, edit: z.infer<typeof lineEdit>): Promise<Result<EditPreview>> {
  return withShop(shopId, (shop) => previewEdit(shop, gid("Order").parse(orderId), lineEdit.parse(edit)), false);
}

export async function commitLineEdit(shopId: string, calculatedOrderId: string, notify: boolean) {
  return withShop(shopId, async (shop) => {
    await commitEdit(shop, gid("CalculatedOrder").parse(calculatedOrderId), !!notify, STAFF_NOTE);
    return null;
  });
}
