import { Inbox, Mail, MessagesSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ChannelType } from "@/db/schema";

function FacebookGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M24 12.07C24 5.41 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.04V9.41c0-3.02 1.8-4.7 4.54-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.5c-1.5 0-1.96.93-1.96 1.89v2.26h3.32l-.53 3.5h-2.8V24C19.62 23.1 24 18.1 24 12.07" />
    </svg>
  );
}

function InstagramGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={className} aria-hidden>
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.6" cy="6.4" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function MessengerGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M12 0C5.24 0 0 4.95 0 11.64c0 3.5 1.43 6.52 3.77 8.6.2.18.31.42.32.68l.06 2.14a.96.96 0 0 0 1.35.85l2.39-1.05c.2-.09.43-.1.64-.05 1.1.3 2.27.47 3.47.47 6.76 0 12-4.95 12-11.64S18.76 0 12 0m7.2 8.95-3.52 5.59a1.8 1.8 0 0 1-2.6.48l-2.8-2.1a.72.72 0 0 0-.87 0l-3.79 2.88c-.5.38-1.16-.22-.83-.76l3.53-5.59a1.8 1.8 0 0 1 2.6-.48l2.8 2.1c.26.2.62.2.87 0l3.78-2.88c.5-.38 1.17.22.83.76" />
    </svg>
  );
}

function CommentGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.8-.9L3 20.5l1.5-4.6A8.4 8.4 0 1 1 21 11.5Z" />
      <path d="M8 10h8M8 13.5h5" />
    </svg>
  );
}

export const CHANNEL_META: Record<
  ChannelType,
  { label: string; short: string; tint: string; Glyph: (p: { className?: string }) => React.ReactNode }
> = {
  email: { label: "Имейл", short: "Имейл", tint: "bg-blue-500/10 text-blue-600", Glyph: Mail },
  facebook_messenger: {
    label: "Facebook Messenger",
    short: "Messenger",
    tint: "bg-[#0866ff]/10 text-[#0866ff]",
    Glyph: MessengerGlyph,
  },
  instagram_dm: { label: "Instagram съобщения", short: "IG DM", tint: "bg-pink-500/10 text-pink-600", Glyph: InstagramGlyph },
  facebook_comments: {
    label: "Facebook коментари",
    short: "FB коментар",
    tint: "bg-[#0866ff]/10 text-[#0866ff]",
    Glyph: FacebookGlyph,
  },
  instagram_comments: {
    label: "Instagram коментари",
    short: "IG коментар",
    tint: "bg-pink-500/10 text-pink-600",
    Glyph: InstagramGlyph,
  },
  chat: { label: "Чат на сайта", short: "Чат", tint: "bg-emerald-500/10 text-emerald-600", Glyph: MessagesSquare },
  other: { label: "Други", short: "Друго", tint: "bg-zinc-500/10 text-zinc-600", Glyph: Inbox },
};

export const isComment = (t: ChannelType) => t === "facebook_comments" || t === "instagram_comments";
export const isChat = (t: ChannelType) => t === "facebook_messenger" || t === "instagram_dm";

export function ChannelIcon({
  type,
  className,
  boxed = false,
}: {
  type: ChannelType;
  className?: string;
  boxed?: boolean;
}) {
  const { Glyph, tint } = CHANNEL_META[type];
  const badge = isComment(type) ? (
    <CommentGlyph className="absolute -right-1 -bottom-1 size-2.5 rounded-full bg-background p-[1px]" />
  ) : null;
  if (!boxed) {
    return (
      <span className="relative inline-flex">
        <Glyph className={cn("size-4", className)} />
        {badge}
      </span>
    );
  }
  return (
    <span className={cn("relative inline-flex size-7 shrink-0 items-center justify-center rounded-lg", tint, className)}>
      <Glyph className="size-3.5" />
      {badge}
    </span>
  );
}

export { FacebookGlyph, InstagramGlyph, MessengerGlyph };
