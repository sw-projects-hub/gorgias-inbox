"use client";

import Link from "next/link";
import { Archive, ArrowRight, BellOff, Bot, Check, PackageOpen, Truck, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type Task = {
  key: string;
  icon: LucideIcon;
  title: string;
  n: number;
  hint: string;
  cta: string;
  href?: string;
  onClick?: () => void;
  tone: string;
  main?: boolean;
};

/** The start page's to-do list: what is waiting on the team today, each with the one button that starts it. */
export function TodoStrip({
  waiting,
  overDay,
  notices,
  returns,
  old,
  noise,
  onReply,
}: {
  waiting: number;
  overDay: number;
  notices: number;
  returns: number;
  old: number;
  noise: number;
  onReply?: () => void;
}) {
  const tasks: Task[] = [
    {
      key: "reply",
      icon: Bot,
      title: "Отговори на клиентите",
      n: waiting,
      hint: overDay ? `${overDay} чакат над 24 ч` : "никой не чака над 24 ч",
      cta: onReply ? "Кейси мод" : "Към входящи",
      onClick: onReply,
      href: onReply ? undefined : "/inbox?view=waiting",
      tone: "from-violet-500 to-fuchsia-500",
      main: true,
    },
    {
      key: "notices",
      icon: Truck,
      title: "Известия за доставка",
      n: notices,
      hint: "чакат твоето „Изпрати“",
      cta: "Прегледай",
      href: "#deliveries",
      tone: "from-sky-500 to-cyan-500",
    },
    {
      key: "returns",
      icon: PackageOpen,
      title: "Връщания за одобрение",
      n: returns,
      hint: "клиентът попълни формата",
      cta: "Одобри",
      href: "/returns",
      tone: "from-amber-500 to-orange-500",
    },
    {
      key: "old",
      icon: Archive,
      title: "Стари без отговор",
      n: old,
      hint: "над 30 дни: отговори или затвори",
      cta: "Прегледай",
      href: "/inbox?view=stale&sort=oldest",
      tone: "from-zinc-500 to-zinc-600",
    },
    {
      key: "noise",
      icon: BellOff,
      title: "Не са клиенти",
      n: noise,
      hint: "известия, реклами, спам",
      cta: "Виж",
      href: "/inbox?view=noise",
      tone: "from-zinc-400 to-zinc-500",
    },
  ];
  const left = tasks.filter((t) => t.n > 0).length;

  return (
    <section className="space-y-2.5">
      <div className="flex items-baseline gap-2">
        <h2 className="text-[15px] font-semibold tracking-tight">За днес</h2>
        <span className="text-xs text-muted-foreground">{left ? `${left} ${left === 1 ? "неща чакат" : "неща чакат"} теб` : "всичко е свършено 🎉"}</span>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {tasks.map((t) => (
          <TaskCard key={t.key} t={t} />
        ))}
      </div>
    </section>
  );
}

function TaskCard({ t }: { t: Task }) {
  const done = t.n === 0;
  const body = (
    <>
      <div className="flex items-center gap-2">
        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm", done ? "from-emerald-400 to-emerald-500" : t.tone)}>
          {done ? <Check className="size-4" strokeWidth={3} /> : <t.icon className="size-4" />}
        </span>
        <span className={cn("ml-auto text-2xl font-semibold tabular-nums", done && "text-muted-foreground/60")}>{t.n}</span>
      </div>
      <div className="mt-2 text-[13px] leading-tight font-medium">{t.title}</div>
      <div className="mt-0.5 text-[11.5px] text-muted-foreground">{done ? "Готово" : t.hint}</div>
      {!done && (
        <div className="mt-2.5 inline-flex items-center gap-1 text-[12px] font-semibold text-indigo-600 group-hover:gap-1.5">
          {t.cta} <ArrowRight className="size-3.5 transition-all" />
        </div>
      )}
    </>
  );
  const cls = cn(
    "group block rounded-2xl border bg-background p-3.5 text-left shadow-xs transition",
    done ? "opacity-70" : "hover:-translate-y-0.5 hover:shadow-md",
    t.main && !done && "ring-2 ring-violet-200",
  );
  if (done) return <div className={cls}>{body}</div>;
  if (t.onClick)
    return (
      <button type="button" onClick={t.onClick} className={cls}>
        {body}
      </button>
    );
  if (t.href?.startsWith("#"))
    return (
      <a href={t.href} className={cls}>
        {body}
      </a>
    );
  return (
    <Link href={t.href!} className={cls}>
      {body}
    </Link>
  );
}
