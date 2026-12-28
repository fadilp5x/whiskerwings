import * as THREE from "three";
import { glowState, type GlowMode } from "./glowState";
import { Post } from "./post";
import { Race, RACE_LEVELS, fmtTime, pullRaceSave, type RaceHud } from "./race";
import { AudioEngine, STATIONS } from "./audio";
import { Roadster, STAMPS } from "./car";
import { SkyPatrol } from "./patrol";
import { wingTrails, blastRings } from "./effects";
import { touchDetected, type TouchPolicy } from "./touch";
import type { Destination } from "./chart";
import { CALLS } from "./audio";
import { surfaceAt } from "./terrain";
import { Flight, wheelGround } from "./flight";
import { Input } from "./input";
import { Life } from "./life";
import { Particles } from "./particles";
import { Pickups } from "./pickups";
import { createPlaneModel, type PlaneModel } from "./planeModel";
import { RUNWAY, WORLD_HALF, groundAt, heightAt, FLAT_H, setTerrainOverride } from "./terrain";
import { clamp, damp, smoothstep } from "./noise";
import { World, type ColliderHash } from "./world";
import { FX } from "./fx";
import { Atmosphere } from "./atmosphere";
import { War, type WarHud, type WarInput } from "./war";
import { Realm } from "./realms";
import { setDetailQuality, updateDetail } from "./detail";
import { makePlaneKit, type PlaneKit } from "./models";
import {
  REALMS, TIMES, WEATHERS, loadLocalProfile, planeStats, pullProfile, saveProfile, DEFENSES, ROCKETS, PLANE_UPGRADES,
  defenseDef, rocketDef, rocketLevelCost, upgradeCost, realmMeta,
  type DefenseId, type PlaneUpgradeId, type Profile, type RealmId, type RocketId, type TimeId, type WeatherId,
} from "./catalog";

export type Activity = "flight" | "road" | "patrol" | "war" | "race";
export interface WarLaunch {
  realm: RealmId;
  time: TimeId;
  weather: WeatherId;
  difficulty: 0 | 1 | 2;
  lockTime: boolean;
}
export type Mode = "boot" | "intro" | "menu" | "play";
export type Quality = "low" | "medium" | "high";

export interface Settings {
  touch: TouchPolicy;
  master: number;
  music: number;
  sfx: number;
  quality: Quality;
  invertPitch: boolean;
  assist: boolean;
  shake: boolean;
  hints: boolean;
  bombCam: boolean;
  glow: GlowMode;
}
export const DEFAULT_SETTINGS: Settings = {
  touch: "auto",
  master: 0.8,
  music: 0.6,
  sfx: 0.85,
  quality: "medium",
  invertPitch: false,
  assist: true,
  shake: true,
  hints: true,
  bombCam: true,
  glow: "soft",
};

export interface HudData {
  activity: Activity;
  where: string;
  stamps: number;
  wave: number;
  remaining: number;
  shields: number;
  kills: number;
  patrolScore: number;
  best: number;
  result: string;
  target: { x: number; y: number; distance: number } | null;
  waypoint: { name: string; dist: number; rel: number } | null;
  tower: string;

  speed: number;
  alt: number;
  agl: number;
  throttle: number;
  heading: number;
  vsi: number;
  score: number;
  rings: number;
  ringsTotal: number;
  fish: number;
  fishTotal: number;
  station: string;
  timeLabel: string;
  nightF: number;
  assist: boolean;
  camMode: string;
  stall: boolean;
  onGround: boolean;
  hint: string;
  muted: boolean;
  lights: boolean;
  ring: { dist: number; rel: number } | null;
  race: RaceHud | null;
  outOfBounds: boolean;
  mapBig: boolean;
  hudHidden: boolean;
  pitch: number;
  bank: number;
  war: WarHud | null;
  /** 0..1 blend while the bomb-drop cinematic is on screen */
  bombCam: number;
  weather: WeatherId;
  realm: RealmId;
}
export interface ToastMsg {
  id: number;
  text: string;
  icon: string;
  kind: "info" | "achievement" | "meow" | "points";
}
export interface AchievementInfo {
  id: string;
  title: string;
  desc: string;
  icon: string;
  unlocked: boolean;
}
export interface GameCallbacks {
  openChart(): void;
  onHud(h: HudData): void;
  onToast(t: ToastMsg): void;
  onPausedChange(p: boolean): void;
  onProfile?(): void;
}

const ACH: Omit<AchievementInfo, "unlocked">[] = [
  {
    id: "takeoff",
    title: "Paws Off the Ground",
    desc: "Take off from the runway",
    icon: "🛫",
  },
  {
    id: "landing",
    title: "Purr-fect Landing",
    desc: "Land smoothly on the runway after a flight",
    icon: "🛬",
  },
  {
    id: "loop",
    title: "Loop-de-Loop",
    desc: "Complete a full loop",
    icon: "🔁",
  },
  {
    id: "roll",
    title: "Barrel Roll Kitty",
    desc: "Complete a full roll",
    icon: "🌀",
  },
  {
    id: "fountain",
    title: "Splash Zone",
    desc: "Skim low over a fountain",
    icon: "⛲",
  },
  {
    id: "ring5",
    title: "Ring Chaser",
    desc: "Fly through 5 golden rings",
    icon: "🟡",
  },
  {
    id: "rings_all",
    title: "Ring Master",
    desc: "Collect every golden ring",
    icon: "👑",
  },
  {
    id: "fish10",
    title: "Snack Time",
    desc: "Collect 10 fish treats",
    icon: "🐟",
  },
  {
    id: "fish_all",
    title: "Fish Feast",
    desc: "Collect every fish treat",
    icon: "🍣",
  },
  {
    id: "night",
    title: "Night Owl Cat",
    desc: "Fly at night for 20 seconds",
    icon: "🌙",
  },
  {
    id: "skim",
    title: "Sea Skimmer",
    desc: "Fly low over the sea for 3 seconds",
    icon: "🌊",
  },
  {
    id: "summit",
    title: "Top of the World",
    desc: "Climb above 280 m",
    icon: "🏔️",
  },
  {
    id: "balloon",
    title: "Hello, Balloonists!",
    desc: "Fly close to a hot-air balloon",
    icon: "🎈",
  },
  { id: "meow10", title: "Chatty Kitty", desc: "Meow 10 times", icon: "😺" },
  { id: "photo", title: "Cat-ographer", desc: "Take a photo", icon: "📸" },
];
const CAM_NAMES = ["Chase", "Far Chase", "Over the Cat", "Cinematic"];
const TOD_PRESETS = [0.3, 0.5, 0.74, 0.96];
const SAVE_KEY = "whisker-wings-save-v1";

export class Game {
  mode: Mode = "boot";
  paused = false;
  settings: Settings = { ...DEFAULT_SETTINGS };
  private drawSize = new THREE.Vector2();
  private post!: Post;
  private bombBlend = 0;
  private bombOrbit = 0;
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.6, 4600);
  particles = new Particles(touchDetected() ? 1000 : 3200);
  world: World;
  life: Life;
  pickups: Pickups;
  plane: PlaneModel;
  flight: Flight;
  audio = new AudioEngine();
  input: Input;

  fx: FX;
  atmos: Atmosphere;
  war: War;
  kit: PlaneKit;
  profile: Profile = loadLocalProfile();
  realmId: RealmId = "island";
  realms = new Map<RealmId, Realm>();
  activeRealm: Realm | null = null;
  warCfg: WarLaunch = { realm: "island", time: "morning", weather: "clear", difficulty: 1, lockTime: false };
  private islandHash: ColliderHash;
  activity: Activity = "flight";
  race: Race;
  raceLevel = 0;
  car: Roadster;
  patrol: SkyPatrol;
  destination: Destination | null = null;
  private trails: ReturnType<typeof wingTrails>;
  private ringsFX: ReturnType<typeof blastRings>;
  private radioLine = "";
  private radioTime = 0;
  private carCruise = 0;
  private beforeBoost: number | null = null;
  private padLast = false;
  private lastRocket = false;
  private perfMs = 0;
  private perfCount = 0;
  private quickWindows = 0;
  private treats = 3;
  private raf = 0;
  private last = 0;
  private t = 0;
  private cineT = 0;
  private camMode = 0;
  private zoom = 1;
  private orbitYaw = 0;
  private orbitPitch = 0;
  private camQ = new THREE.Quaternion();
  private camPos = new THREE.Vector3();
  private fov = 62;
  private shake = 0;
  private prevPos = new THREE.Vector3();
  private sIn = { pitch: 0, roll: 0, yaw: 0 };
  private meowT = 0;
  private lights = false;
  private hudT = 0;
  private mapT = 0;
  private toastId = 1;
  private hudHidden = false;
  private mapBig = false;
  private todTarget: number | null = null;
  private shotReq = false;
  private score = 0;
  private unlocked = new Set<string>();
  private meows = 0;
  private flightTime = 0;
  private loopAcc = 0;
  private rollAcc = 0;
  private skimT = 0;
  private nightT = 0;
  private lookBack = false;
  private mapCanvas: HTMLCanvasElement | null = null;
  private mapBase: HTMLCanvasElement | null = null;
  private exhaustAcc = 0;
  private menuPhi = 0;
  private menuRadius = 230;
  private tmpV = new THREE.Vector3();
  private tmpV2 = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private resizeHandler: () => void;
  private visHandler: () => void;
  private disposed = false;
  private liftedOff = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private cb: GameCallbacks,
    renderer?: THREE.WebGLRenderer,
  ) {
    this.renderer =
      renderer ??
      new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: "high-performance",
      });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft was removed from three; PCF already uses a 5-tap Vogel disk + per-pixel rotation
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    // ?tone=aces|agx|neutral lets us compare operators on a real GPU without a rebuild
    {
      const tm = new URLSearchParams(location.search).get("tone");
      if (tm === "aces") this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      else if (tm === "agx") this.renderer.toneMapping = THREE.AgXToneMapping;
    }
    this.renderer.toneMappingExposure = 1.0;
    this.scene.add(this.particles.points);
    this.world = new World(this.scene, this.particles);
    this.post = new Post(this.renderer, this.scene, this.camera);
    this.life = new Life(this.scene, this.particles);
    this.pickups = new Pickups(this.scene, this.particles);
    this.race = new Race(this.scene);
    this.plane = createPlaneModel({ rig: true });
    this.scene.add(this.plane.group);
    this.plane.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
    });
    this.flight = new Flight(this.world, {
      bump: (s, kind) => this.onBump(s, kind),
      touchdown: (v, rwy, water) => this.onTouchdown(v, rwy, water),
      liftoff: () => this.onLiftoff(),
      splash: (s) => this.onSplash(s),
    });
    this.islandHash = this.world.hash;
    this.fx = new FX(this.scene, this.particles, touchDetected() ? 1100 : 2600);
    this.atmos = new Atmosphere(this.scene, this.world);
    this.atmos.onThunder = () => {
      this.audio.thunder();
      if (this.settings.shake) this.shake = Math.max(this.shake, 0.18);
    };
    this.kit = makePlaneKit(this.plane);
    this.war = new War(
      this.scene,
      this.world,
      this.fx,
      this.audio,
      {
        toast: (t, i, k) => this.toast(t, i, k ?? "info"),
        shake: (n) => {
          if (this.settings.shake) this.shake = Math.max(this.shake, n);
        },
        setWeather: (w) => this.setWeather(w),
        setTime: (tod) => {
          this.world.autoTime = true;
          this.todTarget = tod;
        },
        getWeather: () => this.atmos.weather,
        respawn: () => this.respawnPlayer(),
      },
      this.profile,
    );
    this.car = new Roadster(this.world);
    this.trails = wingTrails(this.scene);
    this.ringsFX = blastRings(this.scene);
    this.patrol = new SkyPatrol(
      this.scene,
      (p) => {
        this.ringsFX.spawn(p);
        this.particles.burst(p.x, p.y, p.z, 32, 15, 1.3, 2, 1, 0.64, 0.26, 6);
      },
      (c) => this.audio.patrolCue(c),
    );
    this.input = new Input(canvas);
    this.input.enabled = false;
    this.loadSave();
    this.resizeHandler = () => this.resize();
    window.addEventListener("resize", this.resizeHandler);
    this.visHandler = () => {
      if (document.hidden && this.mode === "play" && !this.paused)
        this.setPaused(true);
    };
    document.addEventListener("visibilitychange", this.visHandler);
    this.life.onHonk = (x, y, z) => {
      const d = Math.hypot(
        x - this.flight.pos.x,
        y - this.flight.pos.y,
        z - this.flight.pos.z,
      );
      this.audio.honk(clamp(1 - d / 90, 0.04, 0.35));
    };
    this.applySettings(this.settings);
    this.resize();
  }

  async init(progress: (p: number, label: string) => void) {
    await this.world.build((p, l) => progress(p * 0.8, l));
    this.world.grass.setEnabled(this.settings.quality !== "low");
    this.world.aurora?.setQuality(this.settings.quality);
    if (this.disposed) return;
    progress(0.84, "Waking up the villagers…");
    await new Promise((r) => setTimeout(r, 0));
    this.life.build();
    progress(0.9, "Hiding golden rings & fish…");
    await new Promise((r) => setTimeout(r, 0));
    this.pickups.build();
    this.war.computeSlots();
    this.war.syncVillage();
    void pullProfile(this.profile).then((p) => {
      if (p !== this.profile && !this.disposed) {
        this.profile = p;
        this.war.setProfile(p);
        if (this.realmId === "island") this.war.syncVillage();
        this.cb.onProfile?.();
      }
    });
    void pullRaceSave().then((sv) => {
      if (!this.disposed) this.race.save = sv;
    });
    progress(0.95, "Drawing the map…");
    await new Promise((r) => setTimeout(r, 0));
    this.buildMapBase();
    this.world.autoTime = false;
    this.world.tod = 0.28;
    this.world.setTimeOfDay(0.28);
    this.renderer.compile(this.scene, this.camera);
    progress(1, "Ready for takeoff!");
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------ public API
  setMode(m: Mode) {
    this.mode = m;
    if (m === "intro") {
      this.cineT = 0;
      this.menuRadius = 240;
      this.world.autoTime = false;
      this.world.tod = 0.27;
    }
    if (m === "menu") {
      this.world.autoTime = false;
    }
    this.input.enabled = m === "play" && !this.paused;
  }
  skipIntro() {
    this.cineT = Math.max(this.cineT, 9);
  }
  attachMinimap(c: HTMLCanvasElement | null) {
    this.mapCanvas = c;
  }
  startAudio() {
    this.audio.start();
    this.audio.setVolumes(
      this.settings.master,
      this.settings.music,
      this.settings.sfx,
    );
  }
  click() {
    this.audio.click();
  }

  get position() {
    return this.activity === "road" ? this.car.group.position : this.flight.pos;
  }
  get heading() {
    return this.activity === "road"
      ? ((-this.car.yaw * 180) / Math.PI + 720) % 360
      : this.flight.headingDeg;
  }
  chartTexture() {
    return this.mapBase?.toDataURL("image/png") || "";
  }
  cueTower(call: keyof typeof CALLS) {
    this.radioLine = CALLS[call].line;
    this.radioTime = call === "clearance" ? 6 : 4.8;
    this.audio.towerCall(call);
  }
  postcard() {
    this.shotReq = true;
  }
  private resetControls() {
    this.input.clear();
    if (this.beforeBoost !== null) this.flight.throttle = this.beforeBoost;
    this.beforeBoost = null;
    this.carCruise = 0;
    this.sIn.pitch = this.sIn.roll = this.sIn.yaw = 0;
  }
  switchActivity(next: Activity, launch = false) {
    if (!launch && this.mode !== "play") return false;
    if (
      next === this.activity &&
      !launch &&
      !(next === "patrol" && this.patrol.result)
    )
      return true;
    const prev = this.activity,
      f = this.flight;
    if (
      next === "road" &&
      !launch &&
      (!f.grounded || surfaceAt(f.pos.x, f.pos.z) === "water")
    ) {
      this.toast("Land on dry ground to drive Milo’s roadster.", "🚗");
      return false;
    }
    this.resetControls();
    if (prev === "war" && next !== "war") this.leaveWar();
    if (next === "war") return this.enterWar();
    this.patrol.end();
    if (prev === "race" && next !== "race") this.race.end();
    this.activity = next;
    this.mapBig = false;
    this.pickups.group.visible = next === "flight";
    this.race.group.visible = next === "race";
    this.car.showStops(next === "road");
    this.plane.group.visible = next !== "road";
    this.car.group.visible = this.realmId === "island";
    if (next === "road") {
      const x = launch ? -332 : f.pos.x,
        z = launch ? 21 : f.pos.z;
      this.car.place(
        x,
        z,
        launch
          ? -Math.PI / 2
          : new THREE.Euler().setFromQuaternion(f.quat, "YXZ").y,
      );
      const stamp = STAMPS.find((_, i) => !this.car.stamps.has(i));
      if (stamp)
        this.destination = {
          name: stamp.name,
          x: stamp.point[0],
          z: stamp.point[1],
        };
    } else {
      if ((next === "patrol" || next === "race") && (f.grounded || prev === "road" || launch))
        f.reset("air");
      else if (prev === "road" && !launch) {
        const p = this.car.group.position;
        f.reset("runway");
        f.pos.set(p.x, wheelGround(p.x, p.z) + 1.88, p.z);
        f.quat.setFromEuler(new THREE.Euler(0.05, this.car.yaw, 0, "YXZ"));
        f.headingDeg = ((-this.car.yaw * 180) / Math.PI + 720) % 360;
        this.car.place(p.x + 5, p.z + 3, this.car.yaw);
      }
      if (next === "race") {
        const st = this.race.start(this.raceLevel);
        f.pos.copy(st.pos);
        f.quat.setFromEuler(new THREE.Euler(0, st.yaw, 0, "YXZ"));
        f.headingDeg = ((-st.yaw * 180) / Math.PI + 720) % 360;
        f.vel.set(-Math.sin(st.yaw) * 34, 0, -Math.cos(st.yaw) * 34);
        f.throttle = 0.7;
        this.world.tod = st.tod;
        this.world.autoTime = false;
        this.todTarget = null;
        this.lights = this.race.level.night === true;
      }
      this.prevPos.copy(f.pos);
      this.snapCamera();
      if (next === "race") {
        this.toast(`${this.race.level.rank} · ${this.race.level.name}`, "🏁");
      } else if (next === "patrol") {
        this.patrol.start(f);
        this.cueTower("alert");
      } else if (launch || prev === "road")
        this.cueTower(f.grounded ? "clearance" : "airborne");
    }
    if (next === "road") {
      this.radioLine = "";
      this.audio.stopTower();
      this.carCamera(1);
    }
    this.pushHud();
    return true;
  }
  startRace(level: number) {
    this.raceLevel = Math.max(0, Math.min(RACE_LEVELS.length - 1, level));
    this.switchActivity("race", true);
    this.pushHud();
  }
  startPlay(airborne: boolean, activity: Activity = "flight", opts?: { time?: TimeId; weather?: WeatherId; lockTime?: boolean }) {
    this.flight.reset(airborne ? "air" : "runway");
    this.flight.assist = this.settings.assist;
    this.prevPos.copy(this.flight.pos);
    this.mode = "play";
    this.paused = false;
    this.input.enabled = true;
    this.world.tod = 0.36;
    this.world.autoTime = true;
    this.pickups.resetRings();
    this.flightTime = 0;
    this.liftedOff = false;
    this.camMode = 0;
    this.orbitYaw = this.orbitPitch = 0;
    this.camQ.copy(this.flight.quat);
    this.snapCamera();
    this.switchActivity(activity, true);
    if (activity !== "war" && opts) {
      const tm = opts.time ? TIMES.find((x) => x.id === opts.time) : undefined;
      if (tm) {
        this.world.tod = tm.tod;
        this.todTarget = null;
      }
      if (opts.lockTime !== undefined) this.world.autoTime = !opts.lockTime;
      if (opts.weather) this.atmos.setWeather(opts.weather, true);
    }
    this.cb.onPausedChange(false);
    if (activity === "flight")
      this.toast(
        "Free Roam — hold SHIFT to throttle up, then pull back with S!",
        "🐾",
        "info",
      );
  }

  returnToMenu() {
    this.resetControls();
    this.patrol.end();
    this.leaveWar();
    this.applyRealm("island");
    this.atmos.setWeather("clear", true);
    this.war.syncVillage();
    this.activity = "flight";
    this.pickups.group.visible = true;
    this.plane.group.visible = true;
    this.car.showStops(false);
    this.audio.stopTower();
    this.radioLine = "";
    this.destination = null;
    this.paused = false;
    this.cb.onPausedChange(false);
    this.mode = "menu";
    this.cineT = 9;
    this.input.enabled = false;
    this.world.autoTime = false;
    this.world.tod = 0.32;
  }

  setPaused(p: boolean) {
    if (this.mode !== "play") return;
    this.paused = p;
    if (p) this.resetControls();
    this.input.enabled = !p;
    this.cb.onPausedChange(p);
  }

  applySettings(s: Settings) {
    this.settings = { ...s };
    const pr =
      s.quality === "low"
        ? 1
        : s.quality === "medium"
          ? Math.min(window.devicePixelRatio, 1.5)
          : Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(touchDetected() ? Math.min(pr, 1.5) : pr);
    this.post.configure(s.quality, touchDetected());
    setDetailQuality(s.quality, touchDetected());
    this.world.contact.setEnabled(s.quality !== "low");
    this.world.shafts?.setTier(s.quality === "low" ? 0 : s.quality === "medium" ? 0.7 : 1);
    this.post.setGlow(s.glow ?? "soft");
    glowState.k = (s.glow ?? "soft") === "off" ? 0 : s.glow === "bloom" ? 0.55 : 1;
    this.world.grass?.setEnabled(s.quality !== "low");
    this.world.aurora?.setQuality(s.quality);
    this.plane?.setLightShadows(s.quality === "high" && !touchDetected());
    this.world.sun.castShadow = s.quality !== "low";
    const size = touchDetected() ? 1024 : s.quality === "high" ? 4096 : 2048;
    if (this.world.sun.shadow.mapSize.x !== size) {
      this.world.sun.shadow.mapSize.set(size, size);
      this.world.sun.shadow.map?.dispose();
      this.world.sun.shadow.map = null;
    }
    // keep the penumbra roughly the same width in the world whatever the map size (radius is in texels)
    this.world.sun.shadow.radius = size >= 4096 ? 4 : size <= 1024 ? 1.6 : 2.5;
    // planar water reflection: off on low and on phones unless quality is high
    const reflOn = s.quality !== "low" && (!touchDetected() || s.quality === "high");
    this.world.setReflection(reflOn, s.quality === "high" ? 0.55 : 0.38, s.quality === "high" || touchDetected() ? 0 : 1);
    this.fx.density = touchDetected() ? 0.6 : s.quality === "low" ? 0.5 : s.quality === "medium" ? 0.85 : 1;
    this.atmos.density = s.quality === "low" ? 0.7 : 1;
    this.flight.assist = s.assist;
    this.war.bombCam.enabled = s.bombCam !== false;
    this.audio.setVolumes(s.master, s.music, s.sfx);
    this.resize();
  }

  achievements(): AchievementInfo[] {
    return ACH.map((a) => ({ ...a, unlocked: this.unlocked.has(a.id) }));
  }

  resetProgress() {
    this.unlocked.clear();
    this.score = 0;
    this.save();
  }

  // ------------------------------------------------------------ persistence
  private loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      this.unlocked = new Set(d.unlocked ?? []);
      this.score = d.score ?? 0;
      this.meows = d.meows ?? 0;
    } catch {
      /* ignore */
    }
  }
  private save() {
    try {
      localStorage.setItem(
        SAVE_KEY,
        JSON.stringify({
          unlocked: [...this.unlocked],
          score: this.score,
          meows: this.meows,
        }),
      );
    } catch {
      /* ignore */
    }
  }


  // ------------------------------------------------------------ BLACK DOG WAR
  private hudNuke = false;
  private hudWeapon: number | null = null;
  private resultShown = false;
  private mapBg = "#2a6f97";

  /** HUD buttons (mouse/touch) */
  requestNuke() {
    this.hudNuke = true;
  }
  requestWeapon(n: number) {
    this.hudWeapon = n;
  }

  /** Make `id` the visible world: swaps terrain function, colliders, props and sky tint. */
  applyRealm(id: RealmId) {
    for (const r of this.realms.values()) r.show(false);
    this.activeRealm = null;
    if (id === "island") {
      setTerrainOverride(null);
      this.world.setIslandVisible(true);
      this.world.hash = this.islandHash;
      this.life.group.visible = true;
      this.mapBg = "#2a6f97";
    } else {
      const r = this.realms.get(id);
      if (!r) return;
      setTerrainOverride(r.height);
      this.world.setIslandVisible(false);
      this.world.hash = r.hash;
      r.show(true);
      this.activeRealm = r;
      this.life.group.visible = false;
      this.mapBg = id === "ember" ? "#8f2a0a" : id === "dunes" ? "#dcb276" : id === "fjord" ? "#0b3a52" : "#1f9a9a";
    }
    this.realmId = id;
    this.atmos.setRealm(id);
    this.war.setVillageVisible(id === "island");
    this.car.group.visible = id === "island";
    this.buildMapBase();
    this.snapCameraSafe();
  }
  private snapCameraSafe() {
    try {
      this.snapCamera();
    } catch {
      /* camera not ready */
    }
  }
  realmReady(id: RealmId) {
    return id === "island" || this.realms.has(id);
  }
  async loadRealm(id: RealmId, progress?: (label: string) => void) {
    if (id !== "island" && !this.realms.has(id)) {
      progress?.(`Forging ${realmMeta(id).name}…`);
      await new Promise((r) => setTimeout(r, 30));
      const r = new Realm(id, this.fx);
      this.scene.add(r.group);
      await r.build();
      this.realms.set(id, r);
      this.renderer.compile(this.scene, this.camera);
    }
    this.applyRealm(id);
  }
  /** Warm-up: build a realm in the background so the launch is instant. */
  async launchWar(cfg: WarLaunch, progress?: (label: string) => void) {
    this.warCfg = cfg;
    this.resultShown = false;
    this.war.stop();
    await this.loadRealm(cfg.realm, progress);
    this.atmos.setWeather(cfg.weather, true);
    this.startPlay(true, "war");
  }

  setWeather(w: WeatherId) {
    this.atmos.setWeather(w);
  }
  cycleWeather() {
    const allowed = realmMeta(this.realmId).weathers;
    const i = allowed.indexOf(this.atmos.weather);
    const next = allowed[(i + 1) % allowed.length];
    this.setWeather(next);
    const w = WEATHERS.find((x) => x.id === next)!;
    this.toast(`Weather: ${w.label}`, w.icon);
    this.audio.click();
  }
  setTimeId(id: TimeId) {
    const t = TIMES.find((x) => x.id === id);
    if (t) this.todTarget = t.tod;
  }

  private applyPlaneUpgrades() {
    const st = planeStats(this.profile);
    this.flight.thrustMul = st.thrustMul;
    this.kit.setLevels(this.profile.plane);
    this.war.setProfile(this.profile);
  }
  private placeForWar() {
    const f = this.flight;
    f.reset("air");
    f.pos.set(-560, Math.max(130, groundAt(-560, 60) + 90), 60);
    f.quat.setFromEuler(new THREE.Euler(0.02, -Math.PI / 2, 0, "YXZ"));
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(f.quat);
    f.vel.copy(fwd).multiplyScalar(56);
    f.throttle = 0.65;
    this.sIn.pitch = this.sIn.roll = this.sIn.yaw = 0;
  }
  private enterWar() {
    const f = this.flight;
    this.patrol.end();
    this.activity = "war";
    this.mapBig = false;
    this.pickups.group.visible = false;
    this.car.showStops(false);
    this.plane.group.visible = true;
    this.car.group.visible = false;
    this.destination = null;
    this.audio.stopTower();
    this.radioLine = "";
    this.applyPlaneUpgrades();
    this.placeForWar();
    const cfg = this.warCfg;
    const tm = TIMES.find((x) => x.id === cfg.time) ?? TIMES[1];
    this.world.tod = tm.tod;
    this.world.autoTime = !cfg.lockTime;
    this.todTarget = null;
    this.atmos.setWeather(cfg.weather, true);
    this.prevPos.copy(f.pos);
    this.camQ.copy(f.quat);
    this.snapCamera();
    this.war.start({ realm: this.realmId, difficulty: cfg.difficulty }, this.activeRealm ? this.activeRealm.sites : null, this.plane.group);
    this.pushHud();
    return true;
  }
  private leaveWar() {
    if (this.activity === "war" || this.war.active) this.war.stop();
    this.flight.thrustMul = 1;
    this.kit.shield.visible = false;
    this.plane.group.visible = true;
  }
  private respawnPlayer() {
    this.placeForWar();
    this.prevPos.copy(this.flight.pos);
    this.camQ.copy(this.flight.quat);
    this.snapCamera();
  }

  // ---- shop / village builder (all persisted to localStorage + Postgres)
  private commit(fn?: () => void) {
    fn?.();
    saveProfile(this.profile);
    this.war.setProfile(this.profile);
    this.cb.onProfile?.();
  }
  buyPlaneUpgrade(id: PlaneUpgradeId): string | null {
    const u = PLANE_UPGRADES.find((x) => x.id === id)!;
    const lvl = this.profile.plane[id];
    if (lvl >= u.max) return "Already maxed out";
    const cost = upgradeCost(u, lvl);
    if (this.profile.coins < cost) return `Need ${cost} coins`;
    this.commit(() => {
      this.profile.coins -= cost;
      this.profile.plane[id] = lvl + 1;
    });
    this.audio.build();
    this.kit.setLevels(this.profile.plane);
    return null;
  }
  buyRocket(id: RocketId): string | null {
    const r = rocketDef(id);
    const lvl = this.profile.rockets[id] ?? 0;
    if (lvl >= 3) return "Already maxed out";
    const cost = rocketLevelCost(r, lvl);
    if (this.profile.coins < cost) return `Need ${cost} coins`;
    this.commit(() => {
      this.profile.coins -= cost;
      this.profile.rockets[id] = lvl + 1;
      if (lvl === 0) this.profile.rocketSel = id;
    });
    this.audio.build();
    return null;
  }
  selectRocket(id: RocketId) {
    if ((this.profile.rockets[id] ?? 0) < 1) return;
    this.commit(() => (this.profile.rocketSel = id));
    this.audio.click();
  }
  buildDefense(slot: number, type: DefenseId): string | null {
    if (this.profile.defenses[String(slot)]) return "That slot is taken";
    const cost = defenseDef(type).cost[0];
    if (this.profile.coins < cost) return `Need ${cost} coins`;
    this.commit(() => {
      this.profile.coins -= cost;
      this.profile.defenses[String(slot)] = { type, level: 1 };
    });
    this.war.syncVillage();
    const s = this.war.slots[slot];
    if (s) {
      this.fx.smokePuff(s.x, s.y + 1, s.z, 10, 7, 0.55, 2.5, 4);
      this.fx.sparks(s.x, s.y + 3, s.z, 24, 14, 0.7, 0.8, 1.4);
    }
    this.audio.build();
    return null;
  }
  upgradeDefense(slot: number): string | null {
    const d = this.profile.defenses[String(slot)];
    if (!d) return "Nothing built here";
    if (d.level >= 3) return "Already maxed out";
    const cost = defenseDef(d.type).cost[d.level];
    if (this.profile.coins < cost) return `Need ${cost} coins`;
    this.commit(() => {
      this.profile.coins -= cost;
      d.level++;
    });
    this.war.syncVillage();
    this.audio.build();
    return null;
  }
  sellDefense(slot: number) {
    const d = this.profile.defenses[String(slot)];
    if (!d) return;
    const def = defenseDef(d.type);
    let refund = 0;
    for (let i = 0; i < d.level; i++) refund += def.cost[i];
    this.commit(() => {
      this.profile.coins += Math.round(refund * 0.6);
      delete this.profile.defenses[String(slot)];
    });
    this.war.syncVillage();
    this.audio.click();
  }
  resetWarProfile() {
    this.commit(() => {
      Object.assign(this.profile, loadLocalProfile());
    });
  }
  get realmList() {
    return REALMS;
  }
  get defenseList() {
    return DEFENSES;
  }
  get rocketList() {
    return ROCKETS;
  }

  // ------------------------------------------------------------ events
  private toast(text: string, icon: string, kind: ToastMsg["kind"] = "info") {
    this.cb.onToast({ id: this.toastId++, text, icon, kind });
  }
  private unlock(id: string) {
    if (this.unlocked.has(id)) return;
    const a = ACH.find((x) => x.id === id);
    if (!a) return;
    this.unlocked.add(id);
    this.score += 100;
    this.save();
    this.audio.jingle();
    this.toast(`${a.title} — ${a.desc}  (+100)`, a.icon, "achievement");
  }
  private onBump(s: number, kind: "building" | "tree" | "ground" | "scrape") {
    this.audio.bump();
    if (this.activity === "war" && kind !== "scrape") this.war.hurtPlayer(s * 16, "crash");
    if (this.settings.shake) this.shake = Math.max(this.shake, s * 1.4);
    const p = this.flight.pos;
    if (kind === "tree")
      this.particles.burst(p.x, p.y, p.z, 26, 9, 1.4, 1.1, 0.35, 0.75, 0.25, 8);
    else
      this.particles.burst(p.x, p.y, p.z, 20, 8, 1.2, 1.6, 0.85, 0.82, 0.75, 4);
    if (kind !== "scrape" && Math.random() < 0.8) {
      this.audio.meow();
      this.meowT = 0.6;
      this.toast(
        kind === "tree"
          ? "Mrrow! Soft landing in the leaves 🍃"
          : "Mrrow! A gentle bonk — no harm done",
        "🐱",
        "meow",
      );
    }
  }
  private onTouchdown(v: number, rwy: boolean, water: boolean) {
    const p = this.flight.pos;
    if (water) {
      this.audio.splash();
      return;
    }
    this.audio.squeak();
    this.particles.burst(p.x, p.y - 1.5, p.z, 10, 4, 1, 1.5, 0.8, 0.8, 0.8, 1);
    if (
      rwy &&
      v < 5.5 &&
      this.flightTime > 12 &&
      Math.abs(this.flight.bankDeg) < 15
    ) {
      this.unlock("landing");
      this.score += 50;
      this.toast("Purr-fect landing! +50", "🛬", "points");
    }
  }
  private onLiftoff() {
    if (this.mode !== "play") return;
    if (!this.liftedOff && this.activity === "flight")
      this.cueTower("airborne");
    this.liftedOff = true;
    this.flightTime = 0;
    this.audio.whoosh();
  }
  private onSplash(s: number) {
    const p = this.flight.pos;
    this.audio.splash();
    this.particles.burst(
      p.x,
      0.5,
      p.z,
      22,
      5 + s * 2,
      1.2,
      1.8,
      0.8,
      0.95,
      1,
      6,
    );
  }

  // ------------------------------------------------------------ main loop
  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min((now - this.last) / 1000, 0.05);
    if (touchDetected() && this.mode === "play" && !this.paused) {
      this.perfMs += Math.min(160, now - this.last);
      this.perfCount++;
      if (this.perfCount >= 90) {
        const cost = this.perfMs / this.perfCount,
          pr = this.renderer.getPixelRatio(),
          cap = Math.min(
            devicePixelRatio,
            this.settings.quality === "low" ? 1 : 1.5,
          );
        this.quickWindows = cost < 17 ? this.quickWindows + 1 : 0;
        const next =
          cost > 23
            ? Math.max(Math.min(cap, 0.75), pr - 0.15)
            : this.quickWindows >= 3
              ? Math.min(cap, pr + 0.1)
              : pr;
        if (Math.abs(pr - next) > 0.01) {
          this.renderer.setPixelRatio(next);
          this.resize();
          this.quickWindows = 0;
        }
        this.perfMs = this.perfCount = 0;
      }
    }
    const clockStep = (now - this.last) / 1000;
    this.last = now;
    if (dt <= 0) return;
    if (this.mode === "play") {
      if (!this.paused) this.updatePlay(dt * this.bombTimeScale(), clockStep);
    } else {
      this.updateCinematic(dt);
    }
    this.renderer.getDrawingBufferSize(this.drawSize);
    this.world.renderReflection(this.renderer, this.scene, this.camera, this.drawSize);
    {
      const w = this.world;
      const e = w.elevation;
      const golden = Math.max(0, 1 - Math.abs(e - 0.12) / 0.2);
      // exposure: bright day stays crisp, golden hour a touch richer, night lifted slightly so shadows keep detail,
      // storms a touch darker for mood (Neutral tone mapping keeps the palette; this only moves the whole curve)
      this.renderer.toneMappingExposure = 1.02 + 0.03 * (1 - w.nightF) + 0.04 * golden - 0.05 * Math.min(1, Math.max(0, (1 - this.atmos.visibility) * 1.3));
      this.post.setSpeed(this.mode === "play" && !this.paused && this.activity !== "road" ? clamp((this.flight.speed - 36) / 22, 0, 1) : 0);
      this.post.setMood(w.nightF, golden, Math.min(1, Math.max(0, (1 - this.atmos.visibility) * 1.3)));
      updateDetail(this.t, Math.max(0, 1 - w.nightF * 1.1) * Math.min(1, 0.35 + e * 2.2), Math.min(1, Math.max(0, (1 - this.atmos.visibility) * 1.3)));
      // overcast / storm light is diffuse: shadows fade out instead of staying razor sharp under a grey sky
      this.world.sun.shadow.intensity = 1 - 0.55 * Math.min(1, Math.max(0, (1 - this.atmos.visibility) * 1.3));
      this.world.storm = Math.min(1, Math.max(0, (1 - this.atmos.visibility) * 1.3));
    }
    this.post.render(dt);
    if (this.shotReq) this.takeShot();
    this.input.endFrame();
  };

  private updateCinematic(dt: number) {
    this.t += dt;
    this.cineT += dt;
    // autopilot plane circling the village
    const R = 330,
      alt = 125;
    this.menuPhi += dt * (50 / R);
    const phi = this.menuPhi;
    const px = Math.cos(phi) * R,
      pz = Math.sin(phi) * R;
    const py = alt + Math.sin(phi * 3) * 4;
    const g = this.plane.group;
    g.position.set(px, py, pz);
    const e = new THREE.Euler(
      0.02 * Math.sin(phi * 3),
      Math.PI - phi,
      -0.38,
      "YXZ",
    );
    g.quaternion.setFromEuler(e);
    this.plane.update(dt, {
      throttle: 0.5,
      speed: 50,
      pitchIn: 0,
      rollIn: 0.2,
      yawIn: 0,
      pitchRate: 0,
      rollRate: 0,
      yawRate: 0,
      meow: 0,
      lights: false,
      time: this.t,
    });
    // camera orbit that closes in during the intro
    const p = smoothstep(0, 9, this.cineT);
    const targetR = 230 + (30 - 230) * p;
    const targetH = 100 + (7 - 100) * p;
    this.menuRadius += (targetR - this.menuRadius) * damp(2, dt);
    const ang = 0.9 + this.cineT * 0.11;
    const hOff =
      this.menuRadius > 40 ? targetH : 7 + Math.sin(this.cineT * 0.3) * 2;
    this.camera.position.set(
      px + Math.cos(ang) * this.menuRadius,
      py + hOff,
      pz + Math.sin(ang) * this.menuRadius,
    );
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(px, py + 1, pz);
    this.camera.fov += (60 - this.camera.fov) * damp(3, dt);
    this.camera.updateProjectionMatrix();
    if (this.mode === "intro") this.world.tod = 0.27 + p * 0.05;
    this.worldUpdate(dt, g.position);
    this.audio.update({
      throttle: 0.3,
      speed: 30,
      altitude: 120,
      onGround: false,
      nearFountain: 0,
      nearSea: 0,
      night: 0,
      active: false,
      dt,
    });
  }

  private worldUpdate(dt: number, focus: THREE.Vector3) {
    this.world.update(dt, this.t, focus, this.camera.position);
    this.activeRealm?.update(dt, this.t, this.camera.position);
    this.atmos.update(dt, this.t, this.camera.position);
    this.fx.setWind(this.world.wind.x, this.world.wind.y);
    this.fx.update(dt, this.t, this.camera);
    this.life.update(dt, this.t, focus, this.world.nightF);
    this.particles.update(dt);
    this.ringsFX.update(dt, this.camera);
  }

  private updatePlay(dt: number, clockStep: number) {
    const inp = this.input;
    const f = this.flight;
    this.t += dt;
    this.flightTime += dt;
    this.prevPos.copy(f.pos);

    this.radioTime -= dt;
    const touch = inp.touch,
      pad = inp.pad(),
      dead = (n: number) => (Math.abs(n) > 0.13 ? n : 0);
    const gx = dead(pad?.axes[0] || 0),
      gy = -dead(pad?.axes[1] || 0);
    const gpRocket = !!pad?.buttons[3]?.pressed;
    const rocket =
      touch.take("rocket") ||
      inp.pressed("Rocket", "KeyN") ||
      (gpRocket && !this.lastRocket);
    this.lastRocket = gpRocket;
    const gpSwap = !!pad?.buttons[8]?.pressed,
      swap = touch.take("vehicle") || (gpSwap && !this.padLast);
    this.padLast = gpSwap;
    if (
      swap ||
      (inp.pressed("KeyE") && (this.activity === "road" || f.grounded))
    ) {
      if (this.switchActivity(this.activity === "road" ? "flight" : "road")) {
        inp.suppressRudder = true;
        return;
      }
    }
    if (touch.take("meow")) this.doMeow();
    if (this.activity !== "war" && (touch.take("treat") || inp.pressed("KeyB"))) {
      if (this.activity === "road") this.audio.honk(0.45);
      else if (this.treats > 0) {
        this.treats--;
        this.particles.burst(
          f.pos.x,
          f.pos.y - 1,
          f.pos.z,
          11,
          3,
          1.8,
          1.2,
          1,
          0.73,
          0.4,
          4,
        );
        this.audio.fish();
        this.toast("A fish treat for the village!", "🐟");
      } else this.toast("Collect a golden fish to refill treats.", "🐟");
    }
    if (inp.pressed("KeyM")) {
      this.cb.openChart();
      return;
    }
    // ---- discrete presses
    if (inp.pressed("Escape", "KeyP")) {
      this.setPaused(true);
      return;
    }
    if (inp.pressed("KeyC")) {
      this.camMode = (this.camMode + 1) % 4;
      this.toast(`Camera: ${CAM_NAMES[this.camMode]}`, "🎥");
      this.audio.click();
    }
    if (inp.pressed("KeyH")) this.doMeow();
    if (inp.pressed("KeyL")) {
      this.lights = !this.lights;
      this.toast(this.lights ? "Landing lights + searchlight ON" : "Lights off", "🔦");
      this.audio.click();
    }
    if (inp.pressed("KeyF")) {
      f.assist = !f.assist;
      this.toast(
        f.assist
          ? "Flight Assist ON — relaxed mode"
          : "Flight Assist OFF — pilot mode",
        "🛩️",
      );
      this.audio.click();
    }
    if (inp.pressed("KeyR")) {
      this.audio.setStation(this.audio.station + 1);
      this.toast(`📻 ${STATIONS[this.audio.station].name}`, "📻");
      this.audio.click();
    }
    if (inp.pressed("KeyO")) {
      this.audio.setMuted(!this.audio.muted);
    }
    if (inp.pressed("KeyT")) {
      const cur = this.world.tod;
      let best = TOD_PRESETS[0],
        bd = 9;
      for (const p of TOD_PRESETS) {
        const d = (p - cur + 1) % 1;
        if (d > 0.04 && d < bd) {
          bd = d;
          best = p;
        }
      }
      this.todTarget = best;
      this.toast("Time travelling…", "⏳");
    }
    if (inp.pressed("Digit9")) this.cycleWeather();
    if (inp.pressed("Tab")) this.mapBig = !this.mapBig;
    if (inp.pressed("KeyU")) this.hudHidden = !this.hudHidden;
    if (inp.pressed("KeyK")) this.shotReq = true;
    if (inp.pressed("KeyY") && this.activity !== "road") {
      f.reset("runway");
      this.flightTime = 0;
      this.snapCamera();
      this.toast("Back at the airfield 🛫", "🏠");
    }
    if (inp.pressed("KeyI")) {
      this.settings.invertPitch = !this.settings.invertPitch;
      this.toast(
        `Invert pitch: ${this.settings.invertPitch ? "ON" : "OFF"}`,
        "↕️",
      );
    }
    this.lookBack = inp.isDown("KeyV");

    const boost =
      touch.boost || !!pad?.buttons[0]?.pressed || inp.isDown("KeyG");
    if (this.activity === "road") {
      if (touch.throttle !== null) {
        this.carCruise = touch.throttle;
        touch.throttle = null;
      }
      const gas = clamp(
        inp.axis(["KeyS", "ArrowDown"], ["KeyW", "ArrowUp"]) +
          (touch.y || gy || this.carCruise),
        -1,
        1,
      );
      const steer = clamp(
        inp.axis(["KeyA", "ArrowLeft"], ["KeyD", "ArrowRight"]) + gx + touch.x,
        -1,
        1,
      );
      const stamp = this.car.update(dt, steer, gas, boost, inp.isDown("Space"));
      if (stamp) {
        this.toast(stamp + " road stamp collected", "✉");
        this.audio.chime(this.car.stamps.size);
        const next = STAMPS.find((_, i) => !this.car.stamps.has(i));
        if (next)
          this.destination = {
            name: next.name,
            x: next.point[0],
            z: next.point[1],
          };
        else this.destination = null;
      }
      this.todStep(dt);
      this.carCamera(dt);
      this.worldUpdate(dt, this.position);
      this.trails(dt, this.plane.group, 0, false, false);
      this.audio.update({
        throttle: Math.abs(this.car.pedal),
        speed: Math.abs(this.car.speed),
        altitude: 0,
        onGround: true,
        nearFountain: 0,
        nearSea: 0,
        night: this.world.nightF,
        active: true,
        dt,
      });
      this.hudT -= dt;
      if (this.hudT <= 0) {
        this.hudT = 0.09;
        this.drawMap();
        this.pushHud();
      }
      return;
    }
    // ---- smoothed controls
    const inv = this.settings.invertPitch ? -1 : 1;
    const tPitch =
      clamp(
        inp.axis(["KeyW", "ArrowUp"], ["KeyS", "ArrowDown"]) + touch.y + gy,
        -1,
        1,
      ) * inv;
    const tRoll = clamp(
      inp.axis(["KeyA", "ArrowLeft"], ["KeyD", "ArrowRight"]) + touch.x + gx,
      -1,
      1,
    );
    const tYaw = inp.axis(["KeyQ"], inp.suppressRudder ? [] : ["KeyE"]);
    const k = damp(9, dt);
    this.sIn.pitch += (tPitch - this.sIn.pitch) * k;
    this.sIn.roll += (tRoll - this.sIn.roll) * k;
    this.sIn.yaw += (tYaw - this.sIn.yaw) * k;
    let thr = clamp(
      inp.axis(
        ["ControlLeft", "ControlRight", "KeyZ"],
        ["ShiftLeft", "ShiftRight", "KeyX"],
      ) +
        (pad?.buttons[7]?.value || 0) -
        (pad?.buttons[6]?.value || 0),
      -1,
      1,
    );
    if (touch.throttle !== null) {
      f.throttle = touch.throttle;
      if (this.beforeBoost !== null) this.beforeBoost = f.throttle;
      touch.throttle = null;
    }
    if (boost) {
      if (this.beforeBoost === null) this.beforeBoost = f.throttle;
      f.throttle = 1;
      thr = 0;
    } else if (this.beforeBoost !== null) {
      f.throttle = this.beforeBoost;
      this.beforeBoost = null;
    }

    this.todStep(dt);
    const down = this.activity === "war" && this.war.player.dead;
    if (!down) f.update(dt, {
      pitch: this.sIn.pitch,
      roll: this.sIn.roll,
      yaw: this.sIn.yaw,
      throttleDelta: thr,
      brake: inp.isDown("Space"),
      reverse: thr < 0 && f.throttle < 0.02,
    });
    this.meowT = Math.max(0, this.meowT - dt);

    // ---- model
    const g = this.plane.group;
    g.position.copy(f.pos);
    g.quaternion.copy(f.quat);
    this.plane.update(dt, {
      throttle: f.throttle,
      speed: f.grounded ? Math.hypot(f.vel.x, f.vel.z) : f.speed * 0.6,
      pitchIn: this.sIn.pitch,
      rollIn: this.sIn.roll,
      yawIn: this.sIn.yaw,
      pitchRate: f.pitchRate,
      rollRate: f.rollRate,
      yawRate: f.yawRate,
      meow: this.meowT,
      lights: this.lights,
      dark: this.world.nightF,
      time: this.t,
    });
    this.effects(dt);
    this.trails.setBrightness(0.22 + 0.78 * (1 - this.world.nightF));
    this.trails(
      dt,
      g,
      Math.max(0, f.speed),
      boost,
      !f.grounded && (boost || f.gForce > 1.25 || f.speed > 51),
    );
    if (this.activity === "patrol" && this.patrol.active) {
      this.patrol.tick(
        dt,
        f,
        touch.fire ||
          inp.isDown("MouseFire", "KeyJ") ||
          !!pad?.buttons[5]?.pressed,
        rocket,
        clockStep,
      );
      if (!this.patrol.active)
        this.toast(
          this.patrol.result + " · " + this.patrol.score + " points",
          "✦",
        );
    }

    if (this.activity === "war" && this.war.active) {
      let weapon: number | null = null;
      for (let i = 1; i <= 5; i++) if (inp.pressed("Digit" + i)) weapon = i;
      const wi: WarInput = {
        fire: touch.fire || inp.isDown("MouseFire", "KeyJ") || !!pad?.buttons[5]?.pressed,
        rocket,
        bomb: inp.pressed("KeyB") || touch.take("treat") || !!pad?.buttons[2]?.pressed,
        nuke: inp.pressed("Digit6") || this.hudNuke,
        weapon: weapon ?? this.hudWeapon,
      };
      this.hudNuke = false;
      this.hudWeapon = null;
      this.war.update(dt, f, g, wi, this.camera.position, this.t);
      const P = this.war.player;
      this.kit.shield.visible = !P.dead && (P.aegis > 0 || P.shield > 1);
      this.kit.shieldMat.opacity = (P.aegis > 0 ? 0.2 : 0.08) + 0.04 * Math.sin(this.t * 8);
      if (this.war.result && !this.resultShown) {
        this.resultShown = true;
        this.cb.onProfile?.();
      }
    }

    // ---- world
    this.updateCamera(dt);
    this.worldUpdate(dt, f.pos);
    if (this.activity === "race")
      this.race.update(dt, this.t, f.pos, this.prevPos, {
        tick: () => this.audio.chime(0),
        go: () => {
          this.audio.chime(6);
          this.toast("GO! GO! GO!", "🏁", "points");
        },
        gate: (i, total) => {
          this.ringsFX.spawn(f.pos);
          this.audio.chime(Math.min(i, 7));
          if (i < total) this.toast(`Gate ${i}/${total}`, "🟡", "points");
        },
        finish: (medal, time, nb) => {
          this.audio.chime(8);
          this.toast(`${["Course complete", "Bronze", "Silver", "Gold"][medal]} · ${fmtTime(time)}${nb ? " · new best!" : ""}`, "🏅", "points");
          if (medal === 3) this.unlock("ring5");
        },
      });
    if (this.activity === "flight")
      this.pickups.update(dt, this.t, f.pos, this.prevPos, {
        ring: (i, total) => {
          this.ringsFX.spawn(f.pos);
          this.score += 50;
          this.audio.chime(i);
          this.toast(`Golden ring ${i}/${total}  +50`, "🟡", "points");
          if (i >= 5) this.unlock("ring5");
        },
        fish: (c) => {
          this.treats++;
          this.score += 10;
          this.audio.fish();
          if (c % 5 === 0 || c === 1)
            this.toast(
              `Fish treat! ${c}/${this.pickups.fish.length}  +10`,
              "🐟",
              "points",
            );
          if (c >= 10) this.unlock("fish10");
          if (c >= this.pickups.fish.length) this.unlock("fish_all");
        },
        allRings: () => {
          this.unlock("rings_all");
          this.particles.burst(
            f.pos.x,
            f.pos.y + 4,
            f.pos.z,
            120,
            30,
            2.4,
            2.4,
            1,
            0.85,
            0.3,
            6,
          );
          setTimeout(() => this.pickups.resetRings(), 4000);
        },
      });
    if (this.activity === "flight") this.achievementsTick(dt);

    // ---- audio
    let nearF = 0;
    for (const fo of this.world.fountains) {
      const d = Math.hypot(fo.x - f.pos.x, fo.y - f.pos.y, fo.z - f.pos.z);
      nearF = Math.max(nearF, 1 - clamp(d / 130, 0, 1));
    }
    const wet =
      heightAt(f.pos.x, f.pos.z) < 1 ? 1 - clamp(f.agl / 90, 0, 1) : 0;
    this.audio.update({
      throttle: f.throttle,
      speed: f.speed,
      altitude: f.agl,
      onGround: f.grounded,
      nearFountain: nearF,
      nearSea: wet,
      night: this.world.nightF,
      active: true,
      dt,
    });

    // ---- HUD + minimap
    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 0.09;
      this.pushHud();
    }
    this.mapT -= dt;
    if (this.mapT <= 0) {
      this.mapT = 0.1;
      this.drawMap();
    }
  }

  private doMeow() {
    this.audio.meow();
    this.meowT = 0.6;
    this.meows++;
    if (this.meows >= 10) this.unlock("meow10");
    this.toast(
      ["Meow!", "Mrrrow~", "Mew mew!", "Prrrt?", "Meeeow!"][this.meows % 5],
      "🐱",
      "meow",
    );
    if (this.meows % 3 === 0) this.save();
  }

  private todStep(dt: number) {
    if (this.todTarget == null) return;
    const diff = (this.todTarget - this.world.tod + 1) % 1;
    if (diff < 0.003 || diff > 0.99) {
      this.todTarget = null;
      return;
    }
    this.world.tod = (this.world.tod + Math.min(diff, dt * 0.3)) % 1;
  }

  private effects(dt: number) {
    const f = this.flight;
    const g = this.plane.group;
    // engine exhaust puffs
    this.exhaustAcc += dt * (24 + f.throttle * 40);
    while (this.exhaustAcc > 1) {
      this.exhaustAcc -= 1;
      for (const s of [-1, 1]) {
        const p = this.tmpV.set(s * 0.9, 0.05, -2.2);
        g.localToWorld(p);
        // spread spawns along the last frame's path so the trail is a continuous ribbon, not dots
        const back = Math.random() * dt;
        this.particles.emit(
          p.x - f.vel.x * back,
          p.y - f.vel.y * back,
          p.z - f.vel.z * back,
          f.vel.x * 0.85 + (Math.random() - 0.5) * 0.4,
          f.vel.y * 0.85 + 0.15,
          f.vel.z * 0.85 + (Math.random() - 0.5) * 0.4,
          1.7,
          0.55,
          0.82,
          0.85,
          0.9,
          0.17,
          0,
          0.6,
          3.2,
        );
      }
    }
    // wingtip vapour in hard turns
    if (!f.grounded && f.gForce > 1.9) {
      for (const s of [-1, 1]) {
        const p = this.tmpV.set(s * 5.5, -0.5, 0.4);
        g.localToWorld(p);
        this.particles.emit(
          p.x,
          p.y,
          p.z,
          0,
          0,
          0,
          1.4,
          0.9,
          1,
          1,
          1,
          0.5,
          0,
          0.5,
          1.5,
        );
      }
    }
    // dust & spray when rolling
    if (
      f.grounded &&
      Math.hypot(f.vel.x, f.vel.z) > 8 &&
      !f.onRunway &&
      Math.random() < dt * 40
    ) {
      const p = this.tmpV.set(0, -1.6, 0.6);
      g.localToWorld(p);
      if (f.onWater)
        this.particles.emit(
          p.x,
          p.y + 0.3,
          p.z,
          (Math.random() - 0.5) * 4,
          3 + Math.random() * 3,
          (Math.random() - 0.5) * 4,
          0.9,
          1.5,
          0.85,
          0.95,
          1,
          0.8,
          9,
          0.2,
          1,
        );
      else
        this.particles.emit(
          p.x,
          p.y,
          p.z,
          (Math.random() - 0.5) * 2,
          1.2,
          (Math.random() - 0.5) * 2,
          1.2,
          1.8,
          0.62,
          0.55,
          0.4,
          0.5,
          -0.5,
          1,
          2,
        );
    }
  }

  private achievementsTick(dt: number) {
    const f = this.flight;
    // loops / rolls
    if (!f.grounded) {
      if (Math.abs(f.pitchRate) > 0.35) this.loopAcc += f.pitchRate * dt;
      else this.loopAcc *= 1 - dt * 0.6;
      if (Math.abs(f.rollRate) > 0.9) this.rollAcc += f.rollRate * dt;
      else this.rollAcc *= 1 - dt * 0.8;
      if (Math.abs(this.loopAcc) > 5.7) {
        this.unlock("loop");
        this.loopAcc = 0;
      }
      if (Math.abs(this.rollAcc) > 5.7) {
        this.unlock("roll");
        this.rollAcc = 0;
      }
    } else {
      this.loopAcc = 0;
      this.rollAcc = 0;
    }
    // takeoff after 4s airborne
    if (this.liftedOff && !f.grounded && this.flightTime > 4)
      this.unlock("takeoff");
    // fountain skim
    for (const fo of this.world.fountains) {
      const dx = f.pos.x - fo.x,
        dz = f.pos.z - fo.z;
      if (
        dx * dx + dz * dz < 15 * 15 &&
        f.pos.y > FLAT_H &&
        f.pos.y < fo.y + 9 &&
        !f.grounded
      ) {
        this.unlock("fountain");
        if (Math.random() < dt * 20)
          this.particles.burst(
            f.pos.x,
            f.pos.y - 2,
            f.pos.z,
            3,
            6,
            1,
            1.2,
            0.8,
            0.95,
            1,
            8,
          );
      }
    }
    // sea skim
    const overSea = heightAt(f.pos.x, f.pos.z) < 0;
    if (overSea && f.agl < 9 && f.speed > 35 && !f.grounded) {
      this.skimT += dt;
      if (Math.random() < dt * 25)
        this.particles.emit(
          f.pos.x,
          0.4,
          f.pos.z,
          (Math.random() - 0.5) * 3,
          2.5,
          (Math.random() - 0.5) * 3,
          0.8,
          1.2,
          0.9,
          1,
          1,
          0.7,
          8,
          0.3,
          1,
        );
      if (this.skimT > 3) this.unlock("skim");
    } else this.skimT = Math.max(0, this.skimT - dt);
    if (f.pos.y > 280) this.unlock("summit");
    if (this.world.nightF > 0.85 && !f.grounded) {
      this.nightT += dt;
      if (this.nightT > 20) this.unlock("night");
    }
    for (const b of this.life.balloons)
      if (b.pos.distanceToSquared(f.pos) < 32 * 32) {
        this.unlock("balloon");
      }
  }

  // ------------------------------------------------------------ camera
  private carCamera(dt: number) {
    const p = this.car.group.position,
      y = this.car.yaw;
    const off = this.camMode === 2 ? 2 : this.camMode === 1 ? 17 : 10;
    this.tmpV.set(
      p.x + Math.sin(y) * off,
      p.y + (this.camMode === 2 ? 2.9 : 5),
      p.z + Math.cos(y) * off,
    );
    this.tmpV.y = Math.max(this.tmpV.y, groundAt(this.tmpV.x, this.tmpV.z) + 2);
    this.camera.position.lerp(this.tmpV, dt >= 1 ? 1 : damp(7, dt));
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(p.x - Math.sin(y) * 7, p.y + 1.5, p.z - Math.cos(y) * 7);
  }
  private snapCamera() {
    this.camQ.copy(this.flight.quat);
    this.updateCamera(0.5, true);
  }

  private updateCamera(dt: number, snap = false) {
    const f = this.flight;
    const cam = this.camera;
    const inp = this.input;
    // mouse drag orbit
    if (inp.dragging) {
      this.orbitYaw -= inp.dragDX * 0.005;
      this.orbitPitch = clamp(this.orbitPitch + inp.dragDY * 0.004, -0.9, 1.1);
    } else {
      const r = damp(1.6, dt);
      this.orbitYaw -= this.orbitYaw * r;
      this.orbitPitch -= this.orbitPitch * r;
    }
    this.zoom = clamp(this.zoom + inp.wheel * 0.08, 0.6, 2);
    this.shake *= Math.exp(-dt * 3.2);

    const spd01 = clamp(f.speed / 70, 0, 1);
    const targetFov = 62 + spd01 * 16 + (this.camMode === 2 ? 6 : 0);
    this.fov += (targetFov - this.fov) * damp(2.5, dt);
    cam.fov = this.fov;
    cam.updateProjectionMatrix();

    if (this.camMode === 3) {
      // cinematic orbit
      const a = this.t * 0.35;
      const r = 30 * this.zoom;
      this.camPos.set(
        f.pos.x + Math.cos(a) * r,
        f.pos.y + 6 + Math.sin(this.t * 0.2) * 3,
        f.pos.z + Math.sin(a) * r,
      );
      cam.position.lerp(this.camPos, snap ? 1 : damp(6, dt));
      cam.up.set(0, 1, 0);
      cam.lookAt(f.pos);
    } else {
      this.camQ.slerp(
        f.quat,
        snap ? 1 : damp(this.camMode === 2 ? 12 : 4.2, dt),
      );
      const off = this.tmpV;
      if (this.camMode === 0) off.set(0, 4.4, 15.5);
      else if (this.camMode === 1) off.set(0, 9, 36);
      else off.set(0, 3.1, 3.4);
      off.multiplyScalar(this.zoom);
      // pull back a little with speed so fast flight feels fast and the plane stays framed
      if (this.camMode !== 2) off.z *= 1 + 0.14 * clamp(f.speed / 70, 0, 1);
      if (this.lookBack) off.z *= -1;
      // free-look orbit
      const orbit = this.tmpQ.setFromEuler(
        new THREE.Euler(this.orbitPitch, this.orbitYaw, 0, "YXZ"),
      );
      off.applyQuaternion(orbit);
      off.applyQuaternion(this.camQ);
      this.camPos.copy(f.pos).add(off);
      // follow smoothing is baked into camQ; keep position rigid for stability
      cam.position.copy(this.camPos);
      const look = this.tmpV2
        .set(0, 1.4, this.lookBack ? 30 : -30)
        .applyQuaternion(this.camQ)
        .add(f.pos);
      if (this.camMode === 2 && !this.lookBack)
        look.copy(
          this.tmpV2.set(0, 1.0, -40).applyQuaternion(this.camQ).add(f.pos),
        );
      // blend up vector with plane up for a gentle bank-follow
      const up = this.tmpV
        .set(0, 1, 0)
        .lerp(
          new THREE.Vector3(0, 1, 0).applyQuaternion(this.camQ),
          this.camMode === 2 ? 0.9 : 0.3,
        )
        .normalize();
      cam.up.copy(up);
      cam.lookAt(look);
    }
    this.applyBombCam(dt);
    // keep above ground
    const gh = groundAt(cam.position.x, cam.position.z) + 2.6;
    if (cam.position.y < gh) cam.position.y = gh;
    if (this.shake > 0.01) {
      cam.position.x += (Math.random() - 0.5) * this.shake;
      cam.position.y += (Math.random() - 0.5) * this.shake;
      cam.position.z += (Math.random() - 0.5) * this.shake;
    }
  }

  // ------------------------------------------------------------ bomb-drop cinematic
  /** Slow motion while the dropped bomb nears the ground and for a beat after it lands. */
  private bombTimeScale(): number {
    const bc = this.war.bombCam;
    if (!bc.active || this.activity !== "war") return 1;
    if (bc.hit) return 0.28 + 0.72 * Math.min(1, bc.since / 1.9) ** 2;
    const agl = bc.pos.y - groundAt(bc.pos.x, bc.pos.z);
    return agl < 55 ? 0.5 : 1;
  }

  /** Cut to a chase view of the falling bomb, then swing round the blast, and ease back to the plane. */
  private applyBombCam(dt: number) {
    const bc = this.war.bombCam;
    const want = bc.active && this.activity === "war" ? 1 : 0;
    this.bombBlend += (want - this.bombBlend) * Math.min(1, dt * (want ? 5 : 3.2));
    if (this.bombBlend < 0.01) {
      this.bombBlend = 0;
      this.bombOrbit = 0;
      return;
    }
    const cam = this.camera;
    const b = this.bombBlend;
    const orig = this.tmpV2.set(0, 0, -40).applyQuaternion(cam.quaternion).add(cam.position);
    const target = this.tmpV;
    const look = new THREE.Vector3();
    if (!bc.hit) {
      const h = new THREE.Vector3(bc.vel.x, 0, bc.vel.z);
      if (h.lengthSq() < 1) h.set(0, 0, -1);
      h.normalize();
      const side = new THREE.Vector3(h.z, 0, -h.x);
      target.copy(bc.pos).addScaledVector(h, -15).addScaledVector(side, 5).add(new THREE.Vector3(0, 6, 0));
      look.copy(bc.pos).addScaledVector(h, 12);
      look.y -= 7;
    } else {
      this.bombOrbit += dt * 0.55;
      const r = 46 + (bc.water ? 14 : 0);
      target.set(bc.impact.x + Math.cos(this.bombOrbit + 2.2) * r, bc.impact.y + 17 + bc.since * 3, bc.impact.z + Math.sin(this.bombOrbit + 2.2) * r);
      look.copy(bc.impact).add(new THREE.Vector3(0, 7 + bc.since * 2.5, 0));
    }
    const gh = groundAt(target.x, target.z) + 3;
    if (target.y < gh) target.y = gh;
    cam.position.lerp(target, b);
    orig.lerp(look, b);
    cam.up.set(0, 1, 0);
    cam.lookAt(orig);
  }

  // ------------------------------------------------------------ HUD / map
  private pushHud() {
    const f = this.flight;
    let hint = "";
    if (this.settings.hints) {
      if (f.outOfBounds) hint = "Heading back to the island…";
      else if (f.stalled)
        hint = "Stalling! Push the nose down (W) and add throttle";
      else if (f.grounded && f.throttle < 0.15 && f.speed < 3)
        hint = "Hold SHIFT to throttle up";
      else if (f.grounded && f.speed > 18 && f.speed < 40)
        hint =
          f.speed > 28
            ? "Pull back gently with S to take off"
            : "Keep accelerating…";
      else if (!f.grounded && f.agl < 60 && f.pitchDeg < -25)
        hint = "Pull up! (S)";
      else if (!f.grounded && this.flightTime < 25 && this.liftedOff)
        hint = "Nice! Use A/D to bank and fly over the village";
    }
    const ring = this.pickups.nearestRing(f.pos);
    let ringInfo: HudData["ring"] = null;
    if (ring) {
      const brg =
        (Math.atan2(ring.pos.x - f.pos.x, -(ring.pos.z - f.pos.z)) * 180) /
        Math.PI;
      ringInfo = {
        dist: ring.dist,
        rel: ((brg - f.headingDeg + 540) % 360) - 180,
      };
    }
    let raceRing: HudData["ring"] = null;
    const rn = this.activity === "race" ? this.race.next : null;
    if (rn) {
      const brg = (Math.atan2(rn.pos.x - f.pos.x, -(rn.pos.z - f.pos.z)) * 180) / Math.PI;
      raceRing = { dist: rn.pos.distanceTo(f.pos), rel: ((brg - f.headingDeg + 540) % 360) - 180 };
    }
    const h24 = this.world.tod * 24;
    const hh = Math.floor(h24),
      mm = Math.floor((h24 - hh) * 60);
    const timeLabel = `${((hh + 11) % 12) + 1}:${mm.toString().padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
    const driving = this.activity === "road",
      pos = this.position,
      wp = this.destination,
      hdg = this.heading,
      lock = this.patrol.lock;
    let target: HudData["target"] = null;
    if (this.activity === "patrol" && this.patrol.active && lock?.alive) {
      const v = this.tmpV.copy(lock.mesh.position).project(this.camera);
      if (Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z > 0 && v.z < 1)
        target = {
          x: (1 + v.x) * 50,
          y: (1 - v.y) * 50,
          distance: Math.round(lock.mesh.position.distanceTo(pos)),
        };
    }
    if (this.activity === "war" && this.war.active) {
      const lp = this.war.lockPos(this.tmpV2);
      if (lp) {
        const v = this.tmpV.copy(lp).project(this.camera);
        if (Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z > 0 && v.z < 1)
          target = { x: (1 + v.x) * 50, y: (1 - v.y) * 50, distance: Math.round(lp.distanceTo(pos)) };
      }
    }
    this.cb.onHud({
      activity: this.activity,
      war: this.activity === "war" ? this.war.hud(f) : null,
      bombCam: this.bombBlend,
      weather: this.atmos.weather,
      realm: this.realmId,
      where: this.activity === "war" ? realmMeta(this.realmId).name : wp?.name || "Sunny Whisker Village",
      stamps: this.car.stamps.size,
      wave: this.patrol.wave,
      remaining: 60 - (Math.floor(this.patrol.elapsed) % 60),
      shields: this.patrol.shields,
      kills: this.patrol.kills,
      best: this.patrol.best,
      patrolScore: this.patrol.score,
      result: this.patrol.result,
      target,
      waypoint: wp
        ? {
            name: wp.name,
            dist: Math.hypot(wp.x - pos.x, wp.z - pos.z),
            rel:
              (Math.atan2(wp.x - pos.x, -(wp.z - pos.z)) * 180) / Math.PI - hdg,
          }
        : null,
      tower: this.radioTime > 0 ? this.radioLine : "",

      speed: (driving ? Math.abs(this.car.speed) : f.speed) * 3.6,
      alt: pos.y,
      agl: driving ? 0 : f.agl,
      throttle: driving ? Math.abs(this.car.pedal) : f.throttle,
      heading: hdg,
      vsi: driving ? 0 : f.vsi,
      score: this.score,
      rings: this.pickups.ringsDone,
      ringsTotal: this.pickups.rings.length,
      fish: this.pickups.fishDone,
      fishTotal: this.pickups.fish.length,
      station: STATIONS[this.audio.station].name,
      timeLabel,
      nightF: this.world.nightF,
      assist: f.assist,
      camMode: CAM_NAMES[this.camMode],
      stall: !driving && f.stalled,
      onGround: driving || f.grounded,
      hint: driving || this.activity === "patrol" || this.activity === "war" || this.activity === "race" ? "" : hint,
      muted: this.audio.muted,
      lights: this.lights,
      ring: this.activity === "flight" ? ringInfo : this.activity === "race" ? raceRing : null,
      race: this.activity === "race" ? this.race.hud() : null,
      outOfBounds: f.outOfBounds,
      mapBig: this.mapBig,
      hudHidden: this.hudHidden,
      pitch: driving ? 0 : f.pitchDeg,
      bank: driving ? 0 : f.bankDeg,
    });
  }

  private buildMapBase() {
    const N = 300;
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(N, N);
    const span = WORLD_HALF * 2;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const x = (i / N - 0.5) * span,
          z = (j / N - 0.5) * span;
        const h = heightAt(x, z);
        let r: number, g: number, b: number;
        if (this.activeRealm) [r, g, b] = this.activeRealm.mapColor(h);
        else if (h < -6) [r, g, b] = [38, 110, 160];
        else if (h < 0) [r, g, b] = [70, 160, 200];
        else if (h < 3) [r, g, b] = [233, 219, 165];
        else if (h < 70) {
          const k = h / 70;
          [r, g, b] = [150 - 50 * k, 210 - 40 * k, 90 - 20 * k];
        } else if (h < 150) {
          const k = (h - 70) / 80;
          [r, g, b] = [100 + 60 * k, 140 + 10 * k, 80 + 70 * k];
        } else [r, g, b] = [235, 240, 250];
        const o = (j * N + i) * 4;
        img.data[o] = r;
        img.data[o + 1] = g;
        img.data[o + 2] = b;
        img.data[o + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    // village + runway marks
    const px = (x: number) => (x / span + 0.5) * N,
      pz = (z: number) => (z / span + 0.5) * N;
    if (this.realmId === "island") {
    ctx.fillStyle = "rgba(255,240,210,0.9)";
    ctx.beginPath();
    ctx.arc(px(0), pz(0), (235 / span) * N, 0, Math.PI * 2);
    ctx.fill();
    }
    ctx.strokeStyle = "#2b2d33";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px(RUNWAY.x0), pz(0));
    ctx.lineTo(px(RUNWAY.x1), pz(0));
    ctx.stroke();
    this.mapBase = c;
  }

  private drawMap() {
    const cv = this.mapCanvas;
    const base = this.mapBase;
    if (!cv || !base) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const S = cv.width;
    const f = { pos: this.position, headingDeg: this.heading };
    const span = WORLD_HALF * 2;
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = this.mapBg;
    ctx.fillRect(0, 0, S, S);
    const big = this.mapBig;
    const scale = big ? (S / span) * 1.05 : S / 900;
    ctx.translate(S / 2, S / 2);
    if (!big) ctx.rotate(-((f.headingDeg * Math.PI) / 180));
    const ox = big ? 0 : -f.pos.x * scale,
      oz = big ? 0 : -f.pos.z * scale;
    ctx.translate(ox, oz);
    ctx.drawImage(
      base,
      -(span * scale) / 2,
      -(span * scale) / 2,
      span * scale,
      span * scale,
    );
    if (this.destination) {
      ctx.fillStyle = "#d94f43";
      ctx.beginPath();
      ctx.arc(
        this.destination.x * scale,
        this.destination.z * scale,
        5,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    if (this.activity === "road")
      for (const mark of this.car.markers) {
        if (mark.visible) {
          ctx.fillStyle = "#165950";
          ctx.fillRect(
            mark.position.x * scale - 3,
            mark.position.z * scale - 3,
            6,
            6,
          );
        }
      }
    if (this.activity === "war") this.war.drawMap(ctx, scale, big);
    if (this.activity === "patrol")
      for (const e of this.patrol.toys) {
        if (e.alive && this.patrol.active) {
          ctx.fillStyle = "#e15e54";
          ctx.fillRect(
            e.mesh.position.x * scale - 2,
            e.mesh.position.z * scale - 2,
            4,
            4,
          );
        }
      }
    // rings
    if (this.activity === "flight")
      for (const r of this.pickups.rings) {
        if (r.done) continue;
        ctx.fillStyle = "#ffc400";
        ctx.strokeStyle = "#7a5a00";
        ctx.beginPath();
        ctx.arc(r.c.x * scale, r.c.z * scale, big ? 4 : 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    ctx.restore();
    // player arrow
    ctx.save();
    ctx.translate(S / 2, S / 2);
    if (big) {
      ctx.translate(
        f.pos.x * ((S / span) * 1.05),
        f.pos.z * ((S / span) * 1.05),
      );
      ctx.rotate((f.headingDeg * Math.PI) / 180);
    }
    ctx.fillStyle = "#ff3d3d";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  private takeShot() {
    this.shotReq = false;
    const c = document.createElement("canvas"),
      w = this.canvas.width,
      h = this.canvas.height,
      edge = Math.max(10, Math.round(w * 0.014)),
      strip = Math.max(57, Math.round(w * 0.061));
    c.width = w + 2 * edge;
    c.height = h + edge + strip;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#FFF8E7";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(this.canvas, edge, edge);
    ctx.fillStyle = "#24483c";
    ctx.font = "bold " + Math.round(strip * 0.39) + "px Georgia";
    ctx.fillText("Sunny Whisker Village", edge, h + edge + strip * 0.46);
    ctx.font = "bold " + Math.round(strip * 0.17) + "px sans-serif";
    ctx.fillText("WHISKER WINGS  /  FADILP5X", edge, h + edge + strip * 0.77);
    c.toBlob((b) => {
      if (!b) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = `whisker-wings-${Date.now()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, "image/png");
    this.unlock("photo");
    this.toast("Photo saved to your downloads 📸", "📸");
  }

  private resize() {
    const w = window.innerWidth,
      h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.post?.setSize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.particles.setScale(h * this.renderer.getPixelRatio());
    this.fx.setScale(h * this.renderer.getPixelRatio());
    this.atmos.setScale(h * this.renderer.getPixelRatio());
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resizeHandler);
    document.removeEventListener("visibilitychange", this.visHandler);
    this.input.dispose();
    this.audio.dispose();
    this.war.dispose();
    this.fx.dispose();
    this.atmos.dispose();
    for (const r of this.realms.values()) r.dispose();
    this.world.dispose();
    this.life.dispose();
    this.pickups.dispose();
    this.particles.dispose();
    this.plane.dispose();
    this.renderer.dispose();
  }
}
