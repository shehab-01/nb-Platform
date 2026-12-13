import Image from "next/image";
import type { CSSProperties } from "react";

/* The story's two illustrations, as the design drew them. Fixed artwork,
   not store content: the bees and honey drops are placed on this one
   picture's honeycomb. All motion is CSS (story.css) and stops for visitors
   who ask for reduced motion. */

/** Where each bee hovers (viewBox units), which flight path it takes, its
 * phase and pace in seconds, and its size. */
const BEES: [x: number, y: number, path: number, delay: number, duration: number, scale: number][] = [
  [387, 91, 0, 0, 4.0, 0.85],
  [402, 153, 1, -0.83, 4.43, 0.7],
  [350, 137, 2, -1.66, 4.86, 0.9],
  [421, 72, 0, -2.49, 5.29, 0.65],
  [385, 203, 1, -3.32, 5.72, 0.8],
  [445, 113, 2, -4.15, 6.15, 0.55],
];

/** Honey dripping off the comb: where each drop starts, how far it falls,
 * and its phase. */
const DROPS: [x: number, y: number, fall: number, delay: number][] = [
  [461, 165, 77, 0],
  [474, 179, 63, -0.7],
  [488, 184, 56, -1.4],
  [451, 154, 88, -2.1],
];

/** Step 1: honey hunting on a Himalayan cliff, with bees in flight. The
 * photo is an <Image> under the drawing, so it loads lazily below the fold;
 * the drawing shares its 3:2 box and crops the same way (slice ≈ cover). */
export function HarvestArt() {
  return (
    <div className="st-harvest">
      <Image
        src="/templates/story/harvest.webp"
        alt="নেপালের হিমালয়ে পাহাড়ের গা থেকে মধু সংগ্রহ"
        fill
        sizes="(max-width: 760px) 100vw, 740px"
      />
      <svg viewBox="0 0 600 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="st-mist">
            <stop stopColor="white" stopOpacity="0" />
            <stop offset=".5" stopColor="white" stopOpacity=".6" />
            <stop offset="1" stopColor="white" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="st-amber">
            <stop stopColor="#a45a08" />
            <stop offset=".48" stopColor="#ffd27a" />
            <stop offset="1" stopColor="#b76b10" />
          </linearGradient>
          <g id="st-bee">
            <path d="M-4 1L-7 4M0 2L-2 5M3 1L5 4" stroke="#30251a" strokeWidth=".6" />
            <ellipse rx="5" ry="2.7" fill="#c78a29" />
            <path d="M-2 -2.5V2.5M1 -2.5V2.5" stroke="#39291b" strokeWidth="1.5" />
            <circle cx="5" r="1.8" fill="#30251a" />
            <g className="wing9" fill="#eaf4ff" fillOpacity=".75" stroke="#fff" strokeWidth=".25">
              <ellipse cx="-1" cy="-4" rx="4" ry="1.8" transform="rotate(30 -1 -4)" />
              <ellipse cx="-1" cy="4" rx="4" ry="1.8" transform="rotate(-30 -1 4)" />
            </g>
          </g>
        </defs>
        <g className="mist9" fill="url(#st-mist)" opacity=".38">
          <ellipse cx="100" cy="185" rx="95" ry="9" />
          <ellipse cx="170" cy="240" rx="110" ry="7" />
        </g>
        <g fill="url(#st-amber)">
          <path
            className="thread9"
            d="M463 157 Q465 182 462 210 T461 242"
            fill="none"
            stroke="url(#st-amber)"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <path
            className="thread9 second9"
            d="M475 171 Q477 200 474 240"
            fill="none"
            stroke="url(#st-amber)"
            strokeWidth="1.1"
          />
          {DROPS.map(([x, y, fall, delay]) => (
            <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
              <path
                className="fall9"
                style={{ "--dy": `${fall}px`, animationDelay: `${delay}s` } as CSSProperties}
                d="M0 -4Q-3 1 -1.5 3Q0 5 1.5 3Q3 1 0 -4Z"
              />
            </g>
          ))}
        </g>
        {BEES.map(([x, y, path, delay, duration, scale]) => (
          <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
            <g
              className={`flight9 f${path}`}
              style={{ animationDelay: `${delay}s`, animationDuration: `${duration}s` }}
            >
              <use href="#st-bee" transform={`scale(${scale})`} />
            </g>
          </g>
        ))}
        <g transform="translate(16 16)">
          <rect width="139" height="30" rx="15" fill="#fff" opacity=".94" />
          <path d="M15 7V23L27 17L19 15L27 11Z" fill="#c82743" stroke="#294c91" />
          <text x="34" y="20" fontSize="12" fontWeight="600" fill="#26352c">
            NEPAL · HIMALAYA
          </text>
        </g>
      </svg>
    </div>
  );
}

/** Step 2: a honey jar and a jar of garlic tipping into one bowl. */
export function BlendArt() {
  return (
    <svg viewBox="0 0 320 210" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect fill="#f6f0df" height="210" rx="20" width="320" />
      <ellipse cx="160" cy="185" fill="#e8ddc6" rx="105" ry="10" />
      <g className="pour6">
        <rect fill="#e7a32b" height="72" rx="15" stroke="#b97c1d" strokeWidth="2" width="63" x="32" y="35" />
        <rect fill="#7b654a" height="13" rx="4" width="55" x="36" y="27" />
        <rect fill="#fff5d5" height="25" rx="5" width="51" x="38" y="54" />
        <text fill="#78501b" fontSize="10" textAnchor="middle" x="63" y="70">
          MAD HONEY
        </text>
      </g>
      <g className="garlic6">
        <rect fill="#e5c58c" height="80" rx="15" stroke="#b9a079" strokeWidth="2" width="65" x="224" y="32" />
        <rect fill="#86775d" height="13" rx="4" width="69" x="222" y="25" />
        <g fill="#fff4d6" stroke="#c5a778">
          <path d="M238 52Q255 47 255 64Q250 80 237 69Q230 62 238 52Z" />
          <path d="M263 73Q280 65 280 83Q276 99 262 92Q255 84 263 73Z" />
          <path d="M239 85Q253 78 255 94Q250 108 239 100Z" />
        </g>
      </g>
      <path className="stream6" d="M95 83Q130 90 143 137" fill="none" stroke="#e9a325" strokeLinecap="round" strokeWidth="7" />
      <path className="stream6" d="M224 92Q194 98 179 137" fill="none" stroke="#bba278" strokeLinecap="round" strokeWidth="6" />
      <path d="M94 140Q100 184 160 185Q220 184 226 140Z" fill="#96623b" />
      <ellipse cx="160" cy="140" fill="#c88a37" rx="66" ry="18" />
      <g className="swirl6" fill="none" stroke="#ffe1a0" strokeWidth="3">
        <ellipse cx="160" cy="140" rx="42" ry="9" strokeDasharray="45 20" />
        <ellipse cx="160" cy="140" rx="20" ry="5" strokeDasharray="15 8" />
      </g>
      <text fill="#8b8e6c" fontSize="25" textAnchor="middle" x="160" y="65">
        +
      </text>
    </svg>
  );
}
