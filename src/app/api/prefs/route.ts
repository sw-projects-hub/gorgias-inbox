import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { userPrefs } from "@/db/schema";
import { SYNCED_PREFS } from "@/lib/prefs-keys";

/** Every saved browser setting, by its localStorage key. */
export async function GET() {
  const rows = await db.select({ key: userPrefs.key, value: userPrefs.value }).from(userPrefs);
  return NextResponse.json(Object.fromEntries(rows.map((r) => [r.key, r.value])));
}

/** Saves one setting: { key, value }. Only the known keys are kept. */
export async function PUT(req: Request) {
  const body = (await req.json().catch(() => null)) as { key?: unknown; value?: unknown } | null;
  const key = typeof body?.key === "string" ? body.key : "";
  if (!(key in SYNCED_PREFS) || body?.value === undefined) return NextResponse.json({ error: "Непозната настройка" }, { status: 400 });
  await db
    .insert(userPrefs)
    .values({ key, value: body.value })
    .onConflictDoUpdate({ target: userPrefs.key, set: { value: body.value, updatedAt: sql`now()` } });
  return NextResponse.json({ ok: true });
}
