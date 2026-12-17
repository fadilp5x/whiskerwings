import { useEffect, useMemo, useState } from "react";
import type { Activity, WarLaunch } from "../game/Game";
import { rankInfo } from "./rank";
import { RACE_LEVELS, fmtTime, loadRaceSave, raceUnlocked } from "../game/race";
import { REALMS, TIMES, WEATHERS, realmMeta, type RealmId, type TimeId, type WeatherId } from "../game/catalog";

/**
 * Play Now → choose a mode → choose options → launch.
 * One screen, two steps, a stepper along the top, and a briefing that explains the goal and the controls
 * before the player ever touches the canvas.
 */

export interface PlayChoice {
  activity: Activity;
  /** take-off from the runway (false) or start in the air (true) */
  airborne: boolean;
  time: TimeId;
  weather: WeatherId;
  lockTime: boolean;
  war: WarLaunch;
  raceLevel: number;
}

interface ModeInfo {
  id: Activity;
  icon: string;
  name: string;
  tag: string;
  tone: "calm" | "light" | "action";
  blurb: string;
  bullets: string[];
  goal: string;
  keys: [string, string][];
  touch: string;
  art: string;
}

const MODES: ModeInfo[] = [
  {
    id: "flight",
    icon: "🕊️",
    name: "Free Flight",
    tag: "Relaxing",
    tone: "calm",
    blurb: "Fly the sunflower-yellow biplane over Whisker Village. No enemies, no timers.",
    bullets: ["Take off, cruise, loop the lake", "Collect golden rings and fish treats", "Photo mode and Whisker FM radio"],
    goal: "Fly where you like. Chase the golden rings, collect treats and unlock the awards. Nothing can hurt you here.",
    keys: [
      ["Shift / Ctrl", "Throttle up / down"],
      ["W  S", "Nose down / up"],
      ["A  D", "Bank left / right"],
      ["C", "Change camera"],
    ],
    touch: "Left stick steers, the slider is throttle, tap 🐟 for a treat.",
    art: "linear-gradient(160deg,#7fd1ff 0%,#bdf0c0 60%,#ffe58a 100%)",
  },
  {
    id: "road",
    icon: "🚗",
    name: "Road Trip",
    tag: "Relaxing",
    tone: "calm",
    blurb: "Take Milo's roadster along the island roads and find the stamp stops.",
    bullets: ["Cosy driving through the village", "Three stamps to collect", "Swap to the plane any time with E"],
    goal: "Follow the roads to the three stamp stops. Take your time; the village waves back.",
    keys: [
      ["W  S", "Accelerate / reverse"],
      ["A  D", "Steer"],
      ["Space", "Brake"],
      ["E", "Swap car ↔ plane"],
    ],
    touch: "Left stick steers, the buttons accelerate and brake.",
    art: "linear-gradient(160deg,#ffb86b 0%,#ffd98a 55%,#9ad77a 100%)",
  },
  {
    id: "patrol",
    icon: "🎯",
    name: "Sky Patrol",
    tag: "Light action",
    tone: "light",
    blurb: "Three timed waves against the island's clockwork drones. A friendly warm-up.",
    bullets: ["Practice shooting and rockets", "Shields and score, no permanent loss", "Beat your best score"],
    goal: "Shoot down every clockwork drone in each wave before time runs out. Three waves to clear.",
    keys: [
      ["J / Click", "Fire guns"],
      ["N / Right-click", "Homing rocket"],
      ["W  S  A  D", "Steer"],
      ["Shift / Ctrl", "Throttle"],
    ],
    touch: "Tap 🔫 to fire and 🚀 for rockets.",
    art: "linear-gradient(160deg,#6aa8ff 0%,#a98bff 55%,#ffb3d1 100%)",
  },
  {
    id: "race",
    icon: "🏁",
    name: "Air Race",
    tag: "RAF career",
    tone: "light",
    blurb: "Five timed sorties through the gates, from Pilot Officer to Wing Commander. Win bronze, silver and gold.",
    bullets: ["Fly the gate courses against the clock", "Medals unlock the next sortie", "Beat your own best time"],
    goal: "Fly through every gate in order, as fast as you can. Gold means beating the par time. A bronze medal unlocks the next sortie.",
    keys: [
      ["Shift / Ctrl", "Throttle up / down"],
      ["W  S", "Nose down / up"],
      ["A  D", "Bank left / right"],
      ["L", "Landing lights (night sortie)"],
    ],
    touch: "Left stick steers, the slider is throttle. Follow the gold gate and the beam of light.",
    art: "linear-gradient(160deg,#2a5fb8 0%,#e8e8f0 52%,#d71f2a 100%)",
  },
  {
    id: "war",
    icon: "⚔️",
    name: "Black Dog War",
    tag: "Action",
    tone: "action",
    blurb: "Raiders attack the village. Defend it, bomb their estates and shoot down the ALPHA DOG.",
    bullets: ["Random raids and surprise bombers", "Bomb enemy estates and watch them burn", "Upgrade your plane and build defences"],
    goal: "Protect the village from the raids, then fly out and destroy every Black Dog estate. Radar warns you what is coming and from where.",
    keys: [
      ["J / Click", "Machine guns"],
      ["N", "Rocket (1-5 switches type)"],
      ["B", "Drop bomb (fly over a target)"],
      ["Shift / Ctrl", "Throttle"],
      ["W  S  A  D", "Steer"],
    ],
    touch: "Tap 🔫 🚀 💣 buttons; lock-on assists your aim.",
    art: "linear-gradient(160deg,#ff7a4a 0%,#c4202a 55%,#2a1030 100%)",
  },
];

const PIPS: Record<string, [number, number, number]> = { flight: [5, 1, 0], road: [5, 1, 0], patrol: [3, 3, 2], race: [2, 4, 1], war: [1, 5, 5] };
const SCENE: Record<string, [string, string, string]> = {
  flight: ["#5fa9d8", "#3f8f6a", "#ffe58a"],
  road: ["#d98a3f", "#6c9a4a", "#fff1b0"],
  patrol: ["#6d58c8", "#46408f", "#ffd1e8"],
  race: ["#3f6fb8", "#2c4f86", "#ffd36b"],
  war: ["#8a1f2a", "#2a1030", "#ffb36b"],
};
function Scene({ id }: { id: string }) {
  const [a, b, sun] = SCENE[id] ?? SCENE.flight;
  return (
    <svg className="scene" viewBox="0 0 300 120" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <circle cx="232" cy="34" r="17" fill={sun} opacity=".9" />
      <polygon points="0,120 0,78 46,44 84,74 126,36 178,84 214,58 262,86 300,64 300,120" fill={a} opacity=".75" />
      <polygon points="0,120 0,96 38,70 76,98 120,66 168,102 210,80 256,104 300,86 300,120" fill={b} />
      <polygon points="0,120 0,108 60,96 130,110 200,98 300,112 300,120" fill="rgba(0,0,0,.28)" />
    </svg>
  );
}

const KEY = "whisker-wings-play-choice";

export function loadChoice(): PlayChoice {
  const base: PlayChoice = {
    activity: "flight",
    airborne: false,
    time: "morning",
    weather: "clear",
    lockTime: false,
    war: { realm: "island", time: "morning", weather: "clear", difficulty: 1, lockTime: false },
    raceLevel: 0,
  };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...base, ...JSON.parse(raw), war: { ...base.war, ...(JSON.parse(raw).war ?? {}) } };
  } catch {
    /* ignore */
  }
  return base;
}

const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

export function PlayFlow({
  initial,
  pilotExperience,
  best,
  onLaunch,
  onWarRoom,
  onClose,
}: {
  initial: PlayChoice;
  pilotExperience: number;
  best: Record<string, number>;
  onLaunch: (c: PlayChoice) => void;
  onWarRoom: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [c, setC] = useState<PlayChoice>(initial);
  const mode = MODES.find((m) => m.id === c.activity)!;
  const isWar = c.activity === "war";
  const realm = realmMeta(c.war.realm);

  const weathers = useMemo(
    () => WEATHERS.filter((w) => (isWar ? realm.weathers : realmMeta("island").weathers).includes(w.id)),
    [isWar, realm],
  );

  const launch = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(c));
    } catch {
      /* ignore */
    }
    onLaunch(c);
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        e.preventDefault();
        if (step === 2) setStep(1);
        else onClose();
      } else if (e.code === "Enter" && step === 2 && !(e.target as Element)?.closest?.("button,input,select")) {
        launch();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, c, onClose]);

  const pickRealm = (id: RealmId) => {
    const m = realmMeta(id);
    setC((s) => ({ ...s, war: { ...s.war, realm: id, time: m.time, weather: m.weather } }));
  };
  const setTime = (t: TimeId) => setC((s) => ({ ...s, time: t, war: { ...s.war, time: t } }));
  const setWeather = (w: WeatherId) => setC((s) => ({ ...s, weather: w, war: { ...s.war, weather: w } }));
  const setLock = (v: boolean) => setC((s) => ({ ...s, lockTime: v, war: { ...s.war, lockTime: v } }));
  const timeValue = isWar ? c.war.time : c.time;
  const weatherValue = isWar ? c.war.weather : c.weather;
  const lockValue = isWar ? c.war.lockTime : c.lockTime;

  return (
    <div className="pf-root" data-flight-ui>
      <div className="pf-shell">
        <header className="pf-head">
          <button className="pf-back" onClick={() => (step === 2 ? setStep(1) : onClose())} aria-label="Back">
            ← {step === 2 ? "Modes" : "Home"}
          </button>
          <ol className="pf-steps" aria-label="Steps">
            <li className="done">
              <i>✓</i> Play
            </li>
            <li className={step === 1 ? "now" : "done"}>
              <i>{step === 1 ? "2" : "✓"}</i> Choose mode
            </li>
            <li className={step === 2 ? "now" : ""}>
              <i>3</i> Options
            </li>
            <li>
              <i>▶</i> Fly
            </li>
          </ol>
          <span className="pf-spacer" />
        </header>

        {step === 1 && (
          <main className="pf-body">
            <h2 className="pf-title">What would you like to do?</h2>
            <p className="pf-sub">Pick a mode. You can change it later from the pause menu.</p>
            <div className="pf-modes" role="list">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  role="listitem"
                  className={`pf-mode tone-${m.tone}`}
                  aria-pressed={c.activity === m.id}
                  onClick={() => {
                    setC((s) => ({ ...s, activity: m.id }));
                    setStep(2);
                  }}
                  onMouseEnter={() => setC((s) => (s.activity === m.id ? s : { ...s, activity: m.id }))}
                >
                  <div className="pf-art" style={{ background: m.art }}>
                    <Scene id={m.id} />
                    <span className="badge">{m.icon}</span>
                    <em className={`pf-tag tone-${m.tone}`}>{m.tag}</em>
                  </div>
                  <div className="pf-info">
                    <b>{m.name}</b>
                    <div className="pf-pips">
                      {(["Chill", "Skill", "Danger"] as const).map((l, k) => (
                        <div key={l} className={"pf-pip " + (k === 2 ? "danger" : "")}>
                          <span>{l}</span>
                          {[0, 1, 2, 3, 4].map((n) => <i key={n} className={n < (PIPS[m.id] ?? PIPS.flight)[k] ? "on" : ""} />)}
                        </div>
                      ))}
                    </div>
                    {best[m.id] ? <em className="pf-best">Best: {best[m.id]}</em> : null}
                    <p>{m.blurb}</p>
                    <ul>
                      {m.bullets.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                    <span className="pf-go">Choose ▸</span>
                  </div>
                </button>
              ))}
            </div>
          </main>
        )}

        {step === 2 && (
          <main className="pf-body pf-two">
            <section className="pf-opts">
              <div className="pf-modehead" style={{ background: mode.art }}>
                <span>{mode.icon}</span>
                <div>
                  <h2>{mode.name}</h2>
                  <small>{mode.blurb}</small>
                </div>
              </div>

              {isWar && (
                <>
                  <h4>1 · Where do you want to fight?</h4>
                  <div className="pf-realms">
                    {REALMS.map((r) => (
                      <button
                        key={r.id}
                        className="pf-realm"
                        aria-pressed={c.war.realm === r.id}
                        onClick={() => pickRealm(r.id)}
                        style={{ ["--c1" as string]: r.colors[0], ["--c2" as string]: r.colors[1] }}
                      >
                        <div className="pf-realm-art">{r.icon}</div>
                        <b>{r.name}</b>
                        <small>☠ {stars(r.danger)} · 🪙×{r.reward}</small>
                        {best[r.id] ? <small>🏅 {best[r.id].toLocaleString()}</small> : null}
                      </button>
                    ))}
                  </div>
                  <p className="pf-hint">{realm.tagline}</p>
                  <h4>2 · How tough should the Black Dogs be?</h4>
                  <div className="pf-chips">
                    {(
                      [
                        ["🐱 Cadet", "Slow raiders, lots of loot. Best for learning."],
                        ["😼 Ace", "The intended challenge."],
                        ["💀 Hunter", "Fast raiders, heavy bombers, less forgiveness."],
                      ] as const
                    ).map(([label, desc], i) => (
                      <button
                        key={label}
                        aria-pressed={c.war.difficulty === i}
                        title={desc}
                        onClick={() => setC((s) => ({ ...s, war: { ...s.war, difficulty: i as 0 | 1 | 2 } }))}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="pf-hint">
                    {["Slow raiders, lots of loot. Best for learning.", "The intended challenge.", "Fast raiders, heavy bombers, less forgiveness."][c.war.difficulty]}
                  </p>
                </>
              )}

              {c.activity === "race" && (
                <>
                  <h4>Choose your sortie</h4>
                  <p className="pf-hint">Pilot rank · {rankInfo(pilotExperience).title} · {pilotExperience} XP</p>
                  <div className="race-levels">
                    {RACE_LEVELS.map((lv, i) => {
                      const sv = loadRaceSave();
                      const open = raceUnlocked(i, sv);
                      const m = sv.medal[lv.id] ?? 0;
                      return (
                        <button
                          key={lv.id}
                          disabled={!open}
                          aria-pressed={c.raceLevel === i}
                          onClick={() => setC((s) => ({ ...s, raceLevel: i }))}
                        >
                          <i className="race-no" style={{ color: open ? "#fff" : undefined, textShadow: "0 1px 3px #000" }}>{open ? i + 1 : "🔒"}</i>
                          <span>
                            <b>{lv.name}</b>
                            <small>{lv.rank} · {lv.place}</small>
                          </span>
                          <em>{["", "🥉", "🥈", "🥇"][m]} {sv.best[lv.id] ? fmtTime(sv.best[lv.id]) : open ? "no time yet" : "locked"}</em>
                        </button>
                      );
                    })}
                  </div>
                  <p className="pf-hint">{RACE_LEVELS[c.raceLevel]?.briefing}</p>
                </>
              )}

              {c.activity === "flight" && (
                <>
                  <h4>Start</h4>
                  <div className="pf-chips">
                    <button aria-pressed={!c.airborne} onClick={() => setC((s) => ({ ...s, airborne: false }))}>
                      🛫 Runway take-off
                    </button>
                    <button aria-pressed={c.airborne} onClick={() => setC((s) => ({ ...s, airborne: true }))}>
                      ☁️ Already flying
                    </button>
                  </div>
                  <p className="pf-hint">First time? Start on the runway: hold Shift, then pull back with S.</p>
                </>
              )}

              {c.activity !== "race" && (<>
              <h4>{isWar ? "3 · Time of day" : "Time of day"}</h4>
              <div className="pf-chips">
                {TIMES.map((t) => (
                  <button key={t.id} aria-pressed={timeValue === t.id} onClick={() => setTime(t.id as TimeId)}>
                    {t.icon} {t.label}
                  </button>
                ))}
              </div>
              <h4>{isWar ? "4 · Weather" : "Weather"}</h4>
              <div className="pf-chips">
                {weathers.map((w) => (
                  <button key={w.id} aria-pressed={weatherValue === w.id} onClick={() => setWeather(w.id as WeatherId)} title={w.desc}>
                    {w.icon} {w.label}
                  </button>
                ))}
              </div>
              <label className="pf-check">
                <input type="checkbox" checked={lockValue} onChange={(e) => setLock(e.target.checked)} />
                Keep this time of day (otherwise the sun moves while you play)
              </label>
              </>)}
            </section>

            <aside className="pf-brief">
              <h3>🎯 Your goal</h3>
              <p>{isWar && c.war.realm !== "island" ? "Fly in, destroy every Black Dog estate and the COMMAND FORTRESS. Patrols and surprise attacks will hunt you. Radar shows what is around you." : mode.goal}</p>
              <h3>🎮 Controls</h3>
              <ul className="pf-keys">
                {mode.keys.map(([k, v]) => (
                  <li key={k}>
                    <kbd>{k}</kbd>
                    <span>{v}</span>
                  </li>
                ))}
              </ul>
              <p className="pf-touch">📱 {mode.touch}</p>
              {isWar && (
                <div className="pf-tips">
                  <b>Good to know</b>
                  <ul>
                    <li>📡 The radar scope (bottom-left) shows enemies, estates and missiles around you.</li>
                    <li>💣 Fly low and level over a target, then press B. Watch the bomb-cam!</li>
                    <li>🪙 Coins buy upgrades and village defences in the War Room.</li>
                  </ul>
                  <button className="pf-link" onClick={onWarRoom}>
                    🛠 Open Hangar & Village Builder
                  </button>
                </div>
              )}
            </aside>
          </main>
        )}
        {step === 2 && (
          <footer className="pf-foot">
            <span>{mode.icon} {isWar ? realm.name : mode.name}</span>
            <button className={`pf-launch ${isWar ? "war" : ""}`} onClick={launch}>
              {isWar ? "⚔ LAUNCH MISSION" : "▶ LET'S FLY"} <small>Enter</small>
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
