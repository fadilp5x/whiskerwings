import * as THREE from "three";
import { groundAt } from "./terrain";
import { glowState } from "./glowState";
import { playerId } from "./catalog";

/**
 * Air Race career: gate courses over the island, RAF-flavoured briefings, bronze/silver/gold medals.
 * Pure gameplay layer: it never touches the flight model, it only watches the plane's position.
 */

export type Medal = 0 | 1 | 2 | 3; // none, bronze, silver, gold

export interface RaceLevel {
  id: string;
  name: string;
  rank: string;
  place: string;
  briefing: string;
  /** time of day, 0..1 (see world.tod) */
  tod: number;
  start: { x: number; z: number; agl: number };
  /** x, z, metres above ground */
  gates: [number, number, number][];
  night?: boolean;
}

const circle = (r: number, n: number, a0: number, skipTo?: Record<number, [number, number]>): [number, number, number][] =>
  Array.from({ length: n }, (_, k) => {
    const a = a0 + (k / n) * Math.PI * 2;
    const o = skipTo?.[k];
    return [o ? o[0] : Math.cos(a) * r, o ? o[1] : Math.sin(a) * r, 55] as [number, number, number];
  });

export const RACE_LEVELS: RaceLevel[] = [
  {
    id: "r1",
    name: "First Sortie",
    rank: "Pilot Officer",
    place: "Whisker Hill Airfield",
    briefing: "Welcome to Whisker Hill, Pilot Officer. A gentle lap over the village to warm the engine. Keep the nose level and the gates in sight.",
    tod: 0.34,
    start: { x: -560, z: 0, agl: 40 },
    gates: [[-250, 10, 50], [0, -150, 62], [200, -70, 60], [330, 160, 62], [180, 320, 60], [-40, 200, 56], [-250, 40, 46], [-420, 0, 28]],
  },
  {
    id: "r2",
    name: "Windmill Run",
    rank: "Flying Officer",
    place: "Pasture Field",
    briefing: "Flying Officer, the farmers want their post delivered by dusk. Out past the pasture, round the windmill and home again. Mind the sails.",
    tod: 0.7,
    start: { x: -520, z: 60, agl: 45 },
    gates: [[-210, 190, 55], [-60, 400, 50], [20, 520, 55], [90, 640, 72], [230, 600, 55], [330, 450, 60], [380, 330, 52], [200, 140, 60], [-100, 60, 50], [-380, 10, 30]],
  },
  {
    id: "r3",
    name: "Lantern Night",
    rank: "Flight Lieutenant",
    place: "Lakeside & Lantern Hill",
    briefing: "Night flying, Flight Lieutenant. Switch on your lights (L), skim the lake, climb past the lanterns of the festival and follow the waterfall home.",
    tod: 0.03,
    night: true,
    start: { x: 250, z: -90, agl: 55 },
    gates: [[470, -250, 40], [560, -330, 18], [650, -440, 30], [698, -568, 62], [560, -640, 70], [330, -540, 70], [140, -360, 40], [60, -200, 55], [0, -60, 45]],
  },
  {
    id: "r4",
    name: "Mountain Pass",
    rank: "Squadron Leader",
    place: "The Northern Peaks",
    briefing: "Squadron Leader, the pass between the twin peaks is narrow and the weather is turning. Thread the saddle, loop the ridge and come back down the valley.",
    tod: 0.46,
    start: { x: -40, z: -240, agl: 60 },
    gates: [[60, -420, 60], [90, -580, 70], [-30, -740, 55], [-60, -880, 75], [-300, -880, 80], [-380, -700, 85], [-240, -520, 70], [-80, -380, 60], [0, -150, 50]],
  },
  {
    id: "r5",
    name: "Round the Island",
    rank: "Wing Commander",
    place: "The Whole Coast",
    briefing: "Wing Commander, the grand tour. Lighthouse, palm isle, the whole coast in one go. No rest stops, no excuses. Fly it like you mean it.",
    tod: 0.74,
    start: { x: -520, z: 0, agl: 60 },
    gates: circle(980, 14, Math.PI * 0.9, { 13: [-1050, 880] as [number, number] }).map((g, k) => (k === 9 ? [1180, 520, 55] : g)),
  },
];

export const GATE_R = 22;
const SAVE_KEY = "ww-race-v1";

export interface RaceSave {
  best: Record<string, number>;
  medal: Record<string, Medal>;
}
export function loadRaceSave(): RaceSave {
  try {
    const j = JSON.parse(localStorage.getItem(SAVE_KEY) || "{}");
    return { best: j.best ?? {}, medal: j.medal ?? {} };
  } catch {
    return { best: {}, medal: {} };
  }
}
const REMOTE = import.meta.env.VITE_WAR_API === "1";
let pushTimer: ReturnType<typeof setTimeout> | undefined;
function storeRaceSave(s: RaceSave) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
  if (!REMOTE) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    void fetch("/api/save", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ playerId: playerId(), kind: "race", data: s }),
    }).catch(() => undefined);
  }, 1200);
}

/** Merge the cloud copy into the local one: lowest time and best medal per level win. Offline play keeps working. */
export async function pullRaceSave(): Promise<RaceSave> {
  const local = loadRaceSave();
  if (!REMOTE) return local;
  try {
    const r = await fetch(`/api/save?playerId=${encodeURIComponent(playerId())}&kind=race`, { cache: "no-store" });
    if (!r.ok) return local;
    const remote = ((await r.json()) as { data?: Partial<RaceSave> | null }).data;
    if (!remote) return local;
    const out: RaceSave = { best: { ...local.best }, medal: { ...local.medal } };
    for (const [k, v] of Object.entries(remote.best ?? {})) if (typeof v === "number" && (out.best[k] === undefined || v < out.best[k])) out.best[k] = v;
    for (const [k, v] of Object.entries(remote.medal ?? {})) if (typeof v === "number" && v > (out.medal[k] ?? 0)) out.medal[k] = Math.min(3, v) as Medal;
    storeRaceSave(out);
    return out;
  } catch {
    return local;
  }
}
export const raceUnlocked = (i: number, s: RaceSave) => i === 0 || (s.medal[RACE_LEVELS[i - 1].id] ?? 0) >= 1;
export const raceMedalCount = (s: RaceSave) => Object.values(s.medal).reduce<number>((a, m) => a + m, 0);

export interface Gate {
  pos: THREE.Vector3;
  n: THREE.Vector3;
}
export interface RaceTimes {
  gold: number;
  silver: number;
  bronze: number;
}

export interface RaceHud {
  level: number;
  name: string;
  rank: string;
  state: "countdown" | "run" | "done";
  count: number;
  time: number;
  gate: number;
  gates: number;
  best: number;
  next: RaceTimes;
  medal: Medal;
  newBest: boolean;
  last: number;
}

/** Gate heights are lifted until a plane flying straight between gates clears the ground by at least `min` metres. */
export function buildCourse(level: RaceLevel, min = 24): { pts: THREE.Vector3[]; length: number } {
  const pts = level.gates.map(([x, z, agl]) => new THREE.Vector3(x, groundAt(x, z) + agl, z));
  const start = new THREE.Vector3(level.start.x, groundAt(level.start.x, level.start.z) + level.start.agl, level.start.z);
  const chain = [start, ...pts];
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1], b = chain[i];
      const len = a.distanceTo(b);
      const steps = Math.max(2, Math.ceil(len / 18));
      let worst = 0;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t;
        worst = Math.max(worst, groundAt(x, z) + min - y);
      }
      if (worst > 0) {
        b.y += worst + 4;
        changed = true;
      }
    }
    if (!changed) break;
  }
  let length = 0;
  for (let i = 1; i < chain.length; i++) length += chain[i - 1].distanceTo(chain[i]);
  return { pts: chain.slice(1), length };
}

/** Par times come from course length at believable average speeds; tuned by feel, not by telemetry. */
export function parTimes(length: number): RaceTimes {
  return { bronze: length / 21, silver: length / 26, gold: length / 31 };
}

function roundelTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const rings: [number, string][] = [[62, "#0b2a6b"], [44, "#f4f4f4"], [26, "#d71f2a"]];
  for (const [r, col] of rings) {
    g.fillStyle = col;
    g.beginPath();
    g.arc(64, 64, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Race {
  group = new THREE.Group();
  active = false;
  state: "idle" | "countdown" | "run" | "done" = "idle";
  levelIndex = 0;
  time = 0;
  countdown = 3;
  gateIdx = 0;
  gates: Gate[] = [];
  times: RaceTimes = { gold: 0, silver: 0, bronze: 0 };
  medal: Medal = 0;
  newBest = false;
  last = 0;
  save: RaceSave = loadRaceSave();
  startPos = new THREE.Vector3();
  startYaw = 0;
  private meshes: { g: THREE.Group; ring: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial; beam: THREE.Mesh; flag: THREE.Mesh }[] = [];
  private torus = new THREE.TorusGeometry(GATE_R, 1.5, 8, 36);
  private torusGlow = new THREE.TorusGeometry(GATE_R, 3.4, 6, 36);
  private beamGeo = new THREE.CylinderGeometry(2.2, 2.2, 520, 10, 1, true);
  private flagGeo = new THREE.CircleGeometry(5.5, 24);
  private roundel = roundelTexture();
  private flagMat = new THREE.MeshBasicMaterial({ map: this.roundel, side: THREE.DoubleSide, transparent: true });

  constructor(parent: THREE.Object3D) {
    this.group.visible = false;
    parent.add(this.group);
  }

  get level() {
    return RACE_LEVELS[this.levelIndex];
  }

  private clear() {
    for (const m of this.meshes) {
      this.group.remove(m.g);
      m.ring.dispose();
      m.glow.dispose();
      (m.beam.material as THREE.Material).dispose();
    }
    this.meshes = [];
  }

  /** Build the course and return where the plane should start. */
  start(index: number) {
    this.clear();
    this.levelIndex = Math.max(0, Math.min(RACE_LEVELS.length - 1, index));
    const lv = this.level;
    const { pts, length } = buildCourse(lv);
    this.times = parTimes(length);
    this.gates = pts.map((p, i) => {
      const a = i === 0 ? new THREE.Vector3(lv.start.x, p.y, lv.start.z) : pts[i - 1];
      const b = i === pts.length - 1 ? p : pts[i + 1];
      const n = i === pts.length - 1 ? p.clone().sub(a) : b.clone().sub(a);
      n.y = 0;
      return { pos: p, n: n.normalize() };
    });
    const first = this.gates[0];
    this.startPos.set(lv.start.x, groundAt(lv.start.x, lv.start.z) + lv.start.agl, lv.start.z);
    this.startYaw = -Math.atan2(first.pos.x - this.startPos.x, -(first.pos.z - this.startPos.z));
    this.gates.forEach((gt, i) => {
      const ring = new THREE.MeshBasicMaterial({ color: 0x7fc4b8, transparent: true, opacity: 0.6, fog: false });
      const glow = new THREE.MeshBasicMaterial({ color: 0x9fe6d8, transparent: true, opacity: 0.08, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
      const beamMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const g = new THREE.Group();
      const body = new THREE.Group();
      body.add(new THREE.Mesh(this.torus, ring), new THREE.Mesh(this.torusGlow, glow));
      body.lookAt(gt.n);
      const beam = new THREE.Mesh(this.beamGeo, beamMat);
      beam.position.y = 260;
      const flag = new THREE.Mesh(this.flagGeo, this.flagMat);
      flag.position.y = GATE_R + 8;
      g.add(body, beam, flag);
      g.position.copy(gt.pos);
      this.group.add(g);
      this.meshes.push({ g, ring, glow, beam, flag });
      void i;
    });
    this.group.visible = true;
    this.active = true;
    this.state = "countdown";
    this.countdown = 3;
    this.time = 0;
    this.gateIdx = 0;
    this.medal = 0;
    this.newBest = false;
    this.last = 0;
    return { pos: this.startPos, yaw: this.startYaw, tod: lv.tod };
  }

  end() {
    this.active = false;
    this.state = "idle";
    this.group.visible = false;
    this.clear();
  }

  get next(): Gate | null {
    return this.state === "done" ? null : this.gates[this.gateIdx] ?? null;
  }

  private finish(cb: RaceCallbacks) {
    this.state = "done";
    this.last = this.time;
    const t = this.time;
    this.medal = t <= this.times.gold ? 3 : t <= this.times.silver ? 2 : t <= this.times.bronze ? 1 : 0;
    const id = this.level.id;
    const prevBest = this.save.best[id];
    this.newBest = prevBest === undefined || t < prevBest;
    if (this.newBest) this.save.best[id] = t;
    this.save.medal[id] = Math.max(this.save.medal[id] ?? 0, this.medal) as Medal;
    storeRaceSave(this.save);
    cb.finish(this.medal, t, this.newBest);
  }

  update(dt: number, t: number, p: THREE.Vector3, prev: THREE.Vector3, cb: RaceCallbacks) {
    if (!this.active) return;
    const next = this.next;
    this.meshes.forEach((m, i) => {
      const isNext = this.state !== "done" && i === this.gateIdx;
      const passed = i < this.gateIdx || this.state === "done";
      const pulse = 1 + Math.sin(t * (isNext ? 4 : 2) + i) * (isNext ? 0.05 : 0.02);
      m.g.children[0].scale.setScalar(pulse);
      m.ring.color.setHex(isNext ? 0xffc83a : passed ? 0xa8e6c4 : 0x7fc4b8);
      m.ring.opacity = isNext ? 0.95 : passed ? 0.18 : 0.55;
      m.glow.color.setHex(isNext ? 0xffe08a : 0x9fe6d8);
      m.glow.opacity = (isNext ? 0.22 + 0.1 * Math.sin(t * 4) : passed ? 0.03 : 0.07) * glowState.k;
      (m.beam.material as THREE.MeshBasicMaterial).opacity = isNext ? 0.12 + 0.05 * Math.sin(t * 3) : 0;
      m.flag.visible = !passed;
      m.flag.lookAt(m.g.position.x + this.gates[i].n.x, m.g.position.y, m.g.position.z + this.gates[i].n.z);
    });
    if (this.state === "countdown") {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      if (after !== before && after >= 1 && after <= 3) cb.tick(after);
      if (this.countdown <= 0) {
        this.state = "run";
        cb.go();
      }
      return;
    }
    if (this.state !== "run" || !next) return;
    this.time += dt;
    const s1 = new THREE.Vector3().subVectors(p, next.pos).dot(next.n);
    const s0 = new THREE.Vector3().subVectors(prev, next.pos).dot(next.n);
    if (s0 * s1 < 0) {
      const k = s0 / (s0 - s1);
      const cx = prev.x + (p.x - prev.x) * k - next.pos.x;
      const cy = prev.y + (p.y - prev.y) * k - next.pos.y;
      const cz = prev.z + (p.z - prev.z) * k - next.pos.z;
      if (Math.hypot(cx, cy, cz) < GATE_R + 3) {
        this.gateIdx++;
        cb.gate(this.gateIdx, this.gates.length, this.time);
        if (this.gateIdx >= this.gates.length) this.finish(cb);
      }
    }
  }

  hud(): RaceHud {
    const id = this.level.id;
    const t = this.times;
    const m = this.save.medal[id] ?? 0;
    return {
      level: this.levelIndex,
      name: this.level.name,
      rank: this.level.rank,
      state: this.state === "countdown" ? "countdown" : this.state === "done" ? "done" : "run",
      count: Math.max(0, Math.ceil(this.countdown)),
      time: this.time,
      gate: this.gateIdx,
      gates: this.gates.length,
      best: this.save.best[id] ?? 0,
      next: t,
      medal: this.state === "done" ? this.medal : (m as Medal),
      newBest: this.newBest,
      last: this.last,
    };
  }
}

export interface RaceCallbacks {
  tick(n: number): void;
  go(): void;
  gate(i: number, total: number, time: number): void;
  finish(medal: Medal, time: number, newBest: boolean): void;
}

export const fmtTime = (s: number) => {
  const m = Math.floor(s / 60), r = s - m * 60;
  return `${m}:${r.toFixed(2).padStart(5, "0")}`;
};
