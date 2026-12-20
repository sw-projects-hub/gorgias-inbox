import type { NextRequest } from "next/server";
import { signedFileUrl } from "@/lib/gorgias/files";

/** Opens a message attachment: redirects to a fresh signed link (works for Gorgias' private files too). */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/files/[messageId]/[index]">) {
  const { messageId, index } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(messageId) || !/^\d{1,3}$/.test(index)) return new Response("Not found", { status: 404 });
  const url = await signedFileUrl(messageId, Number(index));
  if (!url) return new Response("Not found", { status: 404 });
  return new Response(null, { status: 307, headers: { location: url, "cache-control": "private, max-age=300" } });
}
