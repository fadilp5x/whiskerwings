import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointer,
} from "react";
import type { Game } from "../game/Game";
import {
  DEFAULT_VIDEO,
  FILE_MESSAGE,
  parseCaptions,
  parseSource,
  youtubeAPI,
  ytError,
  type Cue,
  type Source,
  type YTPlayer,
} from "../game/station";

import { mountProvider, type StationController } from "../game/providers";
type Local = { kind: "local"; id: string; url: string };
import {QuranReader} from "./QuranReader";
const QURAN_VIDEO="https://www.youtube.com/watch?v=JnvWYDDxFuA";
type Station = Source | Local | {kind:"quran";id:string;url:string};
const corners = [
  "Bottom left",
  "Bottom right",
  "Top left",
  "Top right",
] as const;
const chapters = [
  [0, "Intro"],
  [130, "Chaotic Hearts"],
  [229, "Ruthless Carnage"],
  [946, "Calm Closure"],
] as const;
function clock(t: number) {
  return Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
}
function prefs() {
  try {
    return JSON.parse(localStorage.getItem("ww-island-fm") || "{}");
  } catch {
    return {};
  }
}

export function WhiskerFM({ game, close }: { game: Game; close: () => void }) {
  const [url, setURL] = useState(DEFAULT_VIDEO),
    [source, setSource] = useState<Station>(() => parseSource(DEFAULT_VIDEO)),
    [revision, reload] = useState(0);
  const [status, setStatus] = useState("Connecting…"),
    [ready, setReady] = useState(false),
    [playing, setPlaying] = useState(false),
    [title, setTitle] = useState("Whisker FM");
  const [corner, setCorner] = useState<string>(
      () => (prefs().corner && prefs().corner !== "Top right" ? prefs().corner : corners[0]),
    ),
    [mini, setMini] = useState<boolean>(() => prefs().mini === true),
    [pos, setPos] = useState<{ x: number; y: number } | null>(null),
    [tune, setTune] = useState(false),
    [lock, setLock] = useState(false);
  const [ticker, setTicker] = useState(true),
    [cues, setCues] = useState<Cue[]>([]),
    [paste, setPaste] = useState(""),
    [time, setTime] = useState(0),
    [cueInfo, setCueInfo] = useState("");
  const provider = useRef<StationController | null>(null),
    [fallback, setFallback] = useState(false);
  const shell = useRef<HTMLElement>(null),
    holder = useRef<HTMLDivElement>(null),
    yt = useRef<YTPlayer | null>(null),
    audio = useRef<HTMLAudioElement>(null),
    drag = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const focusGame = () =>
    document.getElementById("game")?.focus({ preventScroll: true });
  useEffect(() => {
    try {
      localStorage.setItem("ww-island-fm", JSON.stringify({ corner, mini }));
    } catch {}
  }, [corner, mini]);
  useEffect(() => {
    const resize = () => setPos(null);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    setFallback(false);
    setTime(0);
    setPlaying(false);
    setReady(false);
    setCues([]);
    setCueInfo("");
    setPaste("");
    setTitle(
      source.kind === "local"
        ? source.id
        : source.kind === "youtube" && source.id === "aqz-KE-bpKQ"
          ? "Big Buck Bunny"
          : "Whisker FM",
    );
    let release = () => {};
    let current = true;
    let player: YTPlayer | undefined;
    const host = holder.current;
    const running = (on: boolean) => {
      if (!current) return;
      setPlaying(on);
      game.audio.setFM(on);
    };
    if (source.kind === "youtube") {
      if (location.protocol === "file:") {
        setStatus(FILE_MESSAGE);
      } else {
        setStatus("Connecting to YouTube…");
        youtubeAPI()
          .then((api) => {
            if (!current || !host) return;
            // The API replaces this empty div with its own iframe.
            const mount = document.createElement("div");
            host.replaceChildren(mount);
            player = new api.Player(mount, {
              host: "https://www.youtube.com",
              videoId: source.id,
              width: "100%",
              height: "100%",
              playerVars: {
                playsinline: 1,
                rel: 0,
                modestbranding: 1,
                cc_load_policy: 1,
                origin: window.location.origin,
              },
              events: {
                onReady: ({ target }) => {
                  if (!current) return;
                  target.getIframe().referrerPolicy =
                    "strict-origin-when-cross-origin";
                  setReady(true);
                  setTitle(target.getVideoData?.().title || "YouTube");
                  setStatus("Station ready. Press Play.");
                },
                onStateChange: ({ data, target }) => {
                  if (!current) return;
                  running(data === 1);
                  if (data === 1) {
                    setTitle(target.getVideoData?.().title || "YouTube");
                    setStatus("On air");
                  } else if (data === 3) setStatus("Buffering…");
                  else if (data === 2 || data === 0)
                    setStatus(data === 2 ? "Paused" : "Track finished");
                },
                onError: (e) => {
                  if (current) {
                    running(false);
                    setReady(false);
                    setStatus(ytError(e.data));
                  }
                },
                onAutoplayBlocked: () => {
                  if (current)
                    setStatus("Tap Play in the video to start audio.");
                },
              },
            });
            yt.current = player;
            player.getIframe().referrerPolicy =
              "strict-origin-when-cross-origin";
          })
          .catch((e) => {
            if (current) setStatus(e.message);
          });
      }
    } else if (source.kind === "quran") {setStatus("");} else if (source.kind === "local") {
      setReady(true);
      setStatus("Local audio ready. Press Play.");
    } else if (location.protocol === "file:") {
      setStatus(
        "Use localhost or HTTPS for online stations, or choose Local Audio.",
      );
    } else if (source.id.startsWith("clip/")) {
      setFallback(true);
      setStatus("Use the clip’s own playback controls.");
    } else if (host) {
      setStatus("Connecting to " + source.kind + "…");
      release = mountProvider(
        source,
        host,
        (p) => {
          provider.current = p;
          setReady(true);
          setTitle(source.kind === "twitch" ? source.id : "Spotify");
          setStatus("Station ready. Press Play.");
        },
        (on, msg) => {
          running(on);
          setStatus(msg);
        },
        () => {
          setFallback(true);
          setStatus("Use the station’s own playback controls.");
        },
      );
    }
    return () => {
      current = false;
      release();
      provider.current = null;
      game.audio.setFM(false);
      yt.current = null;
      try {
        player?.destroy();
      } catch {}
      host?.replaceChildren();
      if (source.kind === "local") URL.revokeObjectURL(source.url);
    };
  }, [source, revision, game]);
  useEffect(() => {
    const t = setInterval(() => {
      let n = 0;
      try {
        n =
          yt.current?.getCurrentTime?.() ||
          audio.current?.currentTime ||
          provider.current?.time() ||
          0;
      } catch {}
      setTime(n);
    }, 250);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (status !== "Buffering…") return;
    const t = setTimeout(
      () =>
        setStatus(
          "Still buffering. Retry the station, open the original, or choose Local Audio.",
        ),
      12000,
    );
    return () => clearTimeout(t);
  }, [status]);
  const tuneStation = () => {
    try {
      setSource(parseSource(url));
      setTune(false);
    } catch (e) {
      setStatus((e as Error).message);
    }
  };
  function playback() {
    if (source.kind === "youtube") {
      if (playing) yt.current?.pauseVideo();
      else yt.current?.playVideo();
    }
    if (source.kind === "local") {
      if (!audio.current) return;
      if (playing) audio.current.pause();
      else
        void audio.current
          .play()
          .catch(() => setStatus("This audio file could not be played."));
    }
    if (provider.current) {
      if (playing) provider.current.pause();
      else provider.current.play();
    }
    focusGame();
  }
  const loadCues = (s: string) => {
    try {
      const c = parseCaptions(s);
      setCues(c);
      setCueInfo(c.length + " timed captions loaded.");
    } catch (e) {
      setCueInfo((e as Error).message);
    }
  };
  const pointerDown = (e: ReactPointer<HTMLElement>) => {
    const r = shell.current!.getBoundingClientRect();
    drag.current = {
      id: e.pointerId,
      dx: e.clientX - r.left,
      dy: e.clientY - r.top,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const pointerMove = (e: ReactPointer<HTMLElement>) => {
    const d = drag.current;
    if (d?.id !== e.pointerId) return;
    const s = shell.current!;
    setPos({
      x: Math.max(0, Math.min(innerWidth - s.offsetWidth, e.clientX - d.dx)),
      y: Math.max(0, Math.min(innerHeight - 40, e.clientY - d.dy)),
    });
  };
  const activeCue = cues.find((c) => c.start <= time && time < c.end)?.text;
  const chapter =
    source.kind === "youtube" && source.id === "WPIjTDY1xsk"
      ? [...chapters].reverse().find((c) => c[0] <= time)?.[1]
      : undefined;
  return (
    <>
      {ticker && (playing || time > 0) && (
        <div className="fm-ticker">
          <small>WHISKER FM · {clock(time)}</small>
          <strong>{activeCue || chapter || title}</strong>
        </div>
      )}
      <aside
        data-flight-ui
        className={
          "island-fm " + (mini ? "fm-mini " : "") + (tune ? "tuning" : "")
        }
        data-source={source.kind}
        data-corner={corner}
        ref={shell}
        style={
          pos
            ? { top: pos.y, left: pos.x, right: "auto", bottom: "auto" }
            : undefined
        }
        onPointerDownCapture={() => game.input.down.clear()}
        onClick={(e) => {
          if ((e.target as Element).closest("button") && e.detail > 0)
            focusGame();
        }}
        onPointerLeave={() => {
          if (document.activeElement?.tagName === "IFRAME") focusGame();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            close();
            focusGame();
          }
        }}
      >
        <header>
          <strong
            onPointerDown={pointerDown}
            onPointerMove={pointerMove}
            onLostPointerCapture={() => (drag.current = null)}
          >
            Whisker FM
          </strong>
          <button onClick={() => setMini(!mini)}>
            {mini ? "Mini TV" : "Radio bar"}
          </button>
          <button onClick={() => setTune(!tune)}>Tune</button>
          <button
            aria-label="Close Whisker FM"
            onClick={() => {
              close();
              focusGame();
            }}
          >
            ×
          </button>
        </header>
        <nav aria-label="Radio presets"><button onClick={()=>{setURL(DEFAULT_VIDEO);setSource(parseSource(DEFAULT_VIDEO));setTune(false)}}>Music</button><button onClick={()=>{setURL(QURAN_VIDEO);setSource(parseSource(QURAN_VIDEO));setTune(false)}}>Listen to Quran</button><button onClick={()=>{setSource({kind:"quran",id:"Ayah player",url:""});setTune(false)}}>Arabic + English ayahs</button></nav>
        {source.kind==="quran"&&<QuranReader engine={game.audio}/>}
        {source.kind !== "local" && source.kind !== "quran" && (
          <div
            hidden={fallback}
            ref={holder}
            className={"fm-screen " + (lock ? "locked" : "")}
          />
        )}
        {fallback && source.kind !== "local" && source.kind !== "quran" && (
          <iframe
            key={source.url}
            className={"fm-screen " + (lock ? "locked" : "")}
            title={source.kind + " player"}
            src={source.embed}
            referrerPolicy="strict-origin-when-cross-origin"
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          />
        )}
        {source.kind === "local" && (
          <audio
            ref={audio}
            src={source.url}
            preload="metadata"
            controls={!mini}
            onPlay={() => {
              setPlaying(true);
              game.audio.setFM(true);
              setStatus("On air");
            }}
            onPause={() => {
              setPlaying(false);
              game.audio.setFM(false);
              setStatus("Paused");
            }}
            onEnded={() => {
              setPlaying(false);
              game.audio.setFM(false);
              setStatus("Track finished");
            }}
            onError={() => setStatus("Unsupported or unreadable audio file.")}
          />
        )}
        <div className="fm-now">
          {!fallback && source.kind!=="quran" && (
            <button
              aria-label={playing ? "Pause station" : "Play station"}
              disabled={!ready}
              onClick={playback}
            >
              {playing ? "Pause" : "Play"}
            </button>
          )}
          <span>{mini && playing ? title : status}</span>
        </div>

        {tune && (
          <div className="fm-settings">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                tuneStation();
              }}
            >
              <label>
                Station link
                <input
                  value={url}
                  onChange={(e) => setURL(e.target.value)}
                  type="url"
                  placeholder="YouTube, Spotify or Twitch"
                />
              </label>
              <button>Load station</button>
            </form>
            <label>
              Local Audio · MP3 / WAV / OGG
              <input
                type="file"
                accept="audio/*,.mp3,.wav,.ogg"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setSource({
                      kind: "local",
                      id: f.name,
                      url: URL.createObjectURL(f),
                    });
                    setTune(false);
                  }
                }}
              />
            </label>
            <label>
              Corner
              <select
                value={corner}
                onChange={(e) => {
                  setCorner(e.target.value);
                  setPos(null);
                }}
              >
                {corners.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={ticker}
                onChange={(e) => setTicker(e.target.checked)}
              />{" "}
              Radio ticker
            </label>
            <label>
              <input
                type="checkbox"
                checked={lock}
                onChange={(e) => setLock(e.target.checked)}
              />{" "}
              Click through video
            </label>
            {(source.kind !== "twitch" || source.id.startsWith("video/")) && (
              <details>
                <summary>Timed captions</summary>
                <label>
                  SRT / VTT / JSON
                  <input
                    type="file"
                    accept=".srt,.vtt,.json"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) loadCues(await f.text());
                    }}
                  />
                </label>
                <textarea
                  aria-label="Timestamped transcript"
                  placeholder="Paste a timed transcript"
                  value={paste}
                  onChange={(e) => setPaste(e.target.value)}
                />
                <button onClick={() => loadCues(paste)}>Use captions</button>
                <small>{cueInfo}</small>
              </details>
            )}
            {source.kind !== "local" && source.kind !== "quran" && (
              <button onClick={() => reload((n) => n + 1)}>
                Reconnect player
              </button>
            )}
          </div>
        )}
        {source.kind !== "local" && source.kind !== "quran" && (
          <a href={source.url} target="_blank" rel="noopener">
            Open original ↗
          </a>
        )}
      </aside>
    </>
  );
}
