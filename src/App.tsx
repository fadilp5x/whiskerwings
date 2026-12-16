
import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_SETTINGS,
  Game,
  type Activity,
  type HudData,
  type Settings,
  type ToastMsg,
  type WarLaunch,
} from "./game/Game";
import type { TimeId, WeatherId } from "./game/catalog";
import { Hud, RaceCountdown, RaceResult, Toasts } from "./ui/Hud";
import { RACE_LEVELS } from "./game/race";
import { AchievementsPanel, ControlsPanel, CreditsPanel, SettingsPanel } from "./ui/Panels";
import { Intro, Loading, Menu, Pause } from "./ui/Screens";
import { WhiskerFM } from "./ui/WhiskerFM";
import { FlightChart } from "./ui/FlightChart";
import { TouchControls } from "./ui/TouchControls";
import { WarRoom } from "./ui/WarRoom";
import { PlayFlow, loadChoice, type PlayChoice } from "./ui/PlayFlow";
import { WarOverlay } from "./ui/WarOverlay";
import "./ui/island.css";
import "./ui/war.css";
import "./ui/play.css";
import "./ui/race.css";
import { pilotXp } from "./ui/rank";
import "./ui/arcade.css";

type Phase = "loading" | "intro" | "menu" | "playing";
type PanelName = "controls" | "settings" | "credits" | "achievements" | "chart" | "warroom" | null;
const SETTINGS_KEY = "whisker-wings-settings";

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return DEFAULT_SETTINGS;
}

export default function GameClient() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const settingsRef = useRef<Settings>(loadSettings());
  const [phase, setPhase] = useState<Phase>("loading");
  const [progress, setProgress] = useState(0);
  const [label, setLabel] = useState("Warming up the propeller…");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelName>(null);
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState<HudData | null>(null);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const [fm, setFM] = useState(false);
  const [fade, setFade] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const [settings, setSettings] = useState<Settings>(settingsRef.current);
  const [launching, setLaunching] = useState<string | null>(null);
  const [, setTick] = useState(0);

  // ---- create the game
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let game: Game;
    const timer = setTimeout(() => {
      try {
        game = new Game(canvas, {
          openChart: () => {
            game.setPaused(true);
            setPanel("chart");
          },
          onHud: (h) => setHud(h),
          onToast: (t) => {
            setToasts((l) => [...l.slice(-3), t]);
            setTimeout(() => setToasts((l) => l.filter((x) => x.id !== t.id)), 4000);
          },
          onPausedChange: (p) => setPaused(p),
          onProfile: () => setTick((x) => x + 1),
        });
      } catch (e) {
        setError("Your browser couldn't start WebGL. Try a recent Chrome, Edge, Firefox or Safari with hardware acceleration enabled.");
        console.error(e);
        return;
      }
      gameRef.current = game;
      if (location.search.includes("debug")) (window as unknown as { __ww?: Game }).__ww = game;
      Object.assign(window, { __island: game });
      game.applySettings(settingsRef.current);
      game
        .init((p, l) => {
          if (cancelled) return;
          setProgress(p);
          setLabel(l);
        })
        .then(() => {
          if (!cancelled) setReady(true);
        })
        .catch((e) => {
          console.error(e);
          if (!cancelled) setError("Something went wrong while building the world: " + (e?.message ?? e));
        });
    }, 0);
    return () => {
      clearTimeout(timer);
      cancelled = true;
      game?.dispose();
      gameRef.current = null;
    };
  }, []);

  // ---- phase transitions
  const onStart = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    g.startAudio();
    g.setMode("intro");
    setPhase("intro");
  }, []);
  const onIntroDone = useCallback(() => {
    gameRef.current?.setMode("menu");
    setPhase("menu");
  }, []);
  const [flow, setFlow] = useState(false);
  const busyRef = useRef(false);
  const onPlay = useCallback((air: boolean, activity: Activity, opts?: { time?: TimeId; weather?: WeatherId; lockTime?: boolean }) => {
    const g = gameRef.current;
    if (!g || busyRef.current) return;
    busyRef.current = true;
    g.click();
    setFade(true);
    setTimeout(() => {
      g.startPlay(air, activity, opts);
      canvasRef.current?.focus();
      setPhase("playing");
      setPanel(null);
      setShowKeys(true);
      setTimeout(() => setShowKeys(false), 24000);
      setFade(false);
      busyRef.current = false;
    }, 600);
  }, []);

  const startWar = useCallback(async (cfg: WarLaunch) => {
    const g = gameRef.current;
    if (!g || busyRef.current) return;
    busyRef.current = true;
    g.click();
    g.startAudio();
    setPanel(null);
    setLaunching(g.realmReady(cfg.realm) ? "Scrambling the squadron…" : "Forging a brand-new world…");
    try {
      await new Promise((r) => setTimeout(r, 60));
      g.setPaused(false);
      await g.launchWar(cfg, (l) => setLaunching(l));
      canvasRef.current?.focus();
      setPhase("playing");
      setPaused(false);
      setFM(false);
    } catch (e) {
      console.error(e);
      setError("Could not build that world: " + ((e as Error)?.message ?? e));
    }
    setLaunching(null);
    busyRef.current = false;
  }, []);

  const openPanel = useCallback((p: PanelName) => {
    gameRef.current?.click();
    setPanel(p);
  }, []);
  const openWarRoom = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    g.click();
    if (g.mode === "play") g.setPaused(true);
    setPanel("warroom");
  }, []);
  const closeWarRoom = useCallback(() => {
    setPanel(null);
    const g = gameRef.current;
    if (g && g.mode === "play") {
      g.setPaused(false);
      canvasRef.current?.focus();
    }
  }, []);
  const toMenu = useCallback(() => {
    setFlow(false);
    gameRef.current?.returnToMenu();
    setPhase("menu");
    setFM(false);
    setPaused(false);
    setHud(null);
  }, []);
  const attachMap = useCallback((c: HTMLCanvasElement | null) => gameRef.current?.attachMinimap(c), []);

  const closeChart = useCallback(() => {
    setPanel(null);
    gameRef.current?.setPaused(false);
    canvasRef.current?.focus();
  }, []);
  // ---- Esc handling while paused / in panels
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (panel === "chart" && (e.code === "KeyM" || e.code === "Escape")) {
        closeChart();
        return;
      }
      if (panel === "warroom") return;
      if ((e.target as Element)?.closest?.("[data-flight-ui]")) return;
      if (e.code === "Escape" || (e.code === "KeyP" && paused)) {
        if (panel) setPanel(null);
        else if (paused) gameRef.current?.setPaused(false);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [panel, paused, closeChart]);

  const changeSettings = (s: Settings) => {
    setSettings(s);
    settingsRef.current = s;
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    } catch {
      /* ignore */
    }
    gameRef.current?.applySettings(s);
  };

  const cycleTouch = () =>
    changeSettings({
      ...settings,
      touch: settings.touch === "auto" ? "on" : settings.touch === "on" ? "off" : "auto",
    });
  const ach = gameRef.current?.achievements() ?? [];
  const unlocked = ach.filter((a) => a.unlocked).length;
  const game = gameRef.current;

  return (
    <>
      <canvas id="game" ref={canvasRef} tabIndex={0} aria-label="Whisker Wings: Black Dog War game" />

      {phase === "loading" && <Loading progress={progress} label={label} ready={ready} error={error} onStart={onStart} />}
      {phase === "intro" && <Intro onDone={onIntroDone} />}
      {phase === "menu" && !panel && !flow && (
        <Menu onPlay={() => { gameRef.current?.click(); setFlow(true); }} onPanel={openPanel} onWar={openWarRoom} unlocked={unlocked} total={ach.length} profile={game?.profile} />
      )}
      {phase === "menu" && !panel && flow && game && (
        <PlayFlow
          initial={loadChoice()}
          best={game.profile.best}
          pilotExperience={pilotXp(game.profile, unlocked)}
          onClose={() => setFlow(false)}
          onWarRoom={openWarRoom}
          onLaunch={(c: PlayChoice) => {
            setFlow(false);
            if (c.activity === "war") void startWar(c.war);
            else if (c.activity === "race") {
              if (gameRef.current) gameRef.current.raceLevel = c.raceLevel;
              onPlay(true, "race");
            } else onPlay(c.airborne, c.activity, { time: c.time, weather: c.weather, lockTime: c.lockTime });
          }}
        />
      )}

      {phase === "playing" && hud && (
        <Hud
          h={hud}
          attachMap={attachMap}
          openChart={() => {
            gameRef.current?.setPaused(true);
            setPanel("chart");
          }}
          showKeys={showKeys && !paused && hud.activity === "flight"}
        />
      )}
      {phase === "playing" && hud && game && (
        <>
          {hud.activity === "war" && !hud.hudHidden && (
            <WarOverlay
              h={hud}
              game={game}
              onWarRoom={openWarRoom}
              onAgain={() => void startWar(game.warCfg)}
              onMenu={toMenu}
            />
          )}
          {!paused && !hud.hudHidden && (
            <nav data-flight-ui className="island-tools" aria-label="Flight deck">
              <select
                aria-label="Activity"
                value={hud.activity}
                onChange={(e) => {
                  game.switchActivity(e.target.value as Activity);
                  canvasRef.current?.focus();
                }}
              >
                <option value="war">Black Dog War</option>
                <option value="flight">Free Flight</option>
                <option value="road">Road Trip</option>
                <option value="patrol">Sky Patrol</option>
                <option value="race">Air Race</option>
              </select>
              <button onClick={openWarRoom}>⚔ War Room</button>
              <button
                aria-pressed={fm}
                onClick={() => {
                  setFM(!fm);
                  canvasRef.current?.focus();
                }}
              >
                FM
              </button>
              <button
                aria-label="Export postcard"
                onClick={() => {
                  game.postcard();
                  canvasRef.current?.focus();
                }}
              >
                Photo
              </button>
              <button
                aria-label={"Touch controls: " + settings.touch}
                onClick={() => {
                  cycleTouch();
                  canvasRef.current?.focus();
                }}
              >
                Touch · {settings.touch}
              </button>
              <button aria-label="Pause game" onClick={() => game.setPaused(true)}>
                Ⅱ
              </button>
            </nav>
          )}
          {!paused && (
            <TouchControls input={game.input.touch} policy={settings.touch} throttle={hud.throttle} activity={hud.activity} />
          )}
          {fm && (
            <div hidden={paused}>
              <WhiskerFM game={game} close={() => setFM(false)} />
            </div>
          )}
          {hud.activity === "patrol" && hud.result && !paused && (
            <div className="patrol-result">
              <strong>{hud.result}</strong>
              <span>
                {hud.patrolScore} points · Best {hud.best}
              </span>
              <button onClick={() => game.switchActivity("patrol")}>Fly again</button>
              <button onClick={() => game.switchActivity("flight")}>Return to Free Flight</button>
            </div>
          )}
          {hud.activity === "race" && hud.race && !paused && (
            <>
              <RaceCountdown r={hud.race} />
              <RaceResult
                r={hud.race}
                hasNext={hud.race.level < RACE_LEVELS.length - 1}
                onRetry={() => game.startRace(hud.race!.level)}
                onNext={() => game.startRace(hud.race!.level + 1)}
                onMenu={() => game.switchActivity("flight")}
              />
            </>
          )}
          {panel === "chart" && <FlightChart game={game} onClose={closeChart} />}
        </>
      )}
      {phase === "playing" && <Toasts toasts={toasts} />}
      {phase === "playing" && paused && !panel && (
        <Pause
          cycleTouch={cycleTouch}
          touchPolicy={settings.touch}
          onResume={() => gameRef.current?.setPaused(false)}
          onPanel={openPanel}
          onWarRoom={openWarRoom}
          onMenu={toMenu}
        />
      )}

      {panel === "warroom" && game && (
        <WarRoom
          game={game}
          inGame={phase === "playing"}
          onClose={closeWarRoom}
          onLaunch={(cfg) => void startWar(cfg)}
        />
      )}
      {panel === "controls" && <ControlsPanel onClose={() => setPanel(null)} />}
      {panel === "credits" && <CreditsPanel onClose={() => setPanel(null)} />}
      {panel === "settings" && <SettingsPanel settings={settings} onChange={changeSettings} onClose={() => setPanel(null)} />}
      {panel === "achievements" && <AchievementsPanel list={ach} onClose={() => setPanel(null)} />}

      {launching && (
        <div className="war-launch-overlay">
          <div className="spin">🐕‍🦺</div>
          <h2 className="text-2xl font-bold tracking-widest">{launching}</h2>
          <p>Fuelling planes · arming rockets · waking the Black Dogs…</p>
        </div>
      )}

      <div
        className="pointer-events-none fixed inset-0 z-[60] bg-black transition-opacity duration-500"
        style={{ opacity: fade ? 1 : 0 }}
      />
    </>
  );
}
