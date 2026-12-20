"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { latestCustomerMessage } from "@/lib/notify/actions";
import { loadPrefs, playSound, showBanner, type BannerData } from "@/lib/notify/sounds";
import { CHANNEL_LABELS } from "@/lib/notify/channel-labels";

/** A Notification Center message (on a Mac: Apple's own banner). Needs the browser's permission. */
function systemNotify(d: BannerData, onClick: () => void) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const n = new Notification(d.name, {
    body: [d.title, d.preview].filter(Boolean).join("\n"),
    tag: d.conversationId,
    icon: "/notify-icon.svg",
    // "Until closed" also asks the system to keep its notification up (macOS may still decide).
    requireInteraction: loadPrefs().bannerSeconds === 0,
  });
  n.onclick = () => {
    window.focus();
    onClick();
    n.close();
  };
}

const POLL_MS = 15_000;

/**
 * Rings when a new customer message lands (after a Gorgias sync brings it in), on every page of the app.
 * The first check only sets the starting point, so opening the app doesn't ring for old messages.
 */
export function Notifier() {
  const router = useRouter();
  const seen = useRef<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const latest = await latestCustomerMessage();
        if (!alive || !latest) return;
        if (!started.current) {
          started.current = true;
          seen.current = latest.at;
          return;
        }
        if (seen.current && latest.at <= seen.current) return;
        seen.current = latest.at;
        const p = loadPrefs();
        if (!p.enabled) return;
        const hidden = document.visibilityState !== "visible";
        const data: BannerData = {
          conversationId: latest.id,
          name: latest.name,
          title: latest.title,
          preview: latest.preview,
          channelType: latest.channelType,
          channelLabel: [CHANNEL_LABELS[latest.channelType] ?? latest.channelType, latest.channelName].filter(Boolean).join(" · "),
          at: latest.at,
        };
        if (p.soundOn && (!p.onlyHidden || hidden)) playSound(p.sound, p.volume);
        if (hidden && p.system) systemNotify(data, () => router.push(`/inbox?view=all&c=${latest.id}`));
        else showBanner(data);
      } catch {
        /* offline or server restarting: try again next time */
      }
    };
    void check();
    const t = setInterval(check, POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [router]);

  return null;
}
