"use client";

import { useEffect, useState } from "react";
import type { HealthIssue } from "@/lib/health";

const EVERY = 2 * 60_000;

/** The connections' problems, checked on load, every two minutes and when the window comes back into focus. */
export function useHealth() {
  const [issues, setIssues] = useState<HealthIssue[]>([]);
  useEffect(() => {
    let alive = true;
    const check = () =>
      fetch("/api/health", { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<HealthIssue[]>) : null))
        .then((v) => alive && v && setIssues(v))
        .catch(() => {});
    void check();
    const t = setInterval(check, EVERY);
    const onFocus = () => document.visibilityState === "visible" && check();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);
  return issues;
}

/** A small red dot on the settings icon; nothing at all while everything works. */
export function HealthDot() {
  return (
    <span className="pointer-events-none absolute top-1.5 right-1.5 flex size-2.5">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-500 opacity-60 [animation-duration:2s]" />
      <span className="relative inline-flex size-2.5 rounded-full bg-red-500 ring-2 ring-zinc-950" />
    </span>
  );
}

export function HealthList({ issues }: { issues: HealthIssue[] }) {
  return (
    <div className="max-w-72 space-y-1.5 py-0.5">
      <div className="font-semibold">{issues.length === 1 ? "Една връзка има проблем" : `${issues.length} връзки имат проблем`}</div>
      {issues.map((i) => (
        <div key={i.where + i.message} className="leading-snug">
          <span className="font-medium">{i.where}:</span> <span className="opacity-80">{i.message.length > 140 ? `${i.message.slice(0, 140)}…` : i.message}</span>
        </div>
      ))}
      <div className="opacity-60">Цъкни, за да го оправиш</div>
    </div>
  );
}
