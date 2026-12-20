"use client";

import { useEffect, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Check, Layers, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { switchProfile } from "@/app/(app)/profile-actions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";

export type ProfileOption = { id: string; name: string; color: string };

export const initials = (name: string) =>
  name
    .split(/[\s\-–·]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

export function ProfileBadge({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span
      className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl text-[13px] font-bold text-white shadow-sm", className)}
      style={{ background: `linear-gradient(135deg, ${color}, color-mix(in oklab, ${color} 70%, black))` }}
    >
      {initials(name)}
    </span>
  );
}

/** The app logo, which is also the workspace switcher: the active profile shows as a small badge on its corner. ⌃1…⌃9 jump to a profile, ⌃0 shows all of them. */
export function ProfileSwitcher({ profiles, activeId }: { profiles: ProfileOption[]; activeId: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const [busy, start] = useTransition();
  const active = profiles.find((p) => p.id === activeId) ?? null;

  const pick = (id: string | null) => {
    if (id === activeId) return;
    start(async () => {
      const r = await switchProfile(id);
      if (!r.ok) return void toast.error(r.error);
      // A store filter or an open conversation may belong to the old profile.
      if (pathname.startsWith("/inbox")) router.push("/inbox");
      else if (pathname.startsWith("/dashboard")) router.push("/dashboard");
      else router.refresh();
      const p = profiles.find((x) => x.id === id);
      toast(p ? `Профил: ${p.name}` : "Всички профили", { duration: 1500 });
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (!/^Digit[0-9]$/.test(e.code)) return;
      const n = Number(e.code.slice(5));
      if (n === 0) pick(null);
      else if (profiles[n - 1]) pick(profiles[n - 1].id);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!profiles.length) {
    return (
      <Link href="/assistant" className="group/logo mb-3 block rounded-xl transition hover:-rotate-3 hover:scale-105" aria-label="Начало">
        <Logo className="size-9 drop-shadow-[0_4px_12px_rgba(139,92,246,0.45)]" />
      </Link>
    );
  }

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger
            className={cn(
              "group/logo relative mb-3 rounded-xl outline-none transition hover:-rotate-3 hover:scale-105 focus-visible:ring-2 focus-visible:ring-white/40",
              busy && "animate-pulse",
            )}
            aria-label="Смени профила"
          >
            <Logo className="size-9 drop-shadow-[0_4px_12px_rgba(139,92,246,0.45)]" />
            {/* the active profile, small, on the logo's corner */}
            <span
              className="absolute -right-1.5 -bottom-1.5 flex h-4 min-w-4 items-center justify-center rounded-md px-1 text-[9px] leading-none font-bold text-white ring-2 ring-zinc-950"
              style={{ background: active ? active.color : "#52525b" }}
            >
              {active ? initials(active.name) : <Layers className="size-2.5" />}
            </span>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="right">Профил: {active ? active.name : "всички"}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="right" align="start" className="w-64">
        <DropdownMenuLabel className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Профили</DropdownMenuLabel>
        {profiles.map((p, i) => (
          <DropdownMenuItem key={p.id} onSelect={() => pick(p.id)} className="gap-2.5 py-1.5">
            <ProfileBadge name={p.name} color={p.color} className="size-7 rounded-lg text-[11px]" />
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            {p.id === activeId ? <Check className="size-4 text-indigo-600" /> : i < 9 ? <DropdownMenuShortcut>⌃{i + 1}</DropdownMenuShortcut> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={() => pick(null)} className="gap-2.5 py-1.5">
          <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <Layers className="size-3.5" />
          </span>
          <span className="flex-1">Всички профили</span>
          {activeId === null ? <Check className="size-4 text-indigo-600" /> : <DropdownMenuShortcut>⌃0</DropdownMenuShortcut>}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="gap-2.5">
          <Link href="/settings/profiles">
            <Settings2 className="size-4" /> Управлявай профилите
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
