/**
 * The delivery card's three scenes as small isometric 3D models on a platform: a truck on a road, a parcel
 * locker with parcels waiting, and an alarm clock beside a calendar. Everything is built from shaded boxes
 * (light from the top left). They move only while `active`.
 */

const C = 0.866; // cos 30°
const S = 0.5; // sin 30°
const OX = 120;
const OY = 40;

/** World point (x along the right-down axis, y along the left-down axis, z up) to screen. */
const pt = (x: number, y: number, z: number) => [OX + (x - y) * C, OY + (x + y) * S - z] as const;
const pts = (...p: [number, number, number][]) => p.map(([x, y, z]) => pt(x, y, z).join(",")).join(" ");

/** Transforms that lay flat 2D drawing onto a box face: the front-left face or the top. */
const onLeft = (x: number, y: number, z: number) => `matrix(${C} ${S} 0 1 ${pt(x, y, z).join(" ")})`;
const onTop = (x: number, y: number, z: number) => `matrix(${C} ${S} ${-C} ${S} ${pt(x, y, z).join(" ")})`;

type Shade = readonly [top: string, left: string, right: string];

function Box({ x, y, z = 0, w, d, h, c }: { x: number; y: number; z?: number; w: number; d: number; h: number; c: Shade }) {
  const t = z + h;
  return (
    <g strokeLinejoin="round" strokeWidth="0.6">
      <polygon points={pts([x, y + d, z], [x + w, y + d, z], [x + w, y + d, t], [x, y + d, t])} fill={c[1]} stroke={c[1]} />
      <polygon points={pts([x + w, y, z], [x + w, y + d, z], [x + w, y + d, t], [x + w, y, t])} fill={c[2]} stroke={c[2]} />
      <polygon points={pts([x, y, t], [x + w, y, t], [x + w, y + d, t], [x, y + d, t])} fill={c[0]} stroke={c[0]} />
    </g>
  );
}

const anim = (a: string, origin = "center") => ({ animation: a, animationPlayState: "var(--play)", transformBox: "fill-box" as const, transformOrigin: origin });

function Frame({ active, platform, children }: { active: boolean; platform: Shade; children: React.ReactNode }) {
  return (
    <svg
      viewBox="50 -14 166 150"
      className="delivery-art mx-auto h-[160px] w-full max-w-[240px] overflow-visible"
      style={{ ["--play" as string]: active ? "running" : "paused", filter: active ? undefined : "grayscale(0.85) opacity(0.55)" }}
      aria-hidden
    >
      <polygon points={pts([0, 0, -8], [100, 0, -8], [100, 70, -8], [0, 70, -8])} transform="translate(0 6)" fill="#0f172a" opacity="0.08" style={{ filter: "blur(4px)" }} />
      <Box x={0} y={0} z={-7} w={100} d={70} h={7} c={platform} />
      {children}
    </svg>
  );
}

const CARDBOARD: Shade = ["#fbe2bd", "#e6b06f", "#c4863f"];

function Tree({ x, y }: { x: number; y: number }) {
  const [cx, cy] = pt(x + 1.5, y + 1.5, 19);
  return (
    <g>
      <Box x={x} y={y} w={3} d={3} h={10} c={["#d6a46b", "#a16207", "#854d0e"]} />
      <circle cx={cx} cy={cy} r="9" fill="url(#dv-leaf)" />
      <circle cx={cx - 3} cy={cy - 3} r="3" fill="#fff" opacity="0.25" />
    </g>
  );
}

/** "Arriving soon": a truck driving along a road, trees behind. */
export function ArrivingArt({ active }: { active: boolean }) {
  return (
    <Frame active={active} platform={["#f0f9ff", "#dbeafe", "#bfdbfe"]}>
      <defs>
        <radialGradient id="dv-leaf" cx="0.35" cy="0.35">
          <stop offset="0" stopColor="#86efac" />
          <stop offset="1" stopColor="#16a34a" />
        </radialGradient>
        <clipPath id="dv-road">
          <rect x="0" y="0" width="100" height="70" />
        </clipPath>
      </defs>
      <Tree x={10} y={6} />
      <Tree x={78} y={4} />

      {/* road with moving lane marks */}
      <Box x={0} y={26} w={100} d={26} h={0.8} c={["#94a3b8", "#64748b", "#475569"]} />
      <g transform={onTop(0, 0, 0.8)} clipPath="url(#dv-road)">
        <g style={anim("dash-roll 0.6s linear infinite")}>
          {Array.from({ length: 6 }, (_, i) => (
            <rect key={i} x={i * 24} y="38" width="11" height="2" rx="1" fill="#fff" />
          ))}
        </g>
      </g>

      <g stroke="#7dd3fc" strokeWidth="2.4" strokeLinecap="round">
        {[18, 26, 34].map((z, i) => {
          const [x1, y1] = pt(4 + i * 3, 36, z);
          const [x2, y2] = pt(14 + i * 3, 36, z);
          return <line key={z} x1={x1} y1={y1} x2={x2} y2={y2} style={anim(`speed-lines 0.9s ease-in-out ${i * 0.15}s infinite`)} />;
        })}
      </g>

      <g style={anim("toy-bob 0.5s ease-in-out infinite", "bottom")}>
        {/* cargo box with a parcel logo */}
        <Box x={22} y={29} z={5} w={40} d={19} h={28} c={["#e0f2fe", "#38bdf8", "#0284c7"]} />
        <g transform={onLeft(22, 48, 33)}>
          <rect x="13" y="7" width="14" height="12" rx="2" fill="#fff" opacity="0.95" />
          <rect x="19" y="7" width="2.5" height="12" fill="#fbbf24" />
          <rect x="4" y="2" width="16" height="2.4" rx="1.2" fill="#fff" opacity="0.4" />
        </g>
        {/* cab with glass */}
        <Box x={62} y={29} z={5} w={15} d={19} h={20} c={["#e0e7ff", "#818cf8", "#4f46e5"]} />
        <polygon points={pts([77, 31, 15], [77, 46, 15], [77, 46, 23], [77, 31, 23])} fill="#bae6fd" />
        <polygon points={pts([77, 34, 15], [77, 37, 15], [77, 42, 23], [77, 39, 23])} fill="#fff" opacity="0.6" />
        <polygon points={pts([65, 48, 15], [74, 48, 15], [74, 48, 22], [65, 48, 22])} fill="#bae6fd" />
        <polygon points={pts([77, 33, 7], [77, 36, 7], [77, 36, 10], [77, 33, 10])} fill="#fde68a" style={anim("robot-glow 1.6s ease-in-out infinite")} />
      </g>
      {[32, 69].map((x) => (
        <g key={x} transform={onLeft(x - 6, 48.5, 12)}>
          <circle cx="6" cy="6" r="6" fill="#1e293b" />
          <circle cx="6" cy="6" r="3" fill="#cbd5e1" />
          <g style={anim("toy-wheel 0.6s linear infinite")}>
            <rect x="5.4" y="3" width="1.2" height="6" fill="#64748b" />
            <rect x="3" y="5.4" width="6" height="1.2" fill="#64748b" />
          </g>
        </g>
      ))}
    </Frame>
  );
}

/** "Waiting at an office / locker": a parcel locker with one door open, parcels waiting, a pin above. */
export function PickupArt({ active }: { active: boolean }) {
  const [px, py] = pt(70, 18, 52);
  return (
    <Frame active={active} platform={["#fffbeb", "#fef3c7", "#fde68a"]}>
      {/* locker */}
      <Box x={50} y={8} w={40} d={18} h={50} c={["#fef9c3", "#fbbf24", "#d97706"]} />
      <g transform={onLeft(50, 26, 50)}>
        <rect x="4" y="3" width="32" height="9" rx="1.5" fill="#1e293b" />
        {[0, 1, 2].map((i) => (
          <circle key={i} cx={16 + i * 4} cy="7.5" r="1.1" fill="#86efac" style={anim(`robot-glow 1.2s ease-in-out ${i * 0.2}s infinite`)} />
        ))}
        {[0, 1, 2].map((c) =>
          [0, 1, 2].map((r) => {
            const open = c === 0 && r === 2;
            return (
              <g key={`${c}${r}`}>
                <rect x={4 + c * 11} y={15 + r * 11} width="9" height="9" rx="1.2" fill={open ? "#78350f" : "#fde68a"} />
                {open ? (
                  <rect x={5.5 + c * 11} y={19 + r * 11} width="6" height="4.5" rx="0.6" fill="#e6b06f" />
                ) : (
                  <circle cx={11 + c * 11} cy={19.5 + r * 11} r="0.8" fill="#b45309" />
                )}
              </g>
            );
          }),
        )}
        {/* the open door, swung out */}
        <polygon points="4,37 -3,41 -3,50 4,46" fill="#fef3c7" stroke="#f59e0b" strokeWidth="0.5" />
      </g>

      {/* pin floating above */}
      <ellipse cx={px} cy={py + 2} rx="5" ry="2.5" fill="#0f172a" opacity="0.12" style={anim("robot-shadow 2s ease-in-out infinite")} />
      <g style={anim("toy-bob 2s ease-in-out infinite")}>
        <path d={`M${px} ${py - 30} a8 8 0 0 1 8 8 c0 7 -8 14 -8 14 c0 0 -8 -7 -8 -14 a8 8 0 0 1 8 -8z`} fill="#f43f5e" />
        <circle cx={px} cy={py - 22} r="3" fill="#fff" />
      </g>

      {/* parcels waiting */}
      <Box x={14} y={34} w={22} d={18} h={16} c={CARDBOARD} />
      <g transform={onTop(14, 34, 16)}>
        <rect x="0" y="7.5" width="22" height="3" fill="#f5d6a8" />
      </g>
      <g transform={onLeft(14, 52, 16)}>
        <rect x="11" y="3" width="9" height="9" rx="1" fill="#fff" />
        {[0, 2, 3, 5, 6].map((b) => (
          <rect key={b} x={12.5 + b * 1.1} y="7.5" width="0.7" height="3.5" fill="#334155" />
        ))}
      </g>
      <g style={anim("toy-bob 2.4s ease-in-out infinite", "bottom")}>
        <Box x={18} y={37} z={16} w={13} d={12} h={11} c={CARDBOARD} />
        <g transform={onTop(18, 37, 27)}>
          <rect x="5" y="0" width="3" height="12" fill="#f5d6a8" />
        </g>
      </g>
    </Frame>
  );
}

/** "Reminder": an alarm clock ringing, a calendar with an alert, and a parcel heading back. */
export function ReminderArt({ active }: { active: boolean }) {
  const [ax, ay] = pt(75, 14, 32);
  const [b1x, b1y] = pt(21, 21, 31);
  const [b2x, b2y] = pt(37, 21, 31);
  const [hx, hy] = pt(29, 21, 34);
  const [cx, cy] = pt(29, 32, 14);
  return (
    <Frame active={active} platform={["#fff1f2", "#ffe4e6", "#fecdd3"]}>
      {/* parcel going back, with a return arrow above */}
      <Box x={66} y={6} w={18} d={16} h={14} c={CARDBOARD} />
      <g transform={onTop(66, 6, 14)}>
        <rect x="0" y="6.5" width="18" height="3" fill="#f5d6a8" />
      </g>
      <g style={anim("toy-bob 2s ease-in-out infinite")}>
        <g style={anim("scene-spin-back 3s linear infinite")}>
          <circle cx={ax} cy={ay} r="8" fill="#f43f5e" />
          <path d={`M${ax - 3.5} ${ay + 1} a4 4 0 1 0 1 -4`} stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          <path d={`M${ax - 4.5} ${ay - 5.5} l2 2.6 l-3 1.4`} stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </g>

      {/* ring waves */}
      <g stroke="#fda4af" strokeWidth="2.2" strokeLinecap="round" fill="none" style={anim("ring-waves 1.6s ease-in-out infinite")}>
        <path d={`M${cx - 24} ${cy - 22} q-7 11 0 22 M${cx - 31} ${cy - 27} q-10 16 0 32`} />
        <path d={`M${cx + 24} ${cy - 30} q7 11 0 22 M${cx + 31} ${cy - 35} q10 16 0 32`} />
      </g>

      {/* the alarm clock */}
      <g style={anim("scene-shake 1.6s ease-in-out infinite", "bottom")}>
        <Box x={16} y={10} w={26} d={22} h={28} c={["#ffe4e6", "#fb7185", "#e11d48"]} />
        <g transform={onLeft(16, 32, 28)}>
          <circle cx="13" cy="14" r="10.5" fill="#fff" />
          <circle cx="13" cy="14" r="10.5" fill="none" stroke="#fecdd3" strokeWidth="1" />
          {Array.from({ length: 12 }, (_, k) => (
            <rect key={k} x="12.6" y="4.6" width="0.8" height={k % 3 ? 1.5 : 2.6} fill={k % 3 ? "#fda4af" : "#e11d48"} transform={`rotate(${k * 30} 13 14)`} />
          ))}
          <g style={{ ...anim("hand-tick 6s linear infinite"), transformOrigin: "13px 14px", transformBox: "view-box" }}>
            <rect x="12.5" y="6" width="1" height="8.5" rx="0.5" fill="#be123c" />
          </g>
          <rect x="12.3" y="14" width="1.4" height="5.5" rx="0.7" fill="#0f172a" transform="rotate(-125 13 14)" />
          <circle cx="13" cy="14" r="1.3" fill="#0f172a" />
        </g>
        <circle cx={b1x} cy={b1y} r="5.5" fill="#be123c" />
        <circle cx={b1x - 1.8} cy={b1y - 1.8} r="1.6" fill="#fff" opacity="0.35" />
        <circle cx={b2x} cy={b2y} r="5.5" fill="#be123c" />
        <circle cx={b2x - 1.8} cy={b2y - 1.8} r="1.6" fill="#fff" opacity="0.35" />
        <g style={anim("clock-ring 0.4s ease-in-out infinite", "bottom")}>
          <rect x={hx - 1} y={hy - 8} width="2" height="9" rx="1" fill="#9f1239" />
          <circle cx={hx} cy={hy - 8} r="2.4" fill="#9f1239" />
        </g>
      </g>

      {/* calendar */}
      <Box x={58} y={40} w={20} d={14} h={20} c={["#ffffff", "#f1f5f9", "#e2e8f0"]} />
      <Box x={58} y={40} z={20} w={20} d={14} h={6} c={["#fecdd3", "#f43f5e", "#e11d48"]} />
      <g transform={onLeft(58, 54, 20)}>
        <text x="10" y="15" textAnchor="middle" fontSize="13" fontWeight="800" fill="#e11d48">
          !
        </text>
      </g>
    </Frame>
  );
}
