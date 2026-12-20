import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { channels, gorgiasAccounts, stores } from "@/db/schema";
import { paginate } from "./client";
import type { Ctx } from "./sync";
import { STORE_PALETTE } from "./palette";

/**
 * One Gorgias account can hold several stores ("CavoWear - Slovakia", "Lustivo - Croatia", …).
 * In Gorgias they show up as view sections, each holding a view per integration. We mirror that:
 * section → store, and every integration a section's views point at → that store's channels.
 *
 * The views API isn't verified against a live account yet, so this is best-effort: on any error the
 * channels simply stay where they are and can be moved by hand in Настройки → Канали.
 */

interface GSection {
  id: number;
  name: string;
  decoration?: { emoji?: string | null; color?: string | null } | null;
}
interface GView {
  id: number;
  name: string;
  section_id: number | null;
  filters?: unknown;
  deactivated_datetime?: string | null;
}


const norm = (s: string | null | undefined) =>
  (s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}@.]+/gu, " ")
    .trim();

/** Which of the account's integrations a view is about: ids in its filter, else a name/address match. */
function integrationsOfView(ctx: Ctx, v: GView): number[] {
  const found = new Set<number>();
  const filters = typeof v.filters === "string" ? v.filters : JSON.stringify(v.filters ?? "");
  for (const m of filters.matchAll(/\d{3,}/g)) {
    const id = Number(m[0]);
    if (ctx.integrations.has(id)) found.add(id);
  }
  if (found.size) return [...found];

  const name = norm(v.name);
  if (!name) return [];
  for (const i of ctx.integrations.values()) {
    const candidates = [i.meta?.address, i.name, i.meta?.name, i.meta?.instagram?.username].map(norm).filter((c) => c.length >= 3);
    if (candidates.some((c) => name === c || name.includes(c))) found.add(i.id);
  }
  return [...found];
}

export async function syncStores(ctx: Ctx) {
  const sections: GSection[] = [];
  const views: GView[] = [];
  try {
    await paginate<GSection>(ctx.cfg, "/view-sections", {}, (items) => void sections.push(...items));
    await paginate<GView>(ctx.cfg, "/views", {}, (items) => void views.push(...items));
  } catch (e) {
    console.warn(`[gorgias:${ctx.cfg.domain}] stores not synced:`, e instanceof Error ? e.message : e);
    return;
  }

  // Sections that actually group integrations are stores; others ("My views", "Escalations"…) are ignored.
  const integrationsBySection = new Map<number, Set<number>>();
  for (const v of views) {
    if (v.section_id == null || v.deactivated_datetime) continue;
    const ids = integrationsOfView(ctx, v);
    if (!ids.length) continue;
    const set = integrationsBySection.get(v.section_id) ?? new Set<number>();
    ids.forEach((id) => set.add(id));
    integrationsBySection.set(v.section_id, set);
  }

  const existing = await db.select().from(stores).where(eq(stores.accountId, ctx.accountId));
  const [acc] = await db.select({ ignored: gorgiasAccounts.ignoredSections }).from(gorgiasAccounts).where(eq(gorgiasAccounts.id, ctx.accountId));
  const ignored = new Set(acc?.ignored ?? []);
  let position = 0;
  for (const s of sections) {
    const ids = integrationsBySection.get(s.id);
    if (!ids?.size) continue;
    // Deleted in the app (Настройки → Магазини): leave it gone, and its channels where the user put them.
    if (ignored.has(s.id)) continue;
    const name = s.name.trim() || `Магазин ${position + 1}`;
    const had = existing.find((e) => e.gorgiasSectionId === s.id);
    let storeId: string;
    if (had) {
      storeId = had.id;
      // Keep the user's own order (set by drag & drop); only the name follows Gorgias, unless renamed in the app.
      if (!had.nameManual) await db.update(stores).set({ name }).where(eq(stores.id, had.id));
    } else {
      const [row] = await db
        .insert(stores)
        .values({
          accountId: ctx.accountId,
          gorgiasSectionId: s.id,
          name,
          position: existing.length + position,
          color: s.decoration?.color || STORE_PALETTE[(existing.length + position) % STORE_PALETTE.length],
        })
        .onConflictDoNothing()
        .returning({ id: stores.id });
      if (!row) continue;
      storeId = row.id;
    }
    position++;
    // Hand-moved channels keep their store.
    await db
      .update(channels)
      .set({ storeId })
      .where(
        and(
          eq(channels.accountId, ctx.accountId),
          inArray(channels.gorgiasIntegrationId, [...ids]),
          eq(channels.storeManual, false),
        ),
      );
  }
}

