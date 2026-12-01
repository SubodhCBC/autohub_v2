"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Logo } from "@/components/layout/Logo";

const EASE = [0.22, 1, 0.36, 1] as const;

/* --------------------------------------------------------------------------
   Bottom scene — a port at dusk: gantry cranes and container stacks on the
   quay, a car carrier sailing past, and a road in front where vehicles drive
   by slowly in both directions. Native SVG (SMIL) motion, slow and calm.
   Drawn in a 1000×380 box anchored to the bottom of the panel.
   -------------------------------------------------------------------------- */

type Kind = "sedan" | "suv" | "hatch" | "van";

/** Side profiles in a 120×40 box, nose to the right (wheel bottoms sit at y≈39). */
const BODY: Record<Kind, { body: string; glass: string; wheels: [number, number][]; r: number }> = {
  sedan: {
    body: "M4 30 L4 24 Q5 20 13 19 L34 17 L47 8 Q51 6 57 6 L78 6 Q84 6 88 10 L98 17 L110 19 Q116 20 116 25 L116 30 Z",
    glass: "M50 16 L56 9.5 L66 9.5 L66 16 Z M70 16 L70 9.5 L79 9.5 Q83 9.5 86 13 L89 16 Z",
    wheels: [
      [28, 31],
      [94, 31],
    ],
    r: 7,
  },
  suv: {
    body: "M4 30 L4 18 Q5 14 12 13 L27 12 L37 4 L92 4 Q98 4 102 9 L108 14 Q116 15 116 21 L116 30 Z",
    glass: "M40 12 L46 7.5 L67 7.5 L67 12 Z M71 12 L71 7.5 L90 7.5 Q94 7.5 97 11 L98 12 Z",
    wheels: [
      [26, 31],
      [95, 31],
    ],
    r: 8,
  },
  hatch: {
    body: "M6 30 L6 22 Q7 18 15 17 L35 16 L49 6 L84 6 Q90 6 94 11 L106 21 Q110 22 110 26 L110 30 Z",
    glass: "M52 15 L59 9.5 L72 9.5 L72 15 Z M76 15 L76 9.5 L84 9.5 Q88 9.5 91 13 L93 15 Z",
    wheels: [
      [27, 31],
      [90, 31],
    ],
    r: 7,
  },
  van: {
    body: "M4 30 L4 8 Q4 4 8 4 L82 4 Q90 4 96 10 L108 18 Q116 19 116 24 L116 30 Z",
    glass: "M84 8 L95 16 L84 16 Z M12 8 H40 V15 H12 Z M46 8 H78 V15 H46 Z",
    wheels: [
      [26, 31],
      [95, 31],
    ],
    r: 8,
  },
};

function Wheel({ cx, cy, r, spin }: { cx: number; cy: number; r: number; spin: number | null }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#a8190f" stroke="#fff" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
      <circle cx={cx} cy={cy} r={r * 0.45} fill="none" stroke="#fff" strokeOpacity="0.7" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      <g stroke="#fff" strokeOpacity="0.7" strokeWidth="1" vectorEffect="non-scaling-stroke">
        <path d={`M${cx - r * 0.85} ${cy} H${cx + r * 0.85} M${cx} ${cy - r * 0.85} V${cy + r * 0.85}`} />
        {spin && (
          <animateTransform attributeName="transform" type="rotate" from={`0 ${cx} ${cy}`} to={`360 ${cx} ${cy}`} dur={`${spin}s`} repeatCount="indefinite" />
        )}
      </g>
    </g>
  );
}

function Vehicle({ kind, spin }: { kind: Kind; spin: number | null }) {
  const v = BODY[kind];
  return (
    <g>
      {/* Headlight beam ahead, soft shadow under */}
      <polygon points="114,20 200,8 200,36" fill="url(#bs-beam)" />
      <ellipse cx="60" cy="40" rx="58" ry="3" fill="#3a0703" opacity="0.35" />
      <circle cx="114" cy="21" r="2.2" fill="#fff" />
      <path d={v.body} fill="#fff" fillOpacity="0.08" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <path d={v.glass} fill="#fff" fillOpacity="0.18" stroke="#fff" strokeOpacity="0.8" strokeWidth="1" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      {v.wheels.map(([x, y]) => (
        <Wheel key={x} cx={x} cy={y} r={v.r} spin={spin} />
      ))}
    </g>
  );
}

type Lane = {
  /** Road surface the wheels sit on. */
  base: number;
  scale: number;
  opacity: number;
  /** Seconds to cross the scene — long, for slow motion. */
  dur: number;
  dir: 1 | -1;
  cars: Kind[];
};

const LANES: Lane[] = [
  { base: 318, scale: 0.6, opacity: 0.6, dur: 38, dir: 1, cars: ["hatch", "van", "sedan"] },
  { base: 368, scale: 0.92, opacity: 0.9, dur: 30, dir: -1, cars: ["sedan", "suv", "van"] },
];

function LaneTraffic({ lane, li, reduce }: { lane: Lane; li: number; reduce: boolean | null }) {
  const from = lane.dir === 1 ? -220 : 1220;
  const to = lane.dir === 1 ? 1220 : -220;
  const y = lane.base - 39 * lane.scale;
  const spin = reduce ? null : +(lane.dur / 16).toFixed(2);

  return (
    <g opacity={lane.opacity}>
      {lane.cars.map((kind, ci) => {
        const offset = (lane.dur / lane.cars.length) * ci + li * 4.5;
        const staticX = 120 + ((ci + 0.5) / lane.cars.length) * 760;
        return (
          <g key={ci} transform={reduce ? `translate(${staticX} ${y})` : undefined}>
            {!reduce && (
              <animateTransform
                attributeName="transform"
                type="translate"
                from={`${from} ${y}`}
                to={`${to} ${y}`}
                dur={`${lane.dur}s`}
                begin={`-${offset.toFixed(2)}s`}
                repeatCount="indefinite"
              />
            )}
            <g transform={`scale(${lane.dir * lane.scale} ${lane.scale})`}>
              <Vehicle kind={kind} spin={spin} />
            </g>
          </g>
        );
      })}
    </g>
  );
}

/** Ship-to-shore gantry crane standing on the quay at x, top of legs h above it. */
function Crane({ x, h, boom = 120 }: { x: number; h: number; boom?: number }) {
  const g = 232;
  const top = g - h;
  return (
    <g stroke="#fff" fill="none" strokeLinecap="round">
      <path d={`M${x} ${g} V${top} M${x + 36} ${g} V${top}`} strokeOpacity="0.45" strokeWidth="1.6" />
      <path d={`M${x} ${g - h * 0.45} H${x + 36} M${x} ${g - h * 0.45} L${x + 36} ${top}`} strokeOpacity="0.28" />
      <path d={`M${x - 26} ${top} H${x + boom}`} strokeOpacity="0.5" strokeWidth="2.2" />
      <path d={`M${x} ${top} L${x + 18} ${top - 26} L${x + 36} ${top} M${x + 18} ${top - 26} L${x + boom} ${top}`} strokeOpacity="0.32" />
      <rect x={x + 44} y={top + 2} width="12" height="8" fill="#fff" fillOpacity="0.25" stroke="none" />
      <path d={`M${x + 50} ${top + 10} V${top + 34}`} strokeOpacity="0.3" />
    </g>
  );
}

/** A stack of containers: cols × rows of 26×11 boxes, alternately shaded. */
function Containers({ x, cols, rows }: { x: number; cols: number; rows: number }) {
  const cells = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      cells.push(
        <rect
          key={`${r}-${c}`}
          x={x + c * 27}
          y={232 - (r + 1) * 12}
          width="26"
          height="11"
          rx="1"
          fill="#fff"
          fillOpacity={(r + c) % 2 ? 0.1 : 0.17}
          stroke="#fff"
          strokeOpacity="0.28"
          strokeWidth="0.8"
        />,
      );
  return <g>{cells}</g>;
}

/** Car carrier (PCTC) with the waterline at y=0, bow on the left. */
function Ship() {
  return (
    <g strokeWidth="1.2">
      <path d="M-6 -33 L330 -33 L318 -5 Q315 0 308 0 L18 0 Q8 0 4 -9 Z" fill="#4a0904" fillOpacity="0.45" stroke="#fff" strokeOpacity="0.6" />
      <path d="M2 -33 L10 -69 Q14 -83 30 -83 L312 -83 Q318 -83 318 -77 L318 -33 Z" fill="#4a0904" fillOpacity="0.32" stroke="#fff" strokeOpacity="0.6" />
      <path d="M8 -59 H318 M5 -46 H318" stroke="#fff" strokeOpacity="0.2" />
      <path d="M40 -83 V-101 H86 V-83" fill="#4a0904" fillOpacity="0.45" stroke="#fff" strokeOpacity="0.6" />
      <path d="M46 -93 H80" stroke="#fff" strokeOpacity="0.55" strokeDasharray="4 3" />
      <path d="M270 -83 V-99 Q270 -103 274 -103 H288 Q292 -103 292 -99 V-83" fill="#4a0904" fillOpacity="0.45" stroke="#fff" strokeOpacity="0.5" />
      <path d="M330 -5 Q380 -8 450 -1" stroke="#fff" strokeOpacity="0.28" fill="none" />
      <path d="M326 1 Q370 1 420 6" stroke="#fff" strokeOpacity="0.16" fill="none" />
    </g>
  );
}

function PortScene() {
  const reduce = useReducedMotion();
  return (
    <motion.svg
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[46%] w-full"
      viewBox="0 0 1000 380"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 1.4, ease: EASE, delay: 0.4 }}
    >
      <defs>
        <linearGradient id="bs-beam" gradientUnits="userSpaceOnUse" x1="114" y1="0" x2="200" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0.32" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        {/* The scene fades up into the red background */}
        <linearGradient id="bs-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.38" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <mask id="bs-mask">
          <rect width="1000" height="380" fill="url(#bs-fade)" />
        </mask>
        <linearGradient id="bs-road" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a0703" stopOpacity="0.18" />
          <stop offset="1" stopColor="#3a0703" stopOpacity="0.42" />
        </linearGradient>
      </defs>

      <g mask="url(#bs-mask)">
        {/* Port on the quay: cranes and container stacks */}
        <g>
          <path d="M0 232 H1000" stroke="#fff" strokeOpacity="0.3" />
          <Containers x={210} cols={4} rows={3} />
          <Containers x={330} cols={3} rows={2} />
          <Containers x={640} cols={5} rows={2} />
          <Containers x={790} cols={3} rows={4} />
          <Crane x={120} h={92} />
          <Crane x={460} h={110} boom={140} />
          <Crane x={880} h={86} boom={100} />
        </g>

        {/* Sea, with the car carrier sailing slowly past */}
        <rect y="232" width="1000" height="48" fill="#3a0703" fillOpacity="0.12" />
        <g stroke="#fff" strokeOpacity="0.14" strokeDasharray="30 22">
          <path d="M0 248 H1000" />
          <path d="M-26 262 H1000" strokeOpacity="0.09" />
        </g>
        <g transform="translate(0 270) scale(0.62)">
          <g transform={reduce ? "translate(700 0)" : undefined}>
            {!reduce && <animateTransform attributeName="transform" type="translate" from="1650 0" to="-560 0" dur="110s" begin="-58s" repeatCount="indefinite" />}
            <Ship />
          </g>
        </g>

        {/* Road in front */}
        <rect y="282" width="1000" height="98" fill="url(#bs-road)" />
        <path d="M0 282 H1000" stroke="#fff" strokeOpacity="0.25" />
        <path d="M0 330 H1000" stroke="#fff" strokeOpacity="0.3" strokeDasharray="34 26" />
        <path d="M0 376 H1000" stroke="#fff" strokeOpacity="0.18" />

        {LANES.map((lane, i) => (
          <LaneTraffic key={lane.base} lane={lane} li={i} reduce={reduce} />
        ))}
      </g>
    </motion.svg>
  );
}

/* --------------------------------------------------------------------------
   Backdrop — signal-red base, light beams, darker shards, fine grain
   -------------------------------------------------------------------------- */

function Backdrop() {
  const reduce = useReducedMotion();
  const drift = (d: number) =>
    reduce ? undefined : { duration: d, repeat: Infinity, repeatType: "mirror" as const, ease: "easeInOut" as const };

  return (
    <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 1000 1000" preserveAspectRatio="xMaxYMax slice" aria-hidden>
      <defs>
        <linearGradient id="bp-base" x1="1" y1="0" x2="0.15" y2="1">
          <stop offset="0" stopColor="#ee3427" />
          <stop offset="0.45" stopColor="#cf2118" />
          <stop offset="1" stopColor="#a5150e" />
        </linearGradient>
        <radialGradient id="bp-light" cx="0.92" cy="0.04" r="0.55">
          <stop offset="0" stopColor="#ff5a4c" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ff5a4c" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="bp-beam" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.14" />
          <stop offset="0.6" stopColor="#ffffff" stopOpacity="0.05" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="bp-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4a0904" stopOpacity="0.14" />
          <stop offset="1" stopColor="#4a0904" stopOpacity="0.34" />
        </linearGradient>
        <filter id="bp-grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.55 0" />
        </filter>
      </defs>

      <rect width="1000" height="1000" fill="url(#bp-base)" />
      <rect width="1000" height="1000" fill="url(#bp-light)" />

      <motion.g animate={reduce ? undefined : { opacity: [0.7, 1, 0.7] }} transition={drift(9)}>
        <polygon points="0,0 210,0 1000,560 1000,610" fill="url(#bp-beam)" />
        <polygon points="330,0 470,0 1000,300 1000,340" fill="url(#bp-beam)" opacity="0.7" />
      </motion.g>
      <motion.g animate={reduce ? undefined : { x: [0, -10, 0], y: [0, 6, 0] }} transition={drift(14)}>
        <polygon points="460,315 1000,255 1000,700" fill="#5a0b06" opacity="0.14" />
        <polygon points="280,1000 1000,640 1000,1000" fill="url(#bp-floor)" />
      </motion.g>

      <rect width="1000" height="1000" filter="url(#bp-grain)" opacity="0.06" />
      <rect width="1000" height="1000" fill="url(#bp-floor)" opacity="0.25" />
    </svg>
  );
}

/** Left-hand brand panel of the sign-in screen (desktop only). */
export function BrandPanel() {
  return (
    <div className="relative hidden overflow-hidden bg-brand-600 lg:flex lg:w-1/2">
      <Backdrop />
      <PortScene />

      {/* Lock-up */}
      <div className="relative flex flex-1 flex-col items-center justify-center px-12 pb-[18dvh]">
        <motion.div
          className="flex flex-col items-center"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease: EASE }}
        >
          <Logo tone="brand" size={62} className="items-center drop-shadow-[0_10px_24px_rgb(0_0_0/0.25)]" />
          <span className="mt-6 flex items-center gap-3 text-[13px] font-semibold tracking-[0.28em] text-white/85 uppercase">
            <span className="h-px w-8 bg-white/40" />
            Continuity Operations
            <span className="h-px w-8 bg-white/40" />
          </span>
        </motion.div>
      </div>
    </div>
  );
}
