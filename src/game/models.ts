import * as THREE from "three";
import { GeoBuilder, PRIM as P } from "./geo";
import { TAU } from "./noise";
import type { DefenseId } from "./catalog";
import type { PlaneModel } from "./planeModel";

// All models are procedural low-poly meshes (vertex colours, flat shading). Forward = -Z, up = +Y.
export const litMat = new THREE.MeshLambertMaterial({ vertexColors: true });
export const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });

const BLACK = 0x15161b, CHAR = 0x24262d, STEEL = 0x3a3d46, RED = 0xc4202a, BONE = 0xf2ead2, EYE = 0xff2a2a;

class M {
  b = new GeoBuilder();
  g = new GeoBuilder();
  constructor(jit = 0.05) {
    this.b.jitter = jit;
    this.g.jitter = 0;
  }
  out(): THREE.Group {
    const grp = new THREE.Group();
    const a = this.b.build(litMat, true);
    const c = this.g.build(glowMat, false);
    if (a) grp.add(a);
    if (c) grp.add(c);
    return grp;
  }
}
const axisZ = (b: GeoBuilder, r: number, len: number, col: number, x: number, y: number, z: number, seg: 6 | 8 | 12 = 8) =>
  b.add(seg === 6 ? P.cyl6 : seg === 12 ? P.cyl12 : P.cyl8, col, x, y, z, { rx: Math.PI / 2, sx: r * 2, sy: len, sz: r * 2 });

// ------------------------------------------------------------------ BLACK DOG AIRCRAFT
export type EnemyKind = "hound" | "dobermann" | "bulldog" | "mastiff" | "drone" | "alpha" | "courier";
export interface DogPlane {
  group: THREE.Group;
  props: THREE.Object3D[];
  tail: THREE.Object3D | null;
  radius: number;
}

export const ENEMY_STATS: Record<EnemyKind, { name: string; hp: number; speed: number; turn: number; radius: number; coins: number; score: number }> = {
  hound: { name: "Hound", hp: 38, speed: 64, turn: 1.7, radius: 5.5, coins: 22, score: 100 },
  dobermann: { name: "Dobermann", hp: 28, speed: 88, turn: 2.3, radius: 4.8, coins: 30, score: 140 },
  bulldog: { name: "Bulldog Bomber", hp: 150, speed: 46, turn: 0.75, radius: 12, coins: 80, score: 320 },
  mastiff: { name: "Mastiff Gunship", hp: 340, speed: 40, turn: 0.9, radius: 11, coins: 160, score: 600 },
  drone: { name: "Bone Drone", hp: 14, speed: 98, turn: 2.6, radius: 3.2, coins: 12, score: 60 },
  alpha: { name: "ALPHA DOG", hp: 3400, speed: 30, turn: 0.35, radius: 40, coins: 1800, score: 5000 },
  courier: { name: "Golden Courier", hp: 70, speed: 78, turn: 1.1, radius: 7, coins: 320, score: 400 },
};

function propBlade(len: number, col: number): THREE.Group {
  const g = new THREE.Group();
  const b = new GeoBuilder();
  b.jitter = 0;
  b.boxC(0.2, len, 0.07, col, 0, 0, 0);
  b.boxC(len, 0.2, 0.07, col, 0, 0, 0);
  b.cone(0.28, 0.6, RED, 0, 0, -0.1, 6, { rx: -Math.PI / 2 });
  const m = b.build(litMat, false)!;
  g.add(m);
  return g;
}

export function makeDogPlane(kind: EnemyKind): DogPlane {
  const m = new M(0.04);
  const { b, g } = m;
  const props: THREE.Object3D[] = [];
  let tail: THREE.Object3D | null = null;
  const gold = kind === "courier";
  const body = gold ? 0xe6b422 : BLACK, panel = gold ? 0xc99a1a : CHAR, accent = gold ? 0xfff0b0 : RED;
  const root = new THREE.Group();
  const S = kind === "bulldog" ? 2.2 : kind === "mastiff" ? 2.0 : kind === "alpha" ? 1 : kind === "courier" ? 1.25 : kind === "dobermann" ? 0.92 : 1;

  if (kind === "drone") {
    b.ico(1, BLACK, 0, 0, 0, 1, { sx: 2.2, sy: 1.8, sz: 3.6 });
    b.cone(1.2, 2.6, STEEL, 0, 0, -2.6, 6, { rx: -Math.PI / 2 });
    for (const s of [-1, 1]) {
      b.boxC(3.2, 0.14, 1, panel, s * 1.9, 0, 0.7, { rz: s * 0.2 });
      b.cone(0.3, 1.1, BONE, s * 0.7, 0.9, -1.4, 4, { rx: 0.5 });
      g.ico(0.2, EYE, s * 0.55, 0.3, -1.9);
    }
    b.boxC(0.15, 1.6, 1.4, RED, 0, 0.8, 1.7);
    g.ico(0.5, 0xff5a1a, 0, 0, 2.1);
    const p = propBlade(2.4, 0x333333);
    p.position.set(0, 0, 1.9);
    p.rotation.y = Math.PI;
    props.push(p);
    root.add(m.out(), p);
    return { group: root, props, tail: null, radius: ENEMY_STATS.drone.radius };
  }

  // fuselage + dog head
  b.push(0, 0, 0, 0, S);
  b.ico(1, body, 0, 0, 0.3, 1, { sx: 1.75, sy: 1.65, sz: 7.6 });
  b.add(P.cone8, panel, 0, 0, -4.1, { rx: -Math.PI / 2, sx: 1.7, sy: 1.5, sz: 1.7 });
  // snout, jaw + teeth
  b.boxC(1.0, 0.75, 1.7, panel, 0, -0.35, -4.7);
  b.boxC(0.95, 0.28, 1.5, body, 0, -0.95, -4.5);
  for (let i = -1; i <= 1; i++) {
    b.cone(0.11, 0.38, BONE, i * 0.28, -0.7, -5.05, 4, { rx: Math.PI });
    b.cone(0.1, 0.3, BONE, i * 0.28, -0.8, -4.2, 4);
  }
  b.ico(0.22, 0x050506, 0, -0.1, -5.6);
  // ears (floppy pointy), eyes
  for (const s of [-1, 1]) {
    b.cone(0.4, 1.5, body, s * 0.7, 1.0, -3.0, 4, { rz: -s * 0.35, rx: 0.3 });
    b.cone(0.26, 1.0, RED, s * 0.7, 1.05, -3.02, 4, { rz: -s * 0.35, rx: 0.3 });
    g.ico(0.22, EYE, s * 0.62, 0.4, -4.05);
  }
  // wings
  const span = kind === "bulldog" ? 11 : kind === "mastiff" ? 8 : 5.7;
  b.boxC(span * 2, 0.26, 2.4, panel, 0, 0, -0.2, { rz: 0 });
  b.boxC(span * 0.3, 0.28, 2.42, accent, -span * 0.82, 0, -0.2);
  b.boxC(span * 0.3, 0.28, 2.42, accent, span * 0.82, 0, -0.2);
  b.boxC(span * 2, 0.1, 0.6, body, 0, 0.08, 0.8);
  // tail group (wagging fin)
  b.boxC(4.4, 0.18, 1.4, panel, 0, 0.15, 3.6);
  tail = new THREE.Group();
  tail.position.set(0, 0.2, 3.9 * S);
  const tb = new GeoBuilder();
  tb.jitter = 0.03;
  tb.add(P.cone4, body, 0, 1.0, 0.1, { sx: 0.7, sy: 2.4, sz: 1.5, rx: -0.3 });
  tb.boxC(0.12, 1.2, 0.8, RED, 0, 1.3, 0.3);
  const tm = tb.build(litMat, true)!;
  tm.scale.setScalar(S);
  tail.add(tm);
  // canopy + pilot
  b.ico(0.7, 0x6b1d25, 0, 0.9, -0.5, 0, { sx: 1.1, sy: 1.0, sz: 2.2 });
  b.ico(0.36, 0x9a7a55, 0, 1.12, -0.5);
  b.cone(0.14, 0.4, 0x9a7a55, 0.2, 1.45, -0.5, 4);
  b.cone(0.14, 0.4, 0x9a7a55, -0.2, 1.45, -0.5, 4);
  // bone emblem on fuselage side
  for (const s of [-1, 1]) {
    b.boxC(0.06, 0.18, 1.4, BONE, s * 0.88, 0.1, 1.4);
    b.ico(0.15, BONE, s * 0.88, 0.1, 0.65);
    b.ico(0.15, BONE, s * 0.88, 0.1, 2.15);
  }
  b.pop();
  // propellers
  const addProp = (x: number, y: number, z: number, r: number) => {
    const p = propBlade(r, 0x222226);
    p.position.set(x, y, z);
    props.push(p);
    root.add(p);
  };
  addProp(0, 0, -4.6 * S, 3.0 * S);
  if (kind === "bulldog" || kind === "mastiff") {
    for (const s of [-1, 1]) {
      b.push(s * span * 0.9 * 0.8, 0, 0, 0, 1);
      axisZ(b, 0.8 * S, 3.2 * S, panel, 0, -0.2 * S, -1.3 * S);
      b.pop();
      addProp(s * span * 0.72, -0.2 * S, -2.9 * S, 2.6 * S);
      g.ico(0.2 * S, EYE, s * span * 0.72 + 0.4 * S, 0.3, -2.7 * S);
    }
  }
  if (kind === "bulldog") {
    for (let i = 0; i < 4; i++) b.add(P.ico0, 0x2a2b2f, (i - 1.5) * 0.9, -1.8, 0.2 + (i % 2) * 0.6, { sx: 0.7, sy: 0.7, sz: 1.5 });
    b.boxC(2.6, 0.6, 2.6, panel, 0, -1.2, 0.5);
  }
  if (kind === "mastiff") {
    for (const s of [-1, 1]) {
      b.cyl(0.55 * S, 0.7 * S, STEEL, s * 2.4 * S, 0.6 * S, 0.5 * S, 8);
      axisZ(b, 0.12 * S, 2.6 * S, 0x111114, s * 2.4 * S, 1.4 * S, -0.8 * S, 6);
    }
    b.cyl(0.6 * S, 0.7 * S, STEEL, 0, -1.2 * S, 1.5 * S, 8);
  }
  if (kind === "dobermann") {
    b.boxC(0.18, 0.5, 5.4, 0xff6a1a, 0, 0.9, 0.6);
  }
  if (kind === "hound") {
    b.boxC(0.15, 0.4, 5, RED, 0, 0.88, 0.8);
  }
  // nav lights
  g.ico(0.2, 0xff2020, -span * 0.98, 0, -0.2);
  g.ico(0.2, 0x30ff60, span * 0.98, 0, -0.2);
  const mesh = m.out();
  root.add(mesh);
  if (tail) root.add(tail);
  const rad = ENEMY_STATS[kind].radius;
  if (kind === "alpha") {
    // The Alpha Dog: a gigantic flying wing with a snarling skull prow
    const A = new M(0.05);
    const ab = A.b, ag = A.g;
    ab.ico(1, BLACK, 0, 0, 0, 1, { sx: 22, sy: 9, sz: 60 });
    ab.boxC(120, 1.6, 22, CHAR, 0, -0.5, 6);
    ab.boxC(120, 1.7, 5, RED, 0, -0.45, 14);
    for (const s of [-1, 1]) {
      ab.boxC(26, 1.8, 18, STEEL, s * 52, -0.3, 8);
      ab.ico(4.5, CHAR, s * 22, 3, -4, 0, { sx: 9, sy: 6, sz: 15 });
      ab.cone(2.4, 12, 0x0a0a0c, s * 14, 7, -16, 4, { rz: -s * 0.2 });
      ab.cone(1.6, 7, RED, s * 14, 8, -16, 4, { rz: -s * 0.2 });
      ag.ico(1.5, EYE, s * 5, 2.8, -27);
      ag.ico(0.9, 0xff8a2a, s * 5, 2.8, -27.8);
    }
    // skull prow + fangs
    ab.ico(7, BONE, 0, -1, -31, 1, { sx: 2, sy: 1.3, sz: 1.9 });
    ab.boxC(9, 2.4, 8, 0xe0d6b8, 0, -3.8, -32);
    for (let i = -3; i <= 3; i++) {
      ab.cone(0.7, 3, BONE, i * 1.3, -5.6, -35.5, 4, { rx: Math.PI });
      ab.cone(0.6, 2.4, BONE, i * 1.3, -2.4, -35.5, 4);
    }
    ab.boxC(1.4, 4, 18, RED, 0, 5, 4);
    // turrets
    for (const [x, z] of [[-30, 14], [30, 14], [-10, 22], [10, 22]] as const) {
      ab.cyl(2.6, 1.8, STEEL, x, 0.5, z, 8);
      axisZ(ab, 0.35, 5, 0x0c0c0e, x - 0.6, 2.8, z - 3, 6);
      axisZ(ab, 0.35, 5, 0x0c0c0e, x + 0.6, 2.8, z - 3, 6);
    }
    const out = A.out();
    const grp = new THREE.Group();
    grp.add(out);
    for (const [x, z] of [[-22, 4], [22, 4], [-52, 8], [52, 8]] as const) {
      const p = propBlade(11, 0x202024);
      p.position.set(x, -0.3, z - 6);
      props.push(p);
      grp.add(p);
    }
    const tl = new THREE.Group();
    tl.position.set(0, 6, 28);
    const tbb = new GeoBuilder();
    tbb.cone(2, 14, BLACK, 0, 0, 0, 4, { rx: 0.5 });
    tbb.cone(1.2, 9, RED, 0, 0.5, 1, 4, { rx: 0.5 });
    tl.add(tbb.build(litMat, true)!);
    grp.add(tl);
    return { group: grp, props, tail: tl, radius: rad };
  }
  return { group: root, props, tail, radius: rad };
}

// ------------------------------------------------------------------ ENEMY ESTATES
export type StructKind = "tent" | "kennel" | "watch" | "flak" | "radar" | "fuel" | "factory" | "silo" | "estate" | "fortress" | "boat" | "crates";
export interface StructModel {
  group: THREE.Group;
  turret: THREE.Object3D | null;
  dish: THREE.Object3D | null;
  radius: number;
  height: number;
  muzzle: number;
}
export const STRUCT_STATS: Record<StructKind, { name: string; hp: number; coins: number; score: number; icon: string; big: number }> = {
  tent: { name: "Kennel Tent", hp: 45, coins: 14, score: 40, icon: "⛺", big: 5 },
  kennel: { name: "Black Dog Kennel", hp: 160, coins: 55, score: 150, icon: "🐕", big: 9 },
  watch: { name: "Watchtower", hp: 90, coins: 40, score: 110, icon: "🗼", big: 8 },
  flak: { name: "Flak Nest", hp: 150, coins: 65, score: 180, icon: "🎯", big: 8 },
  radar: { name: "Radar Array", hp: 130, coins: 70, score: 200, icon: "📡", big: 9 },
  fuel: { name: "Fuel Depot", hp: 110, coins: 70, score: 200, icon: "⛽", big: 16 },
  factory: { name: "Biscuit Factory", hp: 300, coins: 160, score: 420, icon: "🏭", big: 18 },
  silo: { name: "Missile Silo", hp: 220, coins: 120, score: 320, icon: "🚀", big: 13 },
  estate: { name: "Alpha's Estate", hp: 520, coins: 320, score: 800, icon: "🏰", big: 22 },
  fortress: { name: "Command Fortress", hp: 1500, coins: 900, score: 2500, icon: "🏯", big: 30 },
  boat: { name: "Supply Ship", hp: 280, coins: 110, score: 260, icon: "🚢", big: 16 },
  crates: { name: "Supply Crates", hp: 35, coins: 30, score: 40, icon: "📦", big: 4 },
};

export function makeStructure(kind: StructKind): StructModel {
  const m = new M(0.05);
  const { b, g } = m;
  let radius = 6, height = 6, turretNode: THREE.Object3D | null = null, dishNode: THREE.Object3D | null = null, muzzle = 4;
  const pad = (r: number, col = 0x55575e) => b.cyl(r, 3.4, col, 0, -2.6, 0, 12);
  const sub = (build: (bb: GeoBuilder) => void, y: number): THREE.Group => {
    const grp = new THREE.Group();
    const sb = new GeoBuilder();
    sb.jitter = 0.04;
    build(sb);
    grp.add(sb.build(litMat, true)!);
    grp.position.y = y;
    return grp;
  };
  const extra: THREE.Object3D[] = [];
  const dogSign = (x: number, y: number, z: number, s: number) => {
    b.ico(0.9 * s, BLACK, x, y, z, 0, { sz: 0.35 * s });
    for (const e of [-1, 1]) {
      b.cone(0.3 * s, 0.9 * s, BLACK, x + e * 0.62 * s, y + 0.8 * s, z, 4);
      g.ico(0.14 * s, EYE, x + e * 0.3 * s, y + 0.15 * s, z + 0.25 * s);
    }
    b.boxC(0.7 * s, 0.25 * s, 0.3 * s, BONE, x, y - 0.5 * s, z + 0.1 * s);
  };
  switch (kind) {
    case "tent":
      radius = 5; height = 5;
      pad(5.5, 0x4a463a);
      b.cone(5, 4.6, 0x4b5139, 0, 0.8, 0, 6);
      b.cone(1.2, 0.6, 0x15161b, 0, 5.2, 0, 4);
      b.cyl(0.08, 3, 0x333333, 0, 5.2, 0, 6);
      b.boxC(1.5, 0.9, 0.05, RED, 0.8, 7.6, 0);
      b.boxC(1.3, 2.2, 0.1, 0x1c1d20, 0, 2, 4.2);
      break;
    case "kennel":
      radius = 11; height = 8;
      pad(12);
      b.box(18, 5.2, 9, 0x383b42, 0, 0.8, 0);
      b.gable(20, 3.4, 10, RED, 0, 6, 0, Math.PI / 2);
      b.box(3.4, 3.6, 0.3, 0x0f1012, -4, 0.8, 4.55);
      b.box(3.4, 3.6, 0.3, 0x0f1012, 4, 0.8, 4.55);
      for (let i = -1; i <= 1; i += 2) g.boxC(2.2, 1.0, 0.1, 0xffb347, i * 7.3, 3.8, 4.55);
      dogSign(0, 6.2, 5.1, 1.3);
      b.cyl(0.6, 3, 0x2c2c30, 6, 8, -2, 6);
      break;
    case "watch":
      radius = 5; height = 19;
      pad(6);
      for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]] as const) b.cyl(0.35, 12.6, 0x4a4540, x, 0.8, z, 6, { rz: -x * 0.012, rx: z * 0.012 });
      b.boxC(7, 0.5, 7, STEEL, 0, 13.4, 0);
      b.box(6, 3.2, 6, 0x2d3036, 0, 13.6, 0);
      g.boxC(5, 0.8, 0.1, 0xffc65a, 0, 15.2, 3.05);
      b.cone(5.4, 2.4, RED, 0, 16.8, 0, 4);
      g.ico(0.7, 0xfff0b0, 0, 17.4, 0);
      break;
    case "flak": {
      radius = 7; height = 8; muzzle = 6;
      pad(7.5);
      b.cyl(5.4, 2.4, 0x4a4c52, 0, 0.8, 0, 8);
      b.cyl(4.4, 0.7, 0x2d2f35, 0, 3.2, 0, 8);
      for (let i = 0; i < 8; i++) b.box(1.6, 1.1, 0.9, 0x6a5c3a, Math.cos(i * TAU / 8) * 5.6, 1.1, Math.sin(i * TAU / 8) * 5.6, { ry: -i * TAU / 8 });
      turretNode = sub((sb) => {
        sb.cyl(1.9, 1.5, STEEL, 0, 0, 0, 8);
        sb.boxC(3.2, 1.4, 3, 0x2a2c32, 0, 1.4, 0);
        for (const s of [-1, 1]) {
          axisZ(sb, 0.22, 6, 0x0e0e10, s * 0.8, 1.7, -3.6, 6);
          axisZ(sb, 0.38, 1, 0x1c1d20, s * 0.8, 1.7, -0.8, 6);
        }
        sb.cone(0.5, 1.2, RED, 0, 2.7, 0.4, 4);
      }, 3.9);
      break;
    }
    case "radar":
      radius = 7; height = 20;
      pad(7);
      b.cyl(1.4, 14, 0x9aa0aa, 0, 0.8, 0, 8);
      b.cyl(2.6, 1.6, STEEL, 0, 14.8, 0, 8);
      b.box(5, 3, 5, 0x2d3036, 0, 0.8, 5);
      g.boxC(0.1, 1.2, 3, 0xff3a3a, 2.55, 2.4, 5);
      dishNode = sub((sb) => {
        sb.add(P.cone8, 0xd8dce2, 0, 1.5, 2.1, { rx: Math.PI / 2, sx: 10, sy: 3.6, sz: 10 });
        sb.cyl(0.18, 4, 0x555a62, 0, 1.5, 0.2, 6, { rx: Math.PI / 2 });
        sb.ico(0.5, RED, 0, 1.5, 3.8);
      }, 16.4);
      break;
    case "fuel":
      radius = 12; height = 11;
      pad(13, 0x3d3f45);
      for (const [x, z, r] of [[-5, -3, 4.4], [5, -3, 4.4], [0, 5, 4.6]] as const) {
        b.cyl(r, 9, 0x5a1d1f, x, 0.8, z, 12);
        b.cyl(r + 0.1, 1, 0xe0d6b8, x, 4.5, z, 12);
        b.cone(r, 1.4, 0x3a1214, x, 9.8, z, 8);
        b.cyl(0.25, 1.6, 0x888888, x, 11, z, 6);
      }
      b.box(12, 0.5, 0.6, 0x9a8a3a, 0, 5, 0.5);
      for (let i = 0; i < 4; i++) b.cyl(0.8, 1.8, 0x2f4a2a, -9 + i * 1.2, 0.8, 8, 8);
      b.boxC(1.6, 1.6, 0.1, 0xffcc00, 0, 6.4, 9.6);
      break;
    case "factory":
      radius = 20; height = 22; muzzle = 8;
      pad(21, 0x44464c);
      b.box(30, 9, 18, 0x3a3d45, 0, 0.8, 0);
      b.box(30.6, 1.2, 18.6, RED, 0, 9.8, 0);
      b.gable(30, 5, 18, 0x23252b, 0, 11, 0, Math.PI / 2);
      for (const x of [-9, 0, 9]) g.boxC(4, 1.4, 0.1, 0xffb347, x, 6, 9.08);
      b.box(10, 7, 0.4, 0x0f1012, 0, 0.8, 9.1);
      for (const [x, z] of [[-11, -6], [-6, -6], [11, 5]] as const) {
        b.cyl(1.5, 13, 0x4a2c26, x, 9, z, 8);
        b.cyl(1.8, 1, 0x1a1a1c, x, 21.5, z, 8);
        extra.push(chimneySmoke(x, 22.5, z));
      }
      dogSign(0, 14, 9.7, 3.4);
      break;
    case "silo":
      radius = 11; height = 20; muzzle = 14;
      pad(12, 0x4a4c52);
      b.cyl(7, 2, 0x34363d, 0, 0.8, 0, 12);
      b.cyl(4.6, 0.4, 0x0b0b0d, 0, 2.8, 0, 12);
      b.cyl(1.4, 16, 0xe8e2cc, 0, 2.2, 0, 8);
      b.cone(1.4, 4, RED, 0, 18.2, 0, 8);
      for (let i = 0; i < 4; i++) b.add(P.cone4, BONE, Math.cos(i * TAU / 4) * 1.4, 3.8, Math.sin(i * TAU / 4) * 1.4, { sx: 0.2, sy: 3, sz: 1.8, ry: -i * TAU / 4 });
      b.box(6, 4, 6, 0x33353b, 8, 0.8, 5);
      g.boxC(0.1, 1, 3, 0xff3a3a, 8, 3, 8.05);
      break;
    case "estate": {
      radius = 24; height = 30;
      pad(26, 0x4c4a44);
      b.box(34, 12, 18, 0x2f3138, 0, 0.8, 0);
      b.box(36, 1.2, 20, 0xd2a63a, 0, 12.8, 0);
      b.gable(34, 7, 18, RED, 0, 14, 0, Math.PI / 2);
      for (const s of [-1, 1]) {
        b.cyl(3.6, 22, 0x34363f, s * 19, 0.8, 4, 8);
        b.cone(4.6, 7, 0x15161b, s * 19, 22.8, 4, 8);
        b.cyl(0.15, 4, 0xd2a63a, s * 19, 29.5, 4, 6);
        g.ico(0.6, EYE, s * 19, 30, 4);
        b.boxC(2.2, 2, 0.15, 0xd2a63a, s * 19, 14, 7.7);
      }
      for (let i = -3; i <= 3; i++) {
        g.boxC(2.4, 3.2, 0.1, 0xffc65a, i * 4.3, 7, 9.08);
        b.cyl(0.4, 11.4, BONE, i * 4.3, 0.8, 11, 6);
      }
      b.box(8, 7, 1, 0x0f1012, 0, 0.8, 9.2);
      dogSign(0, 17.5, 9.4, 3.6);
      // bone arch & hedge
      b.box(22, 1, 3, BONE, 0, 12.4, 12.5);
      break;
    }
    case "fortress": {
      radius = 36; height = 52; muzzle = 6;
      pad(40, 0x3b3d44);
      b.box(58, 16, 58, 0x25272d, 0, 0.8, 0);
      for (const [x, z] of [[-29, -29], [29, -29], [-29, 29], [29, 29]] as const) {
        b.cyl(7, 26, 0x2e3037, x, 0.8, z, 8);
        b.cyl(8.4, 2, RED, x, 26, z, 8);
        b.cone(7, 6, 0x0e0f12, x, 28, z, 8);
        g.ico(0.9, EYE, x, 30, z);
        extra.push(tower(x, 31, z));
      }
      for (let i = -6; i <= 6; i++) b.box(3, 3, 3, 0x2e3037, i * 4.4, 16.8, 29.5);
      b.box(26, 36, 26, 0x1c1d22, 0, 16.8, 0);
      b.box(27, 1.6, 27, RED, 0, 29, 0);
      b.box(16, 14, 16, 0x15161b, 0, 36, 0);
      b.cone(12, 12, RED, 0, 50, 0, 4);
      b.ico(5, BONE, 0, 41, 8.4, 0, { sz: 1.2, sy: 1.1 });
      g.ico(0.9, EYE, -1.8, 41.8, 9.3);
      g.ico(0.9, EYE, 1.8, 41.8, 9.3);
      for (let i = -2; i <= 2; i++) b.cone(0.5, 1.6, BONE, i * 0.85, 39, 9.5, 4, { rx: Math.PI });
      g.ico(1.3, 0xff3a2a, 0, 63, 0);
      b.cyl(0.3, 12, 0x555555, 0, 50, 0, 6);
      for (let i = -3; i <= 3; i++) g.boxC(3.2, 4, 0.1, 0xffb347, i * 7, 10, 29.1);
      b.box(12, 12, 1, 0x050506, 0, 0.8, 29.2);
      break;
    }
    case "boat":
      radius = 16; height = 14; muzzle = 6;
      b.add(P.cone5, 0x2b2e35, 0, 1.2, -1, { rx: 0, sx: 10, sy: 5, sz: 36, rz: 0, ry: 0 });
      b.box(11, 3.2, 30, 0x2b2e35, 0, 0, 0);
      b.box(11.4, 0.7, 30.4, RED, 0, 2.8, 0);
      b.box(8, 5, 7, 0x4a4d56, 0, 3.4, 6);
      g.boxC(6, 1, 0.1, 0xffc65a, 0, 6.8, 9.55);
      b.cyl(0.9, 4.6, 0x1a1a1d, 0, 8.4, 6, 8);
      for (let i = 0; i < 3; i++) b.box(3.4, 2.6, 3.4, [0x6a5c3a, 0x4f6a3a, 0x6a3a3a][i], -2 + i * 2.2, 3.4, -6 - i * 3.2);
      b.cyl(0.25, 9, 0x666666, 0, 3.4, -11, 6);
      b.boxC(7, 0.2, 0.2, 0x666666, 3, 12.4, -11);
      b.boxC(1.1, 0.8, 0.1, RED, 0, 12.8, 12);
      break;
    case "crates":
      radius = 4; height = 4;
      for (let i = 0; i < 6; i++) {
        const x = (i % 3 - 1) * 2.4, y = Math.floor(i / 3) * 2.2 + (i === 5 ? 0 : 0);
        b.box(2.2, 2.1, 2.2, i % 2 ? 0x6a5230 : 0x57432a, x, 0.2 + y, (i % 2) * 0.6 - 0.3, { ry: i * 0.3 });
        b.boxC(2.3, 0.2, 2.3, 0xd2a63a, x, 1 + y, (i % 2) * 0.6 - 0.3);
      }
      b.boxC(1.2, 0.5, 0.1, RED, 0, 1.2, 1.4);
      break;
  }
  const root = m.out();
  const grp = new THREE.Group();
  grp.add(root);
  if (turretNode) grp.add(turretNode);
  if (dishNode) grp.add(dishNode);
  for (const e of extra) grp.add(e);
  return { group: grp, turret: turretNode, dish: dishNode, radius, height, muzzle };
}

function chimneySmoke(x: number, y: number, z: number): THREE.Object3D {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  o.userData.chimney = true;
  return o;
}
function tower(x: number, y: number, z: number): THREE.Object3D {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  o.userData.flakPoint = true;
  return o;
}

/** Charred remains swapped in when an estate is destroyed. */
export function makeRuin(radius: number): THREE.Group {
  const b = new GeoBuilder();
  b.jitter = 0.08;
  const r = radius;
  b.add(P.ico1, 0x15110f, 0, 0.1, 0, { sx: r * 2, sy: 1.4, sz: r * 2 });
  const n = 7 + Math.floor(r * 0.5);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU * 2.7, d = (i % 5) * r * 0.2;
    const s = 0.8 + ((i * 37) % 10) / 10 * Math.min(4, r * 0.18);
    b.add(P.box, i % 3 ? 0x2a2420 : 0x403229, Math.cos(a) * d, s * 0.35, Math.sin(a) * d, { sx: s * 1.4, sy: s * 0.9, sz: s * 1.1, ry: a, rz: ((i % 4) - 1.5) * 0.35, rx: ((i % 3) - 1) * 0.25 });
  }
  for (let i = 0; i < Math.min(6, 2 + Math.floor(r * 0.2)); i++) {
    const a = i * 1.9;
    b.add(P.cyl6, 0x1b1411, Math.cos(a) * r * 0.45, 1.6, Math.sin(a) * r * 0.45, { sx: 0.5, sy: 3 + (i % 3) * 1.4, sz: 0.5, rz: 0.5 * Math.sin(a * 3), rx: 0.4 * Math.cos(a) });
  }
  const grp = new THREE.Group();
  grp.add(b.build(litMat, false)!);
  return grp;
}

// ------------------------------------------------------------------ VILLAGE DEFENSES
export interface DefModel {
  group: THREE.Group;
  turret: THREE.Object3D | null;
  pitch: THREE.Object3D | null;
  orb: THREE.Mesh | null;
  height: number;
  muzzleY: number;
}
export function makeDefense(type: DefenseId, level: number): DefModel {
  const m = new M(0.04);
  const { b, g } = m;
  const gold = [0xc0c6ce, 0xffd24a, 0xff9ad5][Math.min(level - 1, 2)];
  b.cyl(6.4, 1.2, 0x9aa1ab, 0, -0.5, 0, 12);
  b.cyl(6.9, 0.5, 0x5a6068, 0, -0.5, 0, 12);
  for (let i = 0; i < 8; i++) b.box(1.4, 0.3, 0.6, level >= 3 ? 0xffd24a : 0xf2f2f2, Math.cos(i * TAU / 8) * 5.6, 0.7, Math.sin(i * TAU / 8) * 5.6, { ry: -i * TAU / 8 });
  let turret: THREE.Object3D | null = null, pitch: THREE.Object3D | null = null, orb: THREE.Mesh | null = null;
  let height = 6, muzzleY = 4;
  const sub = (fn: (sb: GeoBuilder) => void, x: number, y: number, z: number): THREE.Group => {
    const grp = new THREE.Group();
    const sb = new GeoBuilder();
    sb.jitter = 0.03;
    fn(sb);
    grp.add(sb.build(litMat, true)!);
    grp.position.set(x, y, z);
    return grp;
  };
  const cat = (x: number, y: number, z: number, s: number, col = 0x2b2d33) => {
    for (const e of [-1, 1]) b.cone(0.45 * s, 0.9 * s, col, x + e * 0.55 * s, y, z, 4);
  };
  switch (type) {
    case "flak":
      b.cyl(3.6, 2.4, 0x4a5568, 0, 0.7, 0, 8);
      b.cyl(2.9, 0.5, gold, 0, 3, 0, 8);
      turret = sub((sb) => {
        sb.cyl(1.5, 1.3, 0x2f3947, 0, 0, 0, 8);
        sb.boxC(2.6, 1.2, 2.4, 0x3d4a5c, 0, 1.2, 0);
        sb.cone(0.45, 0.9, 0xffd24a, -0.7, 2.2, 0.3, 4);
        sb.cone(0.45, 0.9, 0xffd24a, 0.7, 2.2, 0.3, 4);
      }, 0, 3.3, 0);
      pitch = sub((sb) => {
        for (let i = 0; i < Math.min(2, level) + (level >= 3 ? 1 : 0) + 1; i++) axisZ(sb, 0.2, 4.6, 0x15171c, (i - (Math.min(2, level) + (level >= 3 ? 1 : 0)) / 2) * 0.9, 0, -2.4, 6);
      }, 0, 1.2, -0.8);
      turret.add(pitch);
      height = 6; muzzleY = 4.8;
      break;
    case "rocketpod":
      b.box(6, 2, 6, 0x4a5568, 0, 0.7, 0);
      b.cyl(1.2, 1.2, gold, 0, 2.7, 0, 8);
      cat(0, 3.2, 2.8, 1.2, 0xff7a3d);
      turret = sub((sb) => {
        sb.boxC(2.4, 1.2, 2, 0x35404f, 0, 0.7, 0);
      }, 0, 3.4, 0);
      pitch = sub((sb) => {
        sb.boxC(4.4, 2.6, 4.2, 0x2f3947, 0, 0, 0);
        for (let i = 0; i < 6; i++) {
          const x = ((i % 3) - 1) * 1.3, y = Math.floor(i / 3) * 1.2 - 0.6;
          axisZ(sb, 0.46, 2.2, 0x15171c, x, y, -3, 8);
          sb.cone(0.36, 0.9, 0xff7a3d, x, y, -4.3, 6, { rx: -Math.PI / 2 });
        }
      }, 0, 1.4, -0.3);
      turret.add(pitch);
      height = 7; muzzleY = 5;
      break;
    case "tesla":
      b.cyl(3.2, 1.6, 0x4a5568, 0, 0.7, 0, 8);
      b.cyl(1.2, 8, 0x6c7a8f, 0, 2.2, 0, 8);
      for (let i = 0; i < 4; i++) b.add(P.torus, gold, 0, 3 + i * 1.8, 0, { rx: Math.PI / 2, sx: 4.2 - i * 0.55, sy: 4.2 - i * 0.55, sz: 4.2 - i * 0.55 });
      cat(0, 10.2, 0, 1.1, 0x6c7a8f);
      orb = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1), new THREE.MeshBasicMaterial({ color: 0x9fe8ff }));
      orb.position.y = 11.6;
      height = 13; muzzleY = 11.6;
      break;
    case "laser":
      b.cyl(3.4, 1.4, 0x4a5568, 0, 0.7, 0, 8);
      for (let i = 0; i < 5; i++) b.cyl(2.4 - i * 0.28, 3, i % 2 ? 0xf5f5f5 : 0xff4fa0, 0, 2 + i * 3, 0, 8);
      b.cyl(3.2, 0.8, gold, 0, 17, 0, 8);
      turret = sub((sb) => {
        sb.boxC(3.4, 2.2, 3.4, 0x2f3947, 0, 1.1, 0);
        axisZ(sb, 0.8, 3, 0x15171c, 0, 1.1, -2.4, 8);
      }, 0, 17.8, 0);
      g.ico(0.7, 0xff4fa0, 0, 18.9, -3.9);
      orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 1), new THREE.MeshBasicMaterial({ color: 0xff9ad5 }));
      orb.position.set(0, 0, -3.9);
      turret.add(orb);
      height = 22; muzzleY = 18.9;
      break;
    case "dome":
      b.cyl(3.6, 1.8, 0x4a5568, 0, 0.7, 0, 8);
      b.cone(2.2, 5, 0x6c7a8f, 0, 2.4, 0, 6);
      g.ico(1.5, 0x8fd0ff, 0, 8.5, 0, 1);
      cat(0, 9.8, 0, 1.2, 0x6c7a8f);
      b.add(P.torus, gold, 0, 8.5, 0, { sx: 5, sy: 5, sz: 5 });
      height = 11; muzzleY = 8.5;
      break;
    case "hangar":
      b.box(14, 5.5, 10, 0x4a5568, 0, 0.7, 0);
      b.add(P.cyl12, gold, 0, 6.2, 0, { rx: Math.PI / 2, sx: 14, sy: 10, sz: 5 });
      b.box(8, 4.5, 0.3, 0x1f2937, 0, 0.7, 5.1);
      g.boxC(10, 0.5, 0.1, 0xffc91f, 0, 6, 5.2);
      b.box(3, 0.4, 8, 0x8a8f98, 0, -0.3, 10);
      b.ico(1.1, 0xffc91f, 0, 7.8, 0, 0);
      cat(0, 9, 0, 1, 0xffc91f);
      height = 10; muzzleY = 6;
      break;
    case "repair":
      b.cyl(5.2, 0.5, 0x2d6a3d, 0, 0.5, 0, 12);
      b.boxC(1.4, 0.15, 4.4, 0xffffff, 0, 1.1, 0);
      b.boxC(4.4, 0.15, 1.4, 0xffffff, 0, 1.1, 0);
      b.box(2, 5, 2, 0x4a5568, 4.2, 0.7, -3);
      b.boxC(0.8, 0.8, 6, gold, 2.2, 5.9, -3);
      b.cyl(0.15, 3, 0x333333, -0.2, 3.6, -3, 6);
      g.ico(0.4, 0x7dff9a, 4.2, 6.1, -3);
      orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ color: 0x7dff9a }));
      orb.position.set(4.2, 6.9, -3);
      height = 8; muzzleY = 3;
      break;
    case "radar":
      b.cyl(3, 1.4, 0x4a5568, 0, 0.7, 0, 8);
      b.cyl(1, 11, 0xb9c0cc, 0, 2, 0, 8);
      b.cyl(1.8, 1, gold, 0, 12.5, 0, 8);
      cat(0, 13.2, 0, 1.2, 0xb79bff);
      turret = sub((sb) => {
        sb.add(P.cone8, 0xe8e0ff, 0, 1, 1.6, { rx: Math.PI / 2, sx: 7, sy: 2.6, sz: 7 });
        sb.ico(0.4, 0xb79bff, 0, 1, 2.8);
      }, 0, 13, 0);
      height = 17; muzzleY = 13;
      break;
  }
  const out = m.out();
  const grp = new THREE.Group();
  grp.add(out);
  if (turret) grp.add(turret);
  if (orb && type !== "laser") grp.add(orb);
  return { group: grp, turret, pitch, orb, height, muzzleY };
}

/** Energy dome shell (fresnel shader). */
export function makeDomeShell(radius: number): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { hit: { value: 0 }, t: { value: 0 }, col: { value: new THREE.Color(0x4aa8ff) } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float hit; uniform float t; uniform vec3 col; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ float f = pow(1.0-abs(dot(normalize(vN),normalize(vV))), 2.4);
        float hex = 0.5+0.5*sin(vP.x*0.55+t)*sin(vP.y*0.55-t*0.7)*sin(vP.z*0.55+t*0.4);
        float a = (f*(0.16+0.2*hex) + 0.012 + hit*0.45) * 0.8;
        gl_FragColor = vec4(mix(col, vec3(1.0), hit*0.7)*a, a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 28, 14, 0, TAU, 0, Math.PI / 2), mat);
  mesh.renderOrder = 8;
  return { mesh, mat };
}

// ------------------------------------------------------------------ POWER-UPS
export type PowerId = "shield" | "rapid" | "double" | "magnet" | "repair" | "rockets" | "bombs" | "nuke" | "coins" | "slow";
export const POWERS: Record<PowerId, { name: string; icon: string; color: number; dur: number }> = {
  shield: { name: "Aegis Shield", icon: "🛡️", color: 0x4aa8ff, dur: 14 },
  rapid: { name: "Rapid Fire", icon: "⚡", color: 0xffe14a, dur: 12 },
  double: { name: "Double Damage", icon: "💥", color: 0xff5a3a, dur: 14 },
  magnet: { name: "Coin Magnet", icon: "🧲", color: 0xff4fa0, dur: 18 },
  repair: { name: "Repair Kit", icon: "🔧", color: 0x6dff8a, dur: 0 },
  rockets: { name: "Rocket Resupply", icon: "🚀", color: 0xff9a3a, dur: 0 },
  bombs: { name: "Bomb Pack", icon: "💣", color: 0x9aa4b8, dur: 0 },
  nuke: { name: "Smart Bomb", icon: "☢️", color: 0xb6ff3a, dur: 0 },
  coins: { name: "Coin Bag", icon: "💰", color: 0xffd24a, dur: 0 },
  slow: { name: "Zoomies (slow-mo foes)", icon: "⏱️", color: 0x9a7bff, dur: 9 },
};
export function makeCrate(kind: PowerId): THREE.Group {
  const col = POWERS[kind].color;
  const g = new THREE.Group();
  const b = new GeoBuilder();
  b.jitter = 0;
  b.boxC(2.4, 2.4, 2.4, 0x2a2e38, 0, 0, 0);
  b.boxC(2.6, 0.5, 2.6, col, 0, 1.1, 0);
  b.boxC(2.6, 0.5, 2.6, col, 0, -1.1, 0);
  b.ico(0.9, col, 0, 0, 1.25, 0);
  b.ico(0.9, col, 0, 0, -1.25, 0);
  g.add(b.build(litMat, false)!);
  const glow = new THREE.Mesh(new THREE.OctahedronGeometry(2.7, 0), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  g.add(glow);
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 1.4, 150, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  beam.position.y = 75;
  g.add(beam);
  return g;
}

// ------------------------------------------------------------------ PLAYER PLANE KIT
export interface PlaneKit {
  group: THREE.Group;
  shield: THREE.Mesh;
  shieldMat: THREE.MeshBasicMaterial;
  setLevels(l: { guns: number; rocketbay: number; armor: number; engine: number; bombbay: number }): void;
}
export function makePlaneKit(plane: PlaneModel): PlaneKit {
  const group = new THREE.Group();
  plane.group.add(group);
  const shieldMat = new THREE.MeshBasicMaterial({ color: 0x4aa8ff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const shield = new THREE.Mesh(new THREE.IcosahedronGeometry(7.2, 1), shieldMat);
  shield.visible = false;
  plane.group.add(shield);
  let built = "";
  return {
    group, shield, shieldMat,
    setLevels(l) {
      const key = `${l.guns}${l.rocketbay}${l.armor}${l.engine}${l.bombbay}`;
      if (key === built) return;
      built = key;
      while (group.children.length) {
        const c = group.children.pop()!;
        (c as THREE.Mesh).geometry?.dispose();
      }
      const b = new GeoBuilder();
      b.jitter = 0.03;
      const tubes = Math.min(4, 1 + Math.floor(l.rocketbay / 1.5));
      if (l.rocketbay > 0)
        for (const s of [-1, 1]) {
          b.cyl(0.4, 0.2, 0x2b2d33, s * 3.2, -0.9, -0.5, 6);
          for (let i = 0; i < tubes; i++) {
            const o = (i - (tubes - 1) / 2) * 0.55;
            b.add(P.cyl6, 0x3a3f4a, s * 3.2 + o * 0.7, -1.2, -0.7, { rx: Math.PI / 2, sx: 0.46, sy: 2.4, sz: 0.46 });
            b.cone(0.22, 0.7, 0xff7a3d, s * 3.2 + o * 0.7, -1.2, -2.2, 6, { rx: -Math.PI / 2 });
          }
        }
      if (l.guns > 0)
        for (const s of [-1, 1]) {
          b.add(P.cyl6, 0x1b1d22, s * 1.7, 0.2, -2.6, { rx: Math.PI / 2, sx: 0.28, sy: 2.6, sz: 0.28 });
          if (l.guns >= 3) b.add(P.cyl6, 0x1b1d22, s * 2.4, 0.9, -2.2, { rx: Math.PI / 2, sx: 0.28, sy: 2.2, sz: 0.28 });
        }
      if (l.armor >= 2) for (const s of [-1, 1]) b.boxC(0.12, 1.2, 3, 0xc0c6ce, s * 0.95, 0.1, 0.6);
      if (l.armor >= 4) b.boxC(1.6, 0.14, 2.2, 0xc0c6ce, 0, 1.3, 0.9);
      if (l.engine >= 2) b.cone(0.5, 0.9, 0xffd24a, 0, 0, -3.5, 8, { rx: -Math.PI / 2 });
      if (l.engine >= 4) for (const s of [-1, 1]) b.add(P.cyl6, 0xff7a1a, s * 0.7, -0.2, 2.9, { rx: Math.PI / 2, sx: 0.4, sy: 1.4, sz: 0.4 });
      if (l.bombbay > 0) for (let i = 0; i < Math.min(4, l.bombbay + 1); i++) b.add(P.ico0, 0x2a2d35, (i - 1.5) * 0.45, -1.35, 0.8, { sx: 0.4, sy: 0.4, sz: 1 });
      const mesh = b.build(litMat, true);
      if (mesh) group.add(mesh);
    },
  };
}
