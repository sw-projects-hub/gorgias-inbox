"use server";

import { revalidatePath } from "next/cache";
import { geocodeAddress } from "@/lib/mapcho/osm";
import { z } from "zod";
import { applyAddress, decideByHand, dismissAddress, forgetNote, listOrdersForTeam, orderSummary, reopenAddress, revertAddress, saveMapchoSettings, scanAddressesNow } from "@/lib/mapcho/service";

const Id = z.uuid();
const S = z.string().max(300);
const Fields = z.object({
  firstName: S,
  lastName: S,
  company: S,
  address1: S,
  address2: S,
  city: S,
  zip: z.string().max(20),
  province: S,
  provinceCode: z.string().max(10),
  countryCode: z.string().max(3),
  phone: z.string().max(40),
});
const Note = z.string().max(500).nullable();
const Settings = z.object({
  enabled: z.boolean(),
  everyMin: z.union([z.literal(15), z.literal(30), z.literal(60), z.literal(180)]),
  tag: z.string().trim().min(1).max(60),
  excludedShops: z.array(z.uuid()).max(100),
  address1Only: z.boolean(),
  mapStyle: z.enum(["mapcho", "google"]),
});
type Fail = { ok: false; error: string };
const fail = (e: unknown): Fail => ({ ok: false, error: e instanceof Error ? e.message : String(e) });
const refresh = () => {
  revalidatePath("/mapcho");
  revalidatePath("/settings/mapcho");
};

/** Checks the confirmed orders now. */
export async function scanNow(fresh = false) {
  try {
    const r = await scanAddressesNow(z.boolean().parse(fresh));
    refresh();
    return { ok: true as const, ...r };
  } catch (e) {
    return fail(e);
  }
}

/** Writes the address to the Shopify order (the team clicked "Приложи"). */
export async function applyFix(id: string, fields: unknown, note: string | null) {
  try {
    await applyAddress(Id.parse(id), Fields.parse(fields), Note.parse(note));
    refresh();
    return { ok: true as const };
  } catch (e) {
    return fail(e);
  }
}

/** "The address is fine": nothing changes in Shopify; Мапи learns from it. */
export async function markFine(id: string, note: string | null) {
  try {
    await dismissAddress(Id.parse(id), Note.parse(note));
    refresh();
    return { ok: true as const };
  } catch (e) {
    return fail(e);
  }
}

/** Puts the original address back in Shopify (an undo of "Приложи" / "Запиши в Shopify"). */
export async function revertToOriginal(id: string) {
  try {
    await revertAddress(Id.parse(id));
    refresh();
    return { ok: true as const };
  } catch (e) {
    return fail(e);
  }
}

export async function reopen(id: string) {
  try {
    await reopenAddress(Id.parse(id));
    refresh();
    return { ok: true as const };
  } catch (e) {
    return fail(e);
  }
}

export async function saveSettings(input: unknown) {
  try {
    await saveMapchoSettings(Settings.parse(input));
    refresh();
    return { ok: true as const };
  } catch (e) {
    return fail(e instanceof z.ZodError ? new Error("Провери полетата: тагът не може да е празен.") : e);
  }
}

export async function forgetLessonNote(id: string) {
  try {
    await forgetNote(Id.parse(id));
    refresh();
    return { ok: true as const };
  } catch (e) {
    return fail(e);
  }
}

/** Where an address is on the map (OpenStreetMap), for Мапи's own map. */
export async function locateAddress(a: z.infer<typeof Fields>) {
  try {
    const f = Fields.parse(a);
    return { ok: true as const, spot: await geocodeAddress(f) };
  } catch (e) {
    return fail(e);
  }
}

/** The order's items, total and payment, for the card. */
export async function loadOrderSummary(id: string) {
  try {
    return { ok: true as const, summary: await orderSummary(Id.parse(id)) };
  } catch (e) {
    return fail(e);
  }
}

/** The Поръчки page's list, read again from Shopify when `fresh`. */
export async function loadTeamOrders(fresh: boolean) {
  try {
    return { ok: true as const, ...(await listOrdersForTeam(fresh)) };
  } catch (e) {
    return fail(e);
  }
}

/** The team's own decision on the Поръчки page: new address (written to Shopify), or null for "fine as is". */
export async function saveByHand(orderId: string, fields: z.input<typeof Fields> | null, note: string | null) {
  try {
    const r = await decideByHand(z.string().max(200).parse(orderId), fields ? Fields.parse(fields) : null, note ? z.string().max(500).parse(note) : null);
    revalidatePath("/mapcho");
    return { ok: true as const, ...r };
  } catch (e) {
    return fail(e);
  }
}
