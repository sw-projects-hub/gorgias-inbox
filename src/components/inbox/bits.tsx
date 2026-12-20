import { cn } from "@/lib/utils";
import { avatarColor, initials } from "@/lib/format";
import { PRIORITY_LABELS, PRIORITY_STYLES } from "@/lib/inbox/filters";
import type { Priority, Tag } from "@/db/schema";

export function PersonAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
        avatarColor(name),
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

export function AgentDot({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span
      title={name}
      className={cn("inline-flex size-5 items-center justify-center rounded-full text-[9px] font-semibold text-white", className)}
      style={{ backgroundColor: color }}
    >
      {initials(name)}
    </span>
  );
}

export function TagPill({ tag, className, children }: { tag: Pick<Tag, "name" | "color">; className?: string; children?: React.ReactNode }) {
  return (
    <span
      className={cn("inline-flex h-5 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium whitespace-nowrap", className)}
      style={{ backgroundColor: `${tag.color}1a`, color: tag.color }}
    >
      <span className="size-1.5 rounded-full" style={{ backgroundColor: tag.color }} />
      {tag.name}
      {children}
    </span>
  );
}

export function PriorityFlag({ value, className, showNormal = false }: { value: Priority; className?: string; showNormal?: boolean }) {
  if (!showNormal && (value === "normal" || value === "low")) return null;
  return (
    <span className={cn("inline-flex h-5 items-center rounded-md px-1.5 text-[11px] font-semibold", PRIORITY_STYLES[value], className)}>
      {PRIORITY_LABELS[value]}
    </span>
  );
}

export function PriorityIcon({ value, className }: { value: Priority; className?: string }) {
  const bars = { urgent: 4, high: 3, normal: 2, low: 1 }[value];
  const color = { urgent: "bg-red-500", high: "bg-orange-500", normal: "bg-zinc-400", low: "bg-zinc-300" }[value];
  return (
    <span className={cn("inline-flex h-3 items-end gap-[2px]", className)} aria-label={PRIORITY_LABELS[value]}>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={cn("w-[3px] rounded-sm", i <= bars ? color : "bg-zinc-200")} style={{ height: `${i * 25}%` }} />
      ))}
    </span>
  );
}

/** An envelope with the list's red unread dot: "mark as unread". */
export function UnreadIcon({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-flex", className)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
        <path d="M22 10.5V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11.5" />
        <path d="m2 7 8.97 5.7a1.94 1.94 0 0 0 2.06 0L16 10.8" />
      </svg>
      <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-red-500 ring-2 ring-background" />
    </span>
  );
}
