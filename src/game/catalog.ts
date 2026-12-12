// Static game data (worlds, weather, upgrades, defenses) + the persistent player profile.

export type WeatherId = "clear" | "cloudy" | "rain" | "storm" | "fog" | "snow" | "sand" | "ash";
export type RealmId = "island" | "dunes" | "fjord" | "ember" | "jungle";
export type TimeId = "dawn" | "morning" | "noon" | "golden" | "sunset" | "dusk" | "night" | "midnight";
export type PlaneUpgradeId = "engine" | "armor" | "guns" | "rocketbay" | "bombbay" | "shield" | "magnet" | "radar";
export type RocketId = "whisker" | "seeker" | "cluster" | "napalm" | "nova";
export type DefenseId = "flak" | "rocketpod" | "tesla" | "laser" | "dome" | "hangar" | "repair" | "radar";

export const TIMES: { id: TimeId; label: string; icon: string; tod: number }[] = [
  { id: "dawn", label: "Dawn", icon: "🌅", tod: 0.265 },
  { id: "morning", label: "Morning", icon: "🌤️", tod: 0.37 },
  { id: "noon", label: "High Noon", icon: "☀️", tod: 0.5 },
  { id: "golden", label: "Golden Hour", icon: "🌇", tod: 0.68 },
  { id: "sunset", label: "Sunset", icon: "🌆", tod: 0.74 },
  { id: "dusk", label: "Dusk", icon: "🌃", tod: 0.8 },
  { id: "night", label: "Night", icon: "🌙", tod: 0.97 },
  { id: "midnight", label: "Midnight", icon: "🌌", tod: 0.03 },
];

export const WEATHERS: { id: WeatherId; label: string; icon: string; desc: string }[] = [
  { id: "clear", label: "Clear", icon: "☀️", desc: "Crisp air, long sight lines." },
  { id: "cloudy", label: "Overcast", icon: "☁️", desc: "Heavy clouds, dim light." },
  { id: "rain", label: "Rain", icon: "🌧️", desc: "Streaking rain, low visibility." },
  { id: "storm", label: "Thunderstorm", icon: "⛈️", desc: "Lightning, gusts and darkness." },
  { id: "fog", label: "Dense Fog", icon: "🌫️", desc: "You can barely see the next hill." },
  { id: "snow", label: "Blizzard", icon: "❄️", desc: "Driving snow and white-out." },
  { id: "sand", label: "Sandstorm", icon: "🏜️", desc: "Orange haze and whipping grit." },
  { id: "ash", label: "Ashfall", icon: "🌋", desc: "Glowing embers drift in the dark." },
];

export interface RealmMeta {
  id: RealmId;
  name: string;
  tagline: string;
  icon: string;
  colors: [string, string];
  time: TimeId;
  weather: WeatherId;
  weathers: WeatherId[];
  danger: number;
  reward: number;
}
export const REALMS: RealmMeta[] = [
  { id: "island", name: "Sunny Whisker Island", tagline: "Defend the village and storm the Black Dog outposts.", icon: "🏝️",
    colors: ["#6fd0ff", "#7bd157"], time: "morning", weather: "clear", weathers: ["clear", "cloudy", "rain", "storm", "fog"], danger: 1, reward: 1 },
  { id: "dunes", name: "Amber Dunes", tagline: "Rolling dunes, red mesas and a hidden oasis fortress.", icon: "🏜️",
    colors: ["#ffb866", "#d98a3f"], time: "golden", weather: "clear", weathers: ["clear", "cloudy", "sand", "fog", "storm"], danger: 2, reward: 1.4 },
  { id: "fjord", name: "Frostfang Fjords", tagline: "Glaciers, black water and aurora skies. Raid the ice citadel.", icon: "🧊",
    colors: ["#9fd9ff", "#e9f6ff"], time: "dusk", weather: "snow", weathers: ["clear", "cloudy", "snow", "fog", "storm"], danger: 3, reward: 1.8 },
  { id: "jungle", name: "Monsoon Karst Bay", tagline: "Limestone spires, jungle canopy and torrential rain.", icon: "🌴",
    colors: ["#4fd1a5", "#1f7a4d"], time: "morning", weather: "rain", weathers: ["clear", "cloudy", "rain", "storm", "fog"], danger: 3, reward: 2 },
  { id: "ember", name: "Ember Isles", tagline: "A lava sea and an erupting volcano guard Alpha's lair.", icon: "🌋",
    colors: ["#ff6a3d", "#3a1410"], time: "dusk", weather: "ash", weathers: ["clear", "ash", "storm", "fog", "cloudy"], danger: 5, reward: 3 },
];
export const realmMeta = (id: RealmId) => REALMS.find((r) => r.id === id)!;

export interface UpgradeDef {
  id: PlaneUpgradeId;
  name: string;
  icon: string;
  max: number;
  base: number;
  desc: (lvl: number) => string;
}
export const PLANE_UPGRADES: UpgradeDef[] = [
  { id: "engine", name: "Turbo Engine", icon: "🚀", max: 5, base: 160, desc: (l) => `+${l * 7}% thrust & top speed` },
  { id: "armor", name: "Hull Plating", icon: "🛡️", max: 5, base: 140, desc: (l) => `${100 + l * 35} hull points` },
  { id: "guns", name: "Gatling Whiskers", icon: "🔫", max: 5, base: 180, desc: (l) => `+${l * 18}% damage${l >= 3 ? ", quad barrels" : l >= 1 ? ", twin barrels" : ""}` },
  { id: "rocketbay", name: "Rocket Bay", icon: "🧰", max: 5, base: 150, desc: (l) => `${6 + l * 2} rockets, ${(2.2 - l * 0.2).toFixed(1)}s reload` },
  { id: "bombbay", name: "Bomb Bay", icon: "💣", max: 4, base: 170, desc: (l) => `${4 + l * 2} bombs, +${l * 20}% blast` },
  { id: "shield", name: "Aegis Capacitor", icon: "🔰", max: 4, base: 220, desc: (l) => `${l * 45} regenerating shield` },
  { id: "magnet", name: "Loot Magnet", icon: "🧲", max: 3, base: 120, desc: (l) => `${50 + l * 40} m pickup radius` },
  { id: "radar", name: "Targeting Radar", icon: "📡", max: 3, base: 200, desc: (l) => `${700 + l * 180} m lock range` },
];
export const upgradeCost = (u: UpgradeDef, lvl: number) => Math.round((u.base * Math.pow(lvl + 1, 1.55)) / 10) * 10;

export interface RocketDef {
  id: RocketId;
  name: string;
  icon: string;
  cost: number;
  desc: string;
  dmg: number;
  splash: number;
  speed: number;
  homing: number;
  ammo: number;
  color: number;
}
export const ROCKETS: RocketDef[] = [
  { id: "whisker", name: "Whisker Rocket", icon: "🚀", cost: 0, desc: "Reliable, mildly guided and cheap.", dmg: 60, splash: 16, speed: 150, homing: 2.5, ammo: 1, color: 0xffa04a },
  { id: "seeker", name: "Seeker Missile", icon: "🎯", cost: 450, desc: "Aggressive heat-seeker. Hard to dodge.", dmg: 80, splash: 14, speed: 175, homing: 7, ammo: 1, color: 0x6fe7ff },
  { id: "cluster", name: "Hornet Cluster", icon: "🐝", cost: 750, desc: "Bursts into six bomblets over the target.", dmg: 26, splash: 11, speed: 140, homing: 3, ammo: 1, color: 0xffe14a },
  { id: "napalm", name: "Napalm Pod", icon: "🔥", cost: 950, desc: "Sets the ground ablaze — fire damages everything inside.", dmg: 45, splash: 20, speed: 130, homing: 1.2, ammo: 1, color: 0xff5a1f },
  { id: "nova", name: "Nova Warhead", icon: "☄️", cost: 1700, desc: "Huge blast radius. Costs 3 rockets per shot.", dmg: 240, splash: 48, speed: 120, homing: 2, ammo: 3, color: 0xe46bff },
];
export const rocketDef = (id: RocketId) => ROCKETS.find((r) => r.id === id)!;
export const rocketLevelCost = (r: RocketDef, lvl: number) => (lvl === 0 ? r.cost : Math.round((220 * Math.pow(lvl + 1, 1.4)) / 10) * 10);

export interface DefenseDef {
  id: DefenseId;
  name: string;
  icon: string;
  desc: string;
  cost: number[];
  hp: number;
  range: number[];
  power: number[];
  color: string;
}
export const DEFENSES: DefenseDef[] = [
  { id: "flak", name: "Whisker Flak", icon: "🔫", desc: "Rapid-fire anti-aircraft cannon.", cost: [200, 320, 600], hp: 150,
    range: [380, 430, 480], power: [5, 7, 10], color: "#ffd24a" },
  { id: "rocketpod", name: "Rocket Battery", icon: "🚀", desc: "Salvos of homing rockets.", cost: [450, 650, 1000], hp: 190,
    range: [650, 720, 800], power: [45, 62, 85], color: "#ff7a3d" },
  { id: "tesla", name: "Purr-Coil Tesla", icon: "⚡", desc: "Chain lightning jumps between aircraft.", cost: [600, 850, 1300], hp: 210,
    range: [270, 310, 350], power: [28, 40, 55], color: "#8fe6ff" },
  { id: "laser", name: "Prism Lighthouse", icon: "🔆", desc: "Continuous heavy laser beam.", cost: [900, 1300, 1900], hp: 320,
    range: [520, 590, 660], power: [70, 105, 150], color: "#ff4fa0" },
  { id: "dome", name: "Dome Generator", icon: "🫧", desc: "Energy dome absorbs bombs and bullets.", cost: [800, 1150, 1700], hp: 240,
    range: [150, 190, 230], power: [500, 900, 1400], color: "#6fb8ff" },
  { id: "hangar", name: "Wing Cat Hangar", icon: "🛩️", desc: "Launches friendly wingman fighters.", cost: [1000, 1500, 2200], hp: 280,
    range: [900, 900, 900], power: [1, 2, 3], color: "#ffc91f" },
  { id: "repair", name: "Repair Bay", icon: "🔧", desc: "Repairs your plane, rearms rockets, rebuilds faster.", cost: [500, 750, 1100], hp: 210,
    range: [110, 140, 170], power: [14, 24, 36], color: "#7dff9a" },
  { id: "radar", name: "Radar Tower", icon: "📡", desc: "Reveals raiders & boosts nearby defenses.", cost: [350, 550, 850], hp: 160,
    range: [230, 280, 330], power: [10, 20, 30], color: "#b79bff" },
];
export const defenseDef = (id: DefenseId) => DEFENSES.find((d) => d.id === id)!;
export const SLOT_COUNT = 24;

export interface PlaneStats {
  hull: number;
  thrustMul: number;
  gunDmg: number;
  gunBarrels: number;
  gunRate: number;
  rocketCap: number;
  rocketReload: number;
  bombCap: number;
  bombMul: number;
  shield: number;
  magnet: number;
  lock: number;
}

export interface Profile {
  coins: number;
  plane: Record<PlaneUpgradeId, number>;
  rockets: Record<RocketId, number>;
  rocketSel: RocketId;
  defenses: Record<string, { type: DefenseId; level: number }>;
  stats: { kills: number; structures: number; raidsWon: number; raidsLost: number; bestWave: number; coinsEarned: number };
  best: Record<string, number>;
  name: string;
}

export const newProfile = (): Profile => ({
  coins: 900,
  plane: { engine: 0, armor: 0, guns: 0, rocketbay: 0, bombbay: 0, shield: 0, magnet: 0, radar: 0 },
  rockets: { whisker: 1, seeker: 0, cluster: 0, napalm: 0, nova: 0 },
  rocketSel: "whisker",
  defenses: {},
  stats: { kills: 0, structures: 0, raidsWon: 0, raidsLost: 0, bestWave: 0, coinsEarned: 0 },
  best: {},
  name: "Milo",
});

export function planeStats(p: Profile): PlaneStats {
  const u = p.plane;
  return {
    hull: 100 + u.armor * 35,
    thrustMul: 1 + u.engine * 0.07,
    gunDmg: 7 * (1 + u.guns * 0.18),
    gunBarrels: u.guns >= 3 ? 4 : 2,
    gunRate: 0.12 / (1 + (u.guns >= 3 ? 0.25 : 0)),
    rocketCap: 6 + u.rocketbay * 2,
    rocketReload: 2.2 - u.rocketbay * 0.2,
    bombCap: 4 + u.bombbay * 2,
    bombMul: 1 + u.bombbay * 0.2,
    shield: u.shield * 45,
    magnet: 50 + u.magnet * 40,
    lock: 700 + u.radar * 180,
  };
}

// ------------------------------------------------------------------ persistence
const KEY = "whisker-wings-war-v1";
const PID = "whisker-wings-pid";

export function playerId(): string {
  try {
    let id = localStorage.getItem(PID);
    if (!id) {
      id = (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^a-zA-Z0-9-]/g, "");
      localStorage.setItem(PID, id);
    }
    return id;
  } catch {
    return "guest";
  }
}

function merge(raw: unknown): Profile {
  const base = newProfile();
  if (!raw || typeof raw !== "object") return base;
  const d = raw as Partial<Profile>;
  return {
    ...base,
    ...d,
    plane: { ...base.plane, ...(d.plane ?? {}) },
    rockets: { ...base.rockets, ...(d.rockets ?? {}) },
    defenses: d.defenses ?? {},
    stats: { ...base.stats, ...(d.stats ?? {}) },
    best: d.best ?? {},
  };
}

export function loadLocalProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return merge(JSON.parse(raw));
  } catch {
    /* ignore */
  }
  return newProfile();
}

/** The cloud save / online leaderboard needs a server. This repo ships as a static site, so it is off by
 *  default; set VITE_WAR_API=1 at build time when /api/save and /api/scores exist. Everything works offline. */
const REMOTE = import.meta.env.VITE_WAR_API === "1";
const LOCAL_SCORES = "whisker-wings-war-scores";

let pushTimer: ReturnType<typeof setTimeout> | undefined;
export function saveProfile(p: Profile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
  if (!REMOTE) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    void fetch("/api/save", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ playerId: playerId(), name: p.name, data: p }),
    }).catch(() => undefined);
  }, 1200);
}

/** Pull the cloud save (Postgres). Returns the server profile when it holds more progress than the local one. */
export async function pullProfile(local: Profile): Promise<Profile> {
  if (!REMOTE) return local;
  try {
    const r = await fetch(`/api/save?playerId=${encodeURIComponent(playerId())}`, { cache: "no-store" });
    if (!r.ok) return local;
    const j = (await r.json()) as { data?: unknown };
    if (!j.data) return local;
    const remote = merge(j.data);
    const score = (p: Profile) => p.stats.coinsEarned + p.stats.kills * 2 + Object.keys(p.defenses).length * 50;
    return score(remote) > score(local) ? remote : local;
  } catch {
    return local;
  }
}

function readLocalScores(): ScoreRow[] {
  try {
    const raw = localStorage.getItem(LOCAL_SCORES);
    return raw ? (JSON.parse(raw) as ScoreRow[]) : [];
  } catch {
    return [];
  }
}

export async function submitScore(s: { name: string; realm: string; mode: string; score: number; wave: number; kills: number }) {
  try {
    const rows = readLocalScores();
    rows.push({ id: Date.now(), ...s });
    rows.sort((a, b) => b.score - a.score);
    localStorage.setItem(LOCAL_SCORES, JSON.stringify(rows.slice(0, 25)));
  } catch {
    /* storage full or blocked */
  }
  if (!REMOTE) return;
  try {
    await fetch("/api/scores", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ playerId: playerId(), ...s }),
    });
  } catch {
    /* offline */
  }
}

export interface ScoreRow {
  id: number;
  name: string;
  realm: string;
  mode: string;
  score: number;
  wave: number;
  kills: number;
}
export async function fetchScores(): Promise<ScoreRow[]> {
  if (!REMOTE) return readLocalScores().slice(0, 20);
  try {
    const r = await fetch("/api/scores", { cache: "no-store" });
    if (!r.ok) return [];
    return ((await r.json()) as { scores: ScoreRow[] }).scores;
  } catch {
    return [];
  }
}
