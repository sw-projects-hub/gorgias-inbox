"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { BookOpen, History, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { loadKnowledgeVersion, newKbToken, removeKbToken, restoreKnowledge, saveKnowledge } from "./actions";

type Version = { id: string; note: string | null; author: string | null; at: string; size: number };
type TokenInfo = { last4: string; createdAt: string } | null;
const when = (iso: string) => new Date(iso).toLocaleString("bg-BG", { dateStyle: "medium", timeStyle: "short" });

export function KnowledgeEditor({
  isAdmin,
  content,
  updated,
  versions,
  tokens,
  apiUrl,
}: {
  isAdmin: boolean;
  content: string;
  updated: { at: string; author: string | null; note: string | null } | null;
  versions: Version[];
  tokens: { read: TokenInfo; write: TokenInfo };
  apiUrl: string;
}) {
  const [text, setText] = useState(content);
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const [shown, setShown] = useState<{ kind: string; token: string } | null>(null);
  const dirty = text.trim() !== content.trim();

  return (
    <div className="space-y-6">
      <section className="rounded-xl border bg-background p-5 shadow-xs">
        <div className="mb-3 flex items-center gap-2">
          <BookOpen className="size-4" />
          <h2 className="text-[15px] font-semibold">Текст</h2>
          <span className="ml-auto text-xs text-muted-foreground">
            {text.length.toLocaleString("bg-BG")} символа
            {updated && <> · последно: {when(updated.at)}{updated.author ? `, ${updated.author}` : ""}</>}
          </span>
        </div>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={24}
          className="font-mono text-[12.5px] leading-relaxed"
          placeholder="Постави тук правилата от n8n (WHO THE STORES ARE, CORE POLICY, RESPONSE TEMPLATES, STYLE RULES, правила 0–26…)."
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <Input className="min-w-60 flex-1" placeholder="Какво промени? (по желание)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button
            disabled={pending || !dirty || !text.trim()}
            onClick={() =>
              start(async () => {
                const r = await saveKnowledge(text, note);
                if (!r.ok) return void toast.error(r.error);
                toast.success("Запазено. Кейси го ползва от следващата чернова.");
                setNote("");
              })
            }
          >
            Запази нова версия
          </Button>
        </div>
      </section>

      <section className="rounded-xl border bg-background p-5 shadow-xs">
        <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
          <History className="size-4" /> Версии
        </h2>
        {versions.length === 0 ? (
          <p className="text-xs text-muted-foreground">Още няма запазена версия.</p>
        ) : (
          <ul className="divide-y text-[12.5px]">
            {versions.map((v, i) => (
              <li key={v.id} className="flex items-center gap-2 py-2">
                <span className="w-40 shrink-0 text-muted-foreground">{when(v.at)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {v.note ?? "—"} <span className="text-muted-foreground">· {v.author ?? "?"} · {v.size.toLocaleString("bg-BG")} симв.</span>
                </span>
                {i === 0 ? (
                  <span className="text-[11px] font-medium text-emerald-700">в употреба</span>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const r = await loadKnowledgeVersion(v.id);
                          if (!r.ok) return void toast.error(r.error);
                          setText(r.content);
                          toast.message("Версията е в полето. „Запази“, за да я пуснеш.");
                        })
                      }
                    >
                      Виж
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const r = await restoreKnowledge(v.id);
                          if (!r.ok) return void toast.error(r.error);
                          toast.success("Версията е върната.");
                        })
                      }
                    >
                      Върни
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border bg-background p-5 shadow-xs">
        <h2 className="mb-1 flex items-center gap-2 text-[15px] font-semibold">
          <KeyRound className="size-4" /> Достъп за n8n
        </h2>
        <p className="mb-3 text-xs text-muted-foreground">
          n8n чете базата с <b>GET {apiUrl}</b> (или <b>?format=text</b> за чист текст) и може да запише нова версия с <b>PUT</b>. В n8n: HTTP Request →
          Header Auth, име <code>Authorization</code>, стойност <code>Bearer &lt;токен&gt;</code>. Токенът се показва само веднъж; сложи го направо в
          credentials на n8n, не в чат.
        </p>
        {(["read", "write"] as const).map((kind) => {
          const t = tokens[kind];
          return (
            <div key={kind} className="flex flex-wrap items-center gap-2 border-t py-2.5 text-[12.5px]">
              <span className="w-44 font-medium">{kind === "read" ? "Само четене (kb_ro_…)" : "Четене и запис (kb_rw_…)"}</span>
              <span className="flex-1 text-muted-foreground">{t ? `…${t.last4}, създаден ${when(t.createdAt)}` : "няма"}</span>
              {isAdmin && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const r = await newKbToken(kind);
                        if (!r.ok) return void toast.error(r.error);
                        setShown({ kind, token: r.token });
                      })
                    }
                  >
                    {t ? "Нов токен" : "Създай"}
                  </Button>
                  {t && (
                    <Button size="sm" variant="ghost" className="text-red-600" disabled={pending} onClick={() => start(async () => void (await removeKbToken(kind)))}>
                      Спри
                    </Button>
                  )}
                </>
              )}
            </div>
          );
        })}
        {shown && (
          <div className="mt-2 rounded-lg bg-amber-50 p-3 text-[12px] text-amber-950">
            Новият токен (показва се само сега): <code className="block break-all select-all">{shown.token}</code>
            <button type="button" className="mt-1 font-medium underline" onClick={() => setShown(null)}>
              Копирах го, скрий
            </button>
          </div>
        )}
        {!isAdmin && <p className="text-xs text-muted-foreground">Само администратор управлява токените.</p>}
      </section>
    </div>
  );
}
