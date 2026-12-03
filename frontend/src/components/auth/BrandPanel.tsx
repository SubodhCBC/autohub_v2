"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Logo } from "@/components/layout/Logo";

const EASE = [0.22, 1, 0.36, 1] as const;

/* --------------------------------------------------------------------------
   Bottom scene — vehicle freight by sea and air in front of a city skyline.
   Autohub-liveried cargo jets cross the sky; on the harbour, car carriers,
   ro-ro ships with vehicles on deck and container ships sail past at three
   distances. Clean white line-and-tint
   silhouettes on the red, native SVG (SMIL) motion, slow and calm.
   Drawn in a 1000×380 box anchored to the bottom of the panel (the panel is
   narrower, so roughly x 170–830 is on screen). Reduced motion → a still frame.
   -------------------------------------------------------------------------- */

const HULL = "#4a0904";
const TINT = { fill: "url(#bs-super)", fillOpacity: 1, stroke: "#fff", strokeOpacity: 0.75, strokeWidth: 1.2, strokeLinejoin: "round" as const };

/** The real Autohub artwork as an SVG image. On mirrored (leftward) craft it is flipped back so it always reads. */
function BrandArt({ src, x, y, w, h, flip }: { src: string; x: number; y: number; w: number; h: number; flip?: boolean }) {
  return (
    <g transform={flip ? `translate(${2 * x + w} 0) scale(-1 1)` : undefined}>
      <image href={src} x={x} y={y} width={w} height={h} preserveAspectRatio="xMidYMid meet" />
    </g>
  );
}

/** Small deterministic PRNG so the skyline is identical on server and client. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Building = { x: number; w: number; h: number; windows: { x: number; y: number; o: number; twinkle?: number }[] };

function skyline(seed: number, minW: number, maxW: number, minH: number, maxH: number, lit: boolean): Building[] {
  const r = rng(seed);
  const out: Building[] = [];
  for (let x = -20; x < 1020; ) {
    const w = Math.round(minW + r() * (maxW - minW));
    // Taller towers toward the middle of the visible panel
    const centre = 1 - Math.min(1, Math.abs(x + w / 2 - 500) / 420) * 0.45;
    const h = Math.round((minH + r() * (maxH - minH)) * centre);
    const windows: Building["windows"] = [];
    if (lit)
      for (let wy = 230 - h + 6; wy < 226; wy += 7)
        for (let wx = x + 4; wx < x + w - 4; wx += 6) {
          const roll = r();
          if (roll < 0.42) windows.push({ x: wx, y: wy, o: 0.1 + r() * 0.3, twinkle: roll < 0.012 ? 3 + Math.round(r() * 5) : undefined });
        }
    out.push({ x, w, h, windows });
    x += w + Math.round(r() * 4);
  }
  return out;
}

const FAR_CITY = skyline(7, 14, 30, 22, 72, false);
const NEAR_CITY = skyline(21, 20, 42, 34, 112, true);

/** City skyline behind the harbour: a hazy far row, a nearer row with lit windows, a needle tower and a spire. */
function City({ reduce }: { reduce: boolean | null }) {
  return (
    <g>
      <g fill="#7d1009" fillOpacity="0.16">
        {FAR_CITY.map((b) => (
          <rect key={b.x} x={b.x} y={230 - b.h} width={b.w} height={b.h} />
        ))}
      </g>

      {/* Needle tower (left) and a spired high-rise (right of centre) */}
      <g fill="#7d1009" fillOpacity="0.34" stroke="#fff" strokeOpacity="0.2" strokeWidth="0.8">
        <path d="M296 230 L299 120 H305 L308 230 Z" />
        <path d="M290 122 Q302 108 314 122 Q302 130 290 122 Z" />
        <path d="M296 112 H308 V106 H296 Z" />
        <path d="M302 106 V62" fill="none" strokeOpacity="0.35" />
        <path d="M592 230 V112 L604 98 L616 112 V230 Z" />
        <path d="M604 98 V70" fill="none" strokeOpacity="0.35" />
      </g>

      <g>
        {NEAR_CITY.map((b) => (
          <g key={b.x}>
            <rect x={b.x} y={230 - b.h} width={b.w} height={b.h} fill="#7d1009" fillOpacity="0.3" />
            <path d={`M${b.x} ${230 - b.h} H${b.x + b.w}`} stroke="#fff" strokeOpacity="0.16" />
            {b.windows.map((w, i) => (
              <rect key={i} x={w.x} y={w.y} width="2.4" height="3" fill="#ffe7d6" fillOpacity={w.o}>
                {!reduce && w.twinkle && (
                  <animate attributeName="fill-opacity" values={`${w.o};0.85;${w.o}`} dur={`${w.twinkle}s`} repeatCount="indefinite" />
                )}
              </rect>
            ))}
          </g>
        ))}
      </g>
      {/* Spire beacon */}
      <circle cx="604" cy="70" r="1.6" fill="#fff">
        {!reduce && <animate attributeName="opacity" values="1;0.2;1" dur="2.4s" repeatCount="indefinite" />}
      </circle>
    </g>
  );
}

/** A vehicle on deck, 22 long, nose right, wheels on y=0. No lamps — just the silhouette. */
function DeckCar({ x, suv }: { x: number; suv?: boolean }) {
  const body = suv
    ? "M1 -2 V-6 Q1 -7 3 -7.2 L6.5 -7.5 L8.5 -10 H18 Q19.8 -10 20.4 -8.4 L21.4 -6.2 Q22 -5.6 22 -4 V-2 Z"
    : "M1 -2 Q1 -4.6 4 -5 L7.4 -5.6 L10.4 -8.8 H15.6 L18.8 -5.6 L21 -5 Q22 -4.6 22 -2.6 V-2 Z";
  return (
    <g transform={`translate(${x} 0)`}>
      <path d={body} fill="#fff" fillOpacity="0.88" />
      <circle cx="6" cy="-1.6" r="1.7" fill={HULL} stroke="#fff" strokeWidth="0.6" />
      <circle cx="17.5" cy="-1.6" r="1.7" fill={HULL} stroke="#fff" strokeWidth="0.6" />
    </g>
  );
}

/** Pure car & truck carrier (PCTC): the tall, slab-sided vehicle ship. Waterline y=0, bow right, ~304 long.
 *  Built like the real thing: one sheer box hull with a rounded bow, red bottom paint under a white
 *  boot-top line, wheelhouse across the bow with a mast, funnel and lifeboat aft, a folded stern ramp,
 *  vent louvres along the upper deck and faint shell plating. Shaded so the bow reads as curved. */
function CarCarrier({ brand, flip }: { brand?: boolean; flip?: boolean }) {
  const body = brand ? "url(#bs-livery)" : "url(#bs-super)";
  const ink = brand ? "#3a0703" : "#fff";
  const seam = brand ? 0.07 : 0.18;
  return (
    <g>
      {/* Hull silhouette */}
      <path d="M6 0 L2.4 -82 Q2.4 -88 8 -88 H256 Q282 -88 294 -70 Q302 -56 303.5 -32 Q304.5 -12 298 0 Z" fill={body} stroke="#fff" strokeOpacity="0.75" strokeWidth="1.2" strokeLinejoin="round" />
      {/* Shell plating: strakes and frames */}
      <path d="M3 -70 H292 M3.5 -52 H301 M4.2 -34 H303.5" stroke={ink} strokeOpacity={seam} strokeWidth="0.7" />
      {/* Ventilation louvres along the upper car deck */}
      <path d="M40 -80 H226" stroke={ink} strokeOpacity={brand ? 0.28 : 0.35} strokeWidth="2.4" strokeDasharray="5 8" />
      {/* Stern: folded quarter ramp, shaded flat end */}
      <path d="M2.4 -82 L6 0 H12 L9 -86 Z" fill="#3a0703" fillOpacity="0.12" />
      <path d="M4 -46 H11 L12 -16 H5.4 Z" fill="#3a0703" fillOpacity="0.16" stroke={ink} strokeOpacity="0.3" strokeWidth="0.6" />
      {/* Curved bow turning away from the light */}
      <path d="M6 0 L2.4 -82 Q2.4 -88 8 -88 H256 Q282 -88 294 -70 Q302 -56 303.5 -32 Q304.5 -12 298 0 Z" fill="url(#bs-bow-shade)" />
      {/* Deck-edge highlight */}
      <path d="M8 -87.3 H256 Q280 -87.3 292 -71" fill="none" stroke="#fff" strokeOpacity="0.9" strokeWidth="1" />
      {/* Hawse pipe and anchor */}
      <ellipse cx="289" cy="-64" rx="2.4" ry="1.8" fill="#3a0703" fillOpacity="0.6" />
      <path d="M289 -62 V-54 M286 -55.5 Q289 -52 292 -55.5" fill="none" stroke="#3a0703" strokeOpacity="0.55" strokeWidth="1" strokeLinecap="round" />
      {/* Red bottom paint with a white boot-top line */}
      <path d="M5.3 -15 H304.3 Q304.4 -6 298 0 H6 Z" fill="url(#bs-hull)" />
      <path d="M5.3 -15 H304.3" stroke="#fff" strokeOpacity="0.85" strokeWidth="1.6" />
      <path d="M296 -12 V-3" stroke="#fff" strokeOpacity="0.6" strokeWidth="0.8" strokeDasharray="1 1.5" />
      {/* Wheelhouse across the bow, with bridge wing, windows and mast */}
      <path d="M226 -88 V-97 Q226 -99 228 -99 H274 Q280 -99 283 -94 L286 -88 Z" fill={body} stroke="#fff" strokeOpacity="0.75" strokeWidth="1" strokeLinejoin="round" />
      <path d="M220 -95.5 H228" stroke="#fff" strokeOpacity="0.8" strokeWidth="1.4" />
      <path d="M231 -94.4 H281" stroke="#3a0703" strokeOpacity="0.75" strokeWidth="2.6" strokeDasharray="3.4 1.1" />
      <path d="M250 -99 V-115 M245 -110.5 H255 M247 -114 H253" fill="none" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" />
      {/* Funnel aft with company band and soot cap */}
      <path d="M44 -88 L48 -110 H68 L66 -88 Z" fill={body} stroke="#fff" strokeOpacity="0.75" strokeWidth="1" strokeLinejoin="round" />
      <path d="M46.9 -104 H67.4 L67.1 -98 H48.1 Z" fill={brand ? "#e5271a" : "#fff"} fillOpacity={brand ? 1 : 0.6} />
      <path d="M48 -110 H68 L67.7 -107.5 H48.5 Z" fill="#3a0703" fillOpacity="0.8" />
      {/* Free-fall lifeboat on the stern */}
      <path d="M6 -88 L28 -98 L32 -98 L34 -88 Z" fill={body} stroke="#fff" strokeOpacity="0.75" strokeWidth="0.8" strokeLinejoin="round" />
      <g transform="rotate(-24 18 -96)">
        <path d="M7 -96 Q7 -99.6 12 -99.6 H24 Q28.6 -99.6 29 -96 Q28.6 -93 24 -93 H11 Q7 -93 7 -96 Z" fill="#f39a2b" stroke="#fff" strokeOpacity="0.7" strokeWidth="0.6" />
        <path d="M12 -97.2 H24" stroke="#3a0703" strokeOpacity="0.45" strokeWidth="0.9" strokeDasharray="1.4 1" />
      </g>
      {/* Cargo-ship hull markings: load line (Plimsoll) mark and bow-thruster sign */}
      <g fill="none" stroke={ink} strokeOpacity={brand ? 0.5 : 0.6} strokeWidth="0.8">
        <circle cx="196" cy="-22" r="3.2" />
        <path d="M191 -22 H201 M206 -27 V-17 M206 -26 H210.5 M206 -22 H210.5 M206 -18 H210.5" />
        <circle cx="284" cy="-24" r="3" />
        <path d="M282 -26 L286 -22 M286 -26 L282 -22" />
      </g>
      {brand && <BrandArt src="/brand/autohub-logo.png" x={50} y={-70} w={196} h={30} flip={flip} />}
      {/* "VEHICLE CARRIER" title under the logo; counter-mirrored on leftward ships so it always reads */}
      {brand && (
        <g transform={flip ? "translate(296 0) scale(-1 1)" : undefined}>
          <text x="148" y="-31" textAnchor="middle" fontSize="8" fontWeight="800" fontStyle="italic" letterSpacing="3.2" fill="#e5271a" fontFamily="Arial, Helvetica, sans-serif">
            VEHICLE CARRIER
          </text>
        </g>
      )}
    </g>
  );
}

/** Ro-ro ship with a deck load of vehicles. Waterline y=0, bow right, 264 long. */
function RoRo() {
  const cars = [60, 85, 110, 135, 160, 185, 210, 235];
  return (
    <g>
      <path d="M0 -22 H266 L252 -3 Q249 0 242 0 H14 Q6 0 3 -6 Z" fill="url(#bs-hull)" stroke="#fff" strokeOpacity="0.75" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M4 -12 H258" stroke="#fff" strokeOpacity="0.2" />
      {/* Bridge aft */}
      <path d="M8 -22 V-56 Q8 -58 10 -58 H44 V-22" {...TINT} />
      <path d="M13 -50 H40 M13 -40 H40" stroke="#fff" strokeOpacity="0.55" strokeDasharray="3 2.5" />
      <path d="M24 -58 V-66" stroke="#fff" strokeOpacity="0.6" />
      {/* Upper car deck on pillars, cars on both decks */}
      <path d="M52 -36 H252" stroke="#fff" strokeOpacity="0.6" />
      <path d="M58 -22 V-36 M150 -22 V-36 M248 -22 V-36" stroke="#fff" strokeOpacity="0.3" />
      <g transform="translate(0 -22.5)">
        {cars.map((x, i) => (
          <DeckCar key={x} x={x} suv={i % 3 === 1} />
        ))}
      </g>
      <g transform="translate(0 -36.5)">
        {cars.slice(0, 7).map((x, i) => (
          <DeckCar key={x} x={x + 12} suv={i % 3 === 0} />
        ))}
      </g>
    </g>
  );
}

/** Container ship. Waterline y=0, bow right, 326 long. */
function ContainerShip() {
  const cols = Array.from({ length: 13 }, (_, i) => 58 + i * 19);
  const tiers = [4, 4, 3, 4, 4, 3, 3, 4, 4, 3, 4, 3, 2];
  return (
    <g>
      <path d="M0 -18 H328 L315 -3 Q312 0 305 0 H12 Q5 0 2 -6 Z" fill="url(#bs-hull)" stroke="#fff" strokeOpacity="0.75" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M14 -18 V-62 Q14 -64 16 -64 H46 V-18" {...TINT} />
      <path d="M19 -56 H42" stroke="#fff" strokeOpacity="0.55" strokeDasharray="3 2.5" />
      {cols.map((x, c) =>
        Array.from({ length: tiers[c] }, (_, r) => (
          <g key={`${c}-${r}`}>
            <rect x={x} y={-18 - (r + 1) * 9.5} width="18" height="9" rx="0.8" fill={(r + c) % 3 === 0 ? "url(#bs-box-light)" : "url(#bs-super)"} stroke="#fff" strokeOpacity="0.4" strokeWidth="0.7" />
            <path d={`M${x + 0.8} ${-18 - (r + 1) * 9.5 + 0.8} H${x + 17.2}`} stroke="#fff" strokeOpacity="0.45" strokeWidth="0.7" />
          </g>
        )),
      )}
    </g>
  );
}

/** Wide-body freighter, nose right, ~132 long, centred on y=0, with fading contrails.
 *  Shaded for volume: lit crown, shadowed belly, far wing/tailplane in shade behind
 *  the fuselage, near wing angled toward the viewer with round engine nacelles. */
function CargoJet({ flip }: { flip?: boolean }) {
  return (
    <g>
      <rect x="-280" y="13.4" width="270" height="1.8" fill="url(#bs-contrail)" />
      <rect x="-240" y="7.8" width="232" height="1.4" fill="url(#bs-contrail)" opacity="0.7" />
      {/* Far side, in shade behind the fuselage */}
      <path d="M64 -3 L50 -14 Q50 -15.5 52 -15.5 H57 L86 -4 Z" fill="url(#bs-wing-far)" />
      <path d="M12 -3 L3 -10 H9 L22 -3 Z" fill="url(#bs-wing-far)" />
      {/* Fin */}
      <path d="M6 -4 L-4 -24 Q-3 -26 0 -26 H8 L24 -4 Z" fill="url(#bs-fin)" />
      <BrandArt src="/brand/autohub-mark.png" x={2} y={-21} w={12} h={7} flip={flip} />
      {/* Fuselage with the upper-deck hump */}
      <path d="M2 -1 Q3 -5 12 -5.5 L84 -6 Q96 -6 102 -10 Q110 -14 118 -12 Q128 -9 131 -3 Q132 1 127 2.5 L12 3.5 Q3 3.5 2 -1 Z" fill="url(#bs-fuselage)" />
      <path d="M14 -5.2 L84 -5.7 Q96 -5.7 102 -9.6 Q110 -13.4 118 -11.6" fill="none" stroke="#fff" strokeWidth="0.9" />
      <path d="M121 -9.4 Q126.5 -8.4 128.6 -5 H122.5 Z" fill="#3a0703" fillOpacity="0.75" />
      {/* Freighter, not airliner: no cabin windows anywhere — cockpit glazing only. */}
      {/* Hinged nose cargo door seam, just behind the nose */}
      <path d="M120.6 -4.6 Q119.4 -1 120.8 2.6" fill="none" stroke="#3a0703" strokeOpacity="0.3" strokeWidth="0.55" />
      {/* Big main-deck side cargo door aft of the wing, with hinge line and latches */}
      <rect x="14.5" y="-4.7" width="15" height="6.6" rx="0.7" fill="#3a0703" fillOpacity="0.05" stroke="#3a0703" strokeOpacity="0.32" strokeWidth="0.55" />
      <path d="M14.8 -3.9 H29.2" stroke="#3a0703" strokeOpacity="0.25" strokeWidth="0.45" />
      <path d="M17 1.1 h1.6 M21.2 1.1 h1.6 M25.4 1.1 h1.6" stroke="#3a0703" strokeOpacity="0.4" strokeWidth="0.6" />
      {/* Lower-deck (belly) cargo hold doors */}
      <path d="M44 0.5 h7 v2.4 h-7 Z M94 0.3 h7 v2.2 h-7 Z" fill="none" stroke="#3a0703" strokeOpacity="0.25" strokeWidth="0.45" />
      <path d="M14 3.1 H122" stroke="#e5271a" strokeOpacity="0.9" strokeWidth="0.9" />
      <BrandArt src="/brand/autohub-logo.png" x={34} y={-5.6} w={52} h={7.6} flip={flip} />
      {/* "CARGO" title behind the hump; counter-mirrored on leftward jets so it always reads */}
      <g transform={flip ? "translate(206 0) scale(-1 1)" : undefined}>
        <text x="103" y="-1" textAnchor="middle" fontSize="4.2" fontWeight="800" fontStyle="italic" letterSpacing="0.5" fill="#e5271a" fontFamily="Arial, Helvetica, sans-serif">
          CARGO
        </text>
      </g>
      {/* Engines hang UNDER the near wing. We see the wing from slightly above, so they are
          drawn first and the wing covers their rear half: only the intake end shows, jutting
          ahead of and just below the leading edge. Inboard first, outboard over it. */}
      <path d="M66 10.8 Q66 8.2 69.5 8.2 H81.2 Q83.6 8.2 83.6 10.9 Q83.6 13.6 81.2 13.6 H69.5 Q66 13.6 66 10.8 Z" fill="url(#bs-engine)" />
      <ellipse cx="83.2" cy="10.9" rx="1.4" ry="2.6" fill="#3a0703" fillOpacity="0.75" />
      <path d="M49 17.6 Q49 14.8 52.8 14.8 H65.4 Q68 14.8 68 17.7 Q68 20.6 65.4 20.6 H52.8 Q49 20.6 49 17.6 Z" fill="url(#bs-engine)" />
      <ellipse cx="67.6" cy="17.7" rx="1.5" ry="2.8" fill="#3a0703" fillOpacity="0.75" />
      {/* Near wing, swept back toward the viewer */}
      <path d="M54 2 L28 20 Q27 22.5 30.5 22.5 H40 L88 4 Z" fill="url(#bs-wing)" />
      <path d="M54 2.2 L88 4" stroke="#fff" strokeWidth="0.8" />
      {/* Near tailplane */}
      <path d="M6 1 L-6 9 Q-6.5 10 -5 10 H3 L21 2 Z" fill="url(#bs-wing)" />
    </g>
  );
}

type Craft = {
  kind: "carrier" | "roro" | "container" | "jet";
  /** Waterline (ships) or flight level (jets). */
  y: number;
  scale: number;
  opacity: number;
  /** Seconds to cross the box. */
  dur: number;
  dir: 1 | -1;
  /** How far into its crossing it starts (0–1), so the scene is populated at once. */
  phase: number;
  brand?: boolean;
};

/** Back to front, so nearer craft paint over farther ones. */
const CRAFT: Craft[] = [
  { kind: "jet", y: 122, scale: 0.6, opacity: 0.7, dur: 52, dir: -1, phase: 0.3 },
  { kind: "jet", y: 160, scale: 1.05, opacity: 1, dur: 36, dir: 1, phase: 0.42 },
  { kind: "container", y: 236, scale: 0.26, opacity: 0.55, dur: 150, dir: -1, phase: 0.25 },
  { kind: "carrier", y: 238, scale: 0.24, opacity: 0.55, dur: 140, dir: 1, phase: 0.3 },
  { kind: "roro", y: 280, scale: 0.6, opacity: 0.85, dur: 100, dir: -1, phase: 0.26 },
  { kind: "container", y: 284, scale: 0.46, opacity: 0.8, dur: 110, dir: 1, phase: 0.3 },
  { kind: "carrier", y: 352, scale: 0.86, opacity: 1, dur: 90, dir: 1, phase: 0.45, brand: true },
];

const LENGTH = { carrier: 306, roro: 266, container: 328, jet: 132 };

function CraftLane({ c, reduce }: { c: Craft; reduce: boolean | null }) {
  const len = LENGTH[c.kind] * c.scale;
  // Enter fully off one side, leave fully off the other (contrails are long, so jets get extra room).
  const pad = c.kind === "jet" ? 300 * c.scale : 0;
  const from = c.dir === 1 ? -len - 20 : 1020 + pad;
  const to = c.dir === 1 ? 1020 + pad : -len - 20;
  const staticX = from + (to - from) * c.phase;
  const ship = c.kind !== "jet";
  const shape =
    c.kind === "carrier" ? <CarCarrier brand={c.brand} flip={c.dir === -1} /> : c.kind === "roro" ? <RoRo /> : c.kind === "container" ? <ContainerShip /> : <CargoJet flip={c.dir === -1} />;

  return (
    <g opacity={c.opacity}>
      <g transform={reduce ? `translate(${staticX} ${c.y})` : undefined}>
        {!reduce && (
          <animateTransform
            attributeName="transform"
            type="translate"
            from={`${from} ${c.y}`}
            to={`${to} ${c.y}`}
            dur={`${c.dur}s`}
            begin={`-${(c.dur * c.phase).toFixed(1)}s`}
            repeatCount="indefinite"
          />
        )}
        {/* Leftward craft are mirrored about their own centre, so the same drawing faces the right way. */}
        <g transform={c.dir === 1 ? `scale(${c.scale})` : `translate(${len} 0) scale(${-c.scale} ${c.scale})`}>
          {ship && (
            <g stroke="#fff" fill="none" strokeLinecap="round">
              {/* Wake astern and bow wave */}
              <path d="M-6 -2 Q-60 1 -150 0" strokeOpacity="0.3" strokeWidth="1.4" />
              <path d="M-6 1 Q-50 4 -110 4" strokeOpacity="0.18" />
              <path d={`M${LENGTH[c.kind] - 8} 0 Q${LENGTH[c.kind] + 6} -1 ${LENGTH[c.kind] + 16} 2`} strokeOpacity="0.4" />
            </g>
          )}
          {/* Mirror reflection on the water */}
          {ship && (
            <g transform="scale(1 -0.5)" opacity="0.16">
              {shape}
            </g>
          )}
          <g>
            {!reduce && ship && (
              <animateTransform attributeName="transform" type="translate" values="0 0;0 -1.6;0 0" dur={`${5 + c.phase * 3}s`} repeatCount="indefinite" />
            )}
            {shape}
          </g>
          {ship && <ellipse cx={LENGTH[c.kind] / 2} cy="1" rx={LENGTH[c.kind] / 2} ry="3" fill="#3a0703" opacity="0.35" />}
        </g>
      </g>
    </g>
  );
}

/** Wave lines in perspective: thin, short and close together at the horizon; longer, bolder and further apart up close. */
const WAVE_ROWS = Array.from({ length: 10 }, (_, k) => {
  const t = k / 9;
  return {
    y: Math.round((236 + 140 * t ** 1.7) * 10) / 10,
    w: 0.5 + 1.6 * t,
    o: 0.07 + 0.15 * t,
    dash: `${Math.round(8 + 70 * t)} ${Math.round(14 + 60 * t)}`,
    dur: Math.round(44 - 28 * t),
  };
});

/** Sun glitter: a column of short highlights widening toward the viewer, twinkling. */
const GLITTER = (() => {
  const r = rng(99);
  return Array.from({ length: 26 }, (_, i) => {
    const t = i / 25;
    const w = 5 + 34 * t;
    return { x: Math.round(700 - w / 2 + (r() - 0.5) * 60 * t), y: Math.round(236 + 140 * t ** 1.5), w: Math.round(w), o: 0.18 + Math.round(r() * 30) / 100, dur: 1.4 + Math.round(r() * 24) / 10 };
  });
})();

function Waves({ reduce }: { reduce: boolean | null }) {
  return (
    <g stroke="#fff" strokeLinecap="round">
      {WAVE_ROWS.map((r) => (
        <path key={r.y} d={`M-50 ${r.y} H1050`} strokeOpacity={r.o} strokeWidth={r.w} strokeDasharray={r.dash}>
          {!reduce && <animate attributeName="stroke-dashoffset" from="0" to="-400" dur={`${r.dur}s`} repeatCount="indefinite" />}
        </path>
      ))}
      {GLITTER.map((g, i) => (
        <path key={i} d={`M${g.x} ${g.y} h${g.w}`} stroke="#ffe7d6" strokeOpacity={g.o} strokeWidth={0.8 + g.w / 30}>
          {!reduce && <animate attributeName="stroke-opacity" values={`${g.o};0.05;${g.o}`} dur={`${g.dur}s`} repeatCount="indefinite" />}
        </path>
      ))}
    </g>
  );
}

/** The skyline's silhouette only — used for its reflection in the harbour. */
function CityReflection() {
  return (
    <g mask="url(#bs-refl-mask)">
      <g transform="translate(0 460) scale(1 -1)" fill="#3a0703" fillOpacity="0.28">
        {NEAR_CITY.map((b) => (
          <rect key={b.x} x={b.x} y={230 - b.h} width={b.w} height={b.h} />
        ))}
        <path d="M296 230 L299 120 H305 L308 230 Z M592 230 V112 L604 98 L616 112 V230 Z" />
      </g>
    </g>
  );
}

function FreightScene() {
  const reduce = useReducedMotion();
  return (
    <motion.svg
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[50%] w-full"
      viewBox="0 0 1000 380"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 1.4, ease: EASE, delay: 0.9 }}
    >
      <defs>
        {/* The scene fades up into the red background */}
        <linearGradient id="bs-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.3" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <mask id="bs-mask">
          <rect width="1000" height="380" fill="url(#bs-fade)" />
        </mask>
        {/* Water: hazy and light at the horizon, deep up close */}
        <linearGradient id="bs-sea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e0463a" stopOpacity="0.55" />
          <stop offset="0.22" stopColor="#a3170e" stopOpacity="0.5" />
          <stop offset="1" stopColor="#3a0703" stopOpacity="0.78" />
        </linearGradient>
        <linearGradient id="bs-haze" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.16" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="bs-refl" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id="bs-refl-mask" maskUnits="userSpaceOnUse" x="0" y="230" width="1000" height="80">
          <rect y="230" width="1000" height="80" fill="url(#bs-refl)" />
        </mask>
        {/* Volume shading — lit from above */}
        <linearGradient id="bs-fuselage" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.5" stopColor="#f7efee" />
          <stop offset="1" stopColor="#b9a3a0" />
        </linearGradient>
        <linearGradient id="bs-wing" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f6eeec" />
          <stop offset="1" stopColor="#c2aaa6" />
        </linearGradient>
        <linearGradient id="bs-wing-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c4aeaa" />
          <stop offset="1" stopColor="#957a76" />
        </linearGradient>
        <linearGradient id="bs-fin" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#d8c8c5" />
          <stop offset="1" stopColor="#ffffff" />
        </linearGradient>
        <linearGradient id="bs-engine" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.55" stopColor="#e6d9d7" />
          <stop offset="1" stopColor="#8f7470" />
        </linearGradient>
        <linearGradient id="bs-hull" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a1180f" />
          <stop offset="1" stopColor="#4a0904" />
        </linearGradient>
        <linearGradient id="bs-super" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e8463a" />
          <stop offset="1" stopColor="#b31a11" />
        </linearGradient>
        <linearGradient id="bs-box-light" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f08479" />
          <stop offset="1" stopColor="#d9564b" />
        </linearGradient>
        <linearGradient id="bs-livery" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.6" stopColor="#f3e9e7" />
          <stop offset="1" stopColor="#cdb9b6" />
        </linearGradient>
        <linearGradient id="bs-bow-shade" gradientUnits="userSpaceOnUse" x1="236" y1="0" x2="305" y2="0">
          <stop offset="0" stopColor="#3a0703" stopOpacity="0" />
          <stop offset="1" stopColor="#3a0703" stopOpacity="0.26" />
        </linearGradient>
        <linearGradient id="bs-contrail" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.5" />
        </linearGradient>
      </defs>

      <g mask="url(#bs-mask)">
        <City reduce={reduce} />

        {/* Sea and horizon */}
        <rect y="230" width="1000" height="150" fill="url(#bs-sea)" />
        <CityReflection />
        <rect y="222" width="1000" height="16" fill="url(#bs-haze)" />
        <path d="M0 230 H1000" stroke="#fff" strokeOpacity="0.32" />
        <Waves reduce={reduce} />

        {CRAFT.map((c, i) => (
          <CraftLane key={i} c={c} reduce={reduce} />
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
      <FreightScene />

      {/* Lock-up */}
      <div className="relative flex flex-1 flex-col items-center justify-center px-12 pb-[18dvh]">
        <motion.div
          className="flex flex-col items-center"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          // After the sign-in card (which enters at ~0.05s) so the eye lands there first.
          transition={{ duration: 0.9, ease: EASE, delay: 0.45 }}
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
