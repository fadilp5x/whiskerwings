"use client";
import type { Game, HudData } from "../game/Game";
import { WEATHERS } from "../game/catalog";
import type { RadarHud } from "../game/war";
import { useEffect, useState } from "react";

const BLIP: Record<string, { c: string; r: number }> = {
  dog: { c: "#ff4a3a", r: 3.2 }, heavy: { c: "#ff9a2a", r: 4.6 }, boss: { c: "#ff2ad4", r: 6.5 }, base: { c: "#ffd84a", r: 4 },
  missile: { c: "#ffffff", r: 2.4 }, crate: { c: "#6fe7ff", r: 3 }, village: { c: "#6fff9a", r: 4.4 }, ally: { c: "#7fb6ff", r: 3 },
};

function Radar({ r }: { r: RadarHud }) {
  const C = 84;
  return (
    <div className={"radar" + (r.flash > 0.5 ? " flash" : "")} aria-label="Radar">
      <div className="radar-scope">
        <div className="radar-sweep" />
        <svg viewBox="-84 -84 168 168">
          {[28, 56, 82].map((q) => <circle key={q} r={q} fill="none" stroke="rgba(110,255,160,0.25)" strokeWidth="1" />)}
          <path d="M0 -84V84M-84 0H84" stroke="rgba(110,255,160,0.2)" strokeWidth="1" />
          <path d="M0 -10 L6 6 L0 3 L-6 6Z" fill="#6fff9a" />
          {r.blips.map((b, i) => {
            const st = BLIP[b.k];
            const x = b.x * (C - 6), y = -b.y * (C - 6);
            if (b.edge && b.k !== "dog" && b.k !== "heavy" && b.k !== "boss" && b.k !== "base") return null;
            return b.edge ? (
              <path key={i} d={`M${x} ${y} l${-b.x * 6 - b.y * 4} ${b.y * 6 - b.x * 4} l${b.y * 8} ${b.x * 8}Z`} fill={st.c} opacity="0.85" />
            ) : (
              <g key={i}>
                <circle cx={x} cy={y} r={st.r} fill={st.c} opacity={0.5 + 0.5 * b.hp} />
                {b.alt !== 0 && <text x={x + st.r + 1} y={y + 3} fontSize="8" fill={st.c}>{b.alt > 0 ? "▲" : "▼"}</text>}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="radar-label">RADAR · {(r.range / 1000).toFixed(1)} KM · {r.hostiles} HOSTILE{r.hostiles === 1 ? "" : "S"}</div>
      <div className="radar-alerts">
        {r.alerts.map((a) => (
          <div key={a.id} className={"radar-alert l" + a.level}><b>{a.level === 2 ? "ALERT" : a.level === 1 ? "WARNING" : "RADAR"}</b>{a.text}</div>
        ))}
      </div>
    </div>
  );
}

const TIPS = [
  "Press J to fire guns. Aim ahead of moving planes.",
  "Press N for a homing rocket. Hold your nose near a target to lock on.",
  "Fly low and level over an estate, then press B to drop a bomb.",
  "The radar (bottom-left) shows enemies in red, estates in yellow, crates in blue.",
  "Defend the village: it turns red when raiders damage it.",
  "Coins buy upgrades in the War Room. Pause and press ⚔ to open it.",
];
function Tip({ show }: { show: boolean }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => x + 1), 9000);
    return () => clearInterval(t);
  }, []);
  if (!show || i >= TIPS.length * 2) return null;
  return <div className="war-tip">💡 {TIPS[i % TIPS.length]}</div>;
}

const bar = (v: number, max: number) => Math.max(0, Math.min(100, (v / Math.max(1, max)) * 100));

export function WarOverlay({
  h,
  game,
  onWarRoom,
  onAgain,
  onMenu,
}: {
  h: HudData;
  game: Game;
  onWarRoom: () => void;
  onAgain: () => void;
  onMenu: () => void;
}) {
  const w = h.war;
  if (!w) return null;
  const lock = game.war.lockInfo();
  const hullPct = bar(w.hull, w.hullMax);
  const weather = WEATHERS.find((x) => x.id === h.weather);
  return (
    <div className="war-hud" data-flight-ui>
      {w.hurt > 0.02 && <div className="war-hurt" style={{ opacity: Math.min(0.85, w.hurt) }} />}
      {hullPct < 30 && !w.result && <div className="war-lowhp" />}
      {!w.result && <Radar r={w.radar} />}
      <Tip show={!w.result} />
      {h.bombCam > 0.05 && (
        <div className="bomb-bars" style={{ opacity: Math.min(1, h.bombCam * 1.4) }}>
          <i /><i />
          <div className="bomb-cap">💣 BOMBS AWAY</div>
        </div>
      )}

      {/* left column */}
      <div className="war-left">
        <div className="war-panel">
          <div className="war-row">
            <span className="war-lives" title="Lives">{"🐱".repeat(Math.max(0, w.lives))}</span>
            <span className="war-realm">{w.realmIcon} {w.realm}</span>
          </div>
          <div className="war-bar hull" title="Hull">
            <i style={{ width: hullPct + "%", background: hullPct > 50 ? "#5fe07a" : hullPct > 25 ? "#ffc83d" : "#ff4a3a" }} />
            <span>HULL {Math.ceil(w.hull)}/{w.hullMax}</span>
          </div>
          {w.shieldMax > 0 && (
            <div className="war-bar shield" title="Shield">
              <i style={{ width: bar(w.shield, w.shieldMax) + "%" }} />
              <span>SHIELD {Math.ceil(w.shield)}</span>
            </div>
          )}
          <div className="war-ammo">
            <div className="war-weapons">
              {w.rocketsOwned.map((r) => (
                <button key={r.id} className={r.sel ? "sel" : ""} title={`${r.name} [${r.key}]`} onClick={() => game.requestWeapon(r.key)}>
                  <small>{r.key}</small>
                  {r.icon}
                </button>
              ))}
            </div>
            <div className="war-ammo-line">
              <span>{w.rocketIcon} <b>{w.rockets}</b>/{w.rocketCap}</span>
              <span>💣 <b>{w.bombs}</b>/{w.bombCap}</span>
              <button className="war-nuke" disabled={w.nukes <= 0} onClick={() => game.requestNuke()} title="Smart bomb [6]">
                ☢️ {w.nukes}
              </button>
            </div>
          </div>
          <div className="war-score">
            <span>🪙 <b>{w.coins.toLocaleString()}</b>{w.coinGain > 0 && <em> +{w.coinGain}</em>}</span>
            <span>⭐ <b>{w.score.toLocaleString()}</b></span>
            {w.combo > 1 && <span className="war-combo">COMBO ×{w.combo}</span>}
          </div>
        </div>
        {w.powers.length > 0 && (
          <div className="war-powers">
            {w.powers.map((p) => (
              <span key={p.name}>
                {p.icon} {p.name} <b>{Math.ceil(p.t)}s</b>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* top centre */}
      <div className="war-top">
        <div className="war-obj">
          {w.hasVillage && w.wave > 0 && <b>WAVE {Math.min(w.wave, w.waveTotal - 1)}/{w.waveTotal - 1}</b>}
          <span>{w.phase === "prep" && w.hasVillage ? `${w.objective} · ${w.countdown}s` : w.objective}</span>
          <em>{w.enemies > 0 ? `🐕 ${w.enemies}` : ""}</em>
          <em>{weather?.icon}</em>
        </div>
        {w.hasVillage && (
          <div className="war-bar village" title="Village integrity">
            <i style={{ width: bar(w.villageHp, 100) + "%" }} />
            <span>🏘️ VILLAGE {Math.ceil(w.villageHp)}%</span>
          </div>
        )}
        {w.base && (
          <div className="war-base">
            <b style={{ display: "inline-block", transform: `rotate(${w.base.rel}deg)` }}>↑</b>
            {w.base.name} · {Math.round(w.base.dist)} m · {w.base.alive}/{w.base.total} 🏭
          </div>
        )}
        {w.boss && (
          <div className="war-boss">
            <b>{w.boss.name}</b>
            <div className="war-bar boss">
              <i style={{ width: bar(w.boss.hp, w.boss.max) + "%" }} />
            </div>
          </div>
        )}
      </div>

      {lock && (
        <div className="war-lock">
          <b>{lock.name}</b>
          <div className="war-bar mini">
            <i style={{ width: bar(lock.hp, lock.max) + "%" }} />
          </div>
        </div>
      )}

      {w.warn && (
        <div className="war-warn" style={{ transform: `translate(-50%, -50%) rotate(${w.warn.rel}deg) translateY(-34vh)` }}>
          <b style={{ display: "block", transform: `rotate(${-w.warn.rel}deg)` }}>⚠ {w.warn.text}</b>
          <i>▲</i>
        </div>
      )}

      {w.banner && !w.result && (
        <div className="war-banner">
          <h1>{w.banner}</h1>
          <p>{w.bannerSub}</p>
        </div>
      )}

      {w.respawn > 0 && !w.result && (
        <div className="war-respawn">
          <h2>MILO IS DOWN 😿</h2>
          <p>Respawning in {Math.ceil(w.respawn)}…</p>
        </div>
      )}

      <div className="war-keys">
        J fire · N rocket · B bomb · 1-5 launchers · 6 smart bomb · G boost · 9 weather · T time
      </div>
      <div className="war-tools">
        <button onClick={onWarRoom}>⚔ War Room</button>
      </div>

      {w.result && (
        <div className="war-result" data-flight-ui>
          <div className={`war-result-card ${w.result}`}>
            <h1>{w.banner}</h1>
            <p>{w.bannerSub}</p>
            <ul>
              {w.summary.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
            <div className="war-result-btns">
              <button onClick={onAgain}>↻ Fly again</button>
              <button onClick={onWarRoom}>🛠 Hangar & Village</button>
              <button onClick={onMenu}>🏠 Menu</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
