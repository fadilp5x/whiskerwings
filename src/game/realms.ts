import * as THREE from "three";
import { Chunked, GeoBuilder, PRIM as P } from "./geo";
import { TAU, clamp, fbm, hash2, lerp, mulberry32, smoothstep, vnoise } from "./noise";
import { FLAT_H, RUNWAY, WORLD_HALF, airfieldBlend } from "./terrain";
import { ColliderHash } from "./world";
import type { FX } from "./fx";
import type { RealmId } from "./catalog";

export type NewRealmId = Exclude<RealmId, "island">;
export interface Site {
  name: string;
  x: number;
  z: number;
  fortress: boolean;
}

interface RealmCfg {
  height: (x: number, z: number) => number;
  color: (h: number, ny: number, x: number, z: number, out: THREE.Color, tmp: THREE.Color) => void;
  glow?: (h: number, ny: number, x: number, z: number, out: THREE.Color) => void;
  water: { color: number; specular: number; opacity: number; amp: number; lava?: boolean; floor: number };
  sites: [string, number, number, boolean][];
  map: (h: number) => [number, number, number];
  props: (r: Realm, rng: () => number) => void;
}

const VOLCANO = { x: 380, z: -560 };
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

// ------------------------------------------------------------------ height fields
const edgeFade = (x: number, z: number) => smoothstep(1300, 1700, Math.hypot(x, z));

const dunesH = (x: number, z: number) => {
  const d1 = fbm(x * 0.0016 + 11, z * 0.0016 - 4, 3);
  const dir = x * 0.82 + z * 0.57;
  const crest = 0.5 + 0.5 * Math.sin(dir * 0.011 + d1 * 10);
  let h = 8 + Math.pow(crest, 1.7) * 30 + fbm(x * 0.006, z * 0.006, 3) * 14;
  const m = fbm(x * 0.0023 + 80, z * 0.0023 + 30, 4);
  h += smoothstep(0.57, 0.6, m) * 62 + smoothstep(0.63, 0.66, m) * 70 + smoothstep(0.69, 0.72, m) * 50;
  const can = Math.abs(fbm(x * 0.0035 + 3, z * 0.0035 + 40, 3) - 0.5);
  h -= (1 - smoothstep(0.0, 0.035, can)) * 22;
  const dl = Math.hypot(x - 760, z - 430);
  h = lerp(h, -5, 1 - smoothstep(70, 190, dl));
  h = lerp(h, 14 + vnoise(x * 0.05, z * 0.05) * 2, 1 - smoothstep(160, 340, dl));
  h = lerp(h, 12, edgeFade(x, z));
  return airfieldBlend(h, x, z);
};

const fjordH = (x: number, z: number) => {
  const r = Math.hypot(x, z);
  const n = fbm(x * 0.0017 + 7, z * 0.0017 + 3, 5);
  const rid = 1 - Math.abs(2 * fbm(x * 0.0028 - 20, z * 0.0028 + 14, 4) - 1);
  let h = (n - 0.43) * 540 + rid * rid * 210;
  const wob = (fbm(x * 0.003 + 20, z * 0.003 + 5, 3) - 0.5) * 320;
  const land = 1 - smoothstep(1050, 1600, r + wob);
  h = h * land + (land - 1) * 34;
  return airfieldBlend(h, x, z);
};

const jungleH = (x: number, z: number) => {
  const r = Math.hypot(x, z);
  const island = fbm(x * 0.0022 + 4, z * 0.0022 - 8, 4);
  let base = (island - 0.47) * 120 + 6;
  const k = fbm(x * 0.0062 + 5, z * 0.0062 - 9, 3);
  const spire = smoothstep(0.6, 0.655, k);
  const tall = 110 + fbm(x * 0.02 + 3, z * 0.02, 2) * 190;
  base = Math.max(base, -14) + spire * tall;
  const land = 1 - smoothstep(1100, 1600, r);
  base = base * land + (land - 1) * 26;
  return airfieldBlend(base, x, z);
};

const emberH = (x: number, z: number) => {
  const r = Math.hypot(x, z);
  const n = fbm(x * 0.0026 + 2, z * 0.0026 + 17, 4);
  let h = (n - 0.52) * 300 + 16 + fbm(x * 0.012, z * 0.012, 3) * 10;
  const land = 1 - smoothstep(1200, 1650, r);
  h = h * land + (land - 1) * 20;
  const d = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
  const cone = Math.min(Math.pow(Math.max(0, 1 - d / 640), 1.35) * 560, 470);
  h = Math.max(h, cone - 10) + cone * 0.1 * fbm(x * 0.01, z * 0.01, 3) * smoothstep(0, 200, d);
  h -= smoothstep(72, 28, d) * 125;
  return airfieldBlend(h, x, z);
};

// ------------------------------------------------------------------ colours
const C = (o: THREE.Color, hex: number) => o.set(hex);
const dunesColor: RealmCfg["color"] = (h, ny, x, z, out, tmp) => {
  const p = vnoise(x * 0.01, z * 0.01);
  C(out, 0xe6c288).lerp(tmp.set(0xd9a86a), clamp(p * 1.2 - 0.1, 0, 1));
  if (ny < 0.82) out.lerp(tmp.set(0xc98b50), smoothstep(0.82, 0.55, ny) * 0.9);
  if (h > 58) {
    const band = Math.floor(h / 8) % 2;
    out.set(band ? 0xb44f2c : 0xc9663a);
    if (ny > 0.93) out.set(0xd9a373);
    if (ny < 0.6) out.lerp(tmp.set(0x8d3b22), 0.5);
  }
  const dl = Math.hypot(x - 760, z - 430);
  if (dl < 250 && h > 0.5) out.lerp(tmp.set(0x74ad43), smoothstep(250, 120, dl) * 0.9);
  if (h < 0.8) out.set(h < -1 ? 0xb4a06a : 0xcdb77c);
};
const fjordColor: RealmCfg["color"] = (h, ny, x, z, out, tmp) => {
  if (h < 0) {
    C(out, 0x35505f).lerp(tmp.set(0x0b2a3a), smoothstep(0, -25, h));
    return;
  }
  const p = vnoise(x * 0.012, z * 0.012);
  if (h < 3) {
    C(out, 0x7f8a91);
    return;
  }
  C(out, 0x6c8760).lerp(tmp.set(0x8aa077), clamp(p * 1.3 - 0.2, 0, 1));
  if (h > 38) out.lerp(tmp.set(0x7a828b), smoothstep(38, 90, h));
  if (ny < 0.72) out.lerp(tmp.set(0x565d66), smoothstep(0.72, 0.45, ny));
  if (h > 85) out.lerp(tmp.set(0xf2f7ff), smoothstep(85, 140, h) * (ny > 0.55 ? 1 : 0.55));
  if (ny > 0.9 && h > 25 && h < 120) out.lerp(tmp.set(0xc9e7f5), 0.45 * vnoise(x * 0.02, z * 0.02));
};
const jungleColor: RealmCfg["color"] = (h, ny, x, z, out, tmp) => {
  if (h < 0) {
    C(out, 0xd8c98f).lerp(tmp.set(0x1b8a8c), smoothstep(0.5, -12, h));
    return;
  }
  const p = vnoise(x * 0.015, z * 0.015);
  if (h < 2.4) {
    C(out, 0xe8d9a6);
    return;
  }
  C(out, 0x3c8c38).lerp(tmp.set(0x2a7432), clamp(p * 1.4 - 0.2, 0, 1));
  if (h > 40 && ny > 0.8) out.lerp(tmp.set(0x246b2c), 0.5);
  if (ny < 0.66) {
    out.set(0xd3c8ac).lerp(tmp.set(0xa69c82), vnoise(x * 0.05, h * 0.08));
    if (h > 120 && ny > 0.5) out.lerp(tmp.set(0x3d8a3a), 0.5);
  } else if (h > 120) out.lerp(tmp.set(0x4a9a3c), smoothstep(120, 200, h));
};
const emberColor: RealmCfg["color"] = (h, ny, x, z, out, tmp) => {
  if (h < 0) {
    C(out, 0x2b1a16).lerp(tmp.set(0x120706), smoothstep(0, -20, h));
    return;
  }
  const p = vnoise(x * 0.012, z * 0.012);
  C(out, 0x2c2625).lerp(tmp.set(0x3d3430), clamp(p * 1.4 - 0.2, 0, 1));
  if (ny < 0.72) out.lerp(tmp.set(0x17120f), smoothstep(0.72, 0.45, ny));
  if (h > 40 && h < 190 && ny > 0.82) out.lerp(tmp.set(0x4b423c), 0.5 * vnoise(x * 0.03, z * 0.03));
  if (h > 330) out.lerp(tmp.set(0x5a4a42), 0.4);
};
const emberGlow: NonNullable<RealmCfg["glow"]> = (h, _ny, x, z, out) => {
  out.set(0, 0, 0);
  const d = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
  if (d < 560 && h > 20) {
    const crack = Math.abs(fbm(x * 0.0065 + 9, z * 0.0065 - 3, 3) - 0.5);
    const g = (1 - smoothstep(0, 0.03, crack)) * smoothstep(560, 220, d);
    out.set(1.5 * g, 0.42 * g, 0.05 * g);
  }
  if (h > 255 && d < 120) {
    const g = smoothstep(270, 300, h) * 0.9;
    out.set(Math.max(out.r, 1.7 * g), Math.max(out.g, 0.55 * g), Math.max(out.b, 0.08 * g));
  }
  if (h < 5 && h > -3) {
    const g = smoothstep(5, 0, h) * 0.55;
    out.r = Math.max(out.r, 0.9 * g); out.g = Math.max(out.g, 0.22 * g);
  }
};

// ------------------------------------------------------------------ props
const palm = (b: GeoBuilder, rng: () => number, x: number, y: number, z: number, s: number) => {
  const lean = (rng() - 0.5) * 0.5;
  b.push(x, y, z, rng() * TAU);
  for (let i = 0; i < 3; i++) b.cyl(0.4 * s, 3.2 * s, 0x9c6b3e, Math.sin(lean) * i * 1.5 * s, i * 3 * s, 0, 6);
  const tx = Math.sin(lean) * 4.5 * s, ty = 9.4 * s;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU;
    b.boxC(4.6 * s, 0.14, 1.2 * s, 0x3f9a4a, tx + Math.cos(a) * 2.2 * s, ty - 0.4, Math.sin(a) * 2.2 * s, { ry: -a, rz: -0.35 });
  }
  b.ico(0.7 * s, 0x7a5a2a, tx, ty - 0.6, 0);
  b.pop();
};

function scatter(r: Realm, rng: () => number, n: number, ok: (h: number, ny: number, x: number, z: number) => boolean, place: (x: number, z: number, h: number, ny: number) => void) {
  let placed = 0;
  for (let i = 0; i < n * 6 && placed < n; i++) {
    const x = (rng() - 0.5) * WORLD_HALF * 1.9, z = (rng() - 0.5) * WORLD_HALF * 1.9;
    const h = r.height(x, z);
    const e = 5;
    const ny = (2 * e) / Math.hypot(r.height(x - e, z) - r.height(x + e, z), 2 * e, r.height(x, z - e) - r.height(x, z + e));
    if (!ok(h, ny, x, z)) continue;
    if (Math.abs(x + 500) < 360 && Math.abs(z) < 100) continue;
    place(x, z, h, ny);
    placed++;
  }
}

const DEFS: Record<NewRealmId, RealmCfg> = {
  dunes: {
    height: dunesH,
    color: dunesColor,
    water: { color: 0x2fb9b0, specular: 0xbff5ee, opacity: 0.86, amp: 0.25, floor: 0xb4a06a },
    sites: [["Sandfang Outpost", -250, -720, false], ["Oasis Citadel", 770, 330, true], ["Mesa Radar Nest", 480, -880, false], ["Dust Harbor", -820, 760, false]],
    map: (h) => (h < 0 ? [60, 170, 170] : h > 58 ? [190, 90, 55] : [226 - h * 0.4, 190 - h * 0.5, 130 - h * 0.3]),
    props: (r, rng) => {
      const t = r.trees;
      scatter(r, rng, 520, (h, ny) => h > 5 && h < 60 && ny > 0.8, (x, z, h) => {
        const b = t.at(x, z), s = 0.8 + rng() * 0.9, col = rng() < 0.5 ? 0x4f8f3d : 0x5fa244;
        b.cyl(0.7 * s, 6 * s, col, x, h, z, 6);
        b.cyl(0.45 * s, 2.6 * s, col, x + 1.6 * s, h + 2.5 * s, z, 6);
        b.add(P.cyl6, col, x + 0.8 * s, h + 2.5 * s, z, { rz: Math.PI / 2, sx: 0.9 * s, sy: 1.6 * s, sz: 0.9 * s });
        if (rng() < 0.6) b.cyl(0.4 * s, 2 * s, col, x - 1.3 * s, h + 3.6 * s, z, 6);
        r.hash.add({ x, z, r: 1.3 * s, top: h + 6.4 * s, soft: true });
      });
      scatter(r, rng, 120, (h, ny, x, z) => h > 0 && Math.hypot(x - 760, z - 430) < 280 && ny > 0.85, (x, z, h) => {
        palm(t.at(x, z), rng, x, h, z, 0.9 + rng() * 0.8);
        r.hash.add({ x, z, r: 1.6, top: h + 11, soft: true });
      });
      scatter(r, rng, 170, (h, ny) => h > 5 && ny > 0.7, (x, z, h) => {
        const b = r.stat.at(x, z), s = 2 + rng() * 5;
        b.ico(s, rng() < 0.5 ? 0xb4713f : 0xa8643a, x, h + s * 0.3, z, 0, { sy: s * 1.3, sx: s * 2.2, sz: s * 1.8, ry: rng() * TAU });
        r.hash.add({ x, z, r: s * 1.5, top: h + s * 1.4, soft: false });
      });
      scatter(r, rng, 24, (h, ny) => h > 8 && h < 40 && ny > 0.93, (x, z, h) => {
        const b = r.stat.at(x, z);
        b.push(x, h, z, rng() * TAU);
        b.box(5, 1, 5, 0xd9bf8c, 0, 0, 0);
        for (let i = 0; i < 4; i++) {
          const ch = 6 + rng() * 6;
          b.cyl(1.2, ch, 0xe0c898, (i % 2) * 8 - 4, 1, Math.floor(i / 2) * 8 - 4, 8);
          if (rng() < 0.6) b.box(3.2, 1, 3.2, 0xcfb27a, (i % 2) * 8 - 4, 1 + ch, Math.floor(i / 2) * 8 - 4);
        }
        b.pop();
        r.hash.add({ x, z, r: 8, top: h + 12, soft: false });
      });
      scatter(r, rng, 6, (h, ny) => h > 8 && h < 30 && ny > 0.94, (x, z, h) => {
        const b = r.stat.at(x, z);
        b.cone(34, 42, 0xdcb272, x, h - 2, z, 4);
        b.cone(34.5, 3, 0xf0d58a, x, h + 36, z, 4);
        r.hash.add({ x, z, r: 26, top: h + 38, soft: false });
      });
    },
  },
  fjord: {
    height: fjordH,
    color: fjordColor,
    water: { color: 0x14556d, specular: 0xaee8ff, opacity: 0.9, amp: 0.35, floor: 0x0b2a3a },
    sites: [["Icefang Watch", 320, -620, false], ["Frostbite Citadel", -520, -900, true], ["Glacier Docks", 880, 300, false], ["Polar Depot", -880, 720, false]],
    map: (h) => (h < 0 ? [20, 70, 100] : h > 85 ? [240, 247, 255] : h > 38 ? [130, 138, 146] : [108, 135, 96]),
    props: (r, rng) => {
      const t = r.trees;
      scatter(r, rng, 1300, (h, ny) => h > 4 && h < 75 && ny > 0.78, (x, z, h) => {
        const b = t.at(x, z), s = 0.8 + rng() * 0.9;
        b.cyl(0.45 * s, 2.6 * s, 0x6a4a30, x, h, z, 6);
        b.cone(3.2 * s, 4.2 * s, 0x25573e, x, h + 1.8 * s, z, 6);
        b.cone(2.6 * s, 3.6 * s, 0x2b6244, x, h + 4.4 * s, z, 6);
        b.cone(1.8 * s, 3.2 * s, 0x346f4c, x, h + 6.6 * s, z, 6);
        b.cone(1.2 * s, 1.5 * s, 0xf4f8ff, x, h + 8.6 * s, z, 6);
        r.hash.add({ x, z, r: 2.2 * s, top: h + 9.6 * s, soft: true });
      });
      scatter(r, rng, 80, (h, ny) => h > 20 && ny > 0.6, (x, z, h) => {
        const b = r.stat.at(x, z), s = 3 + rng() * 6;
        for (let i = 0; i < 4; i++) {
          const hh = s * (1.5 + rng() * 3.5);
          b.cone(s * 0.35, hh, i % 2 ? 0xbfe6f7 : 0xa5d8ef, x + (rng() - 0.5) * s, h - 1, z + (rng() - 0.5) * s, 5);
        }
        r.hash.add({ x, z, r: s, top: h + s * 4, soft: false });
      });
      // floes & icebergs on the black water
      scatter(r, rng, 120, (h) => h < -3, (x, z) => {
        const b = r.stat.at(x, z), s = 6 + rng() * 16;
        b.ico(s, 0xeaf6ff, x, -0.2, z, 0, { sy: s * 0.28, sx: s * 2, sz: s * 1.6, ry: rng() * TAU });
        if (rng() < 0.35) b.cone(s * 0.5, s * 1.1, 0xcfe9f7, x, 0, z, 5);
      });
      scatter(r, rng, 120, (h, ny) => h > 6 && ny > 0.7, (x, z, h) => {
        const b = r.stat.at(x, z), s = 1.5 + rng() * 3.5;
        b.ico(s, 0x7e868f, x, h + s * 0.3, z, 0, { sy: s * 1.1, sx: s * 1.8, sz: s * 1.5, ry: rng() * TAU });
        b.ico(s * 0.8, 0xf4f8ff, x, h + s * 0.75, z, 0, { sy: s * 0.4, sx: s * 1.5, sz: s * 1.3 });
        r.hash.add({ x, z, r: s * 1.3, top: h + s * 1.2, soft: false });
      });
    },
  },
  jungle: {
    height: jungleH,
    color: jungleColor,
    water: { color: 0x1fc2b0, specular: 0xd0fff4, opacity: 0.84, amp: 0.5, floor: 0xd8c98f },
    sites: [["Vine Kennel", -330, 620, false], ["Karst Fortress", 700, -620, true], ["Bayside Docks", 900, 640, false], ["Canopy Radar", -720, -520, false]],
    map: (h) => (h < 0 ? [34, 170, 160] : h > 100 ? [190, 180, 150] : [50, 130 - h * 0.3, 55]),
    props: (r, rng) => {
      const t = r.trees;
      scatter(r, rng, 1900, (h, ny) => h > 3 && h < 140 && ny > 0.74, (x, z, h) => {
        const b = t.at(x, z), s = 0.9 + rng() * 1.1;
        if (rng() < 0.22) {
          palm(b, rng, x, h, z, s);
          r.hash.add({ x, z, r: 1.6 * s, top: h + 10 * s, soft: true });
        } else {
          const g = [0x2f8a3a, 0x3a9a40, 0x23762f, 0x4aa648][Math.floor(rng() * 4)];
          b.cyl(0.6 * s, 4.2 * s, 0x6a4a2c, x, h, z, 6);
          b.ico(3.8 * s, g, x, h + 6 * s, z, 0, { sy: 6.4 * s });
          b.ico(2.6 * s, g, x + 1.6 * s, h + 8.2 * s, z + 0.7 * s, 0);
          r.hash.add({ x, z, r: 3.3 * s, top: h + 9.4 * s, soft: true });
        }
      });
      scatter(r, rng, 140, (h, ny) => h > 120 && ny > 0.72, (x, z, h) => {
        const b = t.at(x, z), s = 1.3 + rng() * 1.4;
        b.ico(4 * s, 0x3d8a3a, x, h + 2 * s, z, 0, { sy: 3 * s });
        b.cyl(0.4 * s, 3 * s, 0x6a4a2c, x, h, z, 6);
        r.hash.add({ x, z, r: 3 * s, top: h + 6 * s, soft: true });
      });
      scatter(r, rng, 70, (h, ny) => h > 3 && h < 30 && ny > 0.9, (x, z, h) => {
        const b = r.stat.at(x, z), s = 1.4;
        b.push(x, h, z, rng() * TAU);
        b.box(6 * s, 2.6 * s, 5 * s, 0xa68a5a, 0, 0, 0);
        b.cone(5.4 * s, 3 * s, 0xc9a24a, 0, 2.6 * s, 0, 4);
        b.pop();
        r.hash.add({ x, z, r: 5, top: h + 5.6 * s, soft: false });
      });
    },
  },
  ember: {
    height: emberH,
    color: emberColor,
    glow: emberGlow,
    water: { color: 0xff4a10, specular: 0xffcc66, opacity: 1, amp: 0.7, lava: true, floor: 0x120706 },
    sites: [["Cinder Camp", -520, 420, false], ["Alpha's Lair", 120, -300, true], ["Magma Docks", 830, 620, false], ["Basalt Outpost", -800, -320, false]],
    map: (h) => (h < 0 ? [255, 90, 20] : h > 250 ? [150, 110, 90] : [50 + h * 0.2, 44 + h * 0.1, 42]),
    props: (r, rng) => {
      const t = r.trees, g = r.glowB;
      scatter(r, rng, 520, (h, ny) => h > 5 && h < 150 && ny > 0.74, (x, z, h) => {
        const b = t.at(x, z), s = 0.8 + rng() * 1.1;
        b.cyl(0.5 * s, 6 * s, 0x1b1513, x, h, z, 6);
        for (let k = 0; k < 3; k++) {
          const a = rng() * TAU;
          b.add(P.cyl6, 0x1b1513, x + Math.cos(a) * s, h + (3 + k) * s, z + Math.sin(a) * s, { rz: Math.cos(a) * 0.9, rx: Math.sin(a) * 0.9, sx: 0.3 * s, sy: 3 * s, sz: 0.3 * s });
        }
        r.hash.add({ x, z, r: 1.6 * s, top: h + 7 * s, soft: true });
      });
      scatter(r, rng, 120, (h, ny) => h > 4 && ny > 0.7, (x, z, h) => {
        const b = r.stat.at(x, z), n = 4 + Math.floor(rng() * 5);
        for (let i = 0; i < n; i++) {
          const ox = (rng() - 0.5) * 10, oz = (rng() - 0.5) * 10, hh = 4 + rng() * 14;
          b.cyl(1.3 + rng(), hh, rng() < 0.5 ? 0x2f2a2c : 0x3a3335, x + ox, h - 1, z + oz, 6);
        }
        r.hash.add({ x, z, r: 8, top: h + 16, soft: false });
      });
      scatter(r, rng, 100, (h, ny) => h > 4 && ny > 0.7, (x, z, h) => {
        const b = r.stat.at(x, z), s = 2 + rng() * 4;
        b.add(P.cone5, 0x1d1426, x, h + s, z, { rz: (rng() - 0.5) * 0.4, sx: s * 0.9, sy: s * 2.6, sz: s * 0.9 });
        r.hash.add({ x, z, r: s * 0.8, top: h + s * 2.5, soft: false });
      });
      // lava vents: glowing cones with permanent fire
      scatter(r, rng, 26, (h, ny) => h > 6 && h < 120 && ny > 0.8, (x, z, h) => {
        g.at(x, z).cone(3.2, 2.2, 0xff7a1a, x, h, z, 6);
        r.vents.push({ x, z, y: h + 2.2 });
      });
      // crater lava lake
      g.at(VOLCANO.x, VOLCANO.z).cyl(58, 1.2, 0xff6a14, VOLCANO.x, r.craterY - 0.4, VOLCANO.z, 12);
    },
  },
};

export class Realm {
  group = new THREE.Group();
  hash = new ColliderHash();
  trees = new Chunked(400, 0.08);
  stat = new Chunked(500, 0.05);
  glowB = new Chunked(500, 0);
  vents: { x: number; z: number; y: number }[] = [];
  sites: Site[] = [];
  craterY = 300;
  height: (x: number, z: number) => number;
  private cfg: RealmCfg;
  private water!: THREE.Mesh;
  private wPos!: Float32Array;
  private wBase!: Float32Array;
  private wGeo!: THREE.BufferGeometry;
  private wCol?: Float32Array;
  private eruptT = 2;
  private vcMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private terrMat: THREE.MeshLambertMaterial;
  private fixed = 0;

  constructor(public id: NewRealmId, private fx: FX | null) {
    this.cfg = DEFS[id];
    this.height = this.cfg.height;
    this.group.visible = false;
    this.terrMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.terrMat.onBeforeCompile = (sh) => {
      sh.vertexShader = "attribute vec3 glowC; varying vec3 vGlow;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = glowC;");
      sh.fragmentShader = "varying vec3 vGlow;\n" + sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow;");
    };
  }

  mapColor(h: number) {
    return this.cfg.map(h);
  }

  async build() {
    if (this.id === "ember") this.craterY = this.height(VOLCANO.x, VOLCANO.z) + 4;
    this.buildTerrain();
    await tick();
    this.buildWater();
    this.buildAirfield();
    await tick();
    this.cfg.props(this, mulberry32(this.id.length * 7919 + 13));
    await tick();
    this.stat.buildInto(this.group, this.vcMat, true);
    this.trees.buildInto(this.group, this.vcMat, true);
    const gm = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.glowB.buildInto(this.group, gm, false);
    this.pickSites();
  }

  private perm: { alive: boolean }[] = [];
  /** Show/hide the realm; the ember realm's eternal flames only burn while visible. */
  show(v: boolean) {
    this.group.visible = v;
    for (const f of this.perm) f.alive = false;
    this.perm = [];
    if (v && this.id === "ember" && this.fx) {
      const add = (f: { alive: boolean } | null) => f && this.perm.push(f);
      add(this.fx.fire(VOLCANO.x, this.craterY, VOLCANO.z, 15, 1e9, false));
      for (const q of this.vents.slice(0, 10)) add(this.fx.fire(q.x, q.y, q.z, 3.5, 1e9, false));
    }
  }

  private buildTerrain() {
    const SEG = 260, size = WORLD_HALF * 2, step = size / SEG;
    const hs = new Float32Array((SEG + 1) * (SEG + 1));
    for (let j = 0; j <= SEG; j++) for (let i = 0; i <= SEG; i++) hs[j * (SEG + 1) + i] = this.height(-WORLD_HALF + i * step, -WORLD_HALF + j * step);
    const tris = SEG * SEG * 2;
    const pos = new Float32Array(tris * 9), col = new Float32Array(tris * 9), glow = new Float32Array(tris * 9);
    let o = 0;
    const c = new THREE.Color(), c2 = new THREE.Color(), gl = new THREE.Color();
    const put = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) => {
      pos.set([ax, ay, az, bx, by, bz, cx, cy, cz], o * 9);
      const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      this.cfg.color(my, ny / nl, mx, mz, c, c2);
      const k = 0.95 + hash2(mx * 0.37, mz * 0.53) * 0.1;
      if (this.cfg.glow) this.cfg.glow(my, ny / nl, mx, mz, gl);
      else gl.set(0, 0, 0);
      for (let q = 0; q < 3; q++) {
        col[o * 9 + q * 3] = c.r * k; col[o * 9 + q * 3 + 1] = c.g * k; col[o * 9 + q * 3 + 2] = c.b * k;
        glow[o * 9 + q * 3] = gl.r; glow[o * 9 + q * 3 + 1] = gl.g; glow[o * 9 + q * 3 + 2] = gl.b;
      }
      o++;
    };
    for (let j = 0; j < SEG; j++)
      for (let i = 0; i < SEG; i++) {
        const x0 = -WORLD_HALF + i * step, z0 = -WORLD_HALF + j * step, x1 = x0 + step, z1 = z0 + step;
        const h00 = hs[j * (SEG + 1) + i], h10 = hs[j * (SEG + 1) + i + 1], h01 = hs[(j + 1) * (SEG + 1) + i], h11 = hs[(j + 1) * (SEG + 1) + i + 1];
        put(x0, h00, z0, x0, h01, z1, x1, h10, z0);
        put(x1, h10, z0, x0, h01, z1, x1, h11, z1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("glowC", new THREE.BufferAttribute(glow, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.terrMat);
    m.receiveShadow = true;
    this.group.add(m);
  }

  private buildWater() {
    const w = this.cfg.water;
    const geo = new THREE.PlaneGeometry(3400, 3400, 96, 96);
    geo.rotateX(-Math.PI / 2);
    this.wGeo = geo;
    this.wPos = geo.attributes.position.array as Float32Array;
    this.wBase = this.wPos.slice();
    let mat: THREE.Material;
    if (w.lava) {
      const n = this.wPos.length / 3;
      this.wCol = new Float32Array(n * 3);
      geo.setAttribute("color", new THREE.BufferAttribute(this.wCol, 3));
      mat = new THREE.MeshBasicMaterial({ vertexColors: true });
    } else {
      mat = new THREE.MeshPhongMaterial({ color: w.color, specular: w.specular, shininess: 80, transparent: true, opacity: w.opacity, flatShading: true });
    }
    this.water = new THREE.Mesh(geo, mat);
    this.water.position.y = -0.05;
    this.group.add(this.water);
    const far = new THREE.Mesh(
      new THREE.PlaneGeometry(30000, 30000).rotateX(-Math.PI / 2),
      w.lava ? new THREE.MeshBasicMaterial({ color: 0x8f2a0a }) : new THREE.MeshLambertMaterial({ color: this.id === "dunes" ? 0xdcb276 : w.color }),
    );
    far.position.y = this.id === "dunes" ? 6 : -3;
    this.group.add(far);
  }

  private buildAirfield() {
    const rw = RUNWAY, b = this.stat.at(-500, 0), gl = this.glowB.at(-500, 0);
    const len = rw.x1 - rw.x0, cx = (rw.x0 + rw.x1) / 2;
    b.box(len + 30, 0.58, rw.w, 0x3b3e45, cx, FLAT_H, rw.z);
    for (let x = rw.x0 + 10; x < rw.x1 - 10; x += 24) b.box(11, 0.05, 1.1, 0xf5f5f0, x, FLAT_H + 0.58, rw.z);
    for (const s of [-1, 1]) b.box(len, 0.05, 0.5, 0xf5f5f0, cx, FLAT_H + 0.58, rw.z + s * (rw.w / 2 - 1.4));
    for (let x = rw.x0; x <= rw.x1; x += 25) for (const s of [-1, 1]) gl.boxC(0.7, 0.5, 0.7, 0xfff2b0, x, FLAT_H + 0.8, rw.z + s * (rw.w / 2 + 1.5));
    b.push(-440, FLAT_H, -62, 0);
    b.box(40, 8, 28, 0xaab3bd, 0, 0, 0);
    b.add(P.cyl12, 0x8f99a5, 0, 8, 0, { rx: Math.PI / 2, sx: 40, sy: 28, sz: 16 });
    b.box(24, 9, 0.4, 0x2b2f38, 0, 0, 14.05);
    b.pop();
    this.hash.add({ x: -440, z: -62, r: 24, top: FLAT_H + 16, soft: false });
    b.cyl(3, 20, 0xe8dec6, -360, FLAT_H, -68, 8);
    b.cyl(5.2, 3.6, 0x5a6f8a, -360, FLAT_H + 20, -68, 8);
    b.cone(6, 2.6, 0xe8453c, -360, FLAT_H + 23.6, -68, 8);
    this.hash.add({ x: -360, z: -68, r: 5.6, top: FLAT_H + 28, soft: false });
  }

  private pickSites() {
    for (const [name, x, z, fortress] of this.cfg.sites) {
      const p = this.findFlat(x, z, fortress ? 70 : 50);
      this.sites.push({ name, x: p.x, z: p.z, fortress });
    }
  }

  /** Spiral outward from a desired spot to the flattest dry ground nearby. */
  findFlat(cx: number, cz: number, rad: number) {
    let best = { x: cx, z: cz, score: -1e9 };
    for (let ring = 0; ring <= 14; ring++) {
      const R = ring * 55, n = ring === 0 ? 1 : ring * 6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        const x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
        if (Math.hypot(x, z) > 1300 || (Math.abs(x + 500) < 400 && Math.abs(z) < 150)) continue;
        let lo = 1e9, hi = -1e9, wet = 0;
        for (let k = 0; k < 9; k++) {
          const hh = this.height(x + Math.cos(k * 0.7) * rad, z + Math.sin(k * 0.7) * rad * (k % 2 ? 1 : 0.6));
          lo = Math.min(lo, hh); hi = Math.max(hi, hh);
          if (hh < 1.5) wet++;
        }
        const h0 = this.height(x, z);
        if (h0 < 3 || wet > 0) continue;
        const score = -(hi - lo) - R * 0.04 + (h0 > 300 ? -200 : 0);
        if (score > best.score) best = { x, z, score };
      }
      if (best.score > -9) break;
    }
    return best;
  }

  update(dt: number, t: number, cam: THREE.Vector3) {
    const sx = Math.round(cam.x / 34) * 34, sz = Math.round(cam.z / 34) * 34;
    this.water.position.x = sx;
    this.water.position.z = sz;
    const lava = !!this.cfg.water.lava, amp = this.cfg.water.amp;
    this.fixed++;
    const p = this.wPos, b = this.wBase;
    if (!lava || this.fixed % 2 === 0) {
      for (let i = 0; i < p.length; i += 3) {
        const wx = b[i] + sx, wz = b[i + 2] + sz;
        p[i + 1] = lava
          ? Math.sin(wx * 0.012 + t * 0.35) * 0.9 * amp + Math.sin(wz * 0.016 + t * 0.5) * 0.7 * amp
          : (Math.sin(wx * 0.021 + t * 0.9) * 0.5 + Math.sin(wz * 0.027 + t * 1.2) * 0.4 + Math.sin((wx + wz) * 0.012 + t * 0.6) * 0.6) * (amp / 0.5);
        if (lava && this.wCol) {
          const n = vnoise(wx * 0.014 + t * 0.06, wz * 0.014 - t * 0.04) * 0.65 + vnoise(wx * 0.05 - t * 0.1, wz * 0.05) * 0.35;
          const hot = smoothstep(0.32, 0.72, n);
          const j = i;
          this.wCol[j] = lerp(0.2, 1.0, hot);
          this.wCol[j + 1] = lerp(0.045, 0.42 + 0.2 * Math.sin(t * 1.3 + wx * 0.01), hot);
          this.wCol[j + 2] = lerp(0.03, 0.04, hot);
        }
      }
      this.wGeo.attributes.position.needsUpdate = true;
      if (lava) (this.wGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
    if (this.id === "ember" && this.fx) {
      this.eruptT -= dt;
      const cx = VOLCANO.x, cz = VOLCANO.z;
      if (this.group.visible && Math.hypot(cam.x - cx, cam.z - cz) < 2400) {
        if (Math.random() < dt * 14) this.fx.smokePuff(cx + (Math.random() - 0.5) * 50, this.craterY + 6, cz + (Math.random() - 0.5) * 50, 2, 70, 0.1, 9, 24);
        if (this.eruptT <= 0) {
          this.eruptT = 6 + Math.random() * 8;
          this.fx.sparks(cx, this.craterY + 8, cz, 90, 70, 1, 3.4, 4, 24);
          this.fx.chunksBurst(cx, this.craterY + 8, cz, 9, 62, 3, [0xff6a1a, 0x3a1a10, 0xff9a2a], true);
          this.fx.explode(cx, this.craterY + 10, cz, 14, { debris: false, shake: 0.15 });
        }
      }
    }
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.vcMat.dispose();
    this.terrMat.dispose();
    this.group.removeFromParent();
  }
}
