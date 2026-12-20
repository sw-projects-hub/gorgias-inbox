"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CircleAlert, CircleCheck, ExternalLink, KeyRound, Loader2, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { removeAiSettings, saveAiSettings, testAiSettings } from "./ai-actions";

export interface AiPublic {
  model: string;
  fastModel: string;
  keyHint: string;
  verifiedAt: string | null;
  lastError: string | null;
}
export interface AiModelOption {
  id: string;
  label: string;
  hint: string;
}

export function ClaudeAi({ ai, models }: { ai: AiPublic | null; models: AiModelOption[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(!ai);
  const [key, setKey] = useState("");
  const [model, setModel] = useState(ai?.model ?? models[0].id);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const current = models.find((m) => m.id === ai?.model);

  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveAiSettings({ apiKey: key, model });
      if (!r.ok) return setError(r.error);
      toast.success(`Claude е свързан · ${r.name}`);
      setKey("");
      setEditing(false);
      router.refresh();
    });

  return (
    <section className="mb-10">
      <div className="mb-3 flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#d97757]/15 text-[#c2410c]">
          <Sparkles className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">Claude AI</h2>
          <p className="text-xs text-muted-foreground">Превод на съобщенията, чернови на отговори и резюмета. Ползва твоя ключ от Claude API.</p>
        </div>
        {ai && !editing && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            Промени
          </Button>
        )}
      </div>

      {ai && !editing ? (
        <div className="flex items-center gap-3 rounded-xl border bg-background p-4 shadow-xs">
          {ai.lastError ? <CircleAlert className="size-5 shrink-0 text-red-600" /> : <CircleCheck className="size-5 shrink-0 text-emerald-600" />}
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-medium">
              {current?.label.replace("Claude ", "") ?? ai.model} + {models.find((m) => m.id === ai.fastModel)?.label.replace("Claude ", "") ?? ai.fastModel}
              <span className="ml-2 font-mono text-xs font-normal text-muted-foreground">{ai.keyHint}</span>
            </div>
            <div className={cn("text-xs", ai.lastError ? "text-red-700" : "text-muted-foreground")}>
              {ai.lastError ?? (ai.verifiedAt ? `Свързан · проверен ${new Date(ai.verifiedAt).toLocaleString("bg-BG", { dateStyle: "medium", timeStyle: "short" })}` : "Свързан")}
            </div>
          </div>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await testAiSettings();
                if (r.ok) toast.success(`Връзката работи · ${r.name}`);
                else toast.error(r.error);
                router.refresh();
              })
            }
          >
            {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Провери
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-red-600 hover:bg-red-50 hover:text-red-700"
            disabled={pending}
            onClick={() => {
              if (!confirm("Да махна ли ключа за Claude? AI функциите ще спрат.")) return;
              start(async () => {
                await removeAiSettings();
                toast.success("Ключът е махнат");
                setEditing(true);
                router.refresh();
              });
            }}
          >
            <Trash2 />
          </Button>
        </div>
      ) : (
        <div className="space-y-4 rounded-xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-5">
          {!ai && (
            <ol className="space-y-1 text-[13px] text-muted-foreground">
              <li>
                1. Отвори{" "}
                <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-indigo-600 hover:underline">
                  console.anthropic.com → API Keys <ExternalLink className="size-3" />
                </a>{" "}
                и натисни <b className="text-foreground">Create Key</b>.
              </li>
              <li>2. Копирай ключа (започва с sk-ant-) и го постави тук.</li>
              <li>
                3. Провери, че в <b className="text-foreground">Billing</b> има кредит. Плаща се според ползването.
              </li>
            </ol>
          )}
          <div className="space-y-1.5">
            <Label className="text-[12px] text-muted-foreground">API ключ</Label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="password"
                autoComplete="off"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={ai ? `Остави празно, за да пазиш ${ai.keyHint}` : "sk-ant-..."}
                className="bg-background pl-8 font-mono"
              />
            </div>
          </div>
          {error && <p className="rounded-md bg-red-50 p-2.5 text-[12.5px] text-red-800">{error}</p>}
          <div className="flex items-center justify-end gap-2">
            {ai && (
              <Button variant="ghost" onClick={() => (setEditing(false), setError(null), setKey(""), setModel(ai.model))}>
                Откажи
              </Button>
            )}
            <Button onClick={save} disabled={pending || (!ai && !key.trim())} className="bg-indigo-600 hover:bg-indigo-700">
              {pending && <Loader2 className="animate-spin" />} {ai ? "Запази" : "Свържи Claude"}
            </Button>
          </div>
          <p className="text-[11.5px] text-muted-foreground">Ключът се проверява в Anthropic (без разход) и се пази криптиран. Не се показва никъде след записа.</p>
        </div>
      )}
    </section>
  );
}
