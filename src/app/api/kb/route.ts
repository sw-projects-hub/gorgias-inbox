import { NextResponse, type NextRequest } from "next/server";
import { currentKb, kbAccess, saveKb } from "@/lib/kb/service";

/*
 * The knowledge base for the n8n bot (outside the sign-in; its own token):
 *   GET  /api/kb   Authorization: Bearer kb_ro_… | kb_rw_…   → { version, updated_at, content }  (?format=text → plain text)
 *   PUT  /api/kb   Authorization: Bearer kb_rw_…   body { content, note? } or text/plain   → { version }
 */

const bearer = (req: NextRequest) => req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? req.headers.get("x-api-key");
const deny = () => NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });

export async function GET(req: NextRequest) {
  if (!(await kbAccess(bearer(req)))) return deny();
  const kb = await currentKb();
  if (!kb) return NextResponse.json({ error: "empty" }, { status: 404 });
  if (req.nextUrl.searchParams.get("format") === "text")
    return new NextResponse(kb.content, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ETag: `"${kb.id}"` } });
  return NextResponse.json({ version: kb.id, updated_at: kb.createdAt, note: kb.note, content: kb.content }, { headers: { "Cache-Control": "no-store", ETag: `"${kb.id}"` } });
}

export async function PUT(req: NextRequest) {
  if ((await kbAccess(bearer(req))) !== "write") return deny();
  let content = "";
  let note: string | null = null;
  if (req.headers.get("content-type")?.includes("application/json")) {
    const body = (await req.json().catch(() => null)) as { content?: unknown; note?: unknown } | null;
    content = typeof body?.content === "string" ? body.content : "";
    note = typeof body?.note === "string" ? body.note.slice(0, 300) : null;
  } else content = await req.text();
  try {
    const row = await saveKb(content, note, "API (n8n)");
    return NextResponse.json({ version: row.id, updated_at: row.createdAt });
  } catch (e) {
    return NextResponse.json({ error: "bad_request", message: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
