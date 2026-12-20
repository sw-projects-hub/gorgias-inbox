"use client";

import { cn } from "@/lib/utils";

export type RobotMood = "idle" | "thinking" | "talking";
/** The customer's mood, shown on Кейси's face and colors. */
export type RobotEmotion = "furious" | "angry" | "upset" | "neutral" | "happy" | "suspicious";

const PALETTE: Record<RobotEmotion, { head: [string, string, string]; body: [string, string]; dark: string; light: string; eye: string }> = {
  neutral: { head: ["#a5b4fc", "#818cf8", "#7c3aed"], body: ["#8b5cf6", "#5b21b6"], dark: "#6d28d9", light: "#a5b4fc", eye: "#67e8f9" },
  happy: { head: ["#a7f3d0", "#34d399", "#059669"], body: ["#10b981", "#047857"], dark: "#047857", light: "#a7f3d0", eye: "#ecfccb" },
  upset: { head: ["#fde68a", "#fbbf24", "#d97706"], body: ["#f59e0b", "#b45309"], dark: "#b45309", light: "#fde68a", eye: "#bae6fd" },
  furious: { head: ["#f87171", "#dc2626", "#7f1d1d"], body: ["#b91c1c", "#450a0a"], dark: "#7f1d1d", light: "#fca5a5", eye: "#fb923c" },
  angry: { head: ["#fca5a5", "#f87171", "#dc2626"], body: ["#ef4444", "#991b1b"], dark: "#991b1b", light: "#fecaca", eye: "#fde047" },
  suspicious: { head: ["#e4e4e7", "#a1a1aa", "#52525b"], body: ["#71717a", "#3f3f46"], dark: "#3f3f46", light: "#d4d4d8", eye: "#a3e635" },
};
const BODY_ANIM: Record<RobotEmotion, string> = {
  neutral: "robot-float 3.2s ease-in-out infinite",
  happy: "robot-bounce 1.4s ease-in-out infinite",
  upset: "robot-droop 4.5s ease-in-out infinite",
  furious: "robot-rage 0.9s ease-in-out infinite",
  angry: "robot-shake 2.2s ease-in-out infinite",
  suspicious: "robot-sus 3.4s ease-in-out infinite",
};

/** Кейси, the assistant: floats, blinks, waves hello (`wave`), thinks with its eyes up and talks with an equalizer mouth. */
export function Robot({
  mood,
  wave = false,
  emotion = "neutral",
  className,
}: {
  mood: RobotMood;
  wave?: boolean;
  emotion?: RobotEmotion;
  className?: string;
}) {
  const talking = mood === "talking";
  const thinking = mood === "thinking";
  const c = PALETTE[emotion];
  const furious = emotion === "furious";
  const mad = emotion === "angry" || furious;
  // Each robot on the page needs its own gradient ids.
  const id = `rb-${emotion}`;
  return (
    <svg viewBox="0 0 200 230" className={cn("overflow-visible", className)} role="img" aria-label="Кейси, AI асистентът">
      <defs>
        <linearGradient id={`${id}-head`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c.head[0]} />
          <stop offset="0.55" stopColor={c.head[1]} />
          <stop offset="1" stopColor={c.head[2]} />
        </linearGradient>
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c.body[0]} />
          <stop offset="1" stopColor={c.body[1]} />
        </linearGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" stopColor={c.eye} stopOpacity="0.9" />
          <stop offset="1" stopColor={c.eye} stopOpacity="0" />
        </radialGradient>
        <filter id={`${id}-soft`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>

      {/* shadow */}
      <ellipse cx="100" cy="222" rx="46" ry="6" fill="#000" className="robot-part" style={{ animation: "robot-shadow 3.2s ease-in-out infinite" }} />

      <g className="robot-anim" style={{ animation: BODY_ANIM[emotion], transformOrigin: "100px 220px", transformBox: "view-box" }}>
        {/* antenna */}
        <line x1="100" y1="44" x2="100" y2="20" stroke={c.light} strokeWidth="4" strokeLinecap="round" />
        <circle cx="100" cy="15" r="14" fill={`url(#${id}-glow)`} className="robot-part" style={{ animation: `robot-glow ${thinking ? 0.8 : 2.2}s ease-in-out infinite` }} />
        <circle cx="100" cy="15" r="7" fill={thinking ? "#fde68a" : c.eye} />

        {/* ears */}
        <rect x="28" y="74" width="14" height="30" rx="7" fill={c.dark} />
        <rect x="158" y="74" width="14" height="30" rx="7" fill={c.dark} />

        {/* head */}
        <rect x="38" y="42" width="124" height="96" rx="32" fill={`url(#${id}-head)`} />
        <rect x="50" y="48" width="60" height="10" rx="5" fill="#fff" opacity="0.25" />

        {furious && (
          <rect x="38" y="42" width="124" height="96" rx="32" fill="#ef4444" className="robot-part" style={{ animation: "rage-flash 0.9s ease-in-out infinite" }} />
        )}

        {/* face screen */}
        <rect x="54" y="60" width="92" height="62" rx="22" fill="#0b1026" />
        <rect x="54" y="60" width="92" height="62" rx="22" fill="none" stroke="#c7d2fe" strokeOpacity="0.25" strokeWidth="2" />

        {/* eyes: happy arcs, or blinking pills */}
        <g
          className="robot-part"
          style={thinking ? { animation: "robot-look 2.4s ease-in-out infinite" } : emotion === "suspicious" ? { animation: "robot-side 3.4s ease-in-out infinite" } : undefined}
        >
          {[80, 120].map((x) => (
            <g key={x}>
              <ellipse cx={x} cy="86" rx="10" ry="12" fill={c.eye} opacity="0.35" filter={`url(#${id}-soft)`} />
              {emotion === "happy" && !thinking ? (
                <path d={`M${x - 8} 90 Q${x} 76 ${x + 8} 90`} stroke={c.eye} strokeWidth="5" strokeLinecap="round" fill="none" />
              ) : (
                <>
                  <rect
                    x={x - 7}
                    y={furious ? 83 : emotion === "angry" ? 80 : emotion === "suspicious" && x === 80 ? 84 : 76}
                    width="14"
                    height={furious ? 9 : emotion === "angry" ? 15 : emotion === "suspicious" && x === 80 ? 7 : 20}
                    rx="7"
                    fill={c.eye}
                    className="robot-part"
                    style={{ animation: furious ? "rage-eye 0.6s ease-in-out infinite" : "robot-blink 4.5s ease-in-out infinite" }}
                  />
                  {!(emotion === "suspicious" && x === 80) && !furious && <circle cx={x + 3} cy={emotion === "angry" ? 84 : 81} r="2.2" fill="#fff" opacity="0.9" />}
                </>
              )}
            </g>
          ))}
          {/* brows: angry slant in, upset slant up */}
          {emotion === "angry" && (
            <g stroke={c.eye} strokeWidth="4" strokeLinecap="round">
              <line x1="70" y1="70" x2="88" y2="77" />
              <line x1="130" y1="70" x2="112" y2="77" />
            </g>
          )}
          {furious && (
            <g stroke={c.eye} strokeWidth="5.5" strokeLinecap="round">
              <line x1="68" y1="68" x2="90" y2="80" />
              <line x1="132" y1="68" x2="110" y2="80" />
            </g>
          )}
          {emotion === "suspicious" && (
            <g stroke={c.eye} strokeWidth="3.5" strokeLinecap="round">
              <line x1="70" y1="79" x2="89" y2="79" />
              <path d="M112 70 Q120 64 129 69" fill="none" />
            </g>
          )}
          {emotion === "upset" && (
            <g stroke={c.eye} strokeWidth="3.5" strokeLinecap="round">
              <line x1="71" y1="74" x2="87" y2="69" />
              <line x1="129" y1="74" x2="113" y2="69" />
            </g>
          )}
        </g>

        {/* cheeks */}
        <circle cx="66" cy="104" r="5" fill="#f472b6" opacity={emotion === "happy" ? 0.7 : mad ? 0 : 0.45} />
        <circle cx="134" cy="104" r="5" fill="#f472b6" opacity={emotion === "happy" ? 0.7 : mad ? 0 : 0.45} />

        {/* mouth */}
        {talking ? (
          <g>
            {[-12, -6, 0, 6, 12].map((dx, i) => (
              <rect
                key={dx}
                x={100 + dx - 2}
                y="101"
                width="4"
                height="14"
                rx="2"
                fill={c.eye}
                className="robot-part"
                style={{ animation: `robot-talk ${0.32 + (i % 3) * 0.09}s ease-in-out ${i * 0.06}s infinite` }}
              />
            ))}
          </g>
        ) : thinking ? (
          <rect x="92" y="106" width="16" height="4" rx="2" fill={c.eye} />
        ) : furious ? (
          <g>
            <rect x="84" y="101" width="32" height="13" rx="4" fill="none" stroke={c.eye} strokeWidth="3" />
            <line x1="84" y1="107.5" x2="116" y2="107.5" stroke={c.eye} strokeWidth="2" />
            {[92, 100, 108].map((x) => (
              <line key={x} x1={x} y1="101" x2={x} y2="114" stroke={c.eye} strokeWidth="2" />
            ))}
          </g>
        ) : (
          <path
            d={
              emotion === "happy"
                ? "M84 102 Q100 120 116 102"
                : emotion === "angry"
                  ? "M88 112 Q100 103 112 112"
                  : emotion === "upset"
                    ? "M89 111 Q100 105 111 111"
                    : emotion === "suspicious"
                      ? "M88 108 Q94 104 100 108 Q106 112 112 108"
                    : "M88 104 Q100 115 112 104"
            }
            stroke={c.eye}
            strokeWidth="4"
            strokeLinecap="round"
            fill="none"
          />
        )}

        {/* neck + body */}
        <rect x="88" y="136" width="24" height="10" rx="4" fill={c.dark} />
        <rect x="60" y="144" width="80" height="62" rx="24" fill={`url(#${id}-body)`} />
        <rect x="70" y="150" width="34" height="8" rx="4" fill="#fff" opacity="0.18" />
        <circle cx="100" cy="176" r="11" fill="#0b1026" />
        <circle cx="100" cy="176" r="6" fill={thinking ? "#fde68a" : c.eye} className="robot-part" style={{ animation: "robot-glow 1.6s ease-in-out infinite" }} />

        {/* arms */}
        <rect x="40" y="150" width="16" height="44" rx="8" fill={c.dark} />
        <g
          className="robot-part"
          style={{ transformOrigin: "152px 154px", transformBox: "view-box", animation: wave ? "robot-wave 1.6s ease-in-out 2" : undefined }}
        >
          <rect x="144" y="150" width="16" height="44" rx="8" fill={c.dark} />
          <circle cx="152" cy="196" r="8" fill={c.light} />
        </g>
        <circle cx="48" cy="196" r="8" fill={c.light} />
      </g>

      {/* furious: steam from the ears and an anger mark */}
      {furious && (
        <g>
          {[
            [20, 0],
            [180, 0.45],
          ].map(([x, d]) =>
            [0, 0.3].map((extra) => (
              <circle
                key={`${x}-${extra}`}
                cx={x}
                cy="80"
                r="9"
                fill="#f4f4f5"
                className="robot-part"
                style={{ animation: `steam-puff 1.2s ease-out ${d + extra}s infinite`, transformBox: "fill-box", transformOrigin: "center" }}
              />
            )),
          )}
          <g
            stroke="#dc2626"
            strokeWidth="4.5"
            strokeLinecap="round"
            fill="none"
            className="robot-part"
            style={{ animation: "anger-mark 0.9s ease-in-out infinite", transformBox: "fill-box", transformOrigin: "center" }}
          >
            <path d="M150 36 Q156 40 156 32" />
            <path d="M162 32 Q162 40 168 36" />
            <path d="M150 48 Q156 44 156 52" />
            <path d="M162 52 Q162 44 168 48" />
          </g>
        </g>
      )}

      {/* thinking dots */}
      {thinking && (
        <g>
          {[0, 1, 2].map((i) => (
            <circle
              key={i}
              cx={150 + i * 12}
              cy={30 - i * 6}
              r={3 + i}
              fill="#c7d2fe"
              className="robot-part"
              style={{ animation: `robot-dot 1.2s ease-in-out ${i * 0.2}s infinite` }}
            />
          ))}
        </g>
      )}
    </svg>
  );
}
