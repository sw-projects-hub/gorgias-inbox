"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CircleAlert, CircleCheck, CirclePause, ExternalLink, KeyRound, Loader2, Pencil, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { addAiAccount, removeAiAccount, renameAiAccount, replaceAiKey, setAiAccountDisabled, testAiAccount } from "./ai-actions";

/** One connected account, as the browser may see it: only the key's last 4 characters. */
export interface AiAccountPublic {
  id: string;
  label: string;
  keyHint: string;
  disabled: boolean;
  lastError: string | null;
  verifiedAt: string | null;
  lastUsedAt: string | null;
  /** Roles this account has: "main", "fast". */
  roles: ("main" | "fast")[];
  cost30: number;
}
export interface AiModelOption {
  id: string;
  label: string;
  hint: string;
}

const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);
const when = (iso: string) => new Date(iso).toLocaleString("bg-BG", { dateStyle: "medium", timeStyle: "short" });
const ROLE_LABEL = { main: "отговори", fast: "прости задачи" } as const;

export function ClaudeAi({ accounts }: { accounts: AiAccountPublic[] }) {
  const [adding, setAdding] = useState(!accounts.length);

  return (
    <section className="mb-6">
      <div className="mb-3 flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#d97757]/15 text-[#c2410c]">
          <Sparkles className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">Claude акаунти</h2>
          <p className="text-xs text-muted-foreground">
            API ключове от Claude Console. Може да свържеш няколко (напр. отделни акаунти с отделен кредит) и да избереш кой за какво се ползва.
          </p>
        </div>
        {accounts.length > 0 && !adding && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus /> Добави акаунт
          </Button>
        )}
      </div>

      <div className="space-y-2">
        {accounts.map((a) => (
          <AccountRow key={a.id} a={a} />
        ))}
      </div>

      {adding && <AddAccount first={!accounts.length} onDone={() => setAdding(false)} />}
    </section>
  );
}

function AccountRow({ a }: { a: AiAccountPublic }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<"view" | "rename" | "key">("view");
  const [label, setLabel] = useState(a.label);
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);

  const act = (fn: () => Promise<{ ok: boolean; error?: string; name?: string }>, done: string) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) return setError(r.error ?? "Не стана.");
      toast.success(r.name ? `${done} · ${r.name}` : done);
      setMode("view");
      setKey("");
      router.refresh();
    });

  const status = a.disabled
    ? { icon: CirclePause, color: "text-zinc-400", text: "Изключен: не се ползва, дори като резерва" }
    : a.lastError
      ? { icon: CircleAlert, color: "text-red-600", text: a.lastError }
      : {
          icon: CircleCheck,
          color: "text-emerald-600",
          text: a.lastUsedAt ? `Работи · последно ползван ${when(a.lastUsedAt)}` : a.verifiedAt ? `Свързан · проверен ${when(a.verifiedAt)}` : "Свързан",
        };

  return (
    <div className={cn("rounded-xl border bg-background p-4 shadow-xs", a.disabled && "bg-muted/40")}>
      <div className="flex items-center gap-3">
        <status.icon className={cn("size-5 shrink-0", status.color)} />
        <div className="min-w-0 flex-1 text-sm">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
            {a.label}
            <span className="font-mono text-xs font-normal text-muted-foreground">{a.keyHint}</span>
            {a.roles.map((r) => (
              <span key={r} className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-medium", r === "main" ? "bg-indigo-50 text-indigo-700" : "bg-amber-50 text-amber-700")}>
                {ROLE_LABEL[r]}
              </span>
            ))}
          </div>
          <div className={cn("text-xs", a.lastError && !a.disabled ? "text-red-700" : "text-muted-foreground")}>
            {status.text}
            <span className="text-muted-foreground"> · 30 дни {usd(a.cost30)}</span>
          </div>
        </div>
        <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground" title={a.disabled ? "Включи акаунта" : "Изключи акаунта, без да го махаш"}>
          <Switch
            checked={!a.disabled}
            disabled={pending}
            onCheckedChange={(on) => act(() => setAiAccountDisabled({ id: a.id, disabled: !on }), on ? `${a.label} е включен` : `${a.label} е изключен`)}
          />
          {a.disabled ? "Изключен" : "Включен"}
        </label>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => testAiAccount(a.id), "Връзката работи")}>
          {pending && mode === "view" ? <Loader2 className="animate-spin" /> : <RefreshCw />} Провери
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} title="Преименувай или смени ключа" onClick={() => (setMode(mode === "view" ? "rename" : "view"), setError(null))}>
          <Pencil />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-red-600 hover:bg-red-50 hover:text-red-700"
          disabled={pending}
          title="Махни акаунта"
          onClick={() => {
            const warn = a.roles.length ? " Ролите му минават към следващия включен акаунт." : "";
            if (!confirm(`Да махна ли „${a.label}“? Ключът се изтрива от приложението (в Console остава, докато не го изтриеш там).${warn}`)) return;
            act(() => removeAiAccount(a.id), `${a.label} е махнат`);
          }}
        >
          <Trash2 />
        </Button>
      </div>

      {mode !== "view" && (
        <div className="mt-3 grid gap-3 border-t pt-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-[12px] text-muted-foreground">Име</Label>
            <div className="flex gap-2">
              <Input value={label} onChange={(e) => setLabel(e.target.value)} className="bg-background" />
              <Button variant="outline" disabled={pending || !label.trim() || label === a.label} onClick={() => act(() => renameAiAccount({ id: a.id, label }), "Запазено")}>
                Запази
              </Button>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] text-muted-foreground">Нов ключ (ако старият е изтрит или сменен)</Label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <KeyRound className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-..." className="bg-background pl-8 font-mono" />
              </div>
              <Button variant="outline" disabled={pending || !key.trim()} onClick={() => act(() => replaceAiKey({ id: a.id, apiKey: key }), "Ключът е сменен")}>
                Смени
              </Button>
            </div>
          </div>
        </div>
      )}
      {error && <p className="mt-3 rounded-md bg-red-50 p-2.5 text-[12.5px] text-red-800">{error}</p>}
    </div>
  );
}

function AddAccount({ first, onDone }: { first: boolean; onDone: () => void }) {
  const router = useRouter();
  const [label, setLabel] = useState(first ? "Основен акаунт" : "");
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      setError(null);
      const r = await addAiAccount({ label, apiKey: key });
      if (!r.ok) return setError(r.error);
      toast.success(`Акаунтът е свързан · ${r.name}`);
      setKey("");
      onDone();
      router.refresh();
    });

  return (
    <div className={cn("space-y-4 rounded-xl border-2 border-dashed border-orange-200 bg-orange-50/30 p-5", !first && "mt-3")}>
      <ol className="space-y-1 text-[13px] text-muted-foreground">
        <li>
          1. Влез в акаунта, който искаш да свържеш:{" "}
          <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-indigo-600 hover:underline">
            console.anthropic.com → API Keys <ExternalLink className="size-3" />
          </a>{" "}
          и натисни <b className="text-foreground">Create Key</b>.
        </li>
        <li>2. Копирай ключа (започва с sk-ant-) и го постави тук. Дай име, по което да го познаваш.</li>
        <li>
          3. Провери, че в <b className="text-foreground">Billing</b> има кредит. Плаща се според ползването, отделно за всеки акаунт.
        </li>
      </ol>
      <p className="rounded-md bg-background/70 p-2.5 text-[12px] text-muted-foreground">
        Абонаментите Claude Pro/Max (claude.ai) не могат да се ползват от приложения. Трябва API ключ от Console, който се плаща на токени.
      </p>
      <div className="grid gap-3 md:grid-cols-[minmax(0,14rem)_1fr]">
        <div className="space-y-1.5">
          <Label className="text-[12px] text-muted-foreground">Име</Label>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="напр. Фирмен акаунт" className="bg-background" />
        </div>
        <div className="space-y-1.5">
          <Label className="text-[12px] text-muted-foreground">API ключ</Label>
          <div className="relative">
            <KeyRound className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-..." className="bg-background pl-8 font-mono" />
          </div>
        </div>
      </div>
      {error && <p className="rounded-md bg-red-50 p-2.5 text-[12.5px] text-red-800">{error}</p>}
      <div className="flex items-center justify-end gap-2">
        {!first && (
          <Button variant="ghost" onClick={onDone}>
            Откажи
          </Button>
        )}
        <Button onClick={save} disabled={pending || !key.trim()} className="bg-indigo-600 hover:bg-indigo-700">
          {pending && <Loader2 className="animate-spin" />} Свържи акаунта
        </Button>
      </div>
      <p className="text-[11.5px] text-muted-foreground">Ключът се проверява в Anthropic (без разход) и се пази криптиран. Не се показва никъде след записа.</p>
    </div>
  );
}
