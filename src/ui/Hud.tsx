import { useEffect, useRef, useState } from "react";
import type { HudData, ToastMsg } from "../game/Game";
import { fmtTime, type RaceHud } from "../game/race";

const CARD = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const cardinal = (h: number) => CARD[Math.round(h / 45) % 8];

function Horizon({ pitch, bank }: { pitch: number; bank: number }) {
  return (
    <div className="relative h-[84px] w-[84px] overflow-hidden rounded-full border-2 border-white/70 shadow-lg">
      <div
        className="absolute left-1/2 top-1/2 h-[300%] w-[300%]"
        style={{
          transform: `translate(-50%, -50%) rotate(${-bank}deg) translateY(${pitch * 1.6}px)`,
          background:
            "linear-gradient(180deg,#5ab8ff 0%,#a8dcff 49.4%,#fff 49.4%,#fff 50.6%,#8a6a3b 50.6%,#6b4a26 100%)",
        }}
      />
      <svg className="absolute inset-0" viewBox="0 0 84 84">
        <path
          d="M14 42h18l10 8 10-8h18"
          stroke="#ffd84a"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

const MEDAL_ICO = ["", "🥉", "🥈", "🥇"];

function RaceChips({ r }: { r: RaceHud }) {
  const target = r.time <= r.next.gold ? ["Gold", r.next.gold] : r.time <= r.next.silver ? ["Silver", r.next.silver] : ["Bronze", r.next.bronze];
  const over = r.time > r.next.bronze;
  return (
    <>
      <div className="chip race-timer">
        <span>⏱</span>
        <b className="tabular-nums">{fmtTime(r.time)}</b>
      </div>
      <div className="flex gap-2">
        <div className="chip">
          <span>🏁</span>
          <b className="tabular-nums">{r.gate}/{r.gates}</b>
        </div>
        <div className="chip">
          <span>{over ? "·" : target[0] === "Gold" ? "🥇" : target[0] === "Silver" ? "🥈" : "🥉"}</span>
          <b className="tabular-nums">{over ? "no medal pace" : fmtTime(target[1] as number)}</b>
        </div>
      </div>
      {r.best > 0 && <div className="chip text-xs">Best {fmtTime(r.best)} {MEDAL_ICO[r.medal]}</div>}
    </>
  );
}

export function RaceCountdown({ r }: { r: RaceHud }) {
  if (r.state !== "countdown") return null;
  return (
    <div className="race-count" aria-live="assertive">
      <small>{r.rank} · {r.name}</small>
      <strong key={r.count}>{r.count > 0 ? r.count : "GO!"}</strong>
    </div>
  );
}

export function RaceResult({ r, onRetry, onNext, onMenu, hasNext }: { r: RaceHud; onRetry: () => void; onNext: () => void; onMenu: () => void; hasNext: boolean }) {
  if (r.state !== "done") return null;
  const names = ["Course complete", "Bronze", "Silver", "Gold"];
  return (
    <div className="race-result" data-flight-ui>
      <div className="race-roundel" aria-hidden />
      <small>{r.rank} · {r.name}</small>
      <h2>{names[r.medal]}</h2>
      <div className="race-medal">{MEDAL_ICO[r.medal] || "🏁"}</div>
      <div className="race-time">{fmtTime(r.last)}{r.newBest ? <em>NEW BEST</em> : null}</div>
      <div className="race-par">
        <span className={r.medal >= 3 ? "on" : ""}>🥇 {fmtTime(r.next.gold)}</span>
        <span className={r.medal >= 2 ? "on" : ""}>🥈 {fmtTime(r.next.silver)}</span>
        <span className={r.medal >= 1 ? "on" : ""}>🥉 {fmtTime(r.next.bronze)}</span>
      </div>
      <div className="race-btns">
        <button onClick={onRetry}>↻ Fly again</button>
        {hasNext && r.medal >= 1 && <button className="go" onClick={onNext}>Next sortie ▸</button>}
        <button onClick={onMenu}>Free Flight</button>
      </div>
      {r.medal === 0 && <p>Bronze needed to unlock the next sortie. Cut the corners, keep your speed up.</p>}
    </div>
  );
}

export function Toasts({ toasts }: { toasts: ToastMsg[] }) {
  return (
    <div className="pointer-events-none toast-area fixed bottom-28 left-1/2 z-30 flex w-[min(92vw,520px)] -translate-x-1/2 flex-col items-center gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`anim-toast flex items-center gap-3 rounded-2xl px-4 py-2 font-semibold shadow-xl ${
            t.kind === "achievement"
              ? "border border-[#ffd84a] bg-gradient-to-r from-[#3a2a00]/90 to-[#6b4a00]/90 text-[#ffe27a] text-lg"
              : t.kind === "meow"
                ? "bg-white/90 text-[#26304a]"
                : t.kind === "points"
                  ? "bg-[#10162b]/80 text-[#ffe27a]"
                  : "bg-[#10162b]/75 text-white"
          }`}
        >
          <span className="text-2xl">{t.icon}</span>
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

export function Hud({
  h,
  attachMap,
  openChart,
  showKeys,
}: {
  h: HudData;
  attachMap: (c: HTMLCanvasElement | null) => void;
  openChart: () => void;
  showKeys: boolean;
}) {
  const mapRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    attachMap(mapRef.current);
    return () => attachMap(null);
  }, [attachMap, h.hudHidden]);

  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!h.stall) return;
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 300);
    return () => clearTimeout(t);
  }, [h.stall]);

  if (h.hudHidden)
    return (
      <div className="pointer-events-none fixed bottom-3 right-4 z-20 text-xs text-white/40">
        Photo mode · U to show HUD · K to snap
      </div>
    );

  const heading = Math.round(h.heading) % 360;
  return (
    <div className="pointer-events-none fixed inset-0 z-20 select-none">
      {/* top-left stats */}
      <div className="hud-scores absolute left-4 top-4 flex flex-col gap-2">
        {h.activity === "war" ? null : h.activity === "race" && h.race ? (
          <RaceChips r={h.race} />
        ) : h.activity === "flight" ? (
          <>
            <div className="chip text-lg">
              <span>⭐</span>
              <b className="tabular-nums">{h.score}</b>
              <span className="text-xs text-white/60">treat points</span>
            </div>
            <div className="flex gap-2">
              <div className="chip">
                <span>🟡</span>
                <b className="tabular-nums">
                  {h.rings}/{h.ringsTotal}
                </b>
              </div>
              <div className="chip">
                <span>🐟</span>
                <b className="tabular-nums">
                  {h.fish}/{h.fishTotal}
                </b>
              </div>
            </div>
          </>
        ) : h.activity === "road" ? (
          <div className="chip">MILO 07 · {h.stamps}/3 stamps</div>
        ) : (
          <>
            <div className="chip">
              Wave {h.wave}/3 · {h.remaining}s
            </div>
            <div className="chip">
              {h.shields} shields · {h.patrolScore} pts
            </div>
          </>
        )}
      </div>

      {/* top center: compass + ring pointer */}
      <div className="hud-bearing absolute left-1/2 top-4 flex -translate-x-1/2 flex-col items-center gap-2">
        <div className="chip !px-5 text-lg">
          <span className="text-[#ffd84a]">▼</span>
          <b className="w-12 text-center tabular-nums">
            {heading.toString().padStart(3, "0")}°
          </b>
          <b>{cardinal(h.heading)}</b>
        </div>
        {h.waypoint && (
          <div className="chip waypoint">
            <b style={{ transform: "rotate(" + h.waypoint.rel + "deg)" }}>↑</b>
            {h.waypoint.name} · {Math.round(h.waypoint.dist)} m
          </div>
        )}
        {!h.waypoint && h.ring && (
          <div className="chip">
            <span
              style={{
                display: "inline-block",
                transform: `rotate(${h.ring.rel}deg)`,
                fontSize: "1.2rem",
              }}
            >
              ⬆️
            </span>
            <span>{h.activity === "race" ? "Next gate" : "Next ring"}</span>
            <b className="tabular-nums">
              {h.ring.dist > 1000
                ? (h.ring.dist / 1000).toFixed(1) + " km"
                : Math.round(h.ring.dist) + " m"}
            </b>
          </div>
        )}
        {h.stall && (
          <div
            className={`rounded-xl bg-red-500/90 px-4 py-1 text-lg font-bold ${flash ? "opacity-100" : "opacity-70"}`}
          >
            ⚠ STALL
          </div>
        )}
        {h.tower && (
          <div className="tower-banner">
            <small>TOWER RADIO</small>
            <b>{h.tower}</b>
          </div>
        )}
      </div>

      {/* minimap */}
      <button
        aria-label="Open flight chart"
        onClick={openChart}
        className={`hud-map pointer-events-auto absolute right-4 top-4 transition-all ${h.mapBig ? "h-[min(70vh,520px)] w-[min(70vh,520px)]" : "h-[190px] w-[190px]"}`}
      >
        <canvas
          ref={mapRef}
          width={520}
          height={520}
          className="h-full w-full rounded-full shadow-2xl"
        />
        <div className="absolute -bottom-6 left-0 right-0 text-center text-xs text-white/70">
          Flight chart · M
        </div>
      </button>
      {h.target && (
        <i
          className="target-diamond"
          style={{ left: h.target.x + "%", top: h.target.y + "%" }}
          aria-label="Target locked"
        />
      )}
      {(h.activity === "patrol" || h.activity === "war") && !h.result && (
        <div className="reticle">＋</div>
      )}

      {/* bottom-left instruments */}
      <div className="hud-instruments glass absolute bottom-4 left-4 flex items-center gap-4 px-4 py-3">
        <Horizon pitch={h.pitch} bank={h.bank} />
        <div className="min-w-[110px]">
          <div className="text-xs uppercase tracking-widest text-white/55">
            Speed
          </div>
          <div className="text-3xl font-bold leading-none tabular-nums">
            {Math.round(h.speed)}
            <span className="ml-1 text-sm font-medium text-white/60">km/h</span>
          </div>
          <div className="mt-2 text-xs uppercase tracking-widest text-white/55">
            Altitude
          </div>
          <div className="text-xl font-bold leading-none tabular-nums">
            {Math.round(h.agl)}
            <span className="ml-1 text-sm font-medium text-white/60">m</span>
            <span
              className={`ml-2 text-sm ${h.vsi > 1 ? "text-emerald-300" : h.vsi < -1 ? "text-orange-300" : "text-white/40"}`}
            >
              {h.vsi > 1 ? "▲" : h.vsi < -1 ? "▼" : "•"}
            </span>
          </div>
        </div>
        <div className="flex h-[96px] flex-col items-center">
          <div className="relative h-full w-4 overflow-hidden rounded-full bg-white/15">
            <div
              className="absolute bottom-0 w-full rounded-full bg-gradient-to-t from-[#ff8a3d] to-[#ffd84a] transition-[height] duration-100"
              style={{ height: `${h.throttle * 100}%` }}
            />
          </div>
          <div className="mt-1 text-[10px] uppercase tracking-widest text-white/60">
            Thr {Math.round(h.throttle * 100)}
          </div>
        </div>
      </div>

      {/* bottom-right chips */}
      <div className="hud-chips absolute bottom-4 right-4 flex flex-col items-end gap-2">
        <div className="chip">
          📻 <b>{h.muted ? "Muted" : h.station}</b>
          <span className="text-xs text-white/50">R</span>
        </div>
        <div className="flex gap-2">
          <div className="chip">
            🕒 <b>{h.timeLabel}</b>
            <span className="text-xs text-white/50">T</span>
          </div>
          <div className="chip">
            🎥 <b>{h.camMode}</b>
            <span className="text-xs text-white/50">C</span>
          </div>
        </div>
        <div className="flex gap-2">
          <div className={`chip ${h.assist ? "" : "!bg-orange-500/40"}`}>
            🛩️ <b>{h.assist ? "Assist" : "Pilot"}</b>
            <span className="text-xs text-white/50">F</span>
          </div>
          <button
            type="button"
            aria-label="Toggle landing lights and searchlight"
            className={`chip pointer-events-auto cursor-pointer ${h.lights ? "!bg-yellow-400/35" : ""}`}
            onClick={() => {
              window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyL", key: "l" }));
              window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyL", key: "l" }));
            }}
          >
            {h.lights ? "💡" : "🔦"} <b>{h.lights ? "Lights" : "Lights off"}</b>{" "}
            <span className="text-xs text-white/50">L</span>
          </button>
          <div className="chip">
            😺 <span className="text-xs text-white/50">H</span>
          </div>
        </div>
      </div>

      {/* hint */}
      {h.hint && (
        <div className="hud-hint absolute bottom-6 left-1/2 -translate-x-1/2">
          <div className="anim-slideUp rounded-full bg-[#ffc91f] px-6 py-2 text-lg font-bold text-[#3a2a00] shadow-xl">
            {h.hint}
          </div>
        </div>
      )}

      {/* first seconds key cheat-sheet */}
      {showKeys && (
        <div className="key-sheet glass anim-slideUp absolute left-4 top-[132px] max-w-[290px] p-3 text-sm">
          <div className="mb-1 font-bold text-[#ffd84a]">Quick keys</div>
          <div className="space-y-1 text-white/85">
            <div>
              <kbd className="keycap">Shift</kbd> /{" "}
              <kbd className="keycap">Ctrl</kbd> throttle
            </div>
            <div>
              <kbd className="keycap">W</kbd> <kbd className="keycap">S</kbd>{" "}
              pitch · <kbd className="keycap">A</kbd>{" "}
              <kbd className="keycap">D</kbd> bank
            </div>
            <div>
              <kbd className="keycap">E</kbd> swap on land ·{" "}
              <kbd className="keycap">Space</kbd> brake
            </div>
            <div>
              <kbd className="keycap">C</kbd> camera ·{" "}
              <kbd className="keycap">H</kbd> meow ·{" "}
              <kbd className="keycap">Esc</kbd> menu
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
