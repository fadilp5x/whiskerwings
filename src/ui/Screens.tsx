import { useEffect, useState } from "react";

import type { Activity } from "../game/Game";
export function CatLogo({ size = 110 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden>
      <polygon points="22,48 20,10 52,30" fill="#3b3f4a" />
      <polygon points="98,48 100,10 68,30" fill="#3b3f4a" />
      <polygon points="26,42 25,19 45,32" fill="#e8a0b4" />
      <polygon points="94,42 95,19 75,32" fill="#e8a0b4" />
      <ellipse cx="60" cy="68" rx="42" ry="38" fill="#3b3f4a" />
      <path d="M20 58 Q60 6 100 58 Q60 36 20 58Z" fill="#8b5a2b" />
      <circle cx="44" cy="46" r="11" fill="#c9a24b" />
      <circle cx="76" cy="46" r="11" fill="#c9a24b" />
      <circle cx="44" cy="46" r="7.5" fill="#9fe3ff" />
      <circle cx="76" cy="46" r="7.5" fill="#9fe3ff" />
      <ellipse cx="60" cy="86" rx="20" ry="14" fill="#8d939e" />
      <ellipse cx="44" cy="72" rx="7" ry="9" fill="#ffd23f" />
      <ellipse cx="76" cy="72" rx="7" ry="9" fill="#ffd23f" />
      <ellipse cx="44" cy="72" rx="2" ry="7" fill="#111" />
      <ellipse cx="76" cy="72" rx="2" ry="7" fill="#111" />
      <polygon points="55,81 65,81 60,87" fill="#f29bb0" />
      <path
        d="M60 87 Q54 95 48 92 M60 87 Q66 95 72 92"
        stroke="#222"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      <g stroke="#eee" strokeWidth="1.6" strokeLinecap="round">
        <line x1="36" y1="86" x2="12" y2="80" />
        <line x1="36" y1="90" x2="12" y2="92" />
        <line x1="84" y1="86" x2="108" y2="80" />
        <line x1="84" y1="90" x2="108" y2="92" />
      </g>
      <path d="M32 104 Q60 116 88 104 L92 112 Q60 126 28 112Z" fill="#e8453c" />
    </svg>
  );
}

const TIPS = [
  "Tip: Hold SHIFT to throttle up, then pull back gently with S.",
  "Tip: Press H to meow. The cat insists.",
  "Tip: Fly low over a fountain for a splashy surprise.",
  "Tip: Golden rings give treat points — fish are tasty too.",
  "Tip: Press T to jump to sunset… or midnight.",
  "Tip: Press R to change the radio station.",
  "Tip: You can't crash. Bonks are soft. Relax.",
];

function Clouds() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {[0, 1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="absolute rounded-full bg-white/50 blur-[2px]"
          style={{
            top: `${12 + i * 16}%`,
            left: 0,
            width: 160 + i * 40,
            height: 44 + i * 8,
            animation: `cloudDrift ${40 + i * 14}s linear ${-i * 11}s infinite`,
          }}
        />
      ))}
    </div>
  );
}

export function Loading({
  progress,
  label,
  ready,
  error,
  onStart,
}: {
  progress: number;
  label: string;
  ready: boolean;
  error: string | null;
  onStart: () => void;
}) {
  const [tip, setTip] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTip((x) => (x + 1) % TIPS.length), 3200);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const h = () => onStart();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [ready, onStart]);
  return (
    <div
      className="fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center"
      style={{
        background:
          "linear-gradient(180deg,#ff9d6b 0%,#ffcf8a 38%,#9fd7ff 100%)",
      }}
      onClick={ready ? onStart : undefined}
    >
      <Clouds />
      <div className="relative flex flex-col items-center px-6 text-center">
        <div style={{ animation: "floaty 3.2s ease-in-out infinite" }}>
          <CatLogo size={128} />
        </div>
        <h1 className="title-gradient mt-2 text-6xl font-bold tracking-[0.08em] sm:text-7xl">
          WHISKER WINGS
        </h1>
        <p className="mt-1 text-lg font-medium text-[#5a2e00]/80">
          a peaceful flight for tired humans
        </p>
        <div className="mt-8 w-[min(80vw,460px)]">
          <div className="h-5 overflow-hidden rounded-full bg-black/25 p-[3px] shadow-inner">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#ffe27a] to-[#ff9d3d] transition-[width] duration-300"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
          <div className="mt-2 flex justify-between text-sm font-semibold text-[#3a2a00]/80">
            <span>{error ? "Oh no!" : label}</span>
            <span className="tabular-nums">{Math.round(progress * 100)}%</span>
          </div>
        </div>
        {error ? (
          <div className="mt-6 max-w-md rounded-2xl bg-black/50 p-4 text-sm">
            {error}
          </div>
        ) : ready ? (
          <div className="anim-blink mt-8 rounded-full bg-white/80 px-6 py-3 text-xl font-bold text-[#3a2a00] shadow-xl">
            Press any key or click to start 🐾
          </div>
        ) : (
          <div className="mt-8 h-8 text-[#3a2a00]/70">{TIPS[tip]}</div>
        )}
      </div>
      <div className="absolute bottom-5 flex gap-6 text-3xl opacity-60">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <span
            key={i}
            style={{
              animation: `pawStep 2.4s ease ${i * 0.3}s infinite`,
              transform: `translateY(${i % 2 ? 10 : -4}px) rotate(${i % 2 ? 12 : -8}deg)`,
            }}
          >
            🐾
          </span>
        ))}
      </div>
      <div className="absolute bottom-2 right-4 text-xs text-[#3a2a00]/60">
        by fadilp5x
      </div>
    </div>
  );
}

export function Intro({ onDone }: { onDone: () => void }) {
  const [s, setS] = useState(0);
  useEffect(() => {
    const ts = [
      setTimeout(() => setS(1), 500),
      setTimeout(() => setS(2), 3500),
      setTimeout(() => setS(3), 4700),
      setTimeout(() => setS(4), 6400),
      setTimeout(() => setS(5), 9000),
      setTimeout(onDone, 9900),
    ];
    const skip = () => onDone();
    const k = (e: KeyboardEvent) => {
      if (!e.repeat) skip();
    };
    const t0 = setTimeout(() => {
      window.addEventListener("keydown", k);
      window.addEventListener("pointerdown", skip);
    }, 700);
    return () => {
      ts.forEach(clearTimeout);
      clearTimeout(t0);
      window.removeEventListener("keydown", k);
      window.removeEventListener("pointerdown", skip);
    };
  }, [onDone]);
  return (
    <div className="pointer-events-none fixed inset-0 z-40">
      <div
        className="absolute inset-0 bg-black transition-opacity ease-out"
        style={{ opacity: s >= 2 ? 0 : 1, transitionDuration: "1800ms" }}
      />
      {/* studio card */}
      <div
        className="absolute inset-0 flex flex-col items-center justify-center transition-all duration-1000"
        style={{
          opacity: s === 1 ? 1 : 0,
          transform: s === 1 ? "scale(1)" : "scale(1.06)",
        }}
      >
        <div style={{ animation: "floaty 3s ease-in-out infinite" }}>
          <CatLogo size={86} />
        </div>
        <div className="mt-3 text-4xl font-bold tracking-[0.15em]">
          fadilp5x
        </div>
        <div className="mt-1 text-lg tracking-[0.5em] text-white/60">
          PRESENTS
        </div>
      </div>
      {/* title */}
      {s >= 3 && (
        <div className="absolute inset-x-0 top-[26%] flex flex-col items-center px-4 text-center">
          <h1
            className="title-gradient text-6xl font-bold sm:text-8xl"
            style={{
              animation: "titleReveal 1.8s cubic-bezier(.2,.8,.2,1) both",
            }}
          >
            WHISKER WINGS
          </h1>
          {s >= 4 && (
            <p className="anim-slideUp mt-3 text-xl font-medium tracking-[0.35em] text-white drop-shadow-lg sm:text-2xl">
              A PEACEFUL FLIGHT
            </p>
          )}
        </div>
      )}
      <div
        className="absolute left-0 right-0 top-0 bg-black transition-all duration-[900ms]"
        style={{ height: s >= 5 ? 0 : "11vh" }}
      />
      <div
        className="absolute bottom-0 left-0 right-0 bg-black transition-all duration-[900ms]"
        style={{ height: s >= 5 ? 0 : "11vh" }}
      />
      <div className="absolute bottom-[12vh] right-5 text-sm text-white/60">
        Press any key to skip
      </div>
    </div>
  );
}

export function Menu({
  onPlay,
  onPanel,
  unlocked,
  total,
}: {
  onPlay: (air: boolean, activity: Activity) => void;
  onPanel: (p: "controls" | "settings" | "credits" | "achievements") => void;
  unlocked: number;
  total: number;
}) {
  const [activity, setActivity] = useState<Activity>("flight");
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (
        e.code === "Enter" &&
        !(e.target as Element)?.closest?.("select,button,a")
      )
        onPlay(false, activity);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onPlay, activity]);
  return (
    <div
      className="island-menu fixed inset-0 z-30 flex items-center"
      style={{
        background:
          "linear-gradient(90deg, rgba(8,12,30,0.78) 0%, rgba(8,12,30,0.35) 45%, transparent 70%)",
      }}
    >
      <div className="anim-slideUp ml-[6vw] flex w-[min(86vw,440px)] flex-col gap-3">
        <div className="flex items-center gap-3">
          <CatLogo size={72} />
          <div>
            <h1 className="title-gradient text-5xl font-bold leading-none sm:text-6xl">
              WHISKER
              <br />
              WINGS
            </h1>
          </div>
        </div>
        <div className="activity-tabs" aria-label="Choose your outing">
          {(["flight", "road", "patrol"] as const).map((a, i) => (
            <button
              key={a}
              aria-pressed={activity === a}
              onClick={() => setActivity(a)}
            >
              {["Free Flight", "Road Trip", "Sky Patrol"][i]}
            </button>
          ))}
        </div>
        <p className="outing-copy">
          {activity === "flight"
            ? "Fly the sunflower-yellow plane over Sunny Whisker Village."
            : activity === "road"
              ? "Follow the island roads and collect three stamps in Milo’s roadster."
              : "Fly three timed waves against the island’s clockwork fleet."}
        </p>
        <button
          className="btn btn-primary"
          onClick={() => onPlay(false, activity)}
        >
          ▶&nbsp; PLAY NOW{" "}
          <span className="ml-2 text-sm font-medium opacity-70">Enter</span>
        </button>
        {activity === "flight" && (
          <button className="btn" onClick={() => onPlay(true, activity)}>
            Start airborne (skip takeoff)
          </button>
        )}
        <div className="grid grid-cols-2 gap-3">
          <button className="btn" onClick={() => onPanel("controls")}>
            🎮&nbsp; Controls
          </button>
          <button className="btn" onClick={() => onPanel("settings")}>
            ⚙️&nbsp; Settings
          </button>
          <button className="btn" onClick={() => onPanel("achievements")}>
            🏆&nbsp; Awards {unlocked}/{total}
          </button>
          <button className="btn" onClick={() => onPanel("credits")}>
            🐾&nbsp; Credits
          </button>
        </div>
      </div>
      <div className="absolute bottom-4 left-[6vw] text-sm text-white/60">
        Island Club · created by{" "}
        <a
          className="pointer-events-auto font-semibold text-[#ffd84a] underline"
          href="https://github.com/fadilp5x"
          target="_blank"
          rel="noreferrer"
        >
          fadilp5x
        </a>
      </div>
      <div className="absolute bottom-4 right-5 hidden text-sm text-white/60 sm:block">
        Best with headphones 🎧 · Fullscreen: F11
      </div>
    </div>
  );
}

export function Pause({
  onResume,
  onPanel,
  onMenu,
  touchPolicy,
  cycleTouch,
}: {
  touchPolicy: string;
  cycleTouch: () => void;
  onResume: () => void;
  onPanel: (p: "controls" | "settings" | "achievements") => void;
  onMenu: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center"
      style={{ background: "rgba(6,10,24,0.55)", backdropFilter: "blur(5px)" }}
    >
      <div className="pause-menu glass anim-pop flex w-[min(90vw,380px)] flex-col gap-3 p-6">
        <div className="mb-1 text-center">
          <div className="text-4xl">😽</div>
          <h2 className="text-3xl font-bold tracking-wide">Paused</h2>
          <p className="text-sm text-white/60">
            Take your time. The cat is napping.
          </p>
        </div>
        <button className="btn btn-primary !text-xl" onClick={onResume}>
          ▶&nbsp; Resume <span className="ml-2 text-sm opacity-70">Esc</span>
        </button>
        <button className="btn" onClick={() => onPanel("controls")}>
          🎮&nbsp; Controls
        </button>
        <button className="btn" onClick={() => onPanel("achievements")}>
          🏆&nbsp; Achievements
        </button>
        <button className="btn" onClick={() => onPanel("settings")}>
          ⚙️&nbsp; Settings
        </button>
        <button className="btn" onClick={cycleTouch}>
          Touch Controls · {touchPolicy}
        </button>
        <button className="btn" onClick={onMenu}>
          🏠&nbsp; Main menu
        </button>
      </div>
    </div>
  );
}
