import { NextResponse } from "next/server";
import { z } from "zod";
import { REASONS } from "@/lib/returns/rules";
import { submitReturn } from "@/lib/returns/service";

const Choice = z.object({
  items: z
    .array(
      z.object({
        lineId: z.string().max(200),
        quantity: z.number().int().min(1).max(50),
        reason: z.enum(REASONS),
        note: z.string().max(2000).nullable(),
        action: z.enum(["refund", "exchange"]),
        exchange: z.object({ variantId: z.string().max(200), title: z.string().max(200) }).nullable(),
      }),
    )
    .min(1)
    .max(50),
  shipping: z.object({
    method: z.enum(["locker", "courier"]),
    address: z.string().max(500).nullable(),
    phone: z.string().max(60).nullable(),
    date: z.string().max(20).nullable(),
  }),
  comment: z.string().max(2000).nullable(),
});

const MAX_BYTES = 12 * 1024 * 1024;

/** The customer sends the form: the answers as JSON, photos as files named "photo:<line id>". */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const parsed = Choice.safeParse(JSON.parse(String(form.get("choice") ?? "null")));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const photos: { lineId: string; file: File }[] = [];
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("photo:") || typeof v === "string") continue;
    if (!v.type.startsWith("image/") || v.size > MAX_BYTES) continue;
    photos.push({ lineId: k.slice(6), file: v });
  }
  try {
    const r = await submitReturn(token, parsed.data, photos);
    return NextResponse.json(r);
  } catch (e) {
    const code = e instanceof Error ? e.message : "error";
    const known = ["not_found", "already", "expired", "closed", "errPick", "errVariant", "errPhoto", "errCourier"];
    if (!known.includes(code)) console.error("[returns] submit failed", e);
    return NextResponse.json({ error: known.includes(code) ? code : "error" }, { status: code === "not_found" ? 404 : 400 });
  }
}
