import { readTracking } from "@/lib/tracking";
import { estimate, transitFor, transitStats } from "@/lib/tracking/transit";

/**
 * Tracking history for the order panel: ?n=NUMBER (repeatable), &fresh=1 to read the page again now,
 * and &shop=&ordered=&country= for a delivery estimate from the store's recent deliveries.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const p = url.searchParams;
  const [found, stats] = await Promise.all([readTracking(p.getAll("n").slice(0, 6), { fresh: p.get("fresh") === "1" }), transitStats().catch(() => null)]);
  const transit = transitFor(stats, p.get("shop"));
  const ordered = Date.parse(p.get("ordered") ?? "");
  return Response.json(
    Object.fromEntries(
      [...found].map(([n, t]) => [n, { ...t, eta: transit && Number.isFinite(ordered) ? estimate(t, ordered, transit, p.get("country")) : null }]),
    ),
  );
}
