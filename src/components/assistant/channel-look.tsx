import { ChannelIcon } from "@/components/channel-icon";
import type { ChannelType } from "@/db/schema";
import { cn } from "@/lib/utils";

/** Instagram's own gradient. */
export const IG_GRADIENT = "bg-[linear-gradient(45deg,#f9ce34_0%,#ee2a7b_45%,#6228d7_100%)]";

export const isComment = (t: string) => t === "facebook_comments" || t === "instagram_comments";

/** Our replies take the channel's colour, like in the app itself. */
export function outboundTone(t: string): string {
  if (t === "facebook_messenger") return "bg-[linear-gradient(135deg,#0a7cff,#0866ff)] text-white";
  if (t === "instagram_dm") return `${IG_GRADIENT} text-white`;
  return "bg-violet-600 text-white";
}

/** A thin strip in the channel's colour, on top of the conversation. */
export function channelStrip(t: string): string | null {
  if (t === "facebook_messenger") return "bg-[#0866ff]";
  if (t === "instagram_dm" || t === "instagram_comments") return IG_GRADIENT;
  if (t === "facebook_comments") return "bg-[#1877f2]";
  return null;
}

/** The channel as a pill: blue for Messenger, the Instagram gradient for Instagram, a clear "comment" label for comments. */
export function ChannelBadge({ type }: { type: ChannelType }) {
  if (isComment(type))
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold text-white ring-1 ring-white/30",
          type === "instagram_comments" ? IG_GRADIENT : "bg-[#1877f2]",
        )}
        title="Коментар под публикация, не лично съобщение"
      >
        <ChannelIcon type={type} className="size-3.5" /> Коментар · {type === "instagram_comments" ? "Instagram" : "Facebook"}
      </span>
    );
  if (type === "facebook_messenger" || type === "instagram_dm")
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold text-white",
          type === "instagram_dm" ? IG_GRADIENT : "bg-[#0866ff]",
        )}
      >
        <ChannelIcon type={type} className="size-3.5" /> {type === "instagram_dm" ? "Instagram" : "Messenger"}
      </span>
    );
  return <ChannelIcon type={type} className="size-4 shrink-0" />;
}

/** A light wash of the channel's colour over the whole chat panel (dark Кейси mode). */
export function channelWash(t: string): string | null {
  if (t === "facebook_messenger" || t === "facebook_comments") return "bg-[#0866ff]/[0.12] ring-[#0866ff]/35";
  if (t === "instagram_dm" || t === "instagram_comments")
    return "bg-[linear-gradient(160deg,rgba(249,206,52,.10),rgba(238,42,123,.12)_45%,rgba(98,40,215,.14))] ring-[#ee2a7b]/35";
  return null;
}
