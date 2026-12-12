"use client";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { Game, WarLaunch } from "../game/Game";
import {
  DEFENSES, PLANE_UPGRADES, REALMS, ROCKETS, TIMES, WEATHERS, defenseDef, fetchScores, planeStats, realmMeta, rocketDef, rocketLevelCost, upgradeCost,
  type DefenseId, type RealmId, type ScoreRow, type TimeId, type WeatherId,
} from "../game/catalog";

type Tab = "missions" | "hangar" | "village" | "scores";

const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);
const fmt = (n: number) => n.toLocaleString();

export function WarRoom({
  game,
  inGame,
  onClose,
  onLaunch,
}: {
  game: Game;
  inGame: boolean;
  onClose: () => void;
  onLaunch: (cfg: WarLaunch) => void;
}) {
  const [tab, setTab] = useState<Tab>("missions");
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const p = game.profile;
  const [msg, setMsg] = useState("");
  const say = (m: string | null) => {
    setMsg(m ?? "");
    bump();
    if (m) setTimeout(() => setMsg(""), 2200);
  };

  const [cfg, setCfg] = useState<WarLaunch>(game.warCfg);
  const meta = realmMeta(cfg.realm);
  const pickRealm = (id: RealmId) => {
    const m = realmMeta(id);
    setCfg((c) => ({ ...c, realm: id, time: m.time, weather: m.weather }));
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code === "Escape") onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const st = planeStats(p);
  const tabs: [Tab, string, string][] = [
    ["missions", "🗺️", "Missions"],
    ["hangar", "🛠️", "Hangar"],
    ["village", "🏘️", "Village Builder"],
    ["scores", "🏆", "Leaderboard"],
  ];

  return (
    <div className="wr-backdrop" data-flight-ui onMouseDown={onClose}>
      <div className="wr-panel" onMouseDown={(e) => e.stopPropagation()}>
        <header className="wr-head">
          <div className="wr-title">
            <span className="wr-logo">🐕‍🦺</span>
            <div>
              <h2>BLACK DOG WAR ROOM</h2>
              <small>Command the village · upgrade the squadron · raze the estates</small>
            </div>
          </div>
          <div className="wr-coins" title="Coins">
            <span>🪙</span>
            <b>{fmt(p.coins)}</b>
          </div>
          <button className="wr-x" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <nav className="wr-tabs">
          {tabs.map(([id, icon, label]) => (
            <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
              <span>{icon}</span> {label}
            </button>
          ))}
        </nav>
        {msg && <div className="wr-msg">{msg}</div>}

        <div className="wr-body">
          {tab === "missions" && (
            <section className="wr-missions">
              <div className="wr-realms">
                {REALMS.map((r) => (
                  <button
                    key={r.id}
                    className="wr-realm"
                    aria-pressed={cfg.realm === r.id}
                    onClick={() => pickRealm(r.id)}
                    style={{ ["--c1" as string]: r.colors[0], ["--c2" as string]: r.colors[1] }}
                  >
                    <div className="wr-realm-art">
                      <span>{r.icon}</span>
                    </div>
                    <div className="wr-realm-info">
                      <b>{r.name}</b>
                      <small>{r.tagline}</small>
                      <div className="wr-meta">
                        <span title="Danger">☠ {stars(r.danger)}</span>
                        <span title="Reward multiplier">🪙 ×{r.reward}</span>
                        {p.best[r.id] ? <span title="Best score">🏅 {fmt(p.best[r.id])}</span> : null}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              <div className="wr-opts">
                <div>
                  <h4>Time of day</h4>
                  <div className="wr-chips">
                    {TIMES.map((t) => (
                      <button key={t.id} aria-pressed={cfg.time === t.id} onClick={() => setCfg({ ...cfg, time: t.id as TimeId })}>
                        {t.icon} {t.label}
                      </button>
                    ))}
                  </div>
                  <label className="wr-check">
                    <input type="checkbox" checked={cfg.lockTime} onChange={(e) => setCfg({ ...cfg, lockTime: e.target.checked })} />
                    Freeze the clock (otherwise the day passes while you fight)
                  </label>
                </div>
                <div>
                  <h4>Weather</h4>
                  <div className="wr-chips">
                    {WEATHERS.filter((w) => meta.weathers.includes(w.id)).map((w) => (
                      <button key={w.id} aria-pressed={cfg.weather === w.id} onClick={() => setCfg({ ...cfg, weather: w.id as WeatherId })} title={w.desc}>
                        {w.icon} {w.label}
                      </button>
                    ))}
                  </div>
                  <small className="wr-hint">{WEATHERS.find((w) => w.id === cfg.weather)?.desc} (press 9 in flight to cycle weather)</small>
                </div>
                <div>
                  <h4>Difficulty</h4>
                  <div className="wr-chips">
                    {(["Cadet", "Ace", "Black Dog Hunter"] as const).map((d, i) => (
                      <button key={d} aria-pressed={cfg.difficulty === i} onClick={() => setCfg({ ...cfg, difficulty: i as 0 | 1 | 2 })}>
                        {["🐱", "😼", "💀"][i]} {d}
                      </button>
                    ))}
                  </div>
                  <small className="wr-hint">
                    {cfg.realm === "island"
                      ? "Defend Sunny Whisker Village through 5 raids, then bring down the ALPHA DOG. Raze outposts for loot."
                      : "Fly in, raze every Black Dog estate and destroy the COMMAND FORTRESS. Patrols and surprises will hunt you."}
                  </small>
                </div>
              </div>
              <button
                className="wr-launch"
                onClick={() => {
                  onLaunch(cfg);
                }}
              >
                ⚔ {inGame ? "RESTART MISSION" : "LAUNCH MISSION"} — {meta.name}
              </button>
            </section>
          )}

          {tab === "hangar" && (
            <section className="wr-hangar">
              <div className="wr-stats">
                <span>🛡️ Hull <b>{st.hull}</b></span>
                <span>🚀 Thrust <b>+{Math.round((st.thrustMul - 1) * 100)}%</b></span>
                <span>🔫 Gun dmg <b>{st.gunDmg.toFixed(1)}</b> ×{st.gunBarrels}</span>
                <span>🧰 Rockets <b>{st.rocketCap}</b></span>
                <span>💣 Bombs <b>{st.bombCap}</b></span>
                <span>🔰 Shield <b>{st.shield}</b></span>
              </div>
              <h3>Plane upgrades</h3>
              <div className="wr-grid">
                {PLANE_UPGRADES.map((u) => {
                  const lvl = p.plane[u.id];
                  const max = lvl >= u.max;
                  const cost = upgradeCost(u, lvl);
                  return (
                    <div key={u.id} className="wr-card">
                      <div className="wr-card-h">
                        <span className="wr-ico">{u.icon}</span>
                        <div>
                          <b>{u.name}</b>
                          <small>Now: {u.desc(lvl)}</small>
                        </div>
                      </div>
                      <div className="wr-pips">
                        {Array.from({ length: u.max }, (_, i) => (
                          <i key={i} className={i < lvl ? "on" : ""} />
                        ))}
                      </div>
                      {!max && <small className="wr-next">Next: {u.desc(lvl + 1)}</small>}
                      <button
                        className="wr-buy"
                        disabled={max || p.coins < cost}
                        onClick={() => say(game.buyPlaneUpgrade(u.id))}
                      >
                        {max ? "MAXED" : `Upgrade · 🪙 ${fmt(cost)}`}
                      </button>
                    </div>
                  );
                })}
              </div>
              <h3>Rocket launchers</h3>
              <div className="wr-grid">
                {ROCKETS.map((r, i) => {
                  const lvl = p.rockets[r.id] ?? 0;
                  const cost = rocketLevelCost(r, lvl);
                  const sel = p.rocketSel === r.id;
                  return (
                    <div key={r.id} className={`wr-card ${sel ? "sel" : ""}`}>
                      <div className="wr-card-h">
                        <span className="wr-ico">{r.icon}</span>
                        <div>
                          <b>
                            {r.name} <em>[{i + 1}]</em>
                          </b>
                          <small>{r.desc}</small>
                        </div>
                      </div>
                      <div className="wr-rstats">
                        <span>💥 {Math.round(r.dmg * (1 + 0.25 * Math.max(0, lvl - 1)))}</span>
                        <span>◎ {r.splash}m</span>
                        <span>🎯 {r.homing.toFixed(1)}</span>
                        <span>📦 ×{r.ammo}</span>
                      </div>
                      <div className="wr-pips">
                        {[0, 1, 2].map((k) => (
                          <i key={k} className={k < lvl ? "on" : ""} />
                        ))}
                      </div>
                      <div className="wr-row">
                        {lvl > 0 && (
                          <button className="wr-eq" disabled={sel} onClick={() => { game.selectRocket(r.id); bump(); }}>
                            {sel ? "Equipped" : "Equip"}
                          </button>
                        )}
                        <button className="wr-buy" disabled={lvl >= 3 || p.coins < cost} onClick={() => say(game.buyRocket(r.id))}>
                          {lvl >= 3 ? "MAXED" : lvl === 0 ? `Unlock · 🪙 ${fmt(cost)}` : `Upgrade · 🪙 ${fmt(cost)}`}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="wr-hint">
                In battle: <b>J</b>/click fire · <b>N</b>/right-click rocket · <b>B</b> bomb · <b>1–5</b> switch rockets · <b>6</b> smart bomb · <b>G</b> boost. Power-up crates drop from wrecks and supply drops.
              </p>
            </section>
          )}

          {tab === "village" && <VillageBuilder game={game} say={say} bump={bump} />}
          {tab === "scores" && <Scores game={game} />}
        </div>
      </div>
    </div>
  );
}

function VillageBuilder({ game, say, bump }: { game: Game; say: (m: string | null) => void; bump: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [sel, setSel] = useState<number | null>(null);
  const p = game.profile;
  const slots = game.war.slots;
  const SPAN = 380;

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    const S = c.width;
    const px = (v: number) => (v / SPAN / 2 + 0.5) * S;
    ctx.clearRect(0, 0, S, S);
    const g = ctx.createRadialGradient(S / 2, S / 2, 20, S / 2, S / 2, S / 2);
    g.addColorStop(0, "#7fcf5a");
    g.addColorStop(1, "#4f9a3d");
    ctx.fillStyle = "#3b8fb0";
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.49, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#cfc6a8";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, (170 / SPAN / 2) * S, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(px(-SPAN), px(0));
    ctx.lineTo(px(SPAN), px(0));
    ctx.moveTo(px(0), px(-SPAN));
    ctx.lineTo(px(0), px(SPAN));
    ctx.stroke();
    ctx.fillStyle = "rgba(255,244,214,0.9)";
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, (46 / SPAN / 2) * S, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2a6f97";
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PLAZA", S / 2, S / 2 + 4);
    slots.forEach((s, i) => {
      const x = px(s.x), y = px(s.z);
      const d = p.defenses[String(i)];
      ctx.beginPath();
      ctx.arc(x, y, 17, 0, Math.PI * 2);
      if (d) {
        ctx.fillStyle = defenseDef(d.type).color;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#101828";
        ctx.stroke();
        ctx.font = "17px sans-serif";
        ctx.fillStyle = "#000";
        ctx.fillText(defenseDef(d.type).icon, x, y + 6);
        ctx.font = "bold 11px sans-serif";
        ctx.fillStyle = "#fff";
        ctx.fillText("L" + d.level, x, y + 30);
      } else {
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.fill();
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#fff";
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#12304a";
        ctx.font = "bold 12px sans-serif";
        ctx.fillText(String(i + 1), x, y + 4);
      }
      if (sel === i) {
        ctx.beginPath();
        ctx.arc(x, y, 23, 0, Math.PI * 2);
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#ffd84a";
        ctx.stroke();
      }
    });
  });

  const click = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    const mx = ((e.clientX - r.left) / r.width) * c.width, my = ((e.clientY - r.top) / r.height) * c.height;
    let best = -1, bd = 26 * 26;
    slots.forEach((s, i) => {
      const x = ((s.x / SPAN / 2 + 0.5) * c.width), y = ((s.z / SPAN / 2 + 0.5) * c.height);
      const d = (x - mx) ** 2 + (y - my) ** 2;
      if (d < bd) { bd = d; best = i; }
    });
    setSel(best >= 0 ? best : null);
  };

  const cur = sel !== null ? p.defenses[String(sel)] : undefined;
  const builtCount = Object.keys(p.defenses).length;
  const power = useMemo(() => {
    const o: Record<string, number> = {};
    for (const d of Object.values(p.defenses)) o[d.type] = (o[d.type] ?? 0) + 1;
    return o;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [builtCount, JSON.stringify(p.defenses)]);

  return (
    <section className="wr-village">
      <div className="wr-vmap">
        <canvas ref={ref} width={560} height={560} onClick={click} />
        <small>
          Tap a pad to build. {builtCount}/{slots.length} pads used. Defenses fire automatically at Black Dogs raiding the village — upgrade up to level 3.
        </small>
        <div className="wr-legend">
          {DEFENSES.map((d) => (
            <span key={d.id}>
              <i style={{ background: d.color }} /> {d.icon} {power[d.id] ?? 0}
            </span>
          ))}
        </div>
      </div>
      <div className="wr-vside">
        {sel === null && <p className="wr-hint">Select a pad on the map to place a defense.</p>}
        {sel !== null && !cur && (
          <>
            <h3>Build on pad #{sel + 1}</h3>
            <div className="wr-list">
              {DEFENSES.map((d) => (
                <div key={d.id} className="wr-item">
                  <span className="wr-ico" style={{ background: d.color }}>{d.icon}</span>
                  <div>
                    <b>{d.name}</b>
                    <small>{d.desc}</small>
                    <small className="wr-dim">
                      Range {d.range[0]}m · HP {d.hp} · {d.id === "dome" ? `Shield ${d.power[0]}` : d.id === "hangar" ? "1 wingman" : `Power ${d.power[0]}`}
                    </small>
                  </div>
                  <button className="wr-buy" disabled={p.coins < d.cost[0]} onClick={() => say(game.buildDefense(sel, d.id as DefenseId))}>
                    🪙 {fmt(d.cost[0])}
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
        {sel !== null && cur && (
          <>
            <h3>
              {defenseDef(cur.type).icon} {defenseDef(cur.type).name} · Level {cur.level}
            </h3>
            <p className="wr-hint">{defenseDef(cur.type).desc}</p>
            <div className="wr-rstats big">
              <span>Range {defenseDef(cur.type).range[cur.level - 1]}m{cur.level < 3 ? ` → ${defenseDef(cur.type).range[cur.level]}m` : ""}</span>
              <span>
                Power {defenseDef(cur.type).power[cur.level - 1]}
                {cur.level < 3 ? ` → ${defenseDef(cur.type).power[cur.level]}` : ""}
              </span>
            </div>
            <div className="wr-row">
              <button className="wr-buy" disabled={cur.level >= 3 || p.coins < defenseDef(cur.type).cost[cur.level]} onClick={() => say(game.upgradeDefense(sel))}>
                {cur.level >= 3 ? "MAX LEVEL" : `Upgrade · 🪙 ${fmt(defenseDef(cur.type).cost[cur.level])}`}
              </button>
              <button
                className="wr-sell"
                onClick={() => {
                  game.sellDefense(sel);
                  bump();
                }}
              >
                Sell (60%)
              </button>
            </div>
          </>
        )}
        <div className="wr-tip">
          <b>Tip:</b> Radar Towers buff nearby guns, Dome Generators absorb bombs, Wing Cat Hangars launch wingmen and Repair Bays rearm and heal you.
        </div>
      </div>
    </section>
  );
}

function Scores({ game }: { game: Game }) {
  const [rows, setRows] = useState<ScoreRow[] | null>(null);
  useEffect(() => {
    let live = true;
    void fetchScores().then((r) => live && setRows(r));
    return () => {
      live = false;
    };
  }, []);
  const s = game.profile.stats;
  return (
    <section className="wr-scores">
      <div className="wr-stats">
        <span>🐕 Black Dogs downed <b>{fmt(s.kills)}</b></span>
        <span>🏭 Estates razed <b>{fmt(s.structures)}</b></span>
        <span>🛡️ Victories <b>{s.raidsWon}</b></span>
        <span>💀 Defeats <b>{s.raidsLost}</b></span>
        <span>🌊 Best wave <b>{s.bestWave}</b></span>
        <span>🪙 Lifetime coins <b>{fmt(s.coinsEarned)}</b></span>
      </div>
      <h3>Global top pilots</h3>
      <table className="wr-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Pilot</th>
            <th>World</th>
            <th>Score</th>
            <th>Kills</th>
          </tr>
        </thead>
        <tbody>
          {(rows ?? []).map((r, i) => (
            <tr key={r.id}>
              <td>{i + 1}</td>
              <td>{r.name}</td>
              <td>{realmMeta((r.realm as RealmId) in { island: 1, dunes: 1, fjord: 1, ember: 1, jungle: 1 } ? (r.realm as RealmId) : "island").icon} {r.realm}</td>
              <td>{fmt(r.score)}</td>
              <td>{r.kills}</td>
            </tr>
          ))}
          {rows && rows.length === 0 && (
            <tr>
              <td colSpan={5} className="wr-dim">No scores yet — be the first to finish a mission!</td>
            </tr>
          )}
          {!rows && (
            <tr>
              <td colSpan={5} className="wr-dim">Loading…</td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

export { rocketDef };
