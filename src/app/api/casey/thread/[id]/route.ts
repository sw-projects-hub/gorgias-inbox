import { caseyThread } from "@/lib/assistant/casey-thread";

/* A route, not a server action: actions run one at a time, and this one shouldn't wait behind Кейси's analysis. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const messages = await caseyThread(id);
  if (!messages) return Response.json({ error: "Разговорът не е намерен." }, { status: 404 });
  return Response.json({ messages });
}
