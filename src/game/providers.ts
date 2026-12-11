import type { Source } from "./station";

interface SpotifyPlayer {
  play(): void;
  pause(): void;
  destroy(): void;
  addListener(type: "ready", cb: () => void): void;
  addListener(
    type: "playback_update",
    cb: (event: {
      data: { position: number; isPaused: boolean; isBuffering: boolean };
    }) => void,
  ): void;
}
interface SpotifyAPI {
  createController(
    el: HTMLElement,
    options: { uri: string; width: string; height: number },
    done: (c: SpotifyPlayer) => void,
  ): void;
}
interface TwitchPlayer {
  play(): void;
  pause(): void;
  getCurrentTime(): number;
  enableCaptions(): void;
  addEventListener(name: string, callback: () => void): void;
}
interface TwitchFactory {
  new (elementId: string, options: Record<string, unknown>): TwitchPlayer;
  READY: string;
  PLAYING: string;
  PAUSE: string;
  ENDED: string;
  OFFLINE: string;
  PLAYBACK_BLOCKED: string;
}
declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: SpotifyAPI) => void;
    Twitch?: { Player: TwitchFactory };
  }
}
let nextMountID=0;
let spotify: Promise<SpotifyAPI> | undefined,
  twitch: Promise<TwitchFactory> | undefined;
function script(url: string, ready: (done: () => void) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    const fail = () => {
        clearTimeout(timer);
        el.remove();
        reject(
          Error(
            "Station connection failed. Open the original or try Local Audio.",
          ),
        );
      },
      timer = setTimeout(fail, 20000);
    ready(() => {
      clearTimeout(timer);
      resolve();
    });
    el.async = true;
    el.src = url;
    el.onerror = fail;
    document.head.append(el);
  });
}
let spotifyAPI: SpotifyAPI | undefined;
function loadSpotify() {
  if (!spotify)
    spotify = script("https://open.spotify.com/embed/iframe-api/v1", (done) => {
      window.onSpotifyIframeApiReady = (api) => {
        spotifyAPI = api;
        done();
      };
    })
      .then(() => spotifyAPI!)
      .catch((e) => {
        spotify = undefined;
        throw e;
      });
  return spotify;
}
function loadTwitch() {
  if (window.Twitch?.Player) return Promise.resolve(window.Twitch.Player);
  if (!twitch)
    twitch = new Promise<TwitchFactory>((resolve, reject) => {
      const s = document.createElement("script"),
        fail = () => {
          clearTimeout(t);
          s.remove();
          reject(Error("Twitch could not connect."));
        },
        t = setTimeout(fail, 20000);
      s.onload = () => {
        clearTimeout(t);
        if (window.Twitch?.Player) resolve(window.Twitch.Player);
        else fail();
      };
      s.onerror = fail;
      s.src = "https://player.twitch.tv/js/embed/v1.js";
      document.head.append(s);
    }).catch((e) => {
      twitch = undefined;
      throw e;
    });
  return twitch;
}
export interface StationController {
  play(): void;
  pause(): void;
  time(): number;
}
export function mountProvider(
  source: Source,
  host: HTMLDivElement,
  ready: (p: StationController) => void,
  state: (playing: boolean, caption: string) => void,
  onFail: () => void,
) {
  let current = true,
    destroy = () => {},
    connected = false;
  const mount = document.createElement("div");
  mount.id = "whisker-station-" + (++nextMountID);
  host.replaceChildren(mount);
  const fallback = () => {
    if (current && !connected) {
      current = false;
      destroy();
      host.replaceChildren();
      onFail();
    }
  };
  const wait = setTimeout(fallback, 25000);
  const attach = (p: StationController) => {
    if (current) {
      connected = true;
      clearTimeout(wait);
      ready(p);
    }
  };
  const update = (on: boolean, msg: string) => {
    if (current) state(on, msg);
  };
  if (source.kind === "spotify")
    void loadSpotify()
      .then((api) => {
        if (!current) return;
        api.createController(
          mount,
          {
            uri: "spotify:" + source.id.replace("/", ":"),
            width: "100%",
            height: 200,
          },
          (c) => {
            if (!current) {
              c.destroy();
              return;
            }
            destroy = () => c.destroy();
            let offset = 0,
              received = 0,
              playing = false;
            c.addListener("ready", () =>
              attach({
                play: () => c.play(),
                pause: () => c.pause(),
                time: () =>
                  offset +
                  (playing
                    ? Math.min(2, (performance.now() - received) / 1000)
                    : 0),
              }),
            );
            c.addListener("playback_update", ({ data: d }) => {
              offset = d.position / 1000;
              received = performance.now();
              playing = !d.isPaused && !d.isBuffering;
              update(
                playing,
                playing ? "On air" : d.isBuffering ? "Buffering…" : "Paused",
              );
            });
          },
        );
      })
      .catch(fallback);
  if (source.kind === "twitch")
    void loadTwitch()
      .then((T) => {
        if (!current) return;
        const video = source.id.startsWith("video/"),
          c = new T(mount.id, {
            width: "100%",
            height: 300,
            autoplay: false,
            parent: [location.hostname],
            ...(video
              ? { video: "v" + source.id.slice(6) }
              : { channel: source.id }),
          });
        destroy = () => {
          try {
            c.pause();
          } catch {}
        };
        c.addEventListener(T.READY, () => {
          attach({
            play: () => c.play(),
            pause: () => c.pause(),
            time: () => (video ? c.getCurrentTime() : 0),
          });
          c.enableCaptions();
        });
        for (const [event, on, msg] of [
          [T.PLAYING, true, "On air"],
          [T.PAUSE, false, "Paused"],
          [T.ENDED, false, "Broadcast ended"],
          [T.OFFLINE, false, "Channel offline"],
          [T.PLAYBACK_BLOCKED, false, "Press Play in the Twitch player."],
        ] as const)
          c.addEventListener(event, () => update(on, msg));
      })
      .catch(fallback);
  return () => {
    current = false;
    clearTimeout(wait);
    destroy();
    host.replaceChildren();
  };
}
