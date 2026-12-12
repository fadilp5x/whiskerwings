import * as THREE from "three";
import type { Flight } from "./flight";
import type { FX, Fire } from "./fx";
import type { World } from "./world";
import type { AudioEngine } from "./audio";
import { createPlaneModel, type PlaneModel } from "./planeModel";
import {
  ENEMY_STATS, POWERS, STRUCT_STATS, makeCrate, makeDefense, makeDogPlane, makeDomeShell, makeRuin, makeStructure,
  type DefModel, type DogPlane, type EnemyKind, type PowerId, type StructKind, type StructModel,
} from "./models";
import {
  DEFENSES, ROCKETS, SLOT_COUNT, defenseDef, planeStats, realmMeta, rocketDef, saveProfile,
  type DefenseId, type PlaneStats, type Profile, type RealmId, type RocketId, type WeatherId,
} from "./catalog";
import { TAU, clamp, mulberry32, smoothstep } from "./noise";
import { VILLAGE_R, groundAt, heightAt, surfaceAt } from "./terrain";

// =====================================================================================
//  BLACK DOG WAR — the combat engine: raids, estates, weapons, defenses, power-ups.
// =====================================================================================

const V = THREE.Vector3;
type V3 = THREE.Vector3;
const UP = new V(0, 1, 0);
const ZERO = new V();
const t1 = new V(), t2 = new V(), t3 = new V(), t4 = new V(), t5 = new V();
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
const mm = new THREE.Matrix4();

function segDist2(a: V3, b: V3, c: V3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const l2 = abx * abx + aby * aby + abz * abz;
  let t = l2 > 0 ? ((c.x - a.x) * abx + (c.y - a.y) * aby + (c.z - a.z) * abz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = a.x + abx * t - c.x, dy = a.y + aby * t - c.y, dz = a.z + abz * t - c.z;
  return dx * dx + dy * dy + dz * dz;
}
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pickOf = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length) % arr.length];

export interface Hooks {
  toast(text: string, icon: string, kind?: "info" | "achievement" | "meow" | "points"): void;
  shake(n: number): void;
  setWeather(w: WeatherId): void;
  setTime(tod: number): void;
  getWeather(): WeatherId;
  respawn(): void;
  thunder?(): void;
}
export interface MissionCfg {
  realm: RealmId;
  difficulty: 0 | 1 | 2;
}
export interface SiteDef {
  name: string;
  x: number;
  z: number;
  layout: string;
}
export interface WarInput {
  fire: boolean;
  rocket: boolean;
  bomb: boolean;
  nuke: boolean;
  weapon: number | null;
}
export interface RadarBlip {
  /** scope space, heading-up: x right, y forward, both in [-1, 1] */
  x: number;
  y: number;
  k: "dog" | "heavy" | "boss" | "base" | "missile" | "crate" | "village" | "ally";
  /** -1 below you, 0 level, 1 above you */
  alt: number;
  /** pinned to the rim because it is outside radar range */
  edge: boolean;
  hp: number;
}
export interface RadarAlert {
  id: number;
  text: string;
  level: 0 | 1 | 2;
  age: number;
}
export interface RadarHud {
  range: number;
  blips: RadarBlip[];
  alerts: RadarAlert[];
  /** 0..1, flashes when a new contact is announced */
  flash: number;
  hostiles: number;
}
export interface WarHud {
  radar: RadarHud;
  active: boolean;
  realm: string;
  realmIcon: string;
  wave: number;
  waveTotal: number;
  phase: string;
  countdown: number;
  enemies: number;
  hull: number;
  hullMax: number;
  shield: number;
  shieldMax: number;
  lives: number;
  rockets: number;
  rocketCap: number;
  rocketName: string;
  rocketIcon: string;
  rocketsOwned: { id: string; icon: string; name: string; sel: boolean; key: number }[];
  bombs: number;
  bombCap: number;
  nukes: number;
  coins: number;
  coinGain: number;
  score: number;
  combo: number;
  villageHp: number;
  hasVillage: boolean;
  objective: string;
  base: { name: string; dist: number; rel: number; alive: number; total: number } | null;
  powers: { icon: string; name: string; t: number }[];
  banner: string;
  bannerSub: string;
  boss: { name: string; hp: number; max: number } | null;
  result: "" | "victory" | "defeat";
  summary: string[];
  hurt: number;
  respawn: number;
  structsLeft: number;
  kills: number;
  warn: { rel: number; text: string } | null;
  focusHeat: number;
}

interface Struct {
  id: number;
  kind: StructKind;
  model: StructModel;
  ruin: THREE.Group | null;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  max: number;
  alive: boolean;
  hitR: number;
  cy: number;
  base: number;
  cd: number;
  cd2: number;
  fires: Fire[];
  spawnCD: number;
  anchor?: { x: number; z: number; ph: number };
  flakPts: V3[];
  smokeT: number;
  site: number;
}
interface Enemy {
  id: number;
  kind: EnemyKind;
  dog: DogPlane;
  dir: V3;
  vel: V3;
  speed: number;
  turn: number;
  hp: number;
  max: number;
  radius: number;
  state: "attack" | "break" | "bomb" | "run" | "kamikaze" | "orbit" | "boss";
  stateT: number;
  fireCD: number;
  bombCD: number;
  bombs: number;
  runs: number;
  tgt: V3;
  tgtRef: Defense | null;
  tgtKind: "player" | "ground";
  dying: boolean;
  dieT: number;
  bank: number;
  burn: Fire | null;
  phase: number;
  spawnDroneT: number;
  special: number;
  hitFlash: number;
  fromFactory: boolean;
}
interface Defense {
  slot: number;
  type: DefenseId;
  level: number;
  model: DefModel;
  x: number;
  y: number;
  z: number;
  hp: number;
  max: number;
  alive: boolean;
  cd: number;
  cd2: number;
  target: Enemy | null;
  rebuild: number;
  shield: number;
  shieldMax: number;
  dome: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } | null;
  domeDown: number;
  beam: THREE.Mesh | null;
  fires: Fire[];
  wingmen: number;
  spawnT: number;
  charge: number;
}
interface Ally {
  plane: PlaneModel;
  pos: V3;
  dir: V3;
  speed: number;
  home: Defense;
  tgt: Enemy | null;
  cd: number;
  hp: number;
  dead: number;
  t: number;
  retarget: number;
}
interface Crate {
  kind: PowerId;
  mesh: THREE.Group;
  pos: V3;
  vy: number;
  ttl: number;
  t: number;
  chute: boolean;
}
interface Zone {
  x: number;
  z: number;
  r: number;
  ttl: number;
  dps: number;
  tick: number;
  fires: Fire[];
}
type VisKind = "tracer" | "ebolt" | "rocket" | "bomb" | "missile" | "shell" | "meteor";
interface Proj {
  on: boolean;
  kind: VisKind;
  team: "p" | "e" | "d" | "n";
  mesh: THREE.Mesh;
  vel: V3;
  prev: V3;
  ttl: number;
  dmg: number;
  splash: number;
  homing: number;
  target: Enemy | Struct | null;
  rid: RocketId | "";
  grav: number;
  lvl: number;
  life0: number;
  cluster: boolean;
  tag: string;
}
type Tgt = Enemy | Struct;
const isEnemy = (t: Tgt): t is Enemy => (t as Enemy).dog !== undefined;

const LAYOUTS: Record<string, [StructKind, number, number][]> = {
  outpost: [["kennel", -30, -10], ["kennel", 30, -8], ["tent", -12, 26], ["tent", 12, 30], ["tent", 0, -34], ["flak", -55, 25], ["flak", 55, 20], ["watch", 0, 56], ["fuel", -52, -46], ["crates", 24, -36], ["crates", -30, 42]],
  radar: [["radar", 0, 0], ["flak", -32, 22], ["flak", 32, 24], ["watch", -46, -30], ["tent", 26, -26], ["tent", 38, -10], ["crates", -15, 36], ["fuel", 48, -44]],
  harbor: [["fuel", -26, 0], ["fuel", 18, -12], ["kennel", 0, 36], ["flak", -56, 24], ["flak", 52, 30], ["crates", 36, 10], ["crates", -6, -30], ["silo", 74, -32], ["tent", -40, -30]],
  factory: [["factory", 0, 0], ["flak", -48, 38], ["flak", 48, 38], ["flak", 0, -52], ["kennel", -52, -22], ["tent", 52, -22], ["tent", 58, -6], ["watch", -32, 58], ["crates", 22, 48], ["fuel", 60, 40]],
  estate: [["estate", 0, 0], ["flak", -52, 40], ["flak", 52, 40], ["flak", 0, -56], ["kennel", -62, -20], ["kennel", 62, -20], ["silo", 30, 72], ["factory", -80, 62], ["tent", 70, 30], ["watch", -30, 60], ["crates", 20, -42]],
  fortress: [["fortress", 0, 0], ["flak", -66, -24], ["flak", 66, -24], ["flak", 0, 78], ["silo", -78, 52], ["silo", 78, 54], ["estate", -118, -30], ["factory", 112, -50], ["tent", -34, 90], ["tent", 34, 92], ["watch", -76, 78], ["fuel", 78, -82], ["crates", 6, -78]],
};
const ISLAND_SITES: [string, number, number, string][] = [
  ["Fang Ridge Outpost", -300, -700, "outpost"],
  ["Howl Point Battery", -900, 700, "radar"],
  ["Bone Harbor", 980, 560, "harbor"],
  ["Biscuit Works", 640, -520, "factory"],
  ["Alpha's Estate", 150, -1000, "estate"],
];
const LAYOUT_CYCLE = ["outpost", "radar", "harbor", "factory"];

export class War {
  active = false;
  realm: RealmId = "island";
  difficulty: 0 | 1 | 2 = 1;
  hasVillage = true;
  group = new THREE.Group();
  defGroup = new THREE.Group();
  enemies: Enemy[] = [];
  /** Follow-cam state for the player's latest bomb; Game reads it to run the bomb-drop cinematic. */
  bombCam = { enabled: true, active: false, proj: null as Proj | null, age: 0, hit: false, since: 0, water: false, pos: new V(), impact: new V(), vel: new V(), cooldown: 0 };
  structs: Struct[] = [];
  defs: Defense[] = [];
  allies: Ally[] = [];
  crates: Crate[] = [];
  zones: Zone[] = [];
  slots: { x: number; y: number; z: number }[] = [];
  lock: Tgt | null = null;
  profile: Profile;
  stats: PlaneStats;
  result: "" | "victory" | "defeat" = "";
  summary: string[] = [];

  player = {
    hull: 100, hullMax: 100, shield: 0, lives: 5, rockets: 6, bombs: 4, nukes: 0, gunCD: 0, rocketCD: 0, bombCD: 0, invuln: 0,
    shieldT: 0, rapid: 0, dbl: 0, magnet: 0, slow: 0, aegis: 0, hurtT: 0, respawnT: 0, regenCD: 0, rocketAcc: 0, bombAcc: 0, dead: false, flip: 0, burnFire: null as Fire | null,
  };
  score = 0;
  kills = 0;
  combo = 0;
  comboT = 0;
  runCoins = 0;
  coinGain = 0;
  coinGainT = 0;
  structsKilled = 0;
  village = { hp: 100 };
  wave = 0;
  waveTotal = 6;
  phase: "prep" | "wave" | "clear" | "boss" | "done" = "prep";
  phaseT = 0;
  bannerT = 0;
  banner = "";
  bannerSub = "";
  warn: { ang: number; t: number; text: string } | null = null;
  private radarAlerts: RadarAlert[] = [];
  private radarSeen = new Set<number>();
  private radarSites = new Set<number>();
  private radarMissiles = new WeakSet<object>();
  private radarT = 0;
  private radarFlash = 0;
  private radarId = 1;
  radarAlive = 0;

  private hooks: Hooks;
  private fx: FX;
  private world: World;
  private audio: AudioEngine;
  private pools: Record<VisKind, Proj[]>;
  private queue: { t: number; kind: EnemyKind; bearing: number; alt: number }[] = [];
  private houses: { x: number; y: number; z: number }[] = [];
  private idc = 1;
  private time = 0;
  private lockT = 0;
  private factoryT = 20;
  private patrolT = 25;
  private surpriseT = 60;
  private stormRestore: { w: WeatherId; t: number } | null = null;
  private meteors = 0;
  private meteorT = 0;
  private bossSpawned = false;
  private bossAlive = false;
  private bossRef: Enemy | null = null;
  private fortressRef: Struct | null = null;
  private arcs: { line: THREE.Line; t: number }[] = [];
  private arcIdx = 0;
  private lastPos = new V();

  constructor(private scene: THREE.Scene, world: World, fx: FX, audio: AudioEngine, hooks: Hooks, profile: Profile) {
    this.world = world;
    this.fx = fx;
    this.audio = audio;
    this.hooks = hooks;
    this.profile = profile;
    this.stats = planeStats(profile);
    scene.add(this.group, this.defGroup);
    this.group.visible = false;
    fx.onShake = (n, x, y, z) => {
      const d = Math.hypot(x - this.lastPos.x, y - this.lastPos.y, z - this.lastPos.z);
      this.hooks.shake(n * clamp(1.15 - d / 800, 0, 1));
    };
    // projectile pools
    const mk = (kind: VisKind, n: number, geo: THREE.BufferGeometry, color: number, add = false): Proj[] =>
      Array.from({ length: n }, () => {
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, transparent: add, depthWrite: !add }));
        mesh.visible = false;
        mesh.frustumCulled = false;
        this.group.add(mesh);
        return { on: false, kind, team: "p" as const, mesh, vel: new V(), prev: new V(), ttl: 0, dmg: 0, splash: 0, homing: 0, target: null, rid: "" as const, grav: 0, lvl: 1, life0: 1, cluster: false, tag: "" };
      });
    const rocketGeo = new THREE.CylinderGeometry(0.3, 0.3, 3.2, 6).rotateX(Math.PI / 2);
    this.pools = {
      tracer: mk("tracer", 100, new THREE.BoxGeometry(0.2, 0.2, 4.2), 0xffe27a, true),
      ebolt: mk("ebolt", 80, new THREE.BoxGeometry(0.3, 0.3, 4.6), 0xff4a3a, true),
      rocket: mk("rocket", 30, rocketGeo, 0xffa04a),
      bomb: mk("bomb", 44, new THREE.IcosahedronGeometry(1.1, 0).scale(0.8, 0.8, 1.5), 0x23262d),
      missile: mk("missile", 18, new THREE.CylinderGeometry(0.35, 0.35, 3.6, 6).rotateX(Math.PI / 2), 0xe0e0e8),
      shell: mk("shell", 24, new THREE.IcosahedronGeometry(0.8, 0), 0x2a2a30),
      meteor: mk("meteor", 12, new THREE.IcosahedronGeometry(3.2, 0), 0x5a2a14),
    };
    for (let i = 0; i < 10; i++) {
      const line = new THREE.Line(
        new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(10 * 3), 3)),
        new THREE.LineBasicMaterial({ color: 0x9fe8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      line.visible = false;
      line.frustumCulled = false;
      this.group.add(line);
      this.arcs.push({ line, t: 0 });
    }
  }

  // ------------------------------------------------------------------ village & defenses
  computeSlots() {
    const rng = mulberry32(4242);
    const out: { x: number; y: number; z: number }[] = [];
    const radii = [92, 126, 160, 194, 228, 262, 300, 340];
    for (const R of radii)
      for (let k = 0; k < 40 && out.length < SLOT_COUNT; k++) {
        const a = rng() * TAU, x = Math.cos(a) * R, z = Math.sin(a) * R;
        if (surfaceAt(x, z) !== "grass") continue;
        if (Math.abs(x + 500) < 360 && Math.abs(z) < 110) continue;
        const y = groundAt(x, z);
        if (Math.abs(groundAt(x + 9, z) - y) > 3 || Math.abs(groundAt(x, z + 9) - y) > 3 || y < 3) continue;
        let blocked = false;
        this.world.hash.query(x, z, 26, (c) => {
          if (Math.hypot(c.x - x, c.z - z) < c.r + 11) blocked = true;
        });
        if (blocked) continue;
        if (out.some((s) => Math.hypot(s.x - x, s.z - z) < 44)) continue;
        out.push({ x, y, z });
      }
    out.sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
    this.slots = out;
    this.houses = [];
    this.world.hash.forEach((c) => {
      if (!c.soft && c.top > 4 && Math.hypot(c.x, c.z) < VILLAGE_R + 5 && c.r < 20) this.houses.push({ x: c.x, y: groundAt(c.x, c.z), z: c.z });
    });
  }

  setProfile(p: Profile) {
    this.profile = p;
    this.stats = planeStats(p);
  }

  /** Rebuild the 3D defenses so the village always shows what the player owns. */
  syncVillage() {
    for (const d of this.defs) this.removeDefense(d);
    this.defs = [];
    this.allies.forEach((a) => a.plane.group.removeFromParent());
    this.allies = [];
    for (const [k, v] of Object.entries(this.profile.defenses)) {
      const slot = this.slots[Number(k)];
      if (!slot) continue;
      this.defs.push(this.makeDef(Number(k), v.type, v.level, slot));
    }
  }
  private makeDef(slot: number, type: DefenseId, level: number, s: { x: number; y: number; z: number }): Defense {
    const model = makeDefense(type, level);
    model.group.position.set(s.x, s.y, s.z);
    model.group.rotation.y = (slot * 0.9) % TAU;
    this.defGroup.add(model.group);
    const def = defenseDef(type);
    const hp = def.hp * (1 + (level - 1) * 0.35);
    let dome: Defense["dome"] = null;
    if (type === "dome") {
      dome = makeDomeShell(def.range[level - 1]);
      dome.mesh.position.set(s.x, s.y, s.z);
      this.defGroup.add(dome.mesh);
    }
    return {
      slot, type, level, model, x: s.x, y: s.y, z: s.z, hp, max: hp, alive: true, cd: 0, cd2: 0, target: null, rebuild: 0,
      shield: type === "dome" ? def.power[level - 1] : 0, shieldMax: type === "dome" ? def.power[level - 1] : 0, dome, domeDown: 0, beam: null, fires: [], wingmen: 0, spawnT: 3, charge: 0,
    };
  }
  private removeDefense(d: Defense) {
    d.model.group.removeFromParent();
    d.dome?.mesh.removeFromParent();
    d.beam?.removeFromParent();
    d.fires.forEach((f) => (f.alive = false));
  }
  setVillageVisible(v: boolean) {
    this.defGroup.visible = v;
  }

  // ------------------------------------------------------------------ mission control
  private findFlat(cx: number, cz: number, rad: number) {
    let best = { x: cx, z: cz, score: -1e9 };
    for (let ring = 0; ring <= 12; ring++) {
      const R = ring * 55, n = ring === 0 ? 1 : ring * 6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
        if (Math.hypot(x, z) > 1330 || Math.hypot(x, z) < 330 || (Math.abs(x + 500) < 420 && Math.abs(z) < 160)) continue;
        let lo = 1e9, hi = -1e9, wet = 0;
        for (let k = 0; k < 9; k++) {
          const hh = heightAt(x + Math.cos(k * 0.7) * rad, z + Math.sin(k * 0.7) * rad * (k % 2 ? 1 : 0.6));
          lo = Math.min(lo, hh); hi = Math.max(hi, hh);
          if (hh < 1.5) wet++;
        }
        const h0 = heightAt(x, z);
        if (h0 < 3 || h0 > 280 || wet > 0) continue;
        const score = -(hi - lo) - R * 0.04;
        if (score > best.score) best = { x, z, score };
      }
      if (best.score > -9) break;
    }
    return best;
  }

  start(cfg: MissionCfg, realmSites: { name: string; x: number; z: number; fortress: boolean }[] | null, _plane?: THREE.Object3D) {
    this.stop();
    this.cachedSites = [];
    this.realm = cfg.realm;
    this.difficulty = cfg.difficulty;
    this.hasVillage = cfg.realm === "island";
    this.radarAlerts = [];
    this.radarSeen.clear();
    this.radarSites.clear();
    this.radarT = 0;
    this.radarFlash = 0;
    this.active = true;
    this.group.visible = true;
    this.result = "";
    this.summary = [];
    this.score = this.kills = this.combo = this.runCoins = this.structsKilled = 0;
    this.village.hp = 100;
    this.wave = 0;
    this.time = 0;
    this.phase = "prep";
    this.phaseT = this.hasVillage ? 22 : 8;
    this.waveTotal = 6;
    this.bossSpawned = this.bossAlive = false;
    this.bossRef = this.fortressRef = null;
    this.queue = [];
    this.factoryT = 30;
    this.patrolT = 22;
    this.surpriseT = 50 + Math.random() * 25;
    this.stormRestore = null;
    this.meteors = 0;
    this.stats = planeStats(this.profile);
    const p = this.player;
    p.hullMax = this.stats.hull;
    p.hull = p.hullMax;
    p.shield = this.stats.shield;
    p.lives = 5 - this.difficulty;
    p.rockets = this.stats.rocketCap;
    p.bombs = this.stats.bombCap;
    p.nukes = 0;
    p.gunCD = p.rocketCD = p.bombCD = 0;
    p.invuln = 3;
    p.shieldT = p.rapid = p.dbl = p.magnet = p.slow = p.aegis = p.hurtT = p.respawnT = 0;
    p.dead = false;
    // enemy estates
    const sites: SiteDef[] = [];
    if (cfg.realm === "island") for (const [name, x, z, layout] of ISLAND_SITES) {
      const f = this.findFlat(x, z, layout === "estate" ? 60 : 48);
      sites.push({ name, x: f.x, z: f.z, layout });
    }
    else (realmSites ?? []).forEach((s, i) => sites.push({ name: s.name, x: s.x, z: s.z, layout: s.fortress ? "fortress" : LAYOUT_CYCLE[i % LAYOUT_CYCLE.length] }));
    this.cachedSites = sites;
    sites.forEach((s, i) => this.placeBase(s, i));
    this.fortressRef = this.structs.find((s) => s.kind === "fortress") ?? null;
    if (this.hasVillage) {
      this.syncVillage();
      this.setVillageVisible(true);
      for (const d of this.defs) {
        d.hp = d.max; d.alive = true; d.shield = d.shieldMax; d.domeDown = 0;
      }
    } else this.setVillageVisible(false);
    this.banner = this.hasVillage ? "BLACK DOG WAR" : realmMeta(cfg.realm).name.toUpperCase();
    this.bannerSub = this.hasVillage ? "Raiders approach Sunny Whisker Village — build defenses and raze their estates!" : "Raze the Black Dog estates and take down the Command Fortress!";
    this.bannerT = 7;
    this.hooks.toast(this.hasVillage ? "Prepare! The Black Dog raid is coming." : "Black Dog territory ahead — find the fortress.", "🐕", "info");
  }

  private placeBase(s: SiteDef, idx: number) {
    const lay = LAYOUTS[s.layout] ?? LAYOUTS.outpost;
    const yaw = Math.random() * TAU, cs = Math.cos(yaw), sn = Math.sin(yaw);
    for (const [kind, dx, dz] of lay) {
      const x = s.x + dx * cs - dz * sn, z = s.z + dx * sn + dz * cs;
      if (heightAt(x, z) < 2) continue;
      this.addStruct(kind, x, z, yaw + Math.PI * 0.5 * Math.floor(Math.random() * 4), idx);
    }
    // a supply ship if the sea is close
    if (s.layout === "harbor" || s.layout === "fortress") {
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * TAU, d = 180 + (k % 3) * 70, x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d;
        if (heightAt(x, z) < -6 && heightAt(x + 40, z) < -6 && heightAt(x, z + 40) < -6 && Math.hypot(x, z) < 1350) {
          const b = this.addStruct("boat", x, z, a, idx);
          b.anchor = { x, z, ph: Math.random() * TAU };
          break;
        }
      }
    }
  }

  private addStruct(kind: StructKind, x: number, z: number, yaw: number, site = 0): Struct {
    const model = makeStructure(kind);
    const onWater = kind === "boat";
    const y = onWater ? 0.4 : groundAt(x, z);
    model.group.position.set(x, y, z);
    model.group.rotation.y = yaw;
    this.group.add(model.group);
    const st = STRUCT_STATS[kind];
    const mul = [0.8, 1, 1.3][this.difficulty];
    const flakPts: V3[] = [];
    model.group.traverse((o) => {
      if (o.userData.flakPoint) flakPts.push(o.position.clone());
    });
    const s: Struct = {
      id: this.idc++, kind, model, ruin: null, x, y, z, yaw, hp: st.hp * mul, max: st.hp * mul, alive: true,
      hitR: Math.max(model.radius * 0.72, model.height * 0.3), cy: y + model.height * 0.42, base: 0, cd: rnd(1, 4), cd2: rnd(2, 6), fires: [], spawnCD: rnd(10, 25), flakPts, smokeT: 0, site,
    };
    this.structs.push(s);
    return s;
  }

  stop() {
    this.active = false;
    this.group.visible = false;
    for (const s of this.structs) {
      s.model.group.removeFromParent();
      s.ruin?.removeFromParent();
      s.fires.forEach((f) => (f.alive = false));
    }
    this.structs = [];
    for (const e of this.enemies) {
      e.dog.group.removeFromParent();
      if (e.burn) e.burn.alive = false;
    }
    this.enemies = [];
    for (const c of this.crates) c.mesh.removeFromParent();
    this.crates = [];
    for (const a of this.allies) a.plane.group.removeFromParent();
    this.allies = [];
    for (const z of this.zones) z.fires.forEach((f) => (f.alive = false));
    this.zones = [];
    for (const k of Object.keys(this.pools) as VisKind[]) for (const p of this.pools[k]) { p.on = false; p.mesh.visible = false; }
    for (const a of this.arcs) a.line.visible = false;
    for (const d of this.defs) {
      d.beam?.removeFromParent();
      d.beam = null;
      d.fires.forEach((f) => (f.alive = false));
      d.fires = [];
    }
    if (this.stormRestore) {
      this.hooks.setWeather(this.stormRestore.w);
      this.stormRestore = null;
    }
    this.fx.clear();
    this.lock = null;
    this.player.dead = false;
    this.player.respawnT = 0;
  }

  private finish(res: "victory" | "defeat") {
    if (this.result) return;
    this.result = res;
    this.phase = "done";
    const meta = realmMeta(this.realm);
    const dm = [0.8, 1, 1.4][this.difficulty];
    const bonus = res === "victory" ? Math.round((300 + this.wave * 120 + this.structsKilled * 25 + this.score * 0.04) * meta.reward * dm) : Math.round(this.runCoins * 0.0);
    this.addCoins(bonus, false);
    const st = this.profile.stats;
    if (res === "victory") st.raidsWon++;
    else st.raidsLost++;
    st.bestWave = Math.max(st.bestWave, this.wave);
    const key = this.realm;
    this.profile.best[key] = Math.max(this.profile.best[key] ?? 0, this.score);
    saveProfile(this.profile);
    this.summary = [
      `Score ${this.score.toLocaleString()}`,
      `Black Dog aircraft downed: ${this.kills}`,
      `Estates razed: ${this.structsKilled}`,
      `Coins looted: ${this.runCoins.toLocaleString()}`,
      res === "victory" ? `Victory bonus: +${bonus.toLocaleString()} coins` : "Better luck next sortie — upgrade and try again!",
    ];
    this.banner = res === "victory" ? "VICTORY!" : "MISSION FAILED";
    this.bannerSub = res === "victory" ? "The Black Dogs have been driven back." : this.hasVillage && this.village.hp <= 0 ? "The village fell to the raiders." : "Milo ran out of lives.";
    this.bannerT = 99;
    this.audio.jingle();
  }

  // ------------------------------------------------------------------ economy & scoring
  addCoins(n: number, show = true) {
    if (n <= 0) return;
    this.profile.coins += n;
    this.profile.stats.coinsEarned += n;
    this.runCoins += n;
    if (show) {
      this.coinGain += n;
      this.coinGainT = 1.6;
    }
  }
  private reward(coins: number, score: number, pos: V3) {
    this.combo = Math.min(30, this.combo + 1);
    this.comboT = 4.5;
    const mult = 1 + Math.min(1.5, this.combo * 0.06);
    this.score += Math.round(score * mult);
    this.addCoins(Math.round(coins * (1 + this.difficulty * 0.1)));
    this.fx.glint(pos.x, pos.y + 4, pos.z, 0, 14, 0, 1, 2.2, 0.6);
  }

  // ------------------------------------------------------------------ spawning
  spawnEnemy(kind: EnemyKind, pos: V3, dir?: V3, fromFactory = false): Enemy {
    const st = ENEMY_STATS[kind];
    const dog = makeDogPlane(kind);
    dog.group.position.copy(pos);
    this.group.add(dog.group);
    const dm = [0.8, 1, 1.35][this.difficulty];
    const d = dir ? dir.clone().normalize() : t1.set(-pos.x, 0, -pos.z).normalize().clone();
    const e: Enemy = {
      id: this.idc++, kind, dog, dir: d, vel: new V(), speed: st.speed * (0.94 + Math.random() * 0.12) * (kind === "alpha" ? 1 : 0.9 + this.difficulty * 0.08), turn: st.turn,
      hp: st.hp * dm * (kind === "alpha" ? 1 + this.wave * 0.0 : 1), max: st.hp * dm, radius: st.radius, state: kind === "bulldog" ? "bomb" : kind === "drone" ? "kamikaze" : kind === "mastiff" ? "orbit" : kind === "courier" ? "run" : kind === "alpha" ? "boss" : "attack",
      stateT: rnd(4, 9), fireCD: rnd(0.6, 2), bombCD: 0, bombs: 0, runs: 0, tgt: new V(), tgtRef: null, tgtKind: "player", dying: false, dieT: 0, bank: 0, burn: null, phase: Math.random() * TAU,
      spawnDroneT: 8, special: 6, hitFlash: 0, fromFactory,
    };
    if (kind === "bulldog" || (kind === "hound" && this.hasVillage && Math.random() < 0.4)) this.pickGroundTarget(e);
    this.enemies.push(e);
    if (kind === "alpha") {
      this.bossRef = e;
      this.bossAlive = true;
    }
    return e;
  }
  private spawnAtBearing(kind: EnemyKind, bearing: number, alt: number, radius = 1280) {
    const p = t2.set(Math.cos(bearing) * radius, alt, Math.sin(bearing) * radius);
    p.y = Math.max(p.y, groundAt(p.x, p.z) + 70);
    return this.spawnEnemy(kind, p.clone());
  }
  private pickGroundTarget(e: Enemy) {
    const alive = this.defs.filter((d) => d.alive);
    if (this.hasVillage && alive.length && Math.random() < 0.4) {
      const d = pickOf(alive);
      e.tgt.set(d.x, d.y, d.z);
      e.tgtRef = d;
    } else if (this.hasVillage && this.houses.length) {
      const h = pickOf(this.houses);
      e.tgt.set(h.x, h.y, h.z);
      e.tgtRef = null;
    } else {
      e.tgt.copy(this.lastPos);
      e.tgtRef = null;
    }
    e.tgtKind = "ground";
  }
  spawnCrate(kind: PowerId, pos: V3, chute = false) {
    const mesh = makeCrate(kind);
    mesh.position.copy(pos);
    this.group.add(mesh);
    this.crates.push({ kind, mesh, pos: mesh.position, vy: 0, ttl: 55, t: Math.random() * 6, chute });
  }
  private randomPower(): PowerId {
    const bag: PowerId[] = ["shield", "rapid", "double", "magnet", "repair", "repair", "rockets", "rockets", "bombs", "nuke", "coins", "coins", "slow"];
    return pickOf(bag);
  }
  private dropLoot(pos: V3, chance: number) {
    if (Math.random() < chance) this.spawnCrate(this.randomPower(), pos.clone().setY(Math.max(pos.y, groundAt(pos.x, pos.z) + 9)));
  }

  // ------------------------------------------------------------------ projectiles
  private spawnProj(kind: VisKind, team: Proj["team"], pos: V3, dir: V3, speed: number, ttl: number, dmg: number, splash = 0): Proj | null {
    const p = this.pools[kind].find((q) => !q.on);
    if (!p) return null;
    p.on = true; p.team = team; p.ttl = ttl; p.life0 = ttl; p.dmg = dmg; p.splash = splash; p.homing = 0; p.target = null; p.rid = ""; p.grav = 0; p.lvl = 1; p.cluster = false; p.tag = "";
    p.mesh.position.copy(pos);
    p.prev.copy(pos);
    p.vel.copy(dir).multiplyScalar(speed);
    p.mesh.visible = true;
    if (kind !== "meteor") {
      mm.lookAt(ZERO, dir, UP);
      p.mesh.quaternion.setFromRotationMatrix(mm);
    }
    return p;
  }
  private killProj(p: Proj) {
    p.on = false;
    p.mesh.visible = false;
  }
  private enemyBolt(from: V3, to: V3, vel: V3, speed: number, dmg: number, spread: number) {
    const lead = t3.copy(to);
    const d = from.distanceTo(to);
    lead.addScaledVector(vel, d / speed);
    const dir = t4.copy(lead).sub(from).normalize();
    dir.x += (Math.random() - 0.5) * spread; dir.y += (Math.random() - 0.5) * spread; dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();
    this.spawnProj("ebolt", "e", from, dir, speed, 2.4, dmg);
  }
  private flakShell(from: V3, f: Flight, dmg: number) {
    const d = from.distanceTo(f.pos), sp = 300;
    const aim = t3.copy(f.pos).addScaledVector(f.vel, d / sp + 0.1);
    aim.x += (Math.random() - 0.5) * 16; aim.y += (Math.random() - 0.5) * 12; aim.z += (Math.random() - 0.5) * 16;
    const dir = t4.copy(aim).sub(from).normalize();
    const p = this.spawnProj("shell", "e", from, dir, sp, Math.max(0.3, from.distanceTo(aim) / sp), dmg, 14);
    if (p) p.tag = "flak";
    this.audio.flakCue(clamp(1 - d / 900, 0.05, 0.5));
  }

  private firePlayerGuns(f: Flight, fwd: V3, right: V3) {
    const P = this.player, s = this.stats;
    const rapid = P.rapid > 0 ? 1.6 : 1;
    P.gunCD = s.gunRate / rapid;
    const dmg = s.gunDmg * (P.dbl > 0 ? 2 : 1);
    const dir = t5.copy(fwd);
    if (this.lock) {
      const to = this.posOf(this.lock, t1).clone();
      const d = to.distanceTo(f.pos);
      to.addScaledVector(isEnemy(this.lock) ? this.lock.dir : ZERO, (isEnemy(this.lock) ? this.lock.speed : 0) * (d / 420));
      const aim = to.sub(f.pos).normalize();
      if (aim.dot(fwd) > 0.965) dir.lerp(aim, 0.8).normalize();
    }
    const bar = s.gunBarrels;
    for (let i = 0; i < bar; i++) {
      const side = i % 2 ? 1 : -1, off = i < 2 ? 1.05 : 2.2;
      const pos = t1.copy(f.pos).addScaledVector(right, side * off).addScaledVector(fwd, 3.8);
      pos.y += i < 2 ? 0.1 : 0.7;
      const sp = dir.clone();
      sp.x += (Math.random() - 0.5) * 0.012; sp.y += (Math.random() - 0.5) * 0.012; sp.z += (Math.random() - 0.5) * 0.012;
      this.spawnProj("tracer", "p", pos, sp.normalize(), 420 + f.speed * 0.6, 1.3, dmg);
    }
    this.fx.sparks(f.pos.x + fwd.x * 4, f.pos.y + fwd.y * 4, f.pos.z + fwd.z * 4, 1, 4, 1, 0.12, 0.7, 0);
    this.audio.gun(0.55);
  }

  private fireRocket(f: Flight, fwd: V3, right: V3) {
    const P = this.player;
    const rid = this.profile.rocketSel;
    const def = rocketDef(rid);
    if (P.rockets < def.ammo) {
      this.hooks.toast("Out of rockets — wait for reload or grab a crate!", "🚀");
      P.rocketCD = 0.6;
      return;
    }
    P.rockets -= def.ammo;
    P.rocketCD = rid === "nova" ? 2.2 : 0.55;
    const lvl = this.profile.rockets[rid] || 1;
    const side = P.flip++ % 2 ? 1 : -1;
    const pos = t1.copy(f.pos).addScaledVector(right, side * 3.2).addScaledVector(fwd, 1.2);
    pos.y -= 1.1;
    const p = this.spawnProj("rocket", "p", pos, fwd, def.speed + f.speed * 0.8, 4.8, def.dmg * (1 + 0.25 * (lvl - 1)) * (P.dbl > 0 ? 2 : 1), def.splash);
    if (!p) return;
    p.homing = def.homing;
    p.target = this.lock;
    p.rid = rid;
    p.lvl = lvl;
    p.cluster = rid === "cluster";
    (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(def.color);
    p.mesh.scale.setScalar(rid === "nova" ? 2.2 : 1);
    this.audio.patrolCue("rocket");
    this.fx.sparks(pos.x, pos.y, pos.z, 6, 9, 1, 0.3, 1.4, 0);
  }

  private dropBomb(f: Flight) {
    const P = this.player;
    if (P.bombs <= 0) {
      this.hooks.toast("No bombs left — they reload slowly.", "💣");
      P.bombCD = 0.7;
      return;
    }
    P.bombs--;
    P.bombCD = 0.45;
    const p = this.spawnProj("bomb", "p", t1.copy(f.pos).setY(f.pos.y - 1.8), t2.copy(f.vel).normalize(), Math.max(20, f.speed * 0.85), 12, 130 * this.stats.bombMul * (P.dbl > 0 ? 2 : 1), 26 * (0.9 + this.stats.bombMul * 0.1));
    if (p) {
      p.grav = 22;
      p.vel.copy(f.vel).multiplyScalar(0.9);
      // cinematic bomb-cam: only when there is height to fall, no dogfight to watch and not spammed
      const bc = this.bombCam;
      const busy = this.enemies.some((e) => !e.dying && e.dog.group.position.distanceToSquared(f.pos) < 200 * 200);
      if (bc.enabled && bc.cooldown <= 0 && f.agl > 28 && !busy) {
        bc.active = true; bc.proj = p; bc.age = 0; bc.hit = false; bc.since = 0; bc.water = false; bc.cooldown = 9;
        bc.pos.copy(p.mesh.position);
        bc.vel.copy(p.vel);
        this.hooks.toast("Bombs away!", "💣");
      }
    }
    this.audio.whistle(0.4);
  }

  private smartBomb(f: Flight) {
    const P = this.player;
    if (P.nukes <= 0) return;
    P.nukes--;
    this.fx.explode(f.pos.x, f.pos.y, f.pos.z, 46, { ground: false, debris: false, shake: 1.4, tint: 0xb6ff3a });
    this.hooks.toast("SMART BOMB!", "☢️", "points");
    this.audio.boom(1, true);
    for (const e of [...this.enemies]) {
      if (e.dying) continue;
      const d = e.dog.group.position.distanceTo(f.pos);
      if (d < 750) this.damageEnemy(e, e.kind === "alpha" ? 320 : 480, "player");
    }
    for (const s of [...this.structs]) if (s.alive && Math.hypot(s.x - f.pos.x, s.z - f.pos.z) < 500) this.damageStruct(s, 260);
    for (const k of ["ebolt", "missile", "shell"] as VisKind[]) for (const p of this.pools[k]) if (p.on && p.team === "e") { this.fx.sparks(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z, 5, 8); this.killProj(p); }
  }

  // ------------------------------------------------------------------ explosions & damage
  private explodeAt(pos: V3, size: number, opts: { ground?: boolean; burn?: boolean; palette?: number[]; shake?: number } = {}) {
    const gh = groundAt(pos.x, pos.z);
    const ground = opts.ground ?? pos.y - gh < size * 0.9;
    this.fx.explode(pos.x, ground ? gh + 0.3 : pos.y, pos.z, size, { ground, burn: opts.burn, palette: opts.palette, shake: opts.shake });
    this.audio.boom(clamp(size / 20, 0.25, 1), size > 18);
  }

  /** Player-team splash damage. */
  private splashFriendly(pos: V3, radius: number, dmg: number) {
    for (const e of [...this.enemies]) {
      if (e.dying) continue;
      const d = e.dog.group.position.distanceTo(pos) - e.radius * 0.6;
      if (d < radius) this.damageEnemy(e, dmg * (1 - clamp(d / radius, 0, 1) * 0.75), "player");
    }
    for (const s of [...this.structs]) {
      if (!s.alive) continue;
      const d = Math.hypot(s.x - pos.x, s.cy - pos.y, s.z - pos.z) - s.hitR * 0.8;
      if (d < radius) this.damageStruct(s, dmg * (1 - clamp(d / radius, 0, 1) * 0.7));
    }
  }
  /** Enemy-team splash damage (bombs, flak, missiles). */
  private splashHostile(pos: V3, radius: number, dmg: number, villageDmg = true) {
    const P = this.player;
    const dp = pos.distanceTo(this.lastPos);
    if (dp < radius + 3) this.hurtPlayer(dmg * (1 - clamp(dp / (radius + 3), 0, 1) * 0.6), "blast");
    for (const d of this.defs) {
      if (!d.alive) continue;
      const dd = Math.hypot(d.x - pos.x, d.y + 3 - pos.y, d.z - pos.z);
      if (dd < radius + 6) this.damageDefense(d, dmg * 1.4 * (1 - clamp(dd / (radius + 6), 0, 1) * 0.6));
    }
    if (villageDmg && this.hasVillage && Math.hypot(pos.x, pos.z) < VILLAGE_R + 40 && pos.y - groundAt(pos.x, pos.z) < 24) {
      this.village.hp = Math.max(0, this.village.hp - dmg * 0.075 * [0.8, 1, 1.3][this.difficulty]);
      let best: { x: number; y: number; z: number } | null = null, bd = 28 * 28;
      for (const h of this.houses) {
        const dd = (h.x - pos.x) ** 2 + (h.z - pos.z) ** 2;
        if (dd < bd) { bd = dd; best = h; }
      }
      if (best && Math.random() < 0.7) this.fx.fire(best.x, best.y + 1, best.z, rnd(3, 5), rnd(18, 34));
      if (this.village.hp <= 0) this.finish("defeat");
    }
    void P;
  }

  hurtPlayer(dmg: number, why: string) {
    const P = this.player;
    if (!this.active || P.dead || P.invuln > 0 || this.result) return;
    let d = dmg;
    if (P.aegis > 0) d *= 0.25;
    P.regenCD = 5;
    if (P.shield > 0) {
      const a = Math.min(P.shield, d);
      P.shield -= a;
      d -= a;
      this.fx.sparks(this.lastPos.x, this.lastPos.y, this.lastPos.z, 4, 14, 0.2, 0.3, 1);
    }
    if (d > 0) {
      P.hull -= d;
      P.hurtT = Math.min(1, P.hurtT + d * 0.06 + 0.15);
      this.audio.hurt();
      this.hooks.shake(Math.min(0.8, d * 0.05 + 0.12));
    }
    if (P.hull <= 0) this.killPlayer(why);
  }
  private killPlayer(_why: string) {
    const P = this.player;
    P.dead = true;
    P.lives--;
    P.respawnT = 3.2;
    this.fx.explode(this.lastPos.x, this.lastPos.y, this.lastPos.z, 12, { ground: false, burn: true, palette: [0xffc91f, 0xe8453c, 0x2b2d33, 0xfff4d6] });
    this.fx.fire(this.lastPos.x, this.lastPos.y, this.lastPos.z, 4, 3);
    this.hooks.shake(1.2);
    if (P.burnFire) P.burnFire.alive = false;
    P.burnFire = null;
    this.combo = 0;
    if (P.lives <= 0) {
      this.finish("defeat");
    } else this.hooks.toast(`Milo was shot down! ${P.lives} ${P.lives === 1 ? "life" : "lives"} left.`, "😿");
  }

  damageEnemy(e: Enemy, dmg: number, by: "player" | "def" | "env") {
    if (e.dying) return;
    e.hp -= dmg;
    e.hitFlash = 0.1;
    if (e.hp > 0) {
      if (e.hp < e.max * 0.35 && !e.burn && e.kind !== "alpha") e.burn = this.fx.fire(e.dog.group.position.x, e.dog.group.position.y, e.dog.group.position.z, e.radius * 0.28, 60, false);
      return;
    }
    this.killEnemy(e, by);
  }
  private killEnemy(e: Enemy, by: string) {
    e.dying = true;
    e.dieT = 0;
    const pos = e.dog.group.position;
    const st = ENEMY_STATS[e.kind];
    if (by === "player" || by === "def") {
      this.kills++;
      this.profile.stats.kills++;
    }
    this.reward(st.coins, st.score, pos);
    this.dropLoot(pos, e.kind === "alpha" ? 1 : e.kind === "courier" ? 1 : e.kind === "mastiff" || e.kind === "bulldog" ? 0.6 : 0.2);
    if (e.kind === "courier") {
      this.hooks.toast("Golden Courier shot down — jackpot!", "💰", "points");
      for (let i = 0; i < 3; i++) this.spawnCrate("coins", pos.clone().add(new V(rnd(-30, 30), rnd(-6, 6), rnd(-30, 30))));
    }
    if (e.kind === "alpha") {
      this.bossAlive = false;
      this.hooks.toast("ALPHA DOG DOWN!", "👑", "achievement");
      this.audio.jingle();
    }
    if (e.kind === "drone") {
      this.explodeAt(pos, 7);
      this.splashFriendly(pos, 14, 40);
      this.removeEnemy(e);
      return;
    }
    // breaking apart
    this.fx.chunksBurst(pos.x, pos.y, pos.z, e.kind === "alpha" ? 24 : 9, 18, e.kind === "alpha" ? 4 : 1.1, [0x15161b, 0x24262d, 0xc4202a, 0x3a3d46], true);
    this.fx.explode(pos.x, pos.y, pos.z, e.kind === "alpha" ? 18 : 4 + e.radius * 0.45, { ground: false, debris: false, shake: 0.4 });
    this.audio.boom(e.kind === "alpha" ? 1 : 0.5, e.kind === "alpha");
    e.vel.copy(e.dir).multiplyScalar(e.speed * 0.8);
    e.bank = (Math.random() < 0.5 ? -1 : 1) * rnd(2, 5);
  }
  private removeEnemy(e: Enemy) {
    e.dog.group.removeFromParent();
    if (e.burn) e.burn.alive = false;
    const i = this.enemies.indexOf(e);
    if (i >= 0) this.enemies.splice(i, 1);
    if (this.lock === e) this.lock = null;
    if (e === this.bossRef) this.bossRef = null;
  }

  damageDefense(d: Defense, dmg: number) {
    if (!d.alive) return;
    d.hp -= dmg;
    if (d.hp < d.max * 0.5 && d.fires.length < 1) {
      const f = this.fx.fire(d.x, d.y + 2, d.z, 2.4, 40);
      if (f) d.fires.push(f);
    }
    if (d.hp <= 0) {
      d.alive = false;
      d.rebuild = 40 - (this.defs.some((x) => x.type === "repair" && x.alive) ? 14 : 0);
      this.explodeAt(t1.set(d.x, d.y + 3, d.z), 10, { ground: true, burn: true });
      this.fx.fire(d.x, d.y + 1, d.z, 5, 30);
      d.model.group.visible = false;
      d.dome && (d.dome.mesh.visible = false);
      this.hooks.toast(`${defenseDef(d.type).name} destroyed! Rebuilding…`, "💥");
    }
  }

  damageStruct(s: Struct, dmg: number) {
    if (!s.alive) return;
    s.hp -= dmg;
    const frac = s.hp / s.max;
    const bigness = STRUCT_STATS[s.kind].big;
    const addFire = (size: number) => {
      const f = this.fx.fire(s.x + rnd(-1, 1) * s.hitR * 0.5, s.y + rnd(0.3, 0.9) * s.model.height * 0.6, s.z + rnd(-1, 1) * s.hitR * 0.5, size, 120, false);
      if (f) s.fires.push(f);
    };
    if (frac < 0.66 && s.fires.length < 1) addFire(bigness * 0.22);
    if (frac < 0.4 && s.fires.length < 2) addFire(bigness * 0.3);
    if (frac < 0.2 && s.fires.length < 3) addFire(bigness * 0.36);
    if (s.hp > 0) return;
    this.destroyStruct(s);
  }
  private destroyStruct(s: Struct) {
    s.alive = false;
    const st = STRUCT_STATS[s.kind];
    const pos = t1.set(s.x, s.cy, s.z);
    s.fires.forEach((f) => (f.alive = false));
    s.fires = [];
    s.model.group.visible = false;
    const ruin = makeRuin(s.model.radius);
    ruin.position.set(s.x, s.y, s.z);
    ruin.rotation.y = s.yaw;
    this.group.add(ruin);
    s.ruin = ruin;
    const big = st.big;
    this.explodeAt(pos, big * (s.kind === "fuel" ? 1.6 : 1.05), { ground: true, burn: true, shake: Math.min(1.6, big * 0.07) });
    for (let i = 0; i < 2 + Math.floor(big / 8); i++) {
      const a = Math.random() * TAU, r = Math.random() * s.model.radius * 0.7;
      this.fx.explode(s.x + Math.cos(a) * r, s.y + 2 + Math.random() * 4, s.z + Math.sin(a) * r, big * rnd(0.35, 0.6), { ground: true, debris: false, shake: 0.2 });
    }
    const nFires = 2 + Math.floor(big / 6);
    for (let i = 0; i < nFires; i++) {
      const a = (i / nFires) * TAU + Math.random(), r = i === 0 ? 0 : s.model.radius * rnd(0.2, 0.6);
      this.fx.fire(s.x + Math.cos(a) * r, s.y + 0.6, s.z + Math.sin(a) * r, big * rnd(0.22, 0.4), rnd(35, 70));
    }
    this.structsKilled++;
    this.profile.stats.structures++;
    this.reward(st.coins, st.score, pos);
    if (s.kind !== "tent" && s.kind !== "crates") this.dropLoot(pos, s.kind === "fortress" || s.kind === "estate" ? 1 : 0.45);
    if (s.kind === "crates") for (let i = 0; i < 2; i++) this.spawnCrate("coins", new V(s.x + rnd(-6, 6), s.y + 8, s.z + rnd(-6, 6)));
    if (s.kind === "fuel") {
      this.splashFriendly(pos, 64, 140);
      this.hooks.toast("Fuel depot detonated!", "⛽", "points");
    }
    if (s.kind === "radar") this.hooks.toast("Radar knocked out — fewer patrols!", "📡", "points");
    if (s.kind === "factory") this.hooks.toast("Biscuit Factory razed — no more reinforcements!", "🏭", "points");
    if (s.kind === "fortress") this.hooks.toast("COMMAND FORTRESS DESTROYED!", "🏯", "achievement");
    else if (st.big >= 13) this.hooks.toast(`${st.name} destroyed  +${st.coins}`, st.icon, "points");
    this.updateRadars();
  }
  private updateRadars() {
    this.radarAlive = this.structs.filter((s) => s.alive && s.kind === "radar").length;
  }

  // ------------------------------------------------------------------ helpers
  posOf(t: Tgt, out: V3): V3 {
    if (isEnemy(t)) return out.copy(t.dog.group.position);
    return out.set(t.x, t.cy, t.z);
  }
  private defenseBuff(d: Defense): number {
    let b = 1;
    for (const r of this.defs)
      if (r.alive && r.type === "radar" && Math.hypot(r.x - d.x, r.z - d.z) < defenseDef("radar").range[r.level - 1]) b += defenseDef("radar").power[r.level - 1] / 100;
    return Math.min(1.5, b);
  }
  private absorbByDome(pos: V3, dmg: number): boolean {
    for (const d of this.defs) {
      if (d.type !== "dome" || !d.alive || d.shield <= 0 || !d.dome) continue;
      const R = defenseDef("dome").range[d.level - 1];
      const dx = pos.x - d.x, dz = pos.z - d.z, dy = pos.y - d.y;
      if (dy < -2 || dx * dx + dz * dz + dy * dy > R * R) continue;
      d.shield -= dmg;
      (d.dome.mat.uniforms.hit as { value: number }).value = 1;
      this.fx.sparks(pos.x, pos.y, pos.z, 8, 16, 0.3, 0.5, 1.3, 0);
      if (d.shield <= 0) {
        d.shield = 0;
        d.domeDown = 16;
        d.dome.mesh.visible = false;
        this.fx.explode(d.x, d.y + 8, d.z, 7, { ground: false, debris: false, tint: 0x4aa8ff, shake: 0.3 });
        this.hooks.toast("Dome shield overloaded!", "🫧");
      }
      return true;
    }
    return false;
  }
  private nearestEnemy(from: V3, range: number, filter?: (e: Enemy) => boolean): Enemy | null {
    let best: Enemy | null = null, bd = range * range;
    for (const e of this.enemies) {
      if (e.dying || (filter && !filter(e))) continue;
      const d = e.dog.group.position.distanceToSquared(from);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  private arc(points: V3[]) {
    const a = this.arcs[this.arcIdx++ % this.arcs.length];
    const attr = a.line.geometry.getAttribute("position") as THREE.BufferAttribute;
    const n = 10;
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1), seg = Math.min(points.length - 2, Math.floor(k * (points.length - 1)));
      const kk = k * (points.length - 1) - seg;
      const p0 = points[seg], p1 = points[seg + 1];
      const j = i === 0 || i === n - 1 ? 0 : 2.4;
      attr.setXYZ(i, p0.x + (p1.x - p0.x) * kk + (Math.random() - 0.5) * j, p0.y + (p1.y - p0.y) * kk + (Math.random() - 0.5) * j, p0.z + (p1.z - p0.z) * kk + (Math.random() - 0.5) * j);
    }
    attr.needsUpdate = true;
    a.t = 0.14;
    a.line.visible = true;
  }

  // ------------------------------------------------------------------ powerups
  private applyPower(kind: PowerId) {
    const P = this.player, def = POWERS[kind];
    this.audio.powerup();
    this.hooks.toast(`${def.name}!`, def.icon, "points");
    switch (kind) {
      case "shield": P.aegis = def.dur; P.shield = Math.max(P.shield, this.stats.shield + 60); break;
      case "rapid": P.rapid = def.dur; break;
      case "double": P.dbl = def.dur; break;
      case "magnet": P.magnet = def.dur; break;
      case "slow": P.slow = def.dur; break;
      case "repair": P.hull = Math.min(P.hullMax, P.hull + P.hullMax * 0.5); break;
      case "rockets": P.rockets = Math.min(this.stats.rocketCap, P.rockets + 8); break;
      case "bombs": P.bombs = Math.min(this.stats.bombCap, P.bombs + 4); break;
      case "nuke": P.nukes = Math.min(3, P.nukes + 1); break;
      case "coins": this.addCoins(Math.round(120 * (1 + this.wave * 0.2))); break;
    }
  }

  // ------------------------------------------------------------------ MAIN UPDATE
  update(dt: number, f: Flight, planeGroup: THREE.Object3D, input: WarInput, camPos: V3, t: number) {
    if (!this.active) return;
    this.time += dt;
    this.lastPos.copy(f.pos);
    {
      const bc = this.bombCam;
      bc.cooldown = Math.max(0, bc.cooldown - dt);
      if (bc.active) {
        bc.age += dt;
        if (bc.proj && bc.proj.on && !bc.hit) { bc.pos.copy(bc.proj.mesh.position); bc.vel.copy(bc.proj.vel); }
        else if (!bc.hit) bc.hit = true; // shot down or expired: treat as impact where it was
        if (bc.hit) bc.since += dt;
        if ((bc.hit && bc.since > 2.2) || bc.age > 7 || this.player.dead) { bc.active = false; bc.proj = null; }
      }
    }
    this.radarTick(dt, f);
    const P = this.player;
    const edt = dt * (P.slow > 0 ? 0.5 : 1);
    const fwd = t1.set(0, 0, -1).applyQuaternion(f.quat).clone();
    const right = t2.set(1, 0, 0).applyQuaternion(f.quat).clone();

    // timers
    P.invuln = Math.max(0, P.invuln - dt);
    P.hurtT = Math.max(0, P.hurtT - dt * 1.6);
    P.rapid = Math.max(0, P.rapid - dt); P.dbl = Math.max(0, P.dbl - dt); P.magnet = Math.max(0, P.magnet - dt);
    P.slow = Math.max(0, P.slow - dt); P.aegis = Math.max(0, P.aegis - dt);
    P.gunCD -= dt; P.rocketCD -= dt; P.bombCD -= dt; P.regenCD -= dt;
    this.comboT -= dt;
    if (this.comboT <= 0) this.combo = 0;
    this.coinGainT -= dt;
    if (this.coinGainT <= 0) this.coinGain = 0;
    this.bannerT -= dt;
    if (this.warn) { this.warn.t -= dt; if (this.warn.t <= 0) this.warn = null; }
    this.time > 0 && this.updateRadars();

    if (this.result) {
      this.updateEntities(edt, f, fwd, right, camPos, t);
      return;
    }

    // respawn handling
    if (P.dead) {
      P.respawnT -= dt;
      planeGroup.visible = false;
      if (P.respawnT <= 0 && P.lives > 0) {
        P.dead = false;
        P.hull = P.hullMax;
        P.shield = this.stats.shield;
        P.invuln = 4;
        planeGroup.visible = true;
        this.hooks.respawn();
      }
    } else {
      // regen: shield, rockets, bombs
      if (P.regenCD <= 0 && P.shield < this.stats.shield + (P.aegis > 0 ? 60 : 0)) P.shield = Math.min(this.stats.shield + (P.aegis > 0 ? 60 : 0), P.shield + 12 * dt);
      P.rocketAcc += dt;
      if (P.rocketAcc > this.stats.rocketReload * 3 && P.rockets < this.stats.rocketCap) { P.rockets++; P.rocketAcc = 0; }
      P.bombAcc += dt;
      if (P.bombAcc > 6 && P.bombs < this.stats.bombCap) { P.bombs++; P.bombAcc = 0; }
      // weapon switching
      if (input.weapon !== null) {
        const r = ROCKETS[input.weapon - 1];
        if (r && (this.profile.rockets[r.id] ?? 0) > 0) {
          this.profile.rocketSel = r.id;
          this.hooks.toast(`${r.name} armed`, r.icon);
          this.audio.click();
        } else if (r) this.hooks.toast(`${r.name} is locked — buy it in the Hangar`, "🔒");
      }
      this.updateLock(f, fwd, dt);
      if (input.fire && P.gunCD <= 0) this.firePlayerGuns(f, fwd, right);
      if (input.rocket && P.rocketCD <= 0) this.fireRocket(f, fwd, right);
      if (input.bomb && P.bombCD <= 0) this.dropBomb(f);
      if (input.nuke) this.smartBomb(f);
      if (f.grounded && f.pos.distanceTo(t3.set(-330, f.pos.y, 0)) < 130) {
        P.hull = Math.min(P.hullMax, P.hull + 18 * dt);
        P.rockets = Math.min(this.stats.rocketCap, P.rockets + dt * 0.8);
        P.bombs = Math.min(this.stats.bombCap, P.bombs + dt * 0.5);
      }
      // damaged plane effects
      const hf = P.hull / P.hullMax;
      if (hf < 0.5 && Math.random() < dt * 20) this.fx.flameTrail(f.pos.x - fwd.x * 2, f.pos.y - fwd.y * 2 + 0.3, f.pos.z - fwd.z * 2, f.vel.x * 0.4, f.vel.y * 0.4, f.vel.z * 0.4, hf < 0.25 ? 1.1 : 0.6);
      if (hf < 0.25) {
        if (!P.burnFire) P.burnFire = this.fx.fire(f.pos.x, f.pos.y, f.pos.z, 1.6, 9999, false);
        if (P.burnFire) { P.burnFire.x = f.pos.x - fwd.x * 1.6; P.burnFire.y = f.pos.y - 0.5; P.burnFire.z = f.pos.z - fwd.z * 1.6; P.burnFire.ttl = 9999; }
      } else if (P.burnFire) { P.burnFire.alive = false; P.burnFire = null; }
      // collisions with estates
      for (const s of this.structs) {
        if (!s.alive) continue;
        const dx = f.pos.x - s.x, dz = f.pos.z - s.z;
        if (dx * dx + dz * dz < (s.model.radius * 0.7) ** 2 && f.pos.y < s.y + s.model.height) {
          this.hurtPlayer(14, "crash");
          this.damageStruct(s, 60);
          f.vel.multiplyScalar(0.6);
          f.pos.y = s.y + s.model.height + 2;
        }
      }
    }
    this.updateEntities(edt, f, fwd, right, camPos, t);
    this.updateDirector(edt, f);
    if (this.stormRestore && (this.stormRestore.t -= dt) <= 0) {
      this.hooks.setWeather(this.stormRestore.w);
      this.stormRestore = null;
    }
  }

  private updateLock(f: Flight, fwd: V3, dt: number) {
    this.lockT -= dt;
    if (this.lockT > 0 && this.lock && (isEnemy(this.lock) ? !this.lock.dying : this.lock.alive)) return;
    this.lockT = 0.12;
    let best: Tgt | null = null, bc = 0.93;
    const range = this.stats.lock;
    const tmp = t4;
    for (const e of this.enemies) {
      if (e.dying) continue;
      tmp.copy(e.dog.group.position).sub(f.pos);
      const d = tmp.length();
      if (d > range) continue;
      const c = tmp.divideScalar(d).dot(fwd) + (e.kind === "alpha" ? 0.05 : 0);
      if (c > bc) { bc = c; best = e; }
    }
    if (!best) {
      bc = 0.94;
      for (const s of this.structs) {
        if (!s.alive) continue;
        tmp.set(s.x, s.cy, s.z).sub(f.pos);
        const d = tmp.length();
        if (d > range * 1.2 || d < 25) continue;
        const c = tmp.divideScalar(d).dot(fwd);
        if (c > bc) { bc = c; best = s; }
      }
    }
    this.lock = best;
  }

  // ------------------------------------------------------------------ entities
  private updateEntities(dt: number, f: Flight, fwd: V3, right: V3, camPos: V3, t: number) {
    this.updateProjectiles(dt, f);
    this.updateEnemies(dt, f, t);
    this.updateStructs(dt, f, t);
    this.updateDefenses(dt, f, t);
    this.updateAllies(dt, t);
    this.updateCrates(dt, f);
    this.updateZones(dt);
    for (const a of this.arcs) if (a.line.visible) { a.t -= dt; if (a.t <= 0) a.line.visible = false; (a.line.material as THREE.LineBasicMaterial).opacity = clamp(a.t / 0.14, 0, 1); }
    void fwd; void right; void camPos;
  }

  private updateProjectiles(dt: number, f: Flight) {
    for (const kind of Object.keys(this.pools) as VisKind[])
      for (const p of this.pools[kind]) {
        if (!p.on) continue;
        p.ttl -= dt;
        const pos = p.mesh.position;
        p.prev.copy(pos);
        if (p.grav) p.vel.y -= p.grav * dt;
        // homing
        if (p.homing > 0) {
          if (p.team === "p" || p.team === "d") {
            if (p.target && (isEnemy(p.target) ? !p.target.dying : p.target.alive)) {
              const tp = this.posOf(p.target, t3);
              const sp = p.vel.length();
              const want = t4.copy(tp).sub(pos).normalize().multiplyScalar(sp);
              p.vel.lerp(want, 1 - Math.exp(-dt * p.homing));
              if (p.cluster && pos.distanceTo(tp) < 55) { this.clusterBurst(p); continue; }
            }
          } else if (p.team === "e") {
            const sp = p.vel.length();
            const want = t4.copy(f.pos).sub(pos).normalize().multiplyScalar(sp);
            p.vel.lerp(want, 1 - Math.exp(-dt * p.homing));
          }
          if (p.vel.lengthSq() > 1) {
            t5.copy(p.vel).normalize();
            mm.lookAt(ZERO, t5, UP);
            p.mesh.quaternion.setFromRotationMatrix(mm);
          }
        }
        pos.addScaledVector(p.vel, dt);
        if (p.kind === "rocket" || p.kind === "missile" || p.kind === "meteor") {
          const col = p.kind === "rocket" ? rocketDef((p.rid || "whisker") as RocketId).color : p.kind === "missile" ? 0xff6a3a : 0xff8a2a;
          this.fx.flameTrail(pos.x, pos.y, pos.z, p.vel.x * 0.1, p.vel.y * 0.1, p.vel.z * 0.1, p.kind === "meteor" ? 2.6 : p.rid === "nova" ? 1.6 : 0.7);
          if (p.rid === "napalm" && Math.random() < 0.5) this.fx.glint(pos.x, pos.y, pos.z, rnd(-3, 3), rnd(-3, 1), rnd(-3, 3), 0.7, 1.3, 0.9);
          void col;
        }
        if (p.kind === "tracer" && p.vel.lengthSq() > 0) {
          /* oriented at spawn */
        }
        // dome absorption for hostile shots
        if (p.team === "e" && (p.kind === "ebolt" || p.kind === "bomb" || p.kind === "missile" || p.kind === "shell") && this.absorbByDome(pos, p.dmg)) {
          this.killProj(p);
          continue;
        }
        const gh = groundAt(pos.x, pos.z);
        let hit = false;
        if (p.ttl <= 0) hit = true;
        else if (pos.y < gh + 0.4) hit = true;
        if (!hit) hit = this.projectileHits(p, f);
        if (hit) this.projectileImpact(p, f);
      }
  }

  private projectileHits(p: Proj, f: Flight): boolean {
    const pos = p.mesh.position;
    if (p.team === "e") {
      if (p.kind === "shell") {
        if (pos.distanceToSquared(f.pos) < 16 * 16 && p.ttl < p.life0 - 0.15) return true;
        return false;
      }
      if (!this.player.dead && segDist2(p.prev, pos, f.pos) < (3.6 + (p.kind === "bomb" ? 2 : 0)) ** 2) return true;
      for (const d of this.defs) if (d.alive && p.kind !== "bomb" && segDist2(p.prev, pos, t3.set(d.x, d.y + 4, d.z)) < 7 * 7) return true;
      for (const a of this.allies) if (!a.dead && segDist2(p.prev, pos, a.pos) < 3.5 * 3.5) { a.hp -= p.dmg; if (a.hp <= 0) { a.dead = 18; a.plane.group.visible = false; this.fx.explode(a.pos.x, a.pos.y, a.pos.z, 5, { debris: false }); } return true; }
      return false;
    }
    if (p.kind === "bomb" || p.kind === "meteor") return false;
    // player/defense projectiles vs enemy aircraft, missiles and estates
    for (const e of this.enemies) {
      if (e.dying) continue;
      const r = e.radius + (p.kind === "rocket" ? 1.6 : 0.6);
      if (segDist2(p.prev, pos, e.dog.group.position) < r * r) { p.target = e; return true; }
    }
    for (const s of this.structs) {
      if (!s.alive) continue;
      t3.set(s.x, s.cy, s.z);
      if (segDist2(p.prev, pos, t3) < (s.hitR + 1) ** 2) { p.target = s; return true; }
    }
    for (const m of this.pools.missile) if (m.on && m.team === "e" && segDist2(p.prev, pos, m.mesh.position) < 3.2 * 3.2) { this.explodeAt(m.mesh.position, 5); this.killProj(m); this.reward(15, 30, m.mesh.position); return true; }
    return false;
  }

  private clusterBurst(p: Proj) {
    const pos = p.mesh.position.clone();
    this.killProj(p);
    this.fx.sparks(pos.x, pos.y, pos.z, 18, 14, 1, 0.6, 1.4);
    for (let i = 0; i < 6; i++) {
      const dir = new V(rnd(-1, 1), rnd(-0.5, 0.4), rnd(-1, 1)).normalize().add(p.vel.clone().normalize().multiplyScalar(1.4)).normalize();
      const b = this.spawnProj("bomb", "p", pos, dir, rnd(34, 58), 3, p.dmg, p.splash);
      if (b) { b.grav = 18; b.mesh.scale.setScalar(0.55); b.tag = "bomblet"; }
    }
    this.audio.boom(0.3);
  }

  private projectileImpact(p: Proj, f: Flight) {
    const pos = p.mesh.position.clone();
    this.killProj(p);
    p.mesh.scale.setScalar(1);
    const gh = groundAt(pos.x, pos.z);
    if (p.team === "e") {
      if (p.kind === "ebolt") {
        if (segDist2(p.prev, pos, f.pos) < 4.5 * 4.5 && !this.player.dead) this.hurtPlayer(p.dmg, "bullet");
        else for (const d of this.defs) if (d.alive && pos.distanceToSquared(t3.set(d.x, d.y + 4, d.z)) < 12 * 12) this.damageDefense(d, p.dmg);
        this.fx.sparks(pos.x, pos.y, pos.z, 4, 10, 0.7, 0.3, 1);
        return;
      }
      if (p.kind === "shell") {
        this.fx.sparks(pos.x, pos.y, pos.z, 14, 20, 0.9, 0.5, 1.5);
        this.fx.smokePuff(pos.x, pos.y, pos.z, 4, 6, 0.04, 2.2, 1);
        this.fx.explode(pos.x, pos.y, pos.z, 3.2, { debris: false, shake: 0.06 });
        if (pos.distanceToSquared(f.pos) < 16 * 16) this.hurtPlayer(p.dmg * (1 - pos.distanceTo(f.pos) / 22), "flak");
        return;
      }
      if (p.kind === "missile") {
        this.explodeAt(pos, 8);
        this.splashHostile(pos, 18, p.dmg, false);
        return;
      }
      // bomb
      this.explodeAt(pos, 11 + p.splash * 0.25, { ground: pos.y - gh < 15, burn: true });
      this.splashHostile(pos, p.splash, p.dmg);
      return;
    }
    // ---- player / defense projectiles
    if (p.kind === "tracer") {
      const tgt = p.target;
      if (tgt && isEnemy(tgt)) {
        this.damageEnemy(tgt, p.dmg, p.team === "p" ? "player" : "def");
        this.fx.sparks(pos.x, pos.y, pos.z, 3, 12, 1, 0.3, 1);
      } else if (tgt) {
        this.damageStruct(tgt, p.dmg * 0.8);
        this.fx.sparks(pos.x, pos.y, pos.z, 4, 14, 1, 0.35, 1);
        this.fx.smokePuff(pos.x, pos.y, pos.z, 1, 2.4, 0.3, 1.2, 2);
      } else if (pos.y < gh + 1) {
        this.fx.sparks(pos.x, gh + 0.5, pos.z, 3, 8, 0.6, 0.3, 0.8);
        this.fx.smokePuff(pos.x, gh + 0.6, pos.z, 1, 2.2, 0.45, 0.9, 1.5);
      }
      return;
    }
    if (p.kind === "meteor") {
      this.explodeAt(pos, 20, { ground: true, burn: true, shake: 0.7 });
      this.splashFriendly(pos, 30, 160);
      if (pos.distanceTo(f.pos) < 24) this.hurtPlayer(18, "meteor");
      this.fx.fire(pos.x, gh + 0.5, pos.z, 5, 22);
      return;
    }
    const isRocket = p.kind === "rocket";
    const nova = p.rid === "nova";
    const size = isRocket ? clamp(p.splash * 0.42, 5, 22) : 8 + p.splash * 0.2;
    const onWater = heightAt(pos.x, pos.z) < 0.4 && pos.y < 6;
    if (p.kind === "bomb" && this.bombCam.proj === p) {
      const bc = this.bombCam;
      bc.hit = true; bc.since = 0; bc.impact.copy(pos); bc.water = onWater;
    }
    if (onWater) this.fx.splash(pos.x, pos.z, size);
    this.explodeAt(pos, size, { ground: pos.y - gh < size, burn: true, shake: nova ? 1.4 : 0.4 });
    this.splashFriendly(pos, p.splash, p.dmg);
    if (p.target) {
      // direct-hit bonus
      if (isEnemy(p.target)) this.damageEnemy(p.target, p.dmg * 0.6, p.team === "p" ? "player" : "def");
      else this.damageStruct(p.target, p.dmg * 0.6);
    }
    if (p.rid === "napalm") this.napalm(pos.x, gh, pos.z, 18 + p.lvl * 3, 10 + p.lvl * 3);
    if (p.tag === "bomblet") this.fx.sparks(pos.x, pos.y, pos.z, 8, 14);
  }

  private napalm(x: number, _y: number, z: number, r: number, ttl: number) {
    const fires: Fire[] = [];
    const n = 6 + Math.floor(r / 4);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * r;
      const f = this.fx.fire(x + Math.cos(a) * d, groundAt(x + Math.cos(a) * d, z + Math.sin(a) * d) + 0.2, z + Math.sin(a) * d, rnd(3, 5.5), ttl + rnd(-2, 3));
      if (f) fires.push(f);
    }
    this.zones.push({ x, z, r, ttl, dps: 22, tick: 0, fires });
  }
  private updateZones(dt: number) {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.ttl -= dt;
      z.tick -= dt;
      if (z.tick <= 0) {
        z.tick = 0.5;
        for (const s of this.structs) if (s.alive && Math.hypot(s.x - z.x, s.z - z.z) < z.r + s.hitR * 0.6) this.damageStruct(s, z.dps * 0.5);
        for (const e of this.enemies) if (!e.dying && Math.hypot(e.dog.group.position.x - z.x, e.dog.group.position.z - z.z) < z.r && e.dog.group.position.y < groundAt(z.x, z.z) + 14) this.damageEnemy(e, z.dps * 0.5, "player");
      }
      if (z.ttl <= 0) this.zones.splice(i, 1);
    }
  }

  // ------------------------------------------------------------------ enemy AI
  private steer(e: Enemy, desired: V3, dt: number, mul = 1) {
    const cosA = clamp(e.dir.dot(desired), -1, 1);
    const ang = Math.acos(cosA);
    if (ang < 1e-3) return;
    const k = Math.min(1, (e.turn * mul * dt) / ang);
    const nd = t5.copy(e.dir);
    if (cosA < -0.98) nd.add(t4.set(-e.dir.z, 0, e.dir.x).multiplyScalar(0.5));
    nd.lerp(desired, k).normalize();
    const turnY = (e.dir.x * nd.z - e.dir.z * nd.x) / Math.max(dt, 1e-4);
    e.bank += (clamp(turnY * 0.9, -1.1, 1.1) - e.bank) * Math.min(1, dt * 4);
    e.dir.copy(nd);
  }
  private terrainAvoid(e: Enemy, desired: V3) {
    const p = e.dog.group.position;
    const ahead = groundAt(p.x + e.dir.x * 160, p.z + e.dir.z * 160);
    const here = groundAt(p.x, p.z);
    const need = Math.max(ahead, here) + 40;
    if (p.y < need) desired.y += clamp((need - p.y) / 40, 0, 1.2);
    if (p.y > 420) desired.y -= 0.5;
    desired.normalize();
  }

  private updateEnemies(dt: number, f: Flight, t: number) {
    const diffAcc = [1.3, 1, 0.8][this.difficulty];
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const g = e.dog.group, p = g.position;
      for (const pr of e.dog.props) pr.rotation.z += dt * 38;
      if (e.dog.tail) e.dog.tail.rotation.z = Math.sin(t * 7 + e.phase) * 0.35;
      if (e.burn) { e.burn.x = p.x; e.burn.y = p.y; e.burn.z = p.z; e.burn.ttl = 60; }
      if (e.dying) { this.updateDying(e, dt, i); continue; }
      const toP = t1.copy(f.pos).sub(p);
      const dist = toP.length();
      let desired = t2.copy(e.dir);
      let speed = e.speed;
      e.stateT -= dt;
      e.fireCD -= dt;
      e.bombCD -= dt;
      const playerAlive = !this.player.dead;
      switch (e.state) {
        case "attack": {
          if (e.tgtKind === "ground") {
            desired.copy(e.tgt).sub(p);
            desired.y += 30;
            const dg = Math.hypot(desired.x, desired.z);
            desired.normalize();
            if (dg < 220 && dg > 40 && e.fireCD <= 0) {
              e.fireCD = 0.1;
              this.enemyBolt(p, e.tgt.clone().setY(e.tgt.y + 4), ZERO, 260, 4 * (1 + this.difficulty * 0.3), 0.07);
            }
            if (dg < 60 || e.stateT <= 0) { e.state = "break"; e.stateT = rnd(2, 3.5); e.tgtKind = Math.random() < 0.6 ? "player" : "ground"; if (e.tgtKind === "ground") this.pickGroundTarget(e); }
            speed *= 1.12;
            break;
          }
          if (!playerAlive) { desired.set(Math.cos(t * 0.3 + e.phase), 0.05, Math.sin(t * 0.3 + e.phase)); break; }
          const lead = t3.copy(f.pos).addScaledVector(f.vel, dist / 300);
          desired.copy(lead).sub(p).normalize();
          const aimDot = e.dir.dot(desired);
          if (dist < 520 && aimDot > 0.985 && e.fireCD <= 0) {
            e.fireCD = 0.11;
            const dmg = (e.kind === "dobermann" ? 3.6 : 4.6) * (1 + this.difficulty * 0.3);
            for (const s of [-1, 1]) this.enemyBolt(t4.copy(p).addScaledVector(t5.set(-e.dir.z, 0, e.dir.x), s * 2), f.pos, f.vel, 300, dmg, 0.035 * diffAcc);
            if (Math.random() < 0.3) this.audio.gun(clamp(1 - dist / 700, 0.05, 0.35));
          }
          if (dist < 75 || e.stateT <= 0) { e.state = "break"; e.stateT = rnd(1.8, 3.2); e.phase = Math.random() * TAU; }
          break;
        }
        case "break": {
          desired.set(Math.cos(e.phase) * 0.8, 0.35 + Math.sin(e.phase) * 0.3, Math.sin(e.phase) * 0.8).normalize();
          if (e.stateT <= 0) { e.state = "attack"; e.stateT = rnd(5, 9); }
          speed *= 1.1;
          break;
        }
        case "bomb": {
          const gt = e.tgt;
          desired.set(gt.x - p.x, 0, gt.z - p.z);
          const dg = desired.length();
          desired.normalize();
          desired.y = clamp((gt.y + 120 - p.y) / 160, -0.25, 0.3);
          desired.normalize();
          if (dg < 40 && e.bombCD <= 0 && e.bombs < 4) {
            e.bombCD = 0.35;
            e.bombs++;
            const b = this.spawnProj("bomb", "e", t4.copy(p).setY(p.y - 3), e.dir, e.speed * 0.8, 14, 52 * (1 + this.difficulty * 0.25), 24);
            if (b) { b.grav = 20; b.vel.set(e.dir.x * e.speed * 0.8, -2, e.dir.z * e.speed * 0.8); b.mesh.scale.setScalar(1.3); }
            this.audio.whistle(0.25);
          }
          if (e.bombs >= 4 && dg > 200) { e.bombs = 0; e.runs++; this.pickGroundTarget(e); }
          if (e.runs >= 3 && dg > 700) { e.state = "run"; e.tgt.set(-p.x * 3, 150, -p.z * 3); }
          if (dist < 380 && e.fireCD <= 0 && playerAlive) { e.fireCD = 0.4; this.enemyBolt(p, f.pos, f.vel, 280, 3.5, 0.06); }
          break;
        }
        case "kamikaze": {
          const tp = e.tgtKind === "ground" ? e.tgt : f.pos;
          desired.copy(tp).sub(p).normalize();
          if (e.tgtKind === "player" && !playerAlive) e.tgtKind = "ground";
          if (e.tgtKind === "ground" && !e.tgtRef) this.pickGroundTarget(e);
          const dd = p.distanceTo(tp);
          if (dd < 9 || p.y < groundAt(p.x, p.z) + 3) {
            this.explodeAt(p, 8, { burn: true });
            this.splashHostile(p, 20, 34);
            this.removeEnemy(e);
            continue;
          }
          break;
        }
        case "orbit": {
          const ang = Math.atan2(p.z - f.pos.z, p.x - f.pos.x);
          const want = t3.set(f.pos.x + Math.cos(ang + 0.5) * 260, f.pos.y + 60, f.pos.z + Math.sin(ang + 0.5) * 260);
          desired.copy(want).sub(p).normalize();
          if (dist < 600 && e.fireCD <= 0 && playerAlive) {
            e.fireCD = 0.14;
            for (const s of [-1, 1]) this.enemyBolt(t4.copy(p).addScaledVector(t5.set(-e.dir.z, 0, e.dir.x), s * 6), f.pos, f.vel, 290, 5.5 * (1 + this.difficulty * 0.3), 0.04 * diffAcc);
          }
          e.special -= dt;
          if (e.special <= 0 && dist < 900 && playerAlive) {
            e.special = rnd(7, 11);
            const m = this.spawnProj("missile", "e", p, t4.copy(f.pos).sub(p).normalize(), 92, 8, 20 * (1 + this.difficulty * 0.25), 12);
            if (m) { m.homing = 1.5 + this.difficulty * 0.3; m.mesh.material = m.mesh.material; }
            this.hooks.toast("Missile launch! Break away!", "⚠️");
            this.audio.alarm();
          }
          break;
        }
        case "run": {
          desired.copy(e.tgt).sub(p).normalize();
          if (Math.hypot(p.x, p.z) > 1500) { this.removeEnemy(e); continue; }
          break;
        }
        case "boss": {
          this.updateBoss(e, f, dt, t, desired);
          break;
        }
      }
      this.terrainAvoid(e, desired);
      this.steer(e, desired, dt, 1);
      e.speed += (speed - e.speed) * Math.min(1, dt * 1.5);
      const sp = e.speed * (this.player.slow > 0 ? 0.5 : 1);
      p.addScaledVector(e.dir, sp * dt / (this.player.slow > 0 ? 0.5 : 1));
      e.vel.copy(e.dir).multiplyScalar(sp);
      this.orient(g, e.dir, e.bank);
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.fromFactory && Math.hypot(p.x, p.z) > 2200) this.removeEnemy(e);
    }
  }

  private orient(g: THREE.Object3D, dir: V3, bank: number) {
    mm.lookAt(ZERO, dir, UP);
    g.quaternion.setFromRotationMatrix(mm);
    qb.setFromAxisAngle(t5.set(0, 0, 1), -bank);
    g.quaternion.multiply(qb);
    void qa;
  }

  private updateDying(e: Enemy, dt: number, idx: number) {
    e.dieT += dt;
    const g = e.dog.group, p = g.position;
    e.vel.y -= (e.kind === "alpha" ? 14 : 30) * dt;
    p.addScaledVector(e.vel, dt);
    g.rotation.z += e.bank * dt;
    g.rotation.x += dt * (e.kind === "alpha" ? 0.05 : 0.7);
    this.fx.flameTrail(p.x, p.y, p.z, e.vel.x * 0.1, e.vel.y * 0.1, p.z * 0 + e.vel.z * 0.1, e.radius * 0.18);
    if (e.kind === "alpha" && Math.random() < dt * 5) this.fx.explode(p.x + rnd(-30, 30), p.y + rnd(-6, 8), p.z + rnd(-30, 30), rnd(6, 12), { debris: false, shake: 0.3 });
    if (p.y < groundAt(p.x, p.z) + 2 || e.dieT > 9) {
      this.explodeAt(p, e.kind === "alpha" ? 40 : 7 + e.radius * 0.7, { ground: true, burn: true, shake: e.kind === "alpha" ? 1.6 : 0.6 });
      this.fx.fire(p.x, groundAt(p.x, p.z) + 0.5, p.z, e.kind === "alpha" ? 16 : 3 + e.radius * 0.3, e.kind === "alpha" ? 60 : 16);
      this.splashFriendly(p, 20 + e.radius, 60);
      this.removeEnemy(e);
    }
    void idx;
  }

  private updateBoss(e: Enemy, f: Flight, dt: number, t: number, desired: V3) {
    const p = e.dog.group.position;
    const ang = t * 0.045;
    const cx = this.hasVillage ? 0 : f.pos.x, cz = this.hasVillage ? 0 : f.pos.z;
    desired.set(cx + Math.cos(ang) * 520 - p.x, 230 - p.y, cz + Math.sin(ang) * 520 - p.z).normalize();
    const enraged = e.hp < e.max * 0.5;
    e.fireCD -= 0;
    const dist = p.distanceTo(f.pos);
    // turret volleys
    if (dist < 900 && !this.player.dead && e.fireCD <= 0) {
      e.fireCD = enraged ? 0.16 : 0.26;
      for (const [x, z] of [[-30, 14], [30, 14], [-10, 22], [10, 22]] as const) {
        const w = t4.set(x, 3, z).applyQuaternion(e.dog.group.quaternion).add(p);
        this.enemyBolt(w, f.pos, f.vel, 310, 5.5 * (1 + this.difficulty * 0.3), 0.05);
      }
    }
    e.spawnDroneT -= dt;
    if (e.spawnDroneT <= 0) {
      e.spawnDroneT = enraged ? 7 : 11;
      for (let i = 0; i < 2; i++) this.spawnEnemy("drone", t4.copy(p).add(new V(rnd(-20, 20), -8, rnd(-20, 20))), t5.copy(f.pos).sub(p).normalize());
      this.hooks.toast("Alpha Dog launches Bone Drones!", "🦴");
    }
    e.special -= dt;
    if (e.special <= 0) {
      e.special = enraged ? 9 : 14;
      for (let i = 0; i < 7; i++) {
        setTimeout(() => {
          if (!this.active || e.dying) return;
          const bx = e.dog.group.position;
          const b = this.spawnProj("bomb", "e", t4.set(bx.x + rnd(-25, 25), bx.y - 6, bx.z + rnd(-15, 15)), e.dir, e.speed, 14, 62, 26);
          if (b) { b.grav = 20; b.mesh.scale.setScalar(1.6); b.vel.set(e.dir.x * e.speed, -3, e.dir.z * e.speed); }
        }, i * 260);
      }
      this.audio.alarm();
    }
    if (enraged && Math.random() < dt * 14) this.fx.flameTrail(p.x + rnd(-30, 30), p.y + rnd(-3, 3), p.z + rnd(-10, 20), 0, 4, 0, 1.4);
    if (this.hasVillage === false) this.fortressRef; // objective tracked elsewhere
  }

  // ------------------------------------------------------------------ estates AI
  private updateStructs(dt: number, f: Flight, t: number) {
    const P = this.player;
    for (const s of this.structs) {
      if (!s.alive) {
        s.smokeT -= dt;
        continue;
      }
      const d = Math.hypot(s.x - f.pos.x, s.z - f.pos.z);
      if (s.anchor) {
        s.anchor.ph += dt * 0.06;
        s.x = s.anchor.x + Math.cos(s.anchor.ph) * 60;
        s.z = s.anchor.z + Math.sin(s.anchor.ph) * 60;
        s.yaw = -s.anchor.ph;
        s.model.group.position.set(s.x, 0.4 + Math.sin(t * 1.2 + s.id) * 0.3, s.z);
        s.model.group.rotation.set(Math.sin(t * 0.9 + s.id) * 0.02, s.yaw + Math.PI, Math.sin(t * 0.7) * 0.025);
      }
      if (s.model.dish) s.model.dish.rotation.y += dt * 1.4;
      // chimney smoke
      if (s.kind === "factory" && d < 1600 && Math.random() < dt * 4) this.fx.smokePuff(s.x, s.y + 24, s.z, 1, 5, 0.18, 6, 5);
      s.cd -= dt;
      s.cd2 -= dt;
      if (P.dead || d > 1500) continue;
      const aim = (obj: THREE.Object3D | null) => {
        if (!obj) return;
        const a = Math.atan2(-(f.pos.x - s.x), -(f.pos.z - s.z));
        obj.rotation.y = a - s.model.group.rotation.y;
      };
      const mz = t4.set(s.x, s.y + s.model.muzzle + 2, s.z);
      switch (s.kind) {
        case "flak":
          aim(s.model.turret);
          if (d < 800 && f.pos.y - s.y > 8 && s.cd <= 0) {
            s.cd = rnd(1.4, 2.1) * [1.2, 1, 0.8][this.difficulty];
            this.flakShell(mz, f, 7 + this.difficulty * 2);
          }
          break;
        case "watch":
          if (d < 650 && s.cd <= 0) { s.cd = rnd(1.6, 2.6); for (let i = 0; i < 3; i++) setTimeout(() => this.active && s.alive && this.enemyBolt(mz, f.pos, f.vel, 280, 3.4, 0.06), i * 120); }
          break;
        case "estate":
          if (d < 650 && s.cd <= 0) { s.cd = 0.5; this.enemyBolt(t4.set(s.x + rnd(-10, 10), s.y + 18, s.z + rnd(-5, 5)), f.pos, f.vel, 290, 4, 0.05); }
          if (d < 900 && s.cd2 <= 0) { s.cd2 = 3; this.flakShell(mz.setY(s.y + 28), f, 8 + this.difficulty * 2); }
          break;
        case "fortress": {
          const pts = s.flakPts.length ? s.flakPts : [new V(0, 30, 0)];
          if (d < 1000 && s.cd <= 0) {
            s.cd = 1.1;
            const pt = pts[Math.floor(Math.random() * pts.length)];
            this.flakShell(t4.copy(pt).applyAxisAngle(UP, s.yaw).add(t5.set(s.x, s.y, s.z)).clone(), f, 9 + this.difficulty * 2);
          }
          if (d < 700 && s.cd2 <= 0) { s.cd2 = 0.4; this.enemyBolt(t4.set(s.x + rnd(-12, 12), s.y + 40, s.z + rnd(-12, 12)), f.pos, f.vel, 300, 4.4, 0.05); }
          if (s.hp < s.max * 0.5 && !this.bossSpawned && !this.hasVillage) this.launchBoss(true);
          break;
        }
        case "boat":
          if (d < 700 && s.cd <= 0) { s.cd = 1.8; this.flakShell(mz, f, 6 + this.difficulty * 2); }
          break;
        case "silo":
          if (d < 1100 && s.cd <= 0) {
            s.cd = rnd(10, 14);
            const m = this.spawnProj("missile", "e", t4.set(s.x, s.y + 22, s.z), UP, 55, 9, 22 * (1 + this.difficulty * 0.25), 12);
            if (m) { m.homing = 1.8; m.vel.set(rnd(-3, 3), 60, rnd(-3, 3)); }
            this.audio.alarm();
            this.hooks.toast("Missile launched from a silo!", "🚀");
          }
          break;
        case "factory":
          break;
        default:
          break;
      }
    }
    // factories launch reinforcements
    this.factoryT -= dt;
    if (this.factoryT <= 0) {
      this.factoryT = (this.hasVillage ? 38 : 30) * (1 + this.radarAlive * 0) * (1 + 0.1 * this.structs.filter((s) => s.kind === "radar" && !s.alive).length);
      const fac = this.structs.filter((s) => s.alive && s.kind === "factory");
      const fromFac = this.enemies.filter((e) => e.fromFactory && !e.dying).length;
      if (fac.length && fromFac < 4 && this.enemies.filter((e) => !e.dying).length < 12 && (this.hasVillage ? this.phase === "wave" || this.phase === "boss" : true)) {
        const fct = pickOf(fac);
        const e = this.spawnEnemy("hound", t4.set(fct.x, fct.y + 30, fct.z), new V(0, 0.4, 0).add(t5.set(rnd(-1, 1), 0, rnd(-1, 1))).normalize(), true);
        e.state = "attack";
        this.hooks.toast("A Biscuit Factory scrambles a Hound!", "🏭");
      }
    }
  }

  private launchBoss(fromFortress = false) {
    if (this.bossSpawned) return;
    this.bossSpawned = true;
    const a = Math.random() * TAU;
    const e = this.spawnAtBearing("alpha", a, 260, fromFortress ? 700 : 1300);
    e.hp = e.max = ENEMY_STATS.alpha.hp * [0.7, 1, 1.4][this.difficulty];
    this.banner = "ALPHA DOG INBOUND";
    this.bannerSub = "A colossal flying wing — take out its turrets and bring it down!";
    this.bannerT = 6;
    this.audio.alarm();
    this.warn = { ang: a, t: 8, text: "ALPHA DOG" };
  }

  // ------------------------------------------------------------------ defenses AI
  private updateDefenses(dt: number, f: Flight, t: number) {
    if (!this.hasVillage) return;
    for (const d of this.defs) {
      if (!d.alive) {
        d.rebuild -= dt;
        if (d.rebuild <= 0) {
          d.alive = true; d.hp = d.max; d.model.group.visible = true; d.fires.forEach((x) => (x.alive = false)); d.fires = [];
          if (d.dome) { d.shield = d.shieldMax; d.dome.mesh.visible = true; }
          this.audio.build();
          this.hooks.toast(`${defenseDef(d.type).name} rebuilt`, defenseDef(d.type).icon);
        }
        continue;
      }
      const def = defenseDef(d.type), li = d.level - 1;
      const buff = this.defenseBuff(d);
      const range = def.range[li] * buff;
      d.cd -= dt;
      d.cd2 -= dt;
      const from = t1.set(d.x, d.y + d.model.muzzleY, d.z);
      const faceTo = (tp: V3) => {
        if (d.model.turret) d.model.turret.rotation.y = Math.atan2(-(tp.x - d.x), -(tp.z - d.z)) - d.model.group.rotation.y;
        if (d.model.pitch) d.model.pitch.rotation.x = Math.atan2(tp.y - from.y, Math.hypot(tp.x - d.x, tp.z - d.z));
      };
      switch (d.type) {
        case "flak": {
          const e = this.nearestEnemy(from, range);
          if (e && d.cd <= 0) {
            faceTo(e.dog.group.position);
            d.cd = 0.13 / (0.8 + buff * 0.2);
            const lead = t2.copy(e.dog.group.position).addScaledVector(e.vel, from.distanceTo(e.dog.group.position) / 430);
            const dir = t3.copy(lead).sub(from).normalize();
            dir.x += (Math.random() - 0.5) * 0.02; dir.y += (Math.random() - 0.5) * 0.02; dir.z += (Math.random() - 0.5) * 0.02;
            this.spawnProj("tracer", "d", from, dir.normalize(), 430, 1.6, def.power[li] * (e.kind === "alpha" ? 1.2 : 1));
            if (Math.random() < 0.25) this.audio.gun(0.12);
          } else if (e) faceTo(e.dog.group.position);
          break;
        }
        case "rocketpod": {
          const e = this.nearestEnemy(from, range, (q) => q.kind !== "drone" || Math.random() < 0.3);
          if (e) faceTo(e.dog.group.position);
          if (e && d.cd <= 0) {
            d.cd = [3.8, 3.2, 2.7][li] / (0.8 + buff * 0.2);
            const n = 2 + li;
            for (let i = 0; i < n; i++)
              setTimeout(() => {
                if (!this.active || !d.alive) return;
                const dir = new V(rnd(-0.3, 0.3), 1, rnd(-0.3, 0.3)).normalize();
                const p = this.spawnProj("rocket", "d", from, dir, 120, 5, def.power[li], 14);
                if (p) { p.homing = 4.5; p.target = e.dying ? null : e; p.rid = "seeker"; (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(0xff7a3d); }
              }, i * 180);
            this.audio.patrolCue("rocket");
          }
          break;
        }
        case "tesla": {
          const e = this.nearestEnemy(from, range);
          if (e && d.cd <= 0) {
            d.cd = 0.85 / (0.8 + buff * 0.2);
            const chain: Enemy[] = [e];
            let cur = e;
            for (let k = 0; k < li + 1; k++) {
              const nx = this.nearestEnemy(cur.dog.group.position, 140, (q) => !chain.includes(q));
              if (!nx) break;
              chain.push(nx); cur = nx;
            }
            const pts: V3[] = [from.clone(), ...chain.map((c) => c.dog.group.position.clone())];
            for (let k = 0; k < pts.length - 1; k++) this.arc([pts[k], pts[k + 1]]);
            for (const c of chain) {
              this.damageEnemy(c, def.power[li], "def");
              this.fx.sparks(c.dog.group.position.x, c.dog.group.position.y, c.dog.group.position.z, 6, 14, 0.2, 0.4, 1.4, 0);
            }
            this.audio.zap(0.35);
            this.fx.pulse(from, 0.5, 0x8fe6ff);
          }
          if (d.model.orb) { const s = 1 + 0.25 * Math.sin(t * 12 + d.slot); d.model.orb.scale.setScalar(e ? s * 1.3 : s * 0.9); }
          break;
        }
        case "laser": {
          const e = d.target && !d.target.dying && d.target.dog.group.position.distanceTo(from) < range ? d.target : this.nearestEnemy(from, range);
          d.target = e;
          if (e) {
            faceTo(e.dog.group.position);
            d.charge = Math.min(1, d.charge + dt * 2.5);
            if (d.charge >= 1) {
              if (!d.beam) {
                d.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff6ab8, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
                d.beam.frustumCulled = false;
                this.group.add(d.beam);
              }
              const tp = e.dog.group.position;
              d.beam.visible = true;
              d.beam.position.copy(from);
              d.beam.lookAt(tp);
              d.beam.scale.set(1 + Math.sin(t * 40) * 0.2, 1 + Math.sin(t * 40) * 0.2, from.distanceTo(tp));
              this.damageEnemy(e, def.power[li] * buff * dt, "def");
              if (Math.random() < dt * 30) this.fx.sparks(tp.x, tp.y, tp.z, 2, 10, 0.5, 0.3, 1.2, 0);
            }
          } else {
            d.charge = Math.max(0, d.charge - dt * 3);
            if (d.beam) d.beam.visible = false;
          }
          break;
        }
        case "dome": {
          if (d.domeDown > 0) {
            d.domeDown -= dt;
            if (d.domeDown <= 0 && d.dome) { d.shield = d.shieldMax * 0.4; d.dome.mesh.visible = true; }
          } else if (d.shield < d.shieldMax) d.shield = Math.min(d.shieldMax, d.shield + d.shieldMax * 0.02 * dt * 6);
          if (d.dome) {
            const u = d.dome.mat.uniforms as Record<string, { value: number }>;
            u.t.value = t * 2;
            u.hit.value = Math.max(0, u.hit.value - dt * 3);
          }
          break;
        }
        case "hangar": {
          d.spawnT -= dt;
          const mine = this.allies.filter((a) => a.home === d).length;
          if (mine < def.power[li] && d.spawnT <= 0) {
            d.spawnT = 6;
            this.spawnAlly(d);
          }
          break;
        }
        case "repair": {
          if (!this.player.dead && Math.hypot(f.pos.x - d.x, f.pos.z - d.z) < range && f.pos.y < d.y + 90) {
            const P = this.player;
            const k = def.power[li];
            if (P.hull < P.hullMax) { P.hull = Math.min(P.hullMax, P.hull + k * dt); if (Math.random() < dt * 20) this.fx.glint(f.pos.x + rnd(-2, 2), f.pos.y + rnd(-1, 2), f.pos.z + rnd(-2, 2), 0, 6, 0, 0.8, 1.6, 0.3); }
            P.rockets = Math.min(this.stats.rocketCap, P.rockets + dt * 1.2);
            P.bombs = Math.min(this.stats.bombCap, P.bombs + dt * 0.8);
          }
          if (this.village.hp < 100) this.village.hp = Math.min(100, this.village.hp + dt * 0.25 * d.level);
          if (d.model.orb) d.model.orb.rotation.y += dt * 3;
          break;
        }
        case "radar": {
          if (d.model.turret) d.model.turret.rotation.y += dt * 1.6;
          break;
        }
      }
    }
  }

  private spawnAlly(home: Defense) {
    const plane = createPlaneModel({ body: 0x4f9bd9, accent: 0xffffff, cat: true });
    plane.group.position.set(home.x, home.y + 6, home.z);
    this.group.add(plane.group);
    plane.group.scale.setScalar(1.1);
    this.allies.push({ plane, pos: plane.group.position, dir: new V(rnd(-1, 1), 0.3, rnd(-1, 1)).normalize(), speed: 78, home, tgt: null, cd: 0, hp: 70, dead: 0, t: Math.random() * 6, retarget: 0 });
    this.hooks.toast("A Wing Cat takes off!", "🛩️");
  }
  private updateAllies(dt: number, t: number) {
    for (let i = this.allies.length - 1; i >= 0; i--) {
      const a = this.allies[i];
      if (!a.home.alive && !this.defs.includes(a.home)) { a.plane.group.removeFromParent(); this.allies.splice(i, 1); continue; }
      if (a.dead > 0) {
        a.dead -= dt;
        if (a.dead <= 0) { a.hp = 70; a.pos.set(a.home.x, a.home.y + 8, a.home.z); a.plane.group.visible = true; }
        continue;
      }
      a.retarget -= dt;
      if (a.retarget <= 0 || !a.tgt || a.tgt.dying) {
        a.retarget = 0.8;
        a.tgt = this.nearestEnemy(a.pos, 900);
      }
      const desired = t3.set(0, 0, 0);
      if (a.tgt) {
        const tp = a.tgt.dog.group.position;
        const d = a.pos.distanceTo(tp);
        desired.copy(tp).addScaledVector(a.tgt.vel, d / 330).sub(a.pos).normalize();
        a.cd -= dt;
        if (d < 360 && a.dir.dot(desired) > 0.97 && a.cd <= 0) {
          a.cd = 0.16;
          for (const s of [-1, 1]) this.spawnProj("tracer", "d", t4.copy(a.pos).addScaledVector(t5.set(-a.dir.z, 0, a.dir.x), s * 1.2), a.dir, 380, 1.4, 4.5 + a.home.level * 1.5);
        }
        if (d < 40) desired.add(t4.set(rnd(-1, 1), 0.8, rnd(-1, 1))).normalize();
      } else {
        const ang = t * 0.4 + a.t;
        desired.set(a.home.x + Math.cos(ang) * 170 - a.pos.x, 95 - a.pos.y, a.home.z + Math.sin(ang) * 170 - a.pos.z).normalize();
      }
      const g = groundAt(a.pos.x + a.dir.x * 90, a.pos.z + a.dir.z * 90) + 35;
      if (a.pos.y < g) desired.y += 0.8;
      desired.normalize();
      const cosA = clamp(a.dir.dot(desired), -1, 1), ang = Math.acos(cosA);
      if (ang > 1e-3) a.dir.lerp(desired, Math.min(1, (2.2 * dt) / ang)).normalize();
      a.pos.addScaledVector(a.dir, a.speed * dt);
      this.orient(a.plane.group, a.dir, 0);
      a.plane.update(dt, { throttle: 0.6, speed: 40, pitchIn: 0, rollIn: 0, yawIn: 0, pitchRate: 0, rollRate: 0, yawRate: 0, meow: 0, lights: false, time: t });
    }
  }

  // ------------------------------------------------------------------ crates
  private updateCrates(dt: number, f: Flight) {
    const P = this.player;
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i];
      c.ttl -= dt;
      c.t += dt;
      const gh = groundAt(c.pos.x, c.pos.z) + 5;
      if (c.chute) { c.pos.y -= 22 * dt; if (c.pos.y <= gh + 6) c.chute = false; }
      else c.pos.y += Math.sin(c.t * 2) * dt * 2;
      c.mesh.rotation.y += dt * 1.4;
      const d = c.pos.distanceTo(f.pos);
      if (!P.dead && P.magnet > 0 || d < this.stats.magnet) {
        if (!P.dead && d < (P.magnet > 0 ? 340 : this.stats.magnet * 1.6)) c.pos.addScaledVector(t1.copy(f.pos).sub(c.pos).normalize(), Math.min(d, 90 * dt));
      }
      if (!P.dead && d < 11) {
        this.applyPower(c.kind);
        c.mesh.removeFromParent();
        this.crates.splice(i, 1);
        this.fx.sparks(c.pos.x, c.pos.y, c.pos.z, 24, 22, 0.8, 0.8, 1.6, 0);
        continue;
      }
      if (c.ttl <= 0) { c.mesh.removeFromParent(); this.crates.splice(i, 1); }
    }
  }

  // ------------------------------------------------------------------ director
  private updateDirector(dt: number, f: Flight) {
    if (this.result) return;
    const alive = this.enemies.filter((e) => !e.dying);
    // ---------------- village campaign waves
    if (this.hasVillage) {
      this.phaseT -= dt;
      if (this.phase === "prep" && this.phaseT <= 0) this.beginWave();
      else if (this.phase === "wave") {
        // spawn queue
        for (const q of this.queue) q.t -= dt;
        while (this.queue.length && this.queue[0].t <= 0) {
          const q = this.queue.shift()!;
          const e = this.spawnAtBearing(q.kind, q.bearing, q.alt);
          if (q.kind === "bulldog") e.tgtKind = "ground";
        }
        if (!this.queue.length && alive.length === 0) {
          this.phase = "clear";
          this.phaseT = 12;
          const bonus = 60 + this.wave * 40;
          this.addCoins(bonus);
          this.hooks.toast(`Wave ${this.wave} repelled!  +${bonus} coins`, "🛡️", "points");
          this.banner = `WAVE ${this.wave} CLEARED`;
          this.bannerSub = "Spend your coins in the War Room — or hunt their estates!";
          this.bannerT = 5;
          if (this.wave >= this.waveTotal - 1 && !this.bossSpawned) { this.phase = "clear"; this.phaseT = 10; }
          this.player.hull = Math.min(this.player.hullMax, this.player.hull + this.player.hullMax * 0.25);
          this.player.rockets = this.stats.rocketCap;
          this.player.bombs = this.stats.bombCap;
          if (this.profile.stats.bestWave < this.wave) this.profile.stats.bestWave = this.wave;
          saveProfile(this.profile);
        }
      } else if (this.phase === "clear" && this.phaseT <= 0) {
        if (this.wave >= this.waveTotal - 1 && !this.bossSpawned) {
          this.phase = "boss";
          this.launchBoss();
        } else this.beginWave();
      } else if (this.phase === "boss") {
        if (this.bossSpawned && !this.bossAlive && alive.length === 0) this.finish("victory");
      }
    } else {
      // ---------------- raid realms
      this.phaseT -= dt;
      this.patrolT -= dt;
      const factor = [1.3, 1, 0.8][this.difficulty] * (1 + 0.12 * this.structs.filter((s) => s.kind === "radar" && !s.alive).length);
      if (this.patrolT <= 0) {
        this.patrolT = rnd(34, 50) * factor;
        const danger = realmMeta(this.realm).danger;
        if (alive.length < 7 + danger) {
          const n = 2 + Math.floor(danger / 2) + (Math.random() < 0.4 ? 1 : 0);
          const bearing = Math.random() * TAU;
          for (let i = 0; i < n; i++) {
            const kind: EnemyKind = i === 0 && danger >= 3 && Math.random() < 0.5 ? "dobermann" : Math.random() < 0.15 ? "mastiff" : "hound";
            const p = t4.set(f.pos.x + Math.cos(bearing + i * 0.15) * 1000, f.pos.y + rnd(0, 120), f.pos.z + Math.sin(bearing + i * 0.15) * 1000);
            p.y = Math.max(p.y, groundAt(p.x, p.z) + 70);
            this.spawnEnemy(kind, p.clone(), t5.copy(f.pos).sub(p).normalize());
          }
          this.warn = { ang: bearing, t: 6, text: `${n} raiders` };
          this.hooks.toast(`Black Dog patrol inbound — ${n} aircraft!`, "🐕");
          this.audio.alarm();
        }
      }
      const fort = this.fortressRef;
      if (fort && !fort.alive && this.phase !== "done") {
        if (this.bossSpawned && this.bossAlive) { /* finish the dog */ }
        else if (!this.bossAlive) this.finish("victory");
      }
      if (!fort && this.structs.length && this.structs.every((s) => !s.alive)) this.finish("victory");
    }
    // ---------------- surprises (all modes)
    this.surpriseT -= dt;
    if (this.surpriseT <= 0 && this.phase !== "done") {
      this.surpriseT = rnd(48, 85);
      this.surprise(f);
    }
    if (this.meteors > 0) {
      this.meteorT -= dt;
      if (this.meteorT <= 0) {
        this.meteorT = rnd(0.5, 1.1);
        this.meteors--;
        const x = f.pos.x + rnd(-700, 700), z = f.pos.z + rnd(-700, 700);
        const m = this.spawnProj("meteor", "n", t4.set(x, 700, z), t5.set(rnd(-0.2, 0.2), -1, rnd(-0.2, 0.2)).normalize(), 190, 8, 160, 30);
        if (m) m.homing = 0;
      }
    }
    if (this.comboT > 0) void 0;
  }

  private beginWave() {
    this.wave++;
    this.phase = "wave";
    const w = this.wave, dm = [0.8, 1, 1.3][this.difficulty];
    const plan: [EnemyKind, number][] = [];
    if (w === 1) plan.push(["hound", 3]);
    else if (w === 2) plan.push(["hound", 4], ["bulldog", 1]);
    else if (w === 3) plan.push(["hound", 3], ["dobermann", 2], ["bulldog", 1], ["drone", 3]);
    else if (w === 4) plan.push(["hound", 4], ["dobermann", 2], ["bulldog", 2], ["mastiff", 1]);
    else plan.push(["hound", 5], ["dobermann", 3], ["bulldog", 2], ["mastiff", 2], ["drone", 5]);
    const bearing = Math.random() * TAU;
    this.queue = [];
    let t = 0;
    for (const [kind, n] of plan) {
      const count = Math.max(1, Math.round(n * dm));
      for (let i = 0; i < count; i++) {
        const spread = Math.random() < 0.75 ? bearing + rnd(-0.55, 0.55) : Math.random() * TAU;
        this.queue.push({ t: (t += rnd(0.5, 2.4)), kind, bearing: spread, alt: rnd(90, 240) });
      }
    }
    this.queue.sort((a, b) => a.t - b.t);
    const dirs = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"];
    const compass = dirs[Math.round(((bearing / TAU) * 8 + 8) % 8) % 8];
    this.banner = `WAVE ${w} — BLACK DOG RAID`;
    this.bannerSub = `${this.queue.length} aircraft inbound from the ${compass}!`;
    this.bannerT = 5;
    this.warn = { ang: bearing, t: 10, text: `${this.queue.length} raiders` };
    this.audio.alarm();
    this.hooks.toast(`Wave ${w}: ${this.queue.length} raiders inbound from the ${compass}`, "🚨");
    this.surpriseT = Math.min(this.surpriseT, rnd(18, 35));
  }

  private surprise(f: Flight) {
    const roll = Math.random();
    const ahead = t1.set(0, 0, -1).applyQuaternion(f.quat).clone();
    if (roll < 0.22) {
      this.hooks.toast("SUPPLY DROP! Grab the parachute crates!", "📦", "points");
      for (let i = 0; i < 3; i++) this.spawnCrate(this.randomPower(), f.pos.clone().addScaledVector(ahead, 280 + i * 30).add(new V(rnd(-90, 90), 220, rnd(-90, 90))), true);
    } else if (roll < 0.4) {
      const a = Math.random() * TAU;
      const p = f.pos.clone().add(new V(Math.cos(a) * 700, rnd(20, 80), Math.sin(a) * 700));
      p.y = Math.max(p.y, groundAt(p.x, p.z) + 80);
      const c = this.spawnEnemy("courier", p, t2.copy(f.pos).sub(p).setY(0).normalize());
      c.tgt.set(-p.x, 120, -p.z);
      this.hooks.toast("A GOLDEN COURIER is crossing the sky — catch it!", "💰", "points");
    } else if (roll < 0.58 && this.enemies.filter((e) => !e.dying).length < 10) {
      this.banner = "AMBUSH!";
      this.bannerSub = "Black Dogs burst out of the clouds behind you!";
      this.bannerT = 4;
      this.audio.alarm();
      for (let i = 0; i < 3 + this.difficulty; i++) {
        const p = f.pos.clone().addScaledVector(ahead, -380).add(new V(rnd(-120, 120), rnd(20, 90), rnd(-120, 120)));
        p.y = Math.max(p.y, groundAt(p.x, p.z) + 60);
        this.spawnEnemy(Math.random() < 0.3 ? "dobermann" : "hound", p, ahead.clone());
      }
    } else if (roll < 0.74) {
      this.banner = "STORM FRONT";
      this.bannerSub = "Thunder rolls in — the Black Dogs love bad weather.";
      this.bannerT = 4;
      this.stormRestore = { w: this.hooks.getWeather(), t: 55 };
      this.hooks.setWeather("storm");
    } else if (roll < 0.9) {
      this.banner = "METEOR SHOWER";
      this.bannerSub = "Burning rocks fall from the sky — they hurt everyone on the ground!";
      this.bannerT = 4;
      this.meteors = 14;
      this.audio.alarm();
    } else {
      this.banner = "ECLIPSE";
      this.bannerSub = "The sun vanishes. Their eyes glow in the dark…";
      this.bannerT = 4;
      this.hooks.setTime(0.985);
    }
  }

  // ------------------------------------------------------------------ HUD + map

  // ------------------------------------------------------------ radar
  get radarRange() {
    return Math.max(1400, this.stats.lock * 2);
  }
  private compass(dx: number, dz: number): string {
    const dirs = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
    const a = (Math.atan2(dx, -dz) / TAU + 1) % 1;
    return dirs[Math.round(a * 8) % 8];
  }
  private radarSay(text: string, level: 0 | 1 | 2) {
    this.radarAlerts.push({ id: this.radarId++, text, level, age: 0 });
    if (this.radarAlerts.length > 3) this.radarAlerts.shift();
    this.radarFlash = 1;
    this.audio.radarPing(level);
  }
  /** Runs twice a second: announces new contacts like a real radar operator would. */
  private radarTick(dt: number, f: Flight) {
    for (const a of this.radarAlerts) a.age += dt;
    this.radarAlerts = this.radarAlerts.filter((a) => a.age < 7);
    this.radarFlash = Math.max(0, this.radarFlash - dt * 1.4);
    this.radarT -= dt;
    if (this.radarT > 0) return;
    this.radarT = 0.5;
    const range = this.radarRange;
    const r2 = range * range;
    // enemy aircraft entering range, grouped into one callout
    const fresh: Enemy[] = [];
    for (const e of this.enemies) {
      if (e.dying || this.radarSeen.has(e.id)) continue;
      const p = e.dog.group.position;
      if ((p.x - f.pos.x) ** 2 + (p.z - f.pos.z) ** 2 > r2) continue;
      this.radarSeen.add(e.id);
      fresh.push(e);
    }
    if (fresh.length) {
      const boss = fresh.find((e) => e.kind === "alpha");
      const bombers = fresh.filter((e) => e.kind === "bulldog" || e.kind === "mastiff");
      const c = fresh.reduce((a, e) => a.add(e.dog.group.position), new V()).multiplyScalar(1 / fresh.length);
      const d = Math.round(Math.hypot(c.x - f.pos.x, c.z - f.pos.z));
      const where = `${this.compass(c.x - f.pos.x, c.z - f.pos.z)}, ${(d / 1000).toFixed(1)} km`;
      if (boss) this.radarSay(`ALPHA DOG on radar — ${where}`, 2);
      else if (bombers.length && this.hasVillage) this.radarSay(`${bombers.length} bomber${bombers.length > 1 ? "s" : ""} heading for the village — ${where}`, 1);
      else this.radarSay(`${fresh.length} hostile${fresh.length > 1 ? "s" : ""} inbound — ${where}`, 1);
    }
    // enemy estates coming into range
    const seenSite = new Map<number, { n: number; x: number; z: number }>();
    for (const s of this.structs) {
      if (!s.alive || this.radarSites.has(s.site)) continue;
      if ((s.x - f.pos.x) ** 2 + (s.z - f.pos.z) ** 2 > r2) continue;
      const g = seenSite.get(s.site) ?? { n: 0, x: s.x, z: s.z };
      g.n++;
      seenSite.set(s.site, g);
    }
    for (const [id, g] of seenSite) {
      this.radarSites.add(id);
      const nm = this.cachedSites[id]?.name ?? "Black Dog base";
      this.radarSay(`${nm} spotted — ${g.n} target${g.n > 1 ? "s" : ""}, ${this.compass(g.x - f.pos.x, g.z - f.pos.z)}`, 0);
    }
    // missiles in the air
    for (const p of this.pools.missile) {
      if (!p.on || p.team !== "e" || this.radarMissiles.has(p)) continue;
      this.radarMissiles.add(p);
      this.radarSay("MISSILE LAUNCH — watch the sky!", 2);
    }
  }
  private radarHud(f: Flight): RadarHud {
    const range = this.radarRange;
    const heading = f.headingDeg;
    const blips: RadarBlip[] = [];
    const put = (x: number, y: number, z: number, k: RadarBlip["k"], hp = 1) => {
      const dx = x - f.pos.x, dz = z - f.pos.z;
      const d = Math.hypot(dx, dz);
      const rel = (((Math.atan2(dx, -dz) * 180) / Math.PI - heading) * Math.PI) / 180;
      const edge = d > range;
      const m = edge ? 1 : d / range;
      const dy = y - f.pos.y;
      blips.push({ x: Math.sin(rel) * m, y: Math.cos(rel) * m, k, alt: dy > 25 ? 1 : dy < -25 ? -1 : 0, edge, hp });
    };
    let hostiles = 0;
    for (const e of this.enemies) {
      if (e.dying) continue;
      hostiles++;
      const p = e.dog.group.position;
      put(p.x, p.y, p.z, e.kind === "alpha" ? "boss" : e.kind === "bulldog" || e.kind === "mastiff" ? "heavy" : "dog", e.hp / e.max);
    }
    const groups = new Map<number, { x: number; z: number; n: number }>();
    for (const s of this.structs) {
      if (!s.alive) continue;
      const g = groups.get(s.site) ?? { x: 0, z: 0, n: 0 };
      g.x += s.x; g.z += s.z; g.n++;
      groups.set(s.site, g);
    }
    for (const g of groups.values()) put(g.x / g.n, 0, g.z / g.n, "base", 1);
    for (const p of this.pools.missile) if (p.on && p.team === "e") put(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z, "missile");
    for (const c of this.crates) put(c.pos.x, c.pos.y, c.pos.z, "crate");
    for (const a of this.allies) if (!a.dead) put(a.pos.x, a.pos.y, a.pos.z, "ally");
    if (this.hasVillage) put(0, 10, 0, "village");
    return { range, blips, alerts: this.radarAlerts.slice(), flash: this.radarFlash, hostiles };
  }

  hud(f: Flight): WarHud {
    const P = this.player;
    const alive = this.enemies.filter((e) => !e.dying);
    const rd = rocketDef(this.profile.rocketSel);
    let base: WarHud["base"] = null;
    let bd = 1e12;
    const groups = new Map<number, { n: number; total: number; x: number; z: number; name: string }>();
    for (const s of this.structs) {
      const cs = this.cachedSites[s.site];
      const g = groups.get(s.site) ?? { n: 0, total: 0, x: cs ? cs.x : s.x, z: cs ? cs.z : s.z, name: cs ? cs.name : "Black Dog Base" };
      g.total++;
      if (s.alive) g.n++;
      groups.set(s.site, g);
    }
    let alivePool = 0;
    for (const [, g] of groups) {
      alivePool += g.n;
      if (!g.n) continue;
      const d = Math.hypot(g.x - f.pos.x, g.z - f.pos.z);
      if (d < bd) {
        bd = d;
        const brg = (Math.atan2(g.x - f.pos.x, -(g.z - f.pos.z)) * 180) / Math.PI;
        base = { name: g.name, dist: d, rel: ((brg - f.headingDeg + 540) % 360) - 180, alive: g.n, total: g.total };
      }
    }
    const boss = this.bossRef && !this.bossRef.dying ? { name: "ALPHA DOG", hp: this.bossRef.hp, max: this.bossRef.max } : this.fortressRef?.alive && this.fortressRef.hp < this.fortressRef.max ? { name: "COMMAND FORTRESS", hp: this.fortressRef.hp, max: this.fortressRef.max } : null;
    const powers: WarHud["powers"] = [];
    if (P.aegis > 0) powers.push({ icon: "🛡️", name: "Aegis", t: P.aegis });
    if (P.rapid > 0) powers.push({ icon: "⚡", name: "Rapid", t: P.rapid });
    if (P.dbl > 0) powers.push({ icon: "💥", name: "x2 Dmg", t: P.dbl });
    if (P.magnet > 0) powers.push({ icon: "🧲", name: "Magnet", t: P.magnet });
    if (P.slow > 0) powers.push({ icon: "⏱️", name: "Zoomies", t: P.slow });
    let objective = "";
    if (this.hasVillage) {
      objective = this.phase === "prep" ? "Prepare — raid incoming" : this.phase === "boss" ? (this.bossAlive ? "Shoot down the ALPHA DOG!" : "Mop up the survivors") : this.phase === "clear" ? "Wave cleared — raze their estates!" : `Defend the village · ${alive.length + this.queue.length} raiders left`;
    } else objective = this.fortressRef?.alive ? "Destroy the COMMAND FORTRESS" : this.bossAlive ? "Shoot down the ALPHA DOG!" : "Mission complete";
    let warn: WarHud["warn"] = null;
    if (this.warn) warn = { rel: ((((this.warn.ang * 180) / Math.PI + 90 - f.headingDeg) % 360) + 540) % 360 - 180, text: this.warn.text };
    return {
      radar: this.radarHud(f),
      active: this.active,
      realm: realmMeta(this.realm).name,
      realmIcon: realmMeta(this.realm).icon,
      wave: this.wave,
      waveTotal: this.waveTotal,
      phase: this.phase,
      countdown: Math.max(0, Math.ceil(this.phaseT)),
      enemies: alive.length + this.queue.length,
      hull: Math.max(0, P.hull),
      hullMax: P.hullMax,
      shield: P.shield,
      shieldMax: this.stats.shield + (P.aegis > 0 ? 60 : 0),
      lives: P.lives,
      rockets: P.rockets,
      rocketCap: this.stats.rocketCap,
      rocketName: rd.name,
      rocketIcon: rd.icon,
      rocketsOwned: ROCKETS.filter((r) => (this.profile.rockets[r.id] ?? 0) > 0).map((r) => ({ id: r.id, icon: r.icon, name: r.name, sel: r.id === this.profile.rocketSel, key: ROCKETS.indexOf(r) + 1 })),
      bombs: P.bombs,
      bombCap: this.stats.bombCap,
      nukes: P.nukes,
      coins: this.profile.coins,
      coinGain: this.coinGain,
      score: this.score,
      combo: this.combo,
      villageHp: this.village.hp,
      hasVillage: this.hasVillage,
      objective,
      base,
      powers,
      banner: this.bannerT > 0 ? this.banner : "",
      bannerSub: this.bannerT > 0 ? this.bannerSub : "",
      boss,
      result: this.result,
      summary: this.summary,
      hurt: P.hurtT,
      respawn: P.dead ? Math.max(0, P.respawnT) : 0,
      structsLeft: alivePool,
      kills: this.kills,
      warn,
      focusHeat: 0,
    };
  }

  private cachedSites: SiteDef[] = [];
  setSiteNames(s: SiteDef[]) {
    this.cachedSites = s;
  }

  lockPos(out: V3): V3 | null {
    if (!this.lock) return null;
    if (isEnemy(this.lock) ? this.lock.dying : !this.lock.alive) return null;
    return this.posOf(this.lock, out);
  }
  lockInfo(): { name: string; hp: number; max: number } | null {
    const l = this.lock;
    if (!l) return null;
    if (isEnemy(l)) return { name: ENEMY_STATS[l.kind].name, hp: l.hp, max: l.max };
    return { name: STRUCT_STATS[l.kind].name, hp: l.hp, max: l.max };
  }

  drawMap(ctx: CanvasRenderingContext2D, scale: number, big: boolean) {
    if (!this.active) return;
    const radar = this.defs.some((d) => d.alive && d.type === "radar") || big;
    for (const s of this.structs) {
      if (!s.alive) continue;
      const sz = s.kind === "fortress" ? 10 : s.kind === "estate" || s.kind === "factory" ? 7 : 4;
      ctx.fillStyle = s.kind === "fortress" ? "#ff2a2a" : "#ff8a1f";
      ctx.save();
      ctx.translate(s.x * scale, s.z * scale);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-sz / 2, -sz / 2, sz, sz);
      ctx.restore();
    }
    for (const e of this.enemies) {
      if (e.dying) continue;
      const p = e.dog.group.position;
      if (!radar && p.distanceTo(this.lastPos) > 800) continue;
      ctx.fillStyle = e.kind === "courier" ? "#ffd24a" : "#ff3030";
      const sz = e.kind === "alpha" ? 11 : e.kind === "bulldog" || e.kind === "mastiff" ? 6 : 4;
      ctx.fillRect(p.x * scale - sz / 2, p.z * scale - sz / 2, sz, sz);
    }
    ctx.fillStyle = "#6af0ff";
    for (const d of this.defs) if (d.alive) ctx.fillRect(d.x * scale - 2, d.z * scale - 2, 4, 4);
    ctx.fillStyle = "#58ff7a";
    for (const c of this.crates) {
      ctx.beginPath();
      ctx.arc(c.pos.x * scale, c.pos.z * scale, 3, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = "#ffe14a";
    for (const a of this.allies) if (!a.dead) ctx.fillRect(a.pos.x * scale - 2, a.pos.z * scale - 2, 4, 4);
  }

  dispose() {
    this.stop();
    this.scene.remove(this.group, this.defGroup);
  }
}

export { DEFENSES, smoothstep };
