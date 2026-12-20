"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ChannelIcon } from "@/components/channel-icon";
import type { ChannelType } from "@/db/schema";
import { BANNER_EVENT, loadPrefs, type BannerData, type BannerStyle } from "@/lib/notify/sounds";


function AppIcon({ className }: { className?: string }) {
  return (
    <div className={cn("flex shrink-0 items-center justify-center rounded-[22%] bg-gradient-to-b from-indigo-500 to-indigo-700 text-white shadow-sm", className)}>
      <MessageCircle className="size-[55%]" strokeWidth={2.4} />
    </div>
  );
}

function initials(name: string) {
  return name
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

/** One banner in a given style. Pure, so settings can show it as a preview. */
export function BannerView({ style, data, onClose, onOpen }: { style: BannerStyle; data: BannerData; onClose?: () => void; onOpen?: () => void }) {
  const body = data.preview.trim() || "Ново съобщение";
  const channel = data.channelType ? (
    <ChannelIcon type={data.channelType as ChannelType} className="size-3" />
  ) : null;

  if (style === "island")
    return (
      <button
        type="button"
        onClick={onOpen}
        className="flex w-[360px] max-w-[92vw] items-center gap-3 rounded-[28px] bg-black py-2.5 pr-4 pl-2.5 text-left text-white shadow-2xl ring-1 ring-white/10"
      >
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-400 to-violet-600 text-[13px] font-semibold">
          {initials(data.name)}
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[13px] font-semibold">{data.name}</div>
          <div className="truncate text-[12px] text-white/60">{body}</div>
        </div>
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/90">
          <MessageCircle className="size-3.5" strokeWidth={2.6} />
        </span>
      </button>
    );

  if (style === "minimal")
    return (
      <div className="group/b relative flex w-[320px] max-w-[92vw] items-start gap-2.5 rounded-xl border bg-background p-3 shadow-lg">
        <span className="mt-1.5 size-2 shrink-0 rounded-full bg-red-500" />
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left leading-snug">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold">
            <span className="truncate">{data.name}</span>
            <span className="text-muted-foreground">{channel}</span>
          </div>
          <div className="line-clamp-2 text-[12.5px] text-muted-foreground">{body}</div>
        </button>
        {onClose && (
          <button type="button" onClick={onClose} className="text-muted-foreground opacity-0 transition-opacity group-hover/b:opacity-100 hover:text-foreground" aria-label="Затвори">
            <X className="size-3.5" />
          </button>
        )}
      </div>
    );

  const dark = style === "macos-dark";
  const ios = style === "ios";
  return (
    <div
      className={cn(
        "group/b relative w-[360px] max-w-[92vw] text-left backdrop-blur-2xl backdrop-saturate-150",
        ios ? "rounded-[26px] p-3.5 shadow-[0_12px_40px_rgba(0,0,0,0.18)]" : "rounded-2xl p-3 shadow-[0_8px_30px_rgba(0,0,0,0.16)]",
        dark ? "bg-zinc-800/80 text-white ring-1 ring-white/10" : "bg-white/75 text-zinc-900 ring-1 ring-black/[0.06]",
      )}
    >
      {onClose && !ios && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Затвори"
          className={cn(
            "absolute -top-2 -left-2 flex size-5 items-center justify-center rounded-full opacity-0 shadow ring-1 transition-opacity group-hover/b:opacity-100",
            dark ? "bg-zinc-700 text-white/80 ring-white/10" : "bg-white text-zinc-500 ring-black/10",
          )}
        >
          <X className="size-3" strokeWidth={2.5} />
        </button>
      )}
      <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 text-left">
        <AppIcon className={ios ? "size-10" : "size-9"} />
        <div className="min-w-0 flex-1 leading-snug">
          <div className="flex items-baseline gap-2">
            <span className={cn("min-w-0 flex-1 truncate font-semibold", ios ? "text-[14px]" : "text-[13px]")}>{data.name}</span>
            <span className={cn("shrink-0 text-[11.5px]", dark ? "text-white/50" : "text-zinc-500")}>сега</span>
          </div>
          {data.title && <div className={cn("truncate font-medium", ios ? "text-[13.5px]" : "text-[12.5px]")}>{data.title}</div>}
          <div className={cn("line-clamp-2", ios ? "text-[13.5px]" : "text-[12.5px]", dark ? "text-white/70" : "text-zinc-600")}>{body}</div>
          {data.channelLabel && (
            <div className={cn("mt-1 flex items-center gap-1 text-[11px]", dark ? "text-white/45" : "text-zinc-500")}>
              {channel}
              <span className="truncate">{data.channelLabel}</span>
            </div>
          )}
        </div>
      </button>
    </div>
  );
}

type Item = { key: number; data: BannerData; style: BannerStyle; leaving?: boolean };

const PLACE: Record<Exclude<BannerStyle, "off">, string> = {
  macos: "top-3 right-3 items-end",
  "macos-dark": "top-3 right-3 items-end",
  ios: "top-3 left-1/2 -translate-x-1/2 items-center",
  island: "top-2 left-1/2 -translate-x-1/2 items-center",
  minimal: "right-4 bottom-4 items-end flex-col-reverse",
};
const ENTER: Record<Exclude<BannerStyle, "off">, string> = {
  macos: "animate-[banner-in-right_.45s_cubic-bezier(.2,.9,.25,1.15)]",
  "macos-dark": "animate-[banner-in-right_.45s_cubic-bezier(.2,.9,.25,1.15)]",
  ios: "animate-[banner-in-top_.5s_cubic-bezier(.2,.9,.25,1.12)]",
  island: "animate-[banner-island_.55s_cubic-bezier(.2,.9,.25,1.1)]",
  minimal: "animate-[banner-in-up_.35s_ease-out]",
};

/** Draws banners anywhere in the app; Notifier (and the settings preview) send them via `showBanner`. */
export function BannerHost() {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const seq = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const t = timers.current;
    const onBanner = (e: Event) => {
      const { data, style } = (e as CustomEvent<{ data: BannerData; style?: BannerStyle }>).detail;
      const s = style ?? loadPrefs().banner;
      if (s === "off") return;
      const key = ++seq.current;
      // Newest first; one style at a time keeps the stack tidy.
      setItems((list) => [{ key, data, style: s }, ...list.filter((i) => i.style === s)].slice(0, 3));
      const secs = loadPrefs().bannerSeconds;
      if (secs > 0) t.set(key, setTimeout(() => dismiss(key), secs * 1000));
    };
    window.addEventListener(BANNER_EVENT, onBanner);
    return () => {
      window.removeEventListener(BANNER_EVENT, onBanner);
      t.forEach(clearTimeout);
    };
  }, []);

  function dismiss(key: number) {
    setItems((list) => list.map((i) => (i.key === key ? { ...i, leaving: true } : i)));
    setTimeout(() => setItems((list) => list.filter((i) => i.key !== key)), 250);
  }
  const hold = (key: number) => clearTimeout(timers.current.get(key));
  // After hovering, a timed banner gets a short grace period; one kept "until closed" stays.
  const resume = (key: number) => {
    if (loadPrefs().bannerSeconds > 0) timers.current.set(key, setTimeout(() => dismiss(key), 2500));
  };

  if (!items.length) return null;
  const style = items[0].style as Exclude<BannerStyle, "off">;
  return (
    <div className={cn("pointer-events-none fixed z-[100] flex flex-col gap-2", PLACE[style])}>
      {items.map((i) => (
        <div
          key={i.key}
          onMouseEnter={() => hold(i.key)}
          onMouseLeave={() => resume(i.key)}
          className={cn(
            "pointer-events-auto transition-[opacity,transform] duration-200",
            ENTER[style],
            i.leaving && "scale-95 opacity-0",
          )}
        >
          <BannerView
            style={i.style}
            data={i.data}
            onClose={() => dismiss(i.key)}
            onOpen={() => {
              dismiss(i.key);
              if (i.data.conversationId) router.push(`/inbox?view=all&c=${i.data.conversationId}`);
            }}
          />
        </div>
      ))}
    </div>
  );
}
