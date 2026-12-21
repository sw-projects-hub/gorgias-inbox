import { headers } from "next/headers";
import { getCurrentAgent } from "@/lib/current-agent";
import { currentKb, kbTokenInfo, listKbVersions } from "@/lib/kb/service";
import { KnowledgeEditor } from "./knowledge-editor";

export default async function KnowledgePage() {
  const h = await headers(); // first, so the page is never prerendered at build time
  const [kb, versions, tokens, me] = await Promise.all([currentKb(), listKbVersions(), kbTokenInfo(), getCurrentAgent()]);
  const origin = process.env.APP_URL?.replace(/\/$/, "") || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <div className="mb-8">
        <h1 className="text-xl font-semibold tracking-tight">База знания</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Правилата, политиките, протоколите и шаблоните на екипа. Кейси ги следва във всяка чернова, а n8n ботът за бележки в Gorgias чете
          същия текст, за да отговарят двата бота еднакво. Всяко запазване е нова версия.
        </p>
      </div>
      <KnowledgeEditor
        isAdmin={!!me?.isAdmin}
        content={kb?.content ?? ""}
        updated={kb ? { at: kb.createdAt.toISOString(), author: kb.author, note: kb.note } : null}
        versions={versions.map((v) => ({ id: v.id, note: v.note, author: v.author, at: v.createdAt.toISOString(), size: Number(v.size) }))}
        tokens={tokens}
        apiUrl={`${origin}/api/kb`}
      />
    </div>
  );
}
