import { type ReactNode } from "react";
import type { AchievementInfo, Settings } from "../game/Game";

export function Modal({
  title,
  icon,
  onClose,
  children,
  wide,
}: {
  title: string;
  icon: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: "rgba(6,10,24,0.55)", backdropFilter: "blur(4px)" }}
      onMouseDown={onClose}
    >
      <div
        className={`glass anim-pop flex max-h-[88vh] w-full flex-col overflow-hidden ${wide ? "max-w-5xl" : "max-w-2xl"}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <h2 className="text-2xl font-bold tracking-wide">
            <span className="mr-2">{icon}</span>
            {title}
          </h2>
          <button
            className="btn !px-3 !py-1"
            onClick={onClose}
            aria-label="Close"
          >
            ✕ <span className="ml-1 text-xs opacity-70">Esc</span>
          </button>
        </div>
        <div className="scroll-thin overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}

const K = ({ children }: { children: ReactNode }) => (
  <kbd className="keycap">{children}</kbd>
);
const Row = ({ keys, label }: { keys: ReactNode; label: string }) => (
  <div className="flex items-center justify-between gap-3 border-b border-white/5 py-1.5">
    <span className="text-[0.95rem] text-white/85">{label}</span>
    <span className="flex flex-wrap items-center justify-end">{keys}</span>
  </div>
);
const Sec = ({
  title,
  color,
  children,
}: {
  title: string;
  color: string;
  children: ReactNode;
}) => (
  <div className="rounded-2xl bg-white/5 p-4">
    <h3
      className="mb-2 text-sm font-bold uppercase tracking-[0.2em]"
      style={{ color }}
    >
      {title}
    </h3>
    {children}
  </div>
);
const Or = () => <span className="mx-1 text-xs text-white/40">or</span>;

export function ControlsPanel({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Controls" icon="🎮" onClose={onClose} wide>
      <div className="grid gap-4 md:grid-cols-2">
        <Sec title="Flight" color="#ffd84a">
          <Row
            label="Throttle up / down"
            keys={
              <>
                <K>Shift</K>/<K>Ctrl</K>
                <Or />
                <K>X</K>/<K>Z</K>
              </>
            }
          />
          <Row
            label="Nose down / nose up"
            keys={
              <>
                <K>W</K>/<K>S</K>
                <Or />
                <K>↑</K>/<K>↓</K>
              </>
            }
          />
          <Row
            label="Bank left / right (steer on ground)"
            keys={
              <>
                <K>A</K>/<K>D</K>
                <Or />
                <K>←</K>/<K>→</K>
              </>
            }
          />
          <Row
            label="Rudder left / right"
            keys={
              <>
                <K>Q</K>/<K>E</K>
              </>
            }
          />
          <Row label="Air-brake / wheel brake" keys={<K>Space</K>} />
          <Row label="Flight assist on / off" keys={<K>F</K>} />
          <Row label="Invert pitch" keys={<K>I</K>} />
          <Row label="Return to airfield" keys={<K>Y</K>} />
        </Sec>
        <Sec title="Camera" color="#7fe3ff">
          <Row label="Change camera" keys={<K>C</K>} />
          <Row label="Look back (hold)" keys={<K>V</K>} />
          <Row label="Free look" keys={<K>Mouse drag</K>} />
          <Row label="Zoom" keys={<K>Mouse wheel</K>} />
          <Row label="Hide HUD (photo mode)" keys={<K>U</K>} />
          <Row label="Take a photo" keys={<K>K</K>} />
        </Sec>
        <Sec title="World & Fun" color="#9dffb0">
          <Row label="Meow! 😺" keys={<K>H</K>} />
          <Row label="Plane lights" keys={<K>L</K>} />
          <Row label="Radio station" keys={<K>R</K>} />
          <Row label="Mute game audio" keys={<K>O</K>} />
          <Row label="Flight chart / waypoint" keys={<K>M</K>} />
          <Row label="Swap plane / car on dry ground" keys={<K>E</K>} />
          <Row
            label="Drive / reverse · steer"
            keys={
              <>
                <K>W/S</K> <K>A/D</K>
              </>
            }
          />
          <Row
            label="Boost · Treat"
            keys={
              <>
                <K>G</K> <K>B</K>
              </>
            }
          />
          <Row
            label="Patrol guns · rocket"
            keys={
              <>
                <K>J / LMB</K> <K>N / RMB</K>
              </>
            }
          />
          <Row label="Time of day" keys={<K>T</K>} />
          <Row label="Map size" keys={<K>Tab</K>} />
        </Sec>
        <Sec title="System" color="#ffb3c7">
          <Row
            label="Pause menu"
            keys={
              <>
                <K>Esc</K>
                <Or />
                <K>P</K>
              </>
            }
          />
          <div className="mt-3 rounded-xl bg-black/25 p-3 text-sm leading-relaxed text-white/75">
            <b className="text-[#ffd84a]">Take-off:</b> hold <K>Shift</K> to
            throttle up, roll down the runway, and at ~130 km/h pull back gently
            with <K>S</K>.
            <br />
            <b className="text-[#ffd84a]">Landing:</b> reduce throttle with{" "}
            <K>Ctrl</K>, glide in low and slow, touch down softly on the runway.
            <br />
            <span className="text-white/55">
              Tip: some browsers close the tab on Ctrl+W — use Z / X for
              throttle if that bothers you.
            </span>
          </div>
        </Sec>
      </div>
    </Modal>
  );
}

export function CreditsPanel({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Credits" icon="🐾" onClose={onClose}>
      <div className="space-y-5 text-center">
        <div className="title-gradient text-5xl font-bold tracking-wider">
          WHISKER WINGS
        </div>
        <p className="text-white/70">
          A peaceful flight through a tiny living world.
        </p>
        <div className="rounded-2xl bg-white/5 p-5">
          <div className="text-xs uppercase tracking-[0.3em] text-white/50">
            Created & directed by
          </div>
          <div className="mt-1 text-3xl font-bold text-[#ffd84a]">fadilp5x</div>
          <a
            className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 font-semibold hover:bg-white/20"
            href="https://github.com/fadilp5x"
            target="_blank"
            rel="noreferrer"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 .5A11.5 11.5 0 0 0 .5 12c0 5.1 3.3 9.4 7.9 10.9.6.1.8-.3.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.7 1.3 3.4 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.300-1.300-5.300-5.700 0-1.300.5-2.300 1.200-3.100-.1-.3-.5-1.500.1-3.100 0 0 1-.3 3.200 1.200a11 11 0 0 1 5.800 0C17.200 5.200 18.200 5.500 18.200 5.500c.6 1.600.2 2.800.1 3.100.8.800 1.200 1.800 1.200 3.100 0 4.400-2.700 5.400-5.300 5.700.4.400.8 1.100.8 2.200v3.200c0 .3.2.7.8.6A11.500 11.500 0 0 0 23.500 12 11.500 11.500 0 0 0 12 .5z" />
            </svg>
            github.com/fadilp5x
          </a>
        </div>
        <div className="grid gap-3 text-left text-sm text-white/75 sm:grid-cols-2">
          <div className="rounded-xl bg-white/5 p-4">
            <b className="text-[#7fe3ff]">Engine</b>
            <br />
            Three.js · React · Vite · Tailwind CSS · 100% procedural low-poly
            art
          </div>
          <div className="rounded-xl bg-white/5 p-4">
            <b className="text-[#9dffb0]">Sound</b>
            <br />
            Every engine hum, meow, chime and lo-fi tune is synthesised live
            with WebAudio
          </div>
          <div className="rounded-xl bg-white/5 p-4">
            <b className="text-[#ffb3c7]">Made with</b>
            <br />
            Pure vibes, AI pair-programming and a love for cats ✈️
          </div>
          <div className="rounded-xl bg-white/5 p-4">
            <b className="text-[#ffd84a]">For you</b>
            <br />
            Take a breath. Nothing here can hurt you. Enjoy the flight.
          </div>
        </div>
        <p className="text-xs text-white/40">
          © fadilp5x · Whisker Wings v0.1 — Free Roam
        </p>
      </div>
    </Modal>
  );
}

function Slider({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <div className="mb-1 flex justify-between text-sm">
        <span>{label}</span>
        <span className="text-white/60">{Math.round(value * 100)}%</span>
      </div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </label>
  );
}
function Toggle({
  label,
  desc,
  value,
  onChange,
}: {
  label: string;
  desc: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      className="flex w-full items-center justify-between rounded-xl bg-white/5 px-4 py-3 text-left hover:bg-white/10"
      onClick={() => onChange(!value)}
    >
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="text-xs text-white/55">{desc}</span>
      </span>
      <span
        className={`relative h-6 w-11 rounded-full transition ${value ? "bg-[#ffc91f]" : "bg-white/25"}`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${value ? "left-[22px]" : "left-0.5"}`}
        />
      </span>
    </button>
  );
}

export function SettingsPanel({
  settings,
  onChange,
  onClose,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
}) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) =>
    onChange({ ...settings, [k]: v });
  return (
    <Modal title="Settings" icon="⚙️" onClose={onClose}>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Slider
            label="Master volume"
            value={settings.master}
            onChange={(v) => set("master", v)}
          />
          <Slider
            label="Music"
            value={settings.music}
            onChange={(v) => set("music", v)}
          />
          <Slider
            label="Effects"
            value={settings.sfx}
            onChange={(v) => set("sfx", v)}
          />
        </div>
        <div>
          <div className="mb-2 text-sm font-semibold">Graphics quality</div>
          <div className="grid grid-cols-3 gap-2">
            {(["low", "medium", "high"] as const).map((q) => (
              <button
                key={q}
                className={`btn !text-center capitalize ${settings.quality === q ? "!bg-[#ffc91f] !text-[#3a2a00]" : ""}`}
                onClick={() => set("quality", q)}
              >
                {q}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-white/50">
            Low: no shadows, lower resolution · Medium: balanced · High: sharp
            shadows, full resolution
          </p>
        </div>
        <div>
          <div className="mb-2 text-sm font-semibold">Glow</div>
          <div className="grid grid-cols-3 gap-2">
            {([["off", "Off"], ["soft", "Soft"], ["bloom", "Bloom (beta)"]] as const).map(([g, label]) => (
              <button
                key={g}
                className={`btn !text-center ${(settings.glow ?? "soft") === g ? "!bg-[#ffc91f] !text-[#3a2a00]" : ""}`}
                onClick={() => set("glow", g)}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-white/50">
            Soft: lantern, lamp and ring halos, works everywhere · Bloom (beta): real screen bloom for strong GPUs. If the
            picture turns white or the land vanishes, switch back to Soft.
          </p>
        </div>
        <div className="space-y-2">
          <label className="touch-policy">
            Touch Controls
            <select
              value={settings.touch}
              onChange={(e) =>
                set("touch", e.target.value as Settings["touch"])
              }
            >
              <option value="auto">Auto</option>
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </label>
          <Toggle
            label="Flight assist"
            desc="Auto-level wings, easier turns and stall protection"
            value={settings.assist}
            onChange={(v) => set("assist", v)}
          />
          <Toggle
            label="Invert pitch"
            desc="W pulls up, S pushes down"
            value={settings.invertPitch}
            onChange={(v) => set("invertPitch", v)}
          />
          <Toggle
            label="Camera shake"
            desc="Gentle shake when you bonk into things"
            value={settings.shake}
            onChange={(v) => set("shake", v)}
          />
          <Toggle
            label="On-screen hints"
            desc="Helpful tips about takeoff and landing"
            value={settings.hints}
            onChange={(v) => set("hints", v)}
          />
          <Toggle
            label="Bomb-drop camera"
            desc="Cinematic slow-motion follow-cam when you drop a bomb"
            value={settings.bombCam}
            onChange={(v) => set("bombCam", v)}
          />
        </div>
      </div>
    </Modal>
  );
}

export function AchievementsPanel({
  list,
  onClose,
}: {
  list: AchievementInfo[];
  onClose: () => void;
}) {
  const n = list.filter((a) => a.unlocked).length;
  return (
    <Modal
      title={`Achievements  ${n}/${list.length}`}
      icon="🏆"
      onClose={onClose}
      wide
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((a) => (
          <div
            key={a.id}
            className={`flex items-center gap-3 rounded-2xl p-3 ${a.unlocked ? "bg-[#ffc91f]/20 ring-1 ring-[#ffc91f]/60" : "bg-white/5 opacity-70"}`}
          >
            <div
              className={`flex h-12 w-12 items-center justify-center rounded-xl text-2xl ${a.unlocked ? "bg-[#ffc91f]/30" : "bg-black/30 grayscale"}`}
            >
              {a.unlocked ? a.icon : "🔒"}
            </div>
            <div>
              <div className="font-semibold leading-tight">{a.title}</div>
              <div className="text-xs text-white/60">{a.desc}</div>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
