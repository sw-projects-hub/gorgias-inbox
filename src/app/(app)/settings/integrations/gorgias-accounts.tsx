"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  CircleAlert,
  ExternalLink,
  Loader2,
  Lock,
  MoreHorizontal,
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { fullTime } from "@/lib/format";
import { format } from "date-fns";
import { bg } from "date-fns/locale";
import { SyncButton } from "@/components/inbox/sync-button";
import { cn } from "@/lib/utils";
import type { PublicAccount } from "@/lib/gorgias/accounts";
import { addGorgiasAccount, clearDemo, editGorgiasAccount, removeGorgiasAccount, syncGorgias, testGorgiasAccount } from "./actions";

export function GorgiasAccounts({
  accounts,
  counts,
  demoCount,
}: {
  accounts: PublicAccount[];
  counts: Record<string, { total: number; withMessages: number }>;
  demoCount: number;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(accounts.length === 0);
  const [pending, start] = useTransition();
  const [confirmDemo, setConfirmDemo] = useState(false);

  const syncAll = () =>
    start(async () => {
      toast.info("Синхронизация на всички акаунти… първият път може да отнеме няколко минути.");
      const r = await syncGorgias();
      if (r.ok) {
        toast.success(`Готово: ${r.changed} разговора`);
        r.errors.forEach((e) => toast.error(e));
      } else toast.error(`Неуспешно: ${r.error}`);
      router.refresh();
    });

  return (
    <section className="mb-10">
      <div className="mb-3 flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-base font-bold text-white">G</div>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">
            Gorgias <span className="font-normal text-muted-foreground">· {accounts.length} {accounts.length === 1 ? "акаунт" : "акаунта"}</span>
          </h2>
          <p className="text-xs text-muted-foreground">
            Всеки акаунт (магазин) носи своите имейли, Facebook и Instagram. Всичко влиза в обща кутия с филтър по магазин.
          </p>
        </div>
        {accounts.length > 0 && (
          <div className="flex shrink-0 items-center gap-2">
            <SyncButton />
            <Button size="sm" variant="outline" onClick={syncAll} disabled={pending}>
              <RefreshCw className={pending ? "animate-spin" : undefined} /> Синхронизирай всички
            </Button>
            {!adding && (
              <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700" onClick={() => setAdding(true)}>
                <Plus /> Добави акаунт
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="space-y-3">
        {accounts.map((a) => (
          <AccountCard key={a.id} account={a} counts={counts[a.id] ?? { total: 0, withMessages: 0 }} />
        ))}

        {adding && (
          <div className="rounded-xl border-2 border-dashed border-indigo-200 bg-indigo-50/30 p-5">
            <div className="mb-1 text-sm font-semibold">{accounts.length ? "Нов Gorgias акаунт" : "Свържи първия Gorgias акаунт"}</div>
            <p className="text-xs text-muted-foreground">Ключът се проверява в Gorgias, преди да се запише.</p>
            <AccountForm
              mode="add"
              onCancel={accounts.length ? () => setAdding(false) : undefined}
              onDone={() => {
                setAdding(false);
                router.refresh();
              }}
            />
          </div>
        )}
      </div>

      {demoCount > 0 && accounts.length > 0 && (
        <div className="mt-4 flex items-center justify-between rounded-lg bg-muted/60 px-4 py-2.5 text-xs">
          <span className="text-muted-foreground">В кутията има още {demoCount} примерни разговора от демото.</span>
          <Button size="xs" variant="ghost" onClick={() => setConfirmDemo(true)}>
            <Trash2 /> Изчисти демо данните
          </Button>
        </div>
      )}

      <AlertDialog open={confirmDemo} onOpenChange={setConfirmDemo}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Да изчистя демо данните?</AlertDialogTitle>
            <AlertDialogDescription>
              Махат се примерните разговори, канали и клиенти, които не идват от Gorgias. Нищо в Gorgias не се променя.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                start(async () => {
                  await clearDemo();
                  toast.success("Демо данните са изчистени");
                  router.refresh();
                })
              }
            >
              Изчисти
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function AccountCard({ account: a, counts }: { account: PublicAccount; counts: { total: number; withMessages: number } }) {
  const tickets = counts.total;
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();

  const sync = () =>
    start(async () => {
      const r = await syncGorgias(a.id);
      if (r.ok) toast.success(`${a.name}: ${r.changed} разговора`);
      else toast.error(`${a.name}: ${r.error}`);
      router.refresh();
    });
  const test = () =>
    start(async () => {
      const r = await testGorgiasAccount(a.id);
      if (r.ok) toast.success(`Връзката работи: ${r.domain}.gorgias.com`);
      else toast.error(r.error);
    });

  return (
    <div className="overflow-hidden rounded-xl border bg-background shadow-xs">
      <div className="flex items-start gap-3 p-4">
        <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: a.color }} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">{a.name}</span>
            <span className="text-xs text-muted-foreground">{a.domain}.gorgias.com</span>
            {pending || a.running ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-700">
                <Loader2 className="size-3 animate-spin" /> Синхронизира
              </span>
            ) : a.lastError ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-700">
                <CircleAlert className="size-3" /> Грешка
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                <CheckCircle2 className="size-3" /> Свързан
              </span>
            )}
          </div>
          {!editing && (
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
              <div className="min-w-0">
                <dt className="text-muted-foreground">Потребител</dt>
                <dd className="truncate">{a.email}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">API ключ</dt>
                <dd className="font-mono">{a.keyHint}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Синхронизиран</dt>
                <dd>
                  {a.lastSuccessAt ? fullTime(a.lastSuccessAt) : "още не"} · {tickets} разговора
                </dd>
              </div>
            </dl>
          )}
          {!editing && <HistoryProgress account={a} counts={counts} />}
          {!editing && a.lastError && <p className="mt-2 rounded-lg bg-red-50 p-2 text-xs text-red-800">{a.lastError}</p>}
          {editing && (
            <AccountForm
              mode="edit"
              account={a}
              onCancel={() => setEditing(false)}
              onDone={() => {
                setEditing(false);
                router.refresh();
              }}
            />
          )}
        </div>
        {!editing && (
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" variant="outline" onClick={sync} disabled={pending}>
              <RefreshCw className={pending ? "animate-spin" : undefined} /> Синхронизирай
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon-sm" variant="ghost" aria-label="Още">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onSelect={test}>
                  <PlugZap /> Провери връзката
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setEditing(true)}>
                  <Pencil /> Редактирай
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(true)}>
                  <Trash2 /> Премахни
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Да премахна „{a.name}“?</AlertDialogTitle>
            <AlertDialogDescription>
              Ключът и изтеглените от този акаунт {tickets} разговора се махат от приложението. В Gorgias нищо не се изтрива и
              можеш да го свържеш отново по всяко време.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() =>
                start(async () => {
                  await removeGorgiasAccount(a.id);
                  toast.success(`„${a.name}“ е премахнат`);
                  router.refresh();
                })
              }
            >
              Премахни
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AccountForm({
  mode,
  account,
  onCancel,
  onDone,
}: {
  mode: "add" | "edit";
  account?: PublicAccount;
  onCancel?: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(account?.name ?? "");
  const [domain, setDomain] = useState(account?.domain ?? "");
  const [email, setEmail] = useState(account?.email ?? "");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const sub = domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\.gorgias\.com.*$/, "");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r =
        mode === "add"
          ? await addGorgiasAccount({ name, domain, email, apiKey })
          : await editGorgiasAccount(account!.id, { name, email, apiKey: apiKey || undefined });
      if (!r.ok) return setError(r.error);
      setApiKey("");
      toast.success(mode === "add" ? `Свързано с ${sub}.gorgias.com. Натисни „Синхронизирай“, за да изтеглиш разговорите.` : "Запазено");
      onDone();
    });
  };

  return (
    <form onSubmit={submit} className="mt-3 space-y-3" autoComplete="off">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`n-${account?.id ?? "new"}`}>Име на магазина</Label>
          <Input id={`n-${account?.id ?? "new"}`} value={name} onChange={(e) => setName(e.target.value)} placeholder="напр. MyStore BG" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`d-${account?.id ?? "new"}`}>Gorgias акаунт</Label>
          <div
            className={cn(
              "flex items-center rounded-lg border bg-background focus-within:ring-2 focus-within:ring-indigo-500/20",
              mode === "edit" && "bg-muted/50",
            )}
          >
            <input
              id={`d-${account?.id ?? "new"}`}
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="mystore"
              className="h-8 min-w-0 flex-1 bg-transparent pl-2.5 text-sm outline-none disabled:text-muted-foreground"
              disabled={mode === "edit"}
              required
            />
            <span className="pr-2.5 text-sm text-muted-foreground">.gorgias.com</span>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`e-${account?.id ?? "new"}`}>Имейл в Gorgias</Label>
          <Input
            id={`e-${account?.id ?? "new"}`}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@mystore.bg"
            required
          />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor={`k-${account?.id ?? "new"}`}>API ключ</Label>
            {sub && (
              <a
                href={`https://${sub}.gorgias.com/app/settings/api`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline"
              >
                Вземи ключа <ExternalLink className="size-3" />
              </a>
            )}
          </div>
          <Input
            id={`k-${account?.id ?? "new"}`}
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={mode === "edit" ? `Остави празно, за да запазиш ${account?.keyHint}` : "Settings → REST API"}
            autoComplete="new-password"
            required={mode === "add"}
          />
        </div>
      </div>
      <div className="rounded-lg bg-background/80 p-2.5 text-[11.5px] leading-relaxed text-muted-foreground ring-1 ring-black/5">
        В Gorgias отвори <b>Settings → REST API</b>. Там има три полета: копирай <b>Username</b> в „Имейл в Gorgias“ и{" "}
        <b>Password (API Key)</b> в „API ключ“. Ключът е личен за потребителя, който го е създал, затова имейлът трябва да е точно
        неговият, а не на общата пощенска кутия.
      </div>
      <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
        <Lock className="size-3" /> Ключът се пази криптиран в базата и никога не се показва обратно.
      </p>
      {error && <p className="rounded-lg bg-red-50 p-2.5 text-xs text-red-800">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending} className="bg-indigo-600 hover:bg-indigo-700">
          <PlugZap /> {pending ? "Проверявам…" : mode === "add" ? "Провери и свържи" : "Запази"}
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={pending}>
            Отказ
          </Button>
        )}
      </div>
    </form>
  );
}

const day = (iso: string) => format(new Date(iso), "d MMM yyyy", { locale: bg });

/** How far back this account is loaded, and how many conversations have their messages. */
function HistoryProgress({ account: a, counts }: { account: PublicAccount; counts: { total: number; withMessages: number } }) {
  if (!a.lastSuccessAt && !a.historyReached) return null;
  const pct = counts.total ? Math.round((counts.withMessages / counts.total) * 100) : 0;
  const loadingHistory = !a.historyDone;
  const loadingMessages = counts.withMessages < counts.total;
  return (
    <div className="mt-3 space-y-1.5 rounded-lg bg-muted/50 p-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-muted-foreground">Разговори:</span>
        {a.historyEnd ? (
          <span>цялата история</span>
        ) : a.historyFrom ? (
          <span>от {day(a.historyFrom)} насам</span>
        ) : (
          <span>последните 2 месеца</span>
        )}
        {loadingHistory && (
          <span className="inline-flex items-center gap-1 text-sky-700">
            <Loader2 className="size-3 animate-spin" />
            тегля{a.historyReached ? `, стигнах до ${day(a.historyReached)}` : "…"}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-muted-foreground">Съобщения:</span>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/5">
          <div className="h-full rounded-full bg-indigo-500 transition-[width] duration-700 ease-out" style={{ width: `${pct}%` }} />
        </div>
        <span className="shrink-0 tabular-nums">
          {counts.withMessages.toLocaleString("bg-BG")} / {counts.total.toLocaleString("bg-BG")}
        </span>
      </div>
      {(loadingHistory || loadingMessages) && (
        <p className="text-[11px] text-muted-foreground">Тегли се във фонов режим, докато приложението е отворено. Отворените разговори са първи.</p>
      )}
    </div>
  );
}
