import { clamp, fbm, lerp, smoothstep } from "./noise";

// ---------- Layout constants (single source of truth for the map) ----------
export const FLAT_H = 10;
export const VILLAGE_R = 235;
export const RING_R = 170;
export const PLAZA_R = 46;
export const RUNWAY = { x0: -700, x1: -300, z: 0, w: 36 };
export const LAKE = { x: 560, z: -330, r: 120 };
export const PASTURE = { x: -60, z: 520, r: 170 };
export const LIGHTHOUSE_ISLE = { x: -1050, z: 880 };
export const PALM_ISLE = { x: 1180, z: 520 };
export const WORLD_HALF = 1700;
export const BOUNDARY_R = 1500;
export const LUCKY_CAT = { x: 380, z: 330 };
export const WINDMILL = { x: 60, z: 600 };

/** Realms (new worlds) swap in their own height field; roads exist only on the home island. */
let heightOverride: ((x: number, z: number) => number) | null = null;
export const terrainState = { roads: true };
export function setTerrainOverride(fn: ((x: number, z: number) => number) | null) {
  heightOverride = fn;
  terrainState.roads = fn === null;
}
export function heightAt(x: number, z: number): number {
  return heightOverride ? heightOverride(x, z) : islandHeight(x, z);
}
/** Flatten a height towards FLAT_H over the airfield so every realm has a usable runway. */
export function airfieldBlend(h: number, x: number, z: number): number {
  const dx = Math.max(Math.abs(x + 500) - 330, 0);
  const dz = Math.max(Math.abs(z) - 70, 0);
  return lerp(h, FLAT_H, 1 - smoothstep(0, 120, Math.hypot(dx, dz)));
}

export function islandHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const n = fbm(x * 0.0021 + 3.1, z * 0.0021 - 7.7, 4);
  const hills = 4 + n * 10 + Math.max(n - 0.38, 0) * 140;
  const mt = smoothstep(250, 900, -z);
  const mn = fbm(x * 0.004 + 50, z * 0.004 + 9, 4);
  const mtn = mt * (30 + mn * mn * 330);
  const wob = (fbm(x * 0.003 + 20, z * 0.003 + 5, 3) - 0.5) * 320;
  const land = 1 - smoothstep(1050, 1550, r + wob);
  let h = (hills + mtn) * land + (land - 1) * 28;

  // islets
  let d = Math.hypot(x - LIGHTHOUSE_ISLE.x, z - LIGHTHOUSE_ISLE.z);
  h += 40 * (1 - smoothstep(25, 105, d));
  d = Math.hypot(x - PALM_ISLE.x, z - PALM_ISLE.z);
  h += 38 * (1 - smoothstep(25, 120, d));

  // lake
  d = Math.hypot(x - LAKE.x, z - LAKE.z);
  const lf = 1 - smoothstep(60, 190, d);
  h = lerp(h, -6, lf);

  // pasture
  d = Math.hypot(x - PASTURE.x, z - PASTURE.z);
  h = lerp(h, 14 + fbm(x * 0.02, z * 0.02, 2) * 3, 1 - smoothstep(120, 230, d));

  // lucky cat hill
  d = Math.hypot(x - LUCKY_CAT.x, z - LUCKY_CAT.z);
  h += 26 * (1 - smoothstep(10, 85, d)) * land;

  // village + airfield flat zones
  d = Math.hypot(x, z);
  h = lerp(h, FLAT_H, 1 - smoothstep(VILLAGE_R, 360, d));
  const dx = Math.max(Math.abs(x + 500) - 330, 0);
  const dz = Math.max(Math.abs(z) - 70, 0);
  h = lerp(h, FLAT_H, 1 - smoothstep(0, 120, Math.hypot(dx, dz)));
  return h;
}

/** Height including the sea surface (the plane never goes below 0). */
export const groundAt = (x: number, z: number) => Math.max(heightAt(x, z), 0);

export type Surface = "water" | "runway" | "road" | "grass";
export function surfaceAt(x: number, z: number): Surface {
  if (heightAt(x, z) < 0.3) return "water";
  if (Math.abs(z - RUNWAY.z) < RUNWAY.w / 2 + 3 && x > RUNWAY.x0 - 20 && x < RUNWAY.x1 + 10) return "runway";
  const r = Math.hypot(x, z);
  if (terrainState.roads && r < RING_R + 10 && (Math.abs(r - RING_R) < 9 || Math.abs(x) < 8 || Math.abs(z) < 8)) return "road";
  return "grass";
}

export function normalAt(x: number, z: number, out: { x: number; y: number; z: number }) {
  const e = 4;
  const hx = groundAt(x - e, z) - groundAt(x + e, z);
  const hz = groundAt(x, z - e) - groundAt(x, z + e);
  const l = Math.hypot(hx, 2 * e, hz);
  out.x = hx / l;
  out.y = (2 * e) / l;
  out.z = hz / l;
}

export const inVillage = (x: number, z: number, margin = 0) => Math.hypot(x, z) < VILLAGE_R + margin;
export const inAirfield = (x: number, z: number, margin = 0) =>
  Math.abs(x + 500) < 330 + margin && Math.abs(z) < 70 + margin;
export const inLake = (x: number, z: number, margin = 0) => Math.hypot(x - LAKE.x, z - LAKE.z) < 150 + margin;

/** Road polylines used for rendering and traffic. Y is sampled from the terrain. */
export type V2 = [number, number];
export const circlePts = (cx: number, cz: number, r: number, n: number, rev = false): V2[] => {
  const a: V2[] = [];
  for (let i = 0; i < n; i++) {
    const t = ((rev ? -i : i) / n) * Math.PI * 2;
    a.push([cx + Math.cos(t) * r, cz + Math.sin(t) * r]);
  }
  return a;
};
export const line = (x0: number, z0: number, x1: number, z1: number, step = 12): V2[] => {
  const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step));
  const a: V2[] = [];
  for (let i = 0; i <= n; i++) a.push([lerp(x0, x1, i / n), lerp(z0, z1, i / n)]);
  return a;
};
export const polyline = (pts: V2[], step = 14): V2[] => {
  const out: V2[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], step);
    if (i > 0) seg.shift();
    out.push(...seg);
  }
  return out;
};

export const ROADS = {
  eastWest: line(-170, 0, 170, 0),
  northSouth: line(0, -170, 0, 170),
  ring: circlePts(0, 0, RING_R, 72),
  toAirfield: polyline([[-170, 0], [-300, 0]]),
  toLake: polyline([[170, 0], [300, -60], [420, -190], [500, -260]]),
  toFarm: polyline([[0, 170], [10, 300], [-30, 420], [-60, 500]]),
  toLuckyCat: polyline([[120, 120], [250, 220], [350, 300]]),
};

export const clampWorld = (v: number) => clamp(v, -WORLD_HALF, WORLD_HALF);
