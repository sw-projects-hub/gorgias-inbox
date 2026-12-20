"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type MapchoMood = "idle" | "thinking" | "talking";
/** "happy": every address is fine; "worried": some wait for a look. */
export type MapchoEmotion = "neutral" | "happy" | "worried";

const C = {
  head: ["#99f6e4", "#2dd4bf", "#0d9488"],
  body: ["#14b8a6", "#0f766e"],
  dark: "#115e59",
  light: "#99f6e4",
  eye: "#fef08a",
  pin: ["#fb7185", "#e11d48"],
};

/**
 * Мапи, the address robot (Кейси's cousin): a map-pin antenna, a parcel on its chest and a
 * magnifying glass it scans with while it thinks. Floats, blinks, talks with an equalizer mouth.
 */
export function MapchoRobot({ mood, emotion = "neutral", wave = false, className }: { mood: MapchoMood; emotion?: MapchoEmotion; wave?: boolean; className?: string }) {
  const id = `mp-${useId().replace(/:/g, "")}`;
  const talking = mood === "talking";
  const thinking = mood === "thinking";
  const happy = emotion === "happy" && !thinking;
  const worried = emotion === "worried" && !thinking;
  return (
    <svg viewBox="0 0 200 230" className={cn("overflow-visible", className)} role="img" aria-label="Мапи, проверява адресите">
      <defs>
        <linearGradient id={`${id}-head`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={C.head[0]} />
          <stop offset="0.55" stopColor={C.head[1]} />
          <stop offset="1" stopColor={C.head[2]} />
        </linearGradient>
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={C.body[0]} />
          <stop offset="1" stopColor={C.body[1]} />
        </linearGradient>
        <linearGradient id={`${id}-pin`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={C.pin[0]} />
          <stop offset="1" stopColor={C.pin[1]} />
        </linearGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" stopColor={C.eye} stopOpacity="0.9" />
          <stop offset="1" stopColor={C.eye} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-lens`}>
          <stop offset="0" stopColor="#ecfeff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#a5f3fc" stopOpacity="0.35" />
        </radialGradient>
        <filter id={`${id}-soft`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>

      <ellipse cx="100" cy="222" rx="46" ry="6" fill="#000" className="robot-part" style={{ animation: "robot-shadow 3.2s ease-in-out infinite" }} />

      <g className="robot-anim" style={{ animation: happy ? "robot-bounce 1.4s ease-in-out infinite" : "robot-float 3.2s ease-in-out infinite", transformOrigin: "100px 220px", transformBox: "view-box" }}>
        {/* map-pin antenna */}
        <line x1="100" y1="44" x2="100" y2="30" stroke={C.light} strokeWidth="4" strokeLinecap="round" />
        <circle cx="100" cy="12" r="18" fill={`url(#${id}-glow)`} className="robot-part" style={{ animation: `robot-glow ${thinking ? 0.8 : 2.2}s ease-in-out infinite` }} />
        <g className="robot-part" style={{ animation: thinking ? "mapcho-pin 0.9s ease-in-out infinite" : undefined }}>
          <path d="M100 34 C92 24 86 18 86 11 A14 14 0 0 1 114 11 C114 18 108 24 100 34 Z" fill={`url(#${id}-pin)`} />
          <circle cx="100" cy="11" r="5" fill="#fff" />
        </g>

        {/* ears */}
        <rect x="28" y="74" width="14" height="30" rx="7" fill={C.dark} />
        <rect x="158" y="74" width="14" height="30" rx="7" fill={C.dark} />

        {/* head */}
        <rect x="38" y="42" width="124" height="96" rx="32" fill={`url(#${id}-head)`} />
        <rect x="50" y="48" width="60" height="10" rx="5" fill="#fff" opacity="0.3" />

        {/* face */}
        <rect x="54" y="60" width="92" height="62" rx="22" fill="#042f2e" />
        <rect x="54" y="60" width="92" height="62" rx="22" fill="none" stroke="#99f6e4" strokeOpacity="0.3" strokeWidth="2" />

        <g className="robot-part" style={thinking ? { animation: "robot-look 2.4s ease-in-out infinite" } : undefined}>
          {[80, 120].map((x) => (
            <g key={x}>
              <ellipse cx={x} cy="86" rx="10" ry="12" fill={C.eye} opacity="0.35" filter={`url(#${id}-soft)`} />
              {happy ? (
                <path d={`M${x - 8} 90 Q${x} 76 ${x + 8} 90`} stroke={C.eye} strokeWidth="5" strokeLinecap="round" fill="none" />
              ) : (
                <>
                  <rect x={x - 7} y="76" width="14" height="20" rx="7" fill={C.eye} className="robot-part" style={{ animation: "robot-blink 4.5s ease-in-out infinite" }} />
                  <circle cx={x + 3} cy="81" r="2.2" fill="#fff" opacity="0.9" />
                </>
              )}
            </g>
          ))}
          {worried && (
            <g stroke={C.eye} strokeWidth="3.5" strokeLinecap="round">
              <line x1="71" y1="73" x2="87" y2="68" />
              <line x1="129" y1="73" x2="113" y2="68" />
            </g>
          )}
        </g>

        <circle cx="66" cy="104" r="5" fill="#fb7185" opacity={happy ? 0.75 : 0.45} />
        <circle cx="134" cy="104" r="5" fill="#fb7185" opacity={happy ? 0.75 : 0.45} />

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
                fill={C.eye}
                className="robot-part"
                style={{ animation: `robot-talk ${0.32 + (i % 3) * 0.09}s ease-in-out ${i * 0.06}s infinite` }}
              />
            ))}
          </g>
        ) : thinking ? (
          <rect x="92" y="106" width="16" height="4" rx="2" fill={C.eye} />
        ) : (
          <path
            d={happy ? "M84 102 Q100 120 116 102" : worried ? "M89 111 Q100 104 111 111" : "M88 104 Q100 115 112 104"}
            stroke={C.eye}
            strokeWidth="4"
            strokeLinecap="round"
            fill="none"
          />
        )}

        {/* neck + body with a parcel */}
        <rect x="88" y="136" width="24" height="10" rx="4" fill={C.dark} />
        <rect x="60" y="144" width="80" height="62" rx="24" fill={`url(#${id}-body)`} />
        <rect x="70" y="150" width="34" height="8" rx="4" fill="#fff" opacity="0.2" />
        <g>
          <rect x="84" y="164" width="32" height="26" rx="4" fill="#d6a46a" />
          <rect x="84" y="164" width="32" height="7" rx="3" fill="#c08a4f" />
          <rect x="97" y="164" width="6" height="26" fill="#f5e6c8" opacity="0.85" />
          <path d="M92 182 l3 3 l6 -7" stroke="#0f766e" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={happy ? 1 : 0} />
        </g>

        {/* left arm */}
        <rect x="40" y="150" width="16" height="44" rx="8" fill={C.dark} />
        <circle cx="48" cy="196" r="8" fill={C.light} />

        {/* right arm with the magnifying glass: waves hello, sweeps while thinking */}
        <g
          className="robot-part"
          style={{
            transformOrigin: "152px 154px",
            transformBox: "view-box",
            animation: thinking ? "mapcho-scan 1.6s ease-in-out infinite" : wave ? "robot-wave 1.6s ease-in-out 2" : undefined,
          }}
        >
          <rect x="144" y="150" width="16" height="44" rx="8" fill={C.dark} />
          <circle cx="152" cy="196" r="8" fill={C.light} />
          <line x1="156" y1="194" x2="168" y2="180" stroke="#78350f" strokeWidth="5" strokeLinecap="round" />
          <circle cx="176" cy="170" r="13" fill={`url(#${id}-lens)`} stroke="#334155" strokeWidth="4" />
          <path d="M170 166 q4 -5 9 -3" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" opacity="0.9" />
        </g>
      </g>

      {thinking && (
        <g>
          {[0, 1, 2].map((i) => (
            <circle key={i} cx={22 + i * 12} cy={36 - i * 6} r={3 + i} fill="#99f6e4" className="robot-part" style={{ animation: `robot-dot 1.2s ease-in-out ${i * 0.2}s infinite` }} />
          ))}
        </g>
      )}
    </svg>
  );
}

/** Мапи's words, typed out; a click shows them all at once. */
export function MapchoSpeech({ text, onDone, className }: { text: string; onDone?: () => void; className?: string }) {
  const [n, setN] = useState(0);
  const all = useRef(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  useEffect(() => {
    let i = 0;
    all.current = false;
    const t = setInterval(() => {
      i = all.current ? text.length : i + 2;
      setN(i);
      if (i >= text.length) {
        clearInterval(t);
        done.current?.();
      }
    }, 22);
    return () => clearInterval(t);
  }, [text]);
  const typing = n < text.length;
  return (
    <div onClick={() => (all.current = true)} className={cn("grid cursor-default rounded-2xl bg-white/[0.09] p-4 text-[15.5px] leading-relaxed text-white ring-1 ring-white/15 backdrop-blur-md", className)}>
      {/* Both texts in one grid cell: the full one keeps the bubble's size while the other types. */}
      <span className="invisible [grid-area:1/1]" aria-hidden>
        {text}
      </span>
      <span className="[grid-area:1/1]" aria-live="polite">
        {text.slice(0, n)}
        {typing && <span className="ml-0.5 inline-block h-[1.1em] w-[2px] translate-y-[3px] bg-amber-200" style={{ animation: "caret-blink 0.9s step-end infinite" }} />}
      </span>
    </div>
  );
}
