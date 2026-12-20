"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { KeyRound, LogOut, ShieldCheck, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { addAgent, changeOwnPassword, setAgentFlags, setPassword, signOutEverywhere } from "./actions";

type Row = { id: string; name: string; email: string; color: string; isAdmin: boolean; disabled: boolean; canLogin: boolean; lastLoginAt: string | null };
type Res = { ok: true } | { ok: false; error: string };

function useAct() {
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<Res>, done: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error);
      else {
        toast.success(done);
        after?.();
      }
    });
  return [act, pending] as const;
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("bg-BG", { dateStyle: "medium", timeStyle: "short" }) : "никога");

export function TeamSettings({ meId, isAdmin, agents }: { meId: string; isAdmin: boolean; agents: Row[] }) {
  return (
    <div className="space-y-6">
      <OwnPassword />
      {isAdmin && <AddAgent />}
      <section className="rounded-xl border bg-background shadow-xs">
        <ul className="divide-y">
          {agents.map((a) => (
            <AgentRow key={a.id} a={a} me={a.id === meId} isAdmin={isAdmin} />
          ))}
        </ul>
      </section>
      {!isAdmin && <p className="text-xs text-muted-foreground">Само администратор може да добавя агенти и да сменя пароли.</p>}
    </div>
  );
}

function AgentRow({ a, me, isAdmin }: { a: Row; me: boolean; isAdmin: boolean }) {
  const [act, pending] = useAct();
  const [pw, setPw] = useState<string | null>(null);
  return (
    <li className={cn("p-4", a.disabled && "opacity-60")}>
      <div className="flex items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white" style={{ background: a.color }}>
          {a.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[13.5px] font-medium">
            {a.name}
            {me && <span className="text-[11px] font-normal text-muted-foreground">(ти)</span>}
            {a.isAdmin && <ShieldCheck className="size-3.5 text-indigo-600" aria-label="администратор" />}
          </div>
          <div className="text-xs text-muted-foreground">
            {a.email} · {a.disabled ? "спрян" : a.canLogin ? `последен вход: ${when(a.lastLoginAt)}` : "още няма парола"}
          </div>
        </div>
        {isAdmin && (
          <div className="flex shrink-0 items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              Админ
              <Switch checked={a.isAdmin} disabled={pending || me} onCheckedChange={(v) => act(() => setAgentFlags(a.id, { isAdmin: v }), "Запазено")} />
            </label>
            <label className="flex items-center gap-1.5">
              Достъп
              <Switch checked={!a.disabled} disabled={pending || me} onCheckedChange={(v) => act(() => setAgentFlags(a.id, { disabled: !v }), v ? "Достъпът е върнат" : "Агентът е спрян")} />
            </label>
            <Button size="sm" variant="outline" onClick={() => setPw(pw == null ? "" : null)}>
              <KeyRound className="size-3.5" /> Парола
            </Button>
          </div>
        )}
        {(isAdmin || me) && a.canLogin && (
          <Button size="sm" variant="ghost" disabled={pending} title="Изход от всички устройства" onClick={() => act(() => signOutEverywhere(a.id), "Изход от всички устройства")}>
            <LogOut className="size-3.5" />
          </Button>
        )}
      </div>
      {pw != null && (
        <form
          className="mt-3 flex gap-2 pl-11"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => setPassword(a.id, pw), "Паролата е сменена", () => setPw(null));
          }}
        >
          <Input type="text" autoComplete="new-password" placeholder="Нова парола (поне 10 символа)" value={pw} onChange={(e) => setPw(e.target.value)} />
          <Button type="submit" disabled={pending || pw.length < 10}>
            Запази
          </Button>
        </form>
      )}
    </li>
  );
}

function AddAgent() {
  const [act, pending] = useAct();
  const [v, setV] = useState({ name: "", email: "", password: "", isAdmin: false });
  return (
    <section className="rounded-xl border bg-background p-5 shadow-xs">
      <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
        <UserPlus className="size-4" /> Нов агент
      </h2>
      <form
        className="grid gap-2 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          act(() => addAgent(v), "Агентът е добавен", () => setV({ name: "", email: "", password: "", isAdmin: false }));
        }}
      >
        <Input placeholder="Име" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
        <Input placeholder="Имейл" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />
        <Input placeholder="Парола (поне 10 символа)" autoComplete="new-password" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} />
        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={v.isAdmin} onCheckedChange={(x) => setV({ ...v, isAdmin: x })} /> Администратор
          </label>
          <Button type="submit" disabled={pending}>
            Добави
          </Button>
        </div>
      </form>
      <p className="mt-2 text-[11.5px] text-muted-foreground">Кажи паролата на колегата лично, не по имейл или чат. После той може да си я смени тук.</p>
    </section>
  );
}

function OwnPassword() {
  const [act, pending] = useAct();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  return (
    <section className="rounded-xl border bg-background p-5 shadow-xs">
      <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
        <KeyRound className="size-4" /> Моята парола
      </h2>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          act(() => changeOwnPassword(cur, next), "Паролата е сменена. Влез отново с новата.", () => window.location.assign("/login"));
        }}
      >
        <Input className="min-w-40 flex-1" type="password" autoComplete="current-password" placeholder="Сегашна парола" value={cur} onChange={(e) => setCur(e.target.value)} />
        <Input className="min-w-40 flex-1" type="password" autoComplete="new-password" placeholder="Нова парола (поне 10 символа)" value={next} onChange={(e) => setNext(e.target.value)} />
        <Button type="submit" disabled={pending || next.length < 10}>
          Смени
        </Button>
      </form>
    </section>
  );
}
