"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, BookOpen, Cable, Layers, Plug, Send, Store, Tags, Truck, Users } from "lucide-react";
import { MapiIcon } from "@/components/mapcho/mapi-icon";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/settings/integrations", label: "Интеграции", icon: Plug },
  { href: "/settings/crm", label: "CRM · склад", icon: Truck },
  { href: "/settings/knowledge", label: "База знания", icon: BookOpen },
  { href: "/settings/profiles", label: "Профили", icon: Layers },
  { href: "/settings/stores", label: "Магазини", icon: Store },
  { href: "/settings/channels", label: "Канали", icon: Cable },
  { href: "/settings/notifications", label: "Известия", icon: Bell },
  { href: "/settings/sending", label: "Изпращане", icon: Send },
  { href: "/settings/mapcho", label: "Мапи · адреси", icon: MapiIcon },
  { href: "/settings/tags", label: "Тагове", icon: Tags, soon: true },
  { href: "/settings/team", label: "Екип и вход", icon: Users },
];

export function SettingsNav() {
  const pathname = usePathname();
  return (
    <nav className="space-y-0.5 px-2">
      {NAV.map(({ href, label, icon: Icon, soon }) =>
        soon ? (
          <span key={href} className="flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-zinc-400">
            <Icon className="size-4" />
            {label}
            <span className="ml-auto text-[10px]">скоро</span>
          </span>
        ) : (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors",
              pathname.startsWith(href)
                ? "bg-white font-medium text-foreground shadow-sm ring-1 ring-black/5"
                : "text-zinc-600 hover:bg-black/[0.04] hover:text-foreground",
            )}
          >
            <Icon className="size-4 opacity-70" />
            {label}
          </Link>
        ),
      )}
    </nav>
  );
}
