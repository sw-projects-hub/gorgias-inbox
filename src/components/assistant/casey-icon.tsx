import { cn } from "@/lib/utils";

/** Кейси's own icon: the robot's head with the glowing blue tip on the antenna, like the big Кейси. Line style, like the other rail icons. */
export function CaseyIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={cn("size-[18px]", className)} aria-hidden>
      {/* antenna with its blue light */}
      <path d="M12 8V5.2" />
      <circle cx="12" cy="3.4" r="1.9" fill="#67e8f9" stroke="none" />
      {/* head and ears */}
      <rect x="4" y="8" width="16" height="12" rx="2" />
      <path d="M2 14h2M20 14h2" />
      {/* eyes */}
      <path d="M15 13v2M9 13v2" />
    </svg>
  );
}
