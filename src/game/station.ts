export const DEFAULT_VIDEO = "https://www.youtube.com/watch?v=eJw625yYmH4&list=RDeJw625yYmH4&start_radio=1";
export type Source = {
  kind: "youtube" | "spotify" | "twitch";
  id: string;
  url: string;
  embed?: string;
};
export function parseSource(raw: string): Source {
  const u = new URL(raw.trim()),
    host = u.hostname.toLowerCase().replace(/^www\./, ""),
    parts = u.pathname.split("/").filter(Boolean);
  if (u.protocol !== "https:" && u.protocol !== "http:")
    throw Error("Paste an HTTPS media link.");
  if (
    [
      "youtube.com",
      "m.youtube.com",
      "youtu.be",
      "youtube-nocookie.com",
    ].includes(host)
  ) {
    const id =
      host === "youtu.be"
        ? parts[0]
        : parts[0] === "watch"
          ? u.searchParams.get("v")
          : ["shorts", "live", "embed"].includes(parts[0])
            ? parts[1]
            : null;
    if (id && /^[\w-]{11}$/.test(id))
      return {
        kind: "youtube",
        id,
        url: "https://www.youtube.com/watch?v=" + id,
      };
  }
  if (host === "open.spotify.com") {
    if (parts[0]?.startsWith("intl-")) parts.shift();
    if (parts[0] === "embed") parts.shift();
    if (
      ["track", "episode", "album", "playlist", "show"].includes(parts[0]) &&
      /^[A-Za-z0-9]{22}$/.test(parts[1] || "")
    ) {
      const id = parts.slice(0, 2).join("/");
      return {
        kind: "spotify",
        id,
        url: "https://open.spotify.com/" + id,
        embed: "https://open.spotify.com/embed/" + id + "?theme=0",
      };
    }
  }
  if (host === "twitch.tv" && parts[0] === "videos" && /^\d+$/.test(parts[1]))
    return {
      kind: "twitch",
      id: "video/" + parts[1],
      url: "https://www.twitch.tv/videos/" + parts[1],
      embed:
        "https://player.twitch.tv/?autoplay=false&video=v" +
        parts[1] +
        "&parent=" +
        encodeURIComponent(location.hostname),
    };
  const clip =
    host === "clips.twitch.tv"
      ? parts[0]
      : host === "twitch.tv" && parts[1] === "clip"
        ? parts[2]
        : null;
  if (clip && /^[\w-]+$/.test(clip))
    return {
      kind: "twitch",
      id: "clip/" + clip,
      url: "https://clips.twitch.tv/" + clip,
      embed:
        "https://clips.twitch.tv/embed?autoplay=false&clip=" +
        clip +
        "&parent=" +
        encodeURIComponent(location.hostname),
    };
  if (
    host === "twitch.tv" &&
    parts.length === 1 &&
    /^[a-zA-Z0-9_]{1,25}$/.test(parts[0])
  )
    return {
      kind: "twitch",
      id: parts[0],
      url: "https://www.twitch.tv/" + parts[0],
      embed:
        "https://player.twitch.tv/?autoplay=false&channel=" +
        encodeURIComponent(parts[0]) +
        "&parent=" +
        encodeURIComponent(location.hostname),
    };
  throw Error(
    "Use a YouTube video or livestream, Spotify item, or Twitch channel link.",
  );
}
export interface Cue {
  start: number;
  end: number;
  text: string;
}
function seconds(s: string) {
  return s
    .replace(",", ".")
    .split(":")
    .reduce((n, t) => n * 60 + Number(t), 0);
}
export function parseCaptions(raw: string): Cue[] {
  const s = raw.trim().replace(/^\uFEFF/, "");
  let cues: Cue[] = [];
  if (/^[\[{]/.test(s)) {
    const d = JSON.parse(s),
      list = Array.isArray(d) ? d : d.captions;
    if (!Array.isArray(list)) throw Error("Use a captions array.");
    cues = list.map((c) => ({
      start: Number(c.start),
      end: Number(c.end ?? Number(c.start) + Number(c.duration)),
      text: String(c.text || ""),
    }));
  } else
    for (const block of s.replace(/\r/g, "").split(/\n\s*\n/)) {
      const lines = block.split("\n"),
        i = lines.findIndex((l) => l.includes("-->"));
      if (i < 0) continue;
      const pair = lines[i].match(/([\d:]+[.,]\d+)\s*-->\s*([\d:]+[.,]\d+)/);
      if (pair)
        cues.push({
          start: seconds(pair[1]),
          end: seconds(pair[2]),
          text: lines
            .slice(i + 1)
            .join(" ")
            .replace(/<[^>]*>/g, ""),
        });
    }
  cues = cues
    .filter(
      (c) =>
        Number.isFinite(c.start) &&
        Number.isFinite(c.end) &&
        c.end > c.start &&
        c.text,
    )
    .sort((a, b) => a.start - b.start);
  if (!cues.length)
    throw Error("No timed cues found. Use SRT, WebVTT or timed JSON.");
  return cues;
}
export interface YTPlayer {
  getIframe(): HTMLIFrameElement;
  getCurrentTime(): number;
  getVideoData?(): { title: string };
  playVideo(): void;
  pauseVideo(): void;
  destroy(): void;
  seekTo(s: number, allow: boolean): void;
  getPlayerState(): number;
}
interface PlayerOptions {
  host: string;
  videoId: string;
  width: string;
  height: string;
  playerVars: Record<string, string | number>;
  events: {
    onReady(e: { target: YTPlayer }): void;
    onStateChange(e: { data: number; target: YTPlayer }): void;
    onError(e: { data: number }): void;
    onAutoplayBlocked(): void;
  };
}
type API = { Player: new (el: HTMLElement, ops: PlayerOptions) => YTPlayer };
declare global {
  interface Window {
    YT?: API;
    onYouTubeIframeAPIReady?: () => void;
  }
}
let promise: Promise<API> | undefined;
export function youtubeAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!promise)
    promise = new Promise<API>((resolve, reject) => {
      const s = document.createElement("script"),
        prior = window.onYouTubeIframeAPIReady;
      const fail = () => {
        clearTimeout(timer);
        s.remove();
        promise = undefined;
        window.onYouTubeIframeAPIReady = prior;
        reject(
          Error(
            "YouTube could not connect. Retry the station or choose Local Audio.",
          ),
        );
      };
      const timer = window.setTimeout(fail, 25000);
      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timer);
        prior?.();
        if (window.YT?.Player) resolve(window.YT);
        else fail();
      };
      s.onerror = fail;
      s.src = "https://www.youtube.com/iframe_api";
      s.referrerPolicy = "strict-origin-when-cross-origin";
      document.head.append(s);
    });
  return promise;
}
export const FILE_MESSAGE =
  "YouTube embeds require running on http://localhost or HTTPS (not file://). Use Local Audio or run via dev server / hosted URL.";
export function ytError(code: number) {
  if (code === 101 || code === 150)
    return "This video's owner disabled embedding. Paste another YouTube link or open it in a new tab.";
  if (code === 153 || location.protocol === "file:") return FILE_MESSAGE;
  return (
    (
      {
        2: "Invalid video ID.",
        5: "This browser could not play this video.",
        100: "This video is private or unavailable.",
      } as Record<number, string>
    )[code] || "YouTube playback failed (code " + code + ")."
  );
}
