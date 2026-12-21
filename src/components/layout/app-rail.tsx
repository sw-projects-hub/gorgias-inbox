"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType } from "react";
import { ChartNoAxesColumn, ClipboardList, Inbox, LogOut, PackageOpen, Settings, Users } from "lucide-react";
import { logout } from "@/app/login/actions";
import { MapiIcon } from "@/components/mapcho/mapi-icon";
import { CaseyIcon } from "@/components/assistant/casey-icon";
import { NotificationBell } from "@/components/layout/notification-bell";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ProfileSwitcher, type ProfileOption } from "./profile-switcher";
import { HealthDot, HealthList, useHealth } from "./health-status";
import { TestModeSwitch } from "./test-mode-switch";
import type { HealthIssue } from "@/lib/health";

type Item = { href: string; label: string; icon: ComponentType<{ className?: string }>; soon?: boolean };

/** The rail in sections: the email helpdesk, and the address checks apart from it. */
const SECTIONS: { title: string; items: Item[] }[] = [
  {
    title: "Имейли",
    items: [
      { href: "/assistant", label: "Начало · Кейси", icon: CaseyIcon },
      { href: "/inbox", label: "Входящи", icon: Inbox },
      { href: "/customers", label: "Клиенти", icon: Users, soon: true },
      { href: "/returns", label: "Връщане / Замяна", icon: PackageOpen },
      { href: "/reports", label: "Статистика", icon: ChartNoAxesColumn },
    ],
  },
  {
    title: "Адреси",
    items: [
      { href: "/mapcho", label: "Мапи · проверка на адреси", icon: MapiIcon },
      { href: "/mapcho/orders", label: "Поръчки · ръчна обработка", icon: ClipboardList },
    ],
  },
];

function RailLink({ href, label, icon: Icon, soon, issues = [] }: Item & { issues?: HealthIssue[] }) {
  const pathname = usePathname();
  const active =
    href === "/settings"
      ? pathname.startsWith("/settings")
      : href === "/mapcho"
        ? pathname === href
        : pathname === href || pathname.startsWith(href + "/");
  const cls = cn(
    "relative flex size-10 items-center justify-center rounded-xl transition-colors",
    active ? "bg-white/15 text-white" : "text-zinc-400 hover:bg-white/10 hover:text-white",
    soon && "cursor-not-allowed opacity-50 hover:bg-transparent hover:text-zinc-400",
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {soon ? (
          <span className={cls} aria-disabled>
            <Icon className="size-[18px]" />
          </span>
        ) : (
          <Link href={issues[0]?.href ?? href} className={cls} aria-label={issues.length ? `${label} · ${issues.length} проблем(а) с връзките` : label}>
            <Icon className="size-[18px]" />
            {issues.length > 0 && <HealthDot />}
          </Link>
        )}
      </TooltipTrigger>
      <TooltipContent side="right">
        {issues.length ? (
          <HealthList issues={issues} />
        ) : (
          <>
            {label}
            {soon && <span className="ml-1 opacity-60">· скоро</span>}
          </>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

export function AppRail({
  profiles,
  activeId,
  testMode,
  me,
}: {
  profiles: ProfileOption[];
  activeId: string | null;
  testMode: boolean;
  me: { name: string; email: string };
}) {
  const issues = useHealth();
  return (
    <nav className="flex w-[60px] shrink-0 flex-col items-center gap-1 bg-zinc-950 py-3">
      <ProfileSwitcher profiles={profiles} activeId={activeId} />
      {SECTIONS.map((section, k) => (
        <div key={section.title} className={cn("flex w-full flex-col items-center gap-1", k > 0 && "mt-2 border-t border-white/10 pt-2")}>
          <span className="pb-0.5 text-[9px] font-semibold tracking-wider text-zinc-500 uppercase">{section.title}</span>
          {section.items.map((item) => (
            <RailLink key={item.href} {...item} />
          ))}
        </div>
      ))}

      <div className="mt-auto flex flex-col items-center gap-1">
        <NotificationBell />
        <TestModeSwitch on={testMode} />
        <RailLink href="/settings" label="Настройки и канали" icon={Settings} issues={issues} />
        <Tooltip>
          <TooltipTrigger asChild>
            <form action={logout}>
              <button type="submit" aria-label="Изход" className="flex size-10 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:bg-white/10 hover:text-white">
                <LogOut className="size-[18px]" />
              </button>
            </form>
          </TooltipTrigger>
          <TooltipContent side="right">
            Изход · {me.name} ({me.email})
          </TooltipContent>
        </Tooltip>
      </div>
    </nav>
  );
}
