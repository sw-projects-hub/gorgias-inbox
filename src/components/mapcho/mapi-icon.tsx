import { cn } from "@/lib/utils";

/** Мапи's own icon: the robot's head with the map pin for an antenna. Line style, like the other rail icons. */
export function MapiIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={cn("size-[18px]", className)} aria-hidden>
      {/* the pin */}
      <path d="M12 7.6c-1.4-1.4-2.4-2.6-2.4-3.7a2.4 2.4 0 0 1 4.8 0c0 1.1-1 2.3-2.4 3.7Z" fill="#fb7185" stroke="#fb7185" strokeWidth={1.4} />
      {/* antenna */}
      <path d="M12 7.8v1.9" />
      {/* head and ears */}
      <rect x="4.5" y="9.7" width="15" height="11" rx="4" />
      <path d="M2.5 13.6v3.2M21.5 13.6v3.2" />
      {/* eyes */}
      <circle cx="9.4" cy="14.6" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="14.6" cy="14.6" r="1.1" fill="currentColor" stroke="none" />
      {/* smile */}
      <path d="M10.4 17.6c.9.6 2.3.6 3.2 0" strokeWidth={1.6} />
    </svg>
  );
}
