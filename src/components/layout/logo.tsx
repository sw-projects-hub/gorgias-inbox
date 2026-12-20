/** The app's mark: Кейси the robot, whose head is a chat bubble. The eyes blink now and then and the spark twinkles. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id="logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="0.55" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#ec4899" />
        </linearGradient>
        <linearGradient id="logo-shine" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#logo-bg)" />
      <rect width="64" height="32" rx="16" fill="url(#logo-shine)" />
      {/* antenna */}
      <line x1="32" y1="9" x2="32" y2="15" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="32" cy="8" r="2.6" fill="#67e8f9" style={{ animation: "rec-glow 2.4s ease-in-out infinite" }} />
      {/* head: a chat bubble */}
      <path
        d="M20 15h24a9 9 0 0 1 9 9v13a9 9 0 0 1-9 9H28l-8.5 6.5a1.2 1.2 0 0 1-1.9-1V45.4A9 9 0 0 1 11 37V24a9 9 0 0 1 9-9z"
        fill="#fff"
      />
      {/* Кейси's screen face */}
      <rect x="16.5" y="20.5" width="31" height="19" rx="9.5" fill="#1e1b4b" />
      <g style={{ transformOrigin: "32px 28.75px", animation: "logo-blink 5s ease-in-out infinite" }}>
        <rect x="22.5" y="25" width="5" height="7.5" rx="2.5" fill="#67e8f9" />
        <rect x="36.5" y="25" width="5" height="7.5" rx="2.5" fill="#67e8f9" />
      </g>
      <path d="M29 35.2q3 2 6 0" fill="none" stroke="#67e8f9" strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M51 6.5l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z"
        fill="#fff"
        style={{ transformOrigin: "51px 12px", animation: "logo-spark 3.2s ease-in-out infinite" }}
      />
    </svg>
  );
}
