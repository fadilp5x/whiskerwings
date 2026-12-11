import * as THREE from "three";
import { GeoBuilder, PRIM as P } from "./geo";
import { Particles } from "./particles";
import { TAU, clamp, damp, mulberry32, pick, rand, wrapAngle } from "./noise";
import { LAKE, PASTURE, ROADS, VILLAGE_R, groundAt, heightAt, type V2 } from "./terrain";

const vc = new THREE.MeshLambertMaterial({ vertexColors: true });
const lampBasic = new THREE.MeshBasicMaterial({ vertexColors: true });

class Path {
  cum: number[] = [0];
  len = 0;
  constructor(public pts: V2[], public closed: boolean) {
    const n = pts.length;
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      this.len += Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.cum.push(this.len);
    }
  }
  sample(s: number, out: { x: number; z: number; dx: number; dz: number }) {
    if (this.closed) s = ((s % this.len) + this.len) % this.len;
    else s = clamp(s, 0, this.len);
    let i = 0;
    while (i < this.cum.length - 2 && this.cum[i + 1] < s) i++;
    const a = this.pts[i], b = this.pts[(i + 1) % this.pts.length];
    const l = this.cum[i + 1] - this.cum[i] || 1;
    const t = (s - this.cum[i]) / l;
    out.x = a[0] + (b[0] - a[0]) * t;
    out.z = a[1] + (b[1] - a[1]) * t;
    out.dx = (b[0] - a[0]) / l;
    out.dz = (b[1] - a[1]) / l;
  }
}

interface Car {
  g: THREE.Group; axles: THREE.Object3D[]; path: Path; s: number; dir: number; v: number; heading: number;
  honkCd: number; bus: boolean;
}
interface Walker {
  g: THREE.Group; cx: number; cz: number; r: number; tx: number; tz: number; wait: number; phase: number;
}
interface Animal {
  g: THREE.Group; legs: THREE.Group[]; tail?: THREE.Group; cx: number; cz: number; r: number; tx: number; tz: number;
  wait: number; speed: number; heading: number; phase: number; moving: boolean; swim: boolean; baseY: number; run: boolean;
}
interface Bird { g: THREE.Group; wings: THREE.Object3D[]; cx: number; cz: number; R: number; w: number; ph: number; h: number; fl: number }
interface Boat { g: THREE.Group; cx: number; cz: number; R: number; w: number; ph: number; wake: number }
export interface Balloon { g: THREE.Group; base: THREE.Vector3; ph: number; r: number; pos: THREE.Vector3 }

const tmp = { x: 0, z: 0, dx: 0, dz: 0 };

function carMesh(color: number, kind: "car" | "van" | "bus") {
  const g = new THREE.Group();
  const b = new GeoBuilder();
  b.jitter = 0.03;
  let L = 4.2, W = 2.0;
  const glass = 0x8fc5e8;
  if (kind === "car") {
    b.box(W, 0.9, L, color, 0, 0.35, 0);
    b.box(1.8, 0.75, 2.1, glass, 0, 1.2, -0.2);
    b.box(1.9, 0.14, 2.3, color, 0, 1.92, -0.2);
  } else if (kind === "van") {
    L = 5; b.box(W, 1.1, L, color, 0, 0.35, 0);
    b.box(1.9, 1.0, 3.2, 0xffffff, 0, 1.4, -0.6);
    b.box(1.8, 0.7, 1.0, glass, 0, 1.5, 1.2);
  } else {
    L = 10; W = 2.6;
    b.box(W, 2.6, L, color, 0, 0.45, 0);
    b.box(W + 0.05, 0.9, L - 0.8, glass, 0, 1.6, 0);
    b.box(W + 0.1, 0.25, L + 0.1, 0xffffff, 0, 3.0, 0);
  }
  g.add(b.build(vc, true)!);
  const lb = new GeoBuilder();
  lb.jitter = 0;
  for (const s of [-1, 1]) {
    lb.boxC(0.4, 0.28, 0.1, 0xfff2b0, s * (W / 2 - 0.4), 0.85, L / 2 + 0.02);
    lb.boxC(0.4, 0.22, 0.1, 0xff3030, s * (W / 2 - 0.4), 0.85, -L / 2 - 0.02);
  }
  g.add(lb.build(lampBasic, false)!);
  const axles: THREE.Object3D[] = [];
  const wz = kind === "bus" ? [3.3, -3.3] : [L * 0.32, -L * 0.32];
  for (const z of wz) {
    const ax = new THREE.Group();
    ax.position.set(0, 0.42, z);
    const wb = new GeoBuilder();
    wb.jitter = 0;
    for (const s of [-1, 1]) {
      wb.add(P.cyl8, 0x222326, s * (W / 2 - 0.02), 0, 0, { rz: Math.PI / 2, sx: 0.84, sy: 0.3, sz: 0.84 });
      wb.add(P.cyl6, 0xcfd3d8, s * (W / 2 + 0.1), 0, 0, { rz: Math.PI / 2, sx: 0.4, sy: 0.08, sz: 0.4 });
    }
    ax.add(wb.build(vc, false)!);
    g.add(ax);
    axles.push(ax);
  }
  return g;
}

function personMesh(rng: () => number) {
  const b = new GeoBuilder();
  const shirt = pick(rng, [0xe8453c, 0x4f9bd9, 0xf2c14e, 0x7bc24f, 0xba68c8, 0xff8a3d, 0xffffff]);
  const pants = pick(rng, [0x334155, 0x6b4a2b, 0x2e5d8a, 0x555555]);
  const skin = pick(rng, [0xf1c9a5, 0xd9a577, 0x9a6a46, 0x6b4a33]);
  b.box(0.22, 0.85, 0.26, pants, -0.14, 0, 0);
  b.box(0.22, 0.85, 0.26, pants, 0.14, 0, 0);
  b.box(0.56, 0.75, 0.34, shirt, 0, 0.85, 0);
  b.box(0.14, 0.7, 0.16, shirt, -0.36, 0.85, 0);
  b.box(0.14, 0.7, 0.16, shirt, 0.36, 0.85, 0);
  b.ico(0.38, skin, 0, 1.8, 0, 0);
  if (rng() < 0.5) b.cone(0.3, 0.3, pick(rng, [0xc9553d, 0x2e9ca6, 0xf2c14e]), 0, 1.95, 0, 6);
  const g = new THREE.Group();
  g.add(b.build(vc, true)!);
  return g;
}

type AnimalKind = "sheep" | "cow" | "pig" | "deer" | "dog" | "duck";
function animalMesh(kind: AnimalKind, rng: () => number) {
  const g = new THREE.Group();
  const b = new GeoBuilder();
  let legCol = 0x444444, legT = 1.0, legLen = 0.7, lx = 0.4, lz = 0.7, legW = 0.18;
  let tail = false;
  switch (kind) {
    case "sheep": {
      b.add(P.ico1, 0xf7f3ea, 0, 1.0, 0, { sx: 1.5, sy: 1.25, sz: 2.0 });
      b.add(P.ico0, 0xf7f3ea, 0, 1.25, 0.6, { sx: 1.2, sy: 1.0, sz: 1.0 });
      b.box(0.5, 0.55, 0.7, 0x3b3b3f, 0, 1.0, 1.1);
      b.cone(0.12, 0.3, 0x3b3b3f, -0.3, 1.5, 1.1, 4, { rz: 0.9 });
      b.cone(0.12, 0.3, 0x3b3b3f, 0.3, 1.5, 1.1, 4, { rz: -0.9 });
      legT = 0.7; legLen = 0.7; legCol = 0x3b3b3f; break;
    }
    case "cow": {
      const c = rng() < 0.3 ? 0x8a5a3b : 0xffffff;
      b.box(1.5, 1.3, 3.0, c, 0, 1.0, 0);
      b.box(0.9, 0.9, 1.0, c, 0, 1.55, 1.9);
      b.box(0.75, 0.45, 0.35, 0xf2a6b5, 0, 1.55, 2.5);
      b.cone(0.1, 0.4, 0xf4ead2, -0.4, 2.4, 1.8, 4, { rz: 0.8 });
      b.cone(0.1, 0.4, 0xf4ead2, 0.4, 2.4, 1.8, 4, { rz: -0.8 });
      if (c === 0xffffff) { b.box(0.9, 0.2, 1.0, 0x222222, 0.2, 2.2, 0.3); b.box(0.2, 1.0, 1.1, 0x222222, 0.76, 1.2, -0.5); b.box(0.2, 0.8, 0.9, 0x222222, -0.76, 1.4, 0.4); }
      legT = 1.0; legLen = 1.0; lx = 0.55; lz = 1.0; legW = 0.28; legCol = 0xe8e0d0; tail = true; break;
    }
    case "pig": {
      b.add(P.ico1, 0xf5a9b8, 0, 0.9, 0, { sx: 1.3, sy: 1.1, sz: 1.9 });
      b.add(P.ico0, 0xf5a9b8, 0, 1.0, 1.0, { sx: 0.9, sy: 0.85, sz: 0.8 });
      b.box(0.5, 0.38, 0.25, 0xe88aa0, 0, 0.9, 1.45);
      b.cone(0.18, 0.3, 0xe88aa0, -0.3, 1.55, 0.95, 4, { rz: 0.5 });
      b.cone(0.18, 0.3, 0xe88aa0, 0.3, 1.55, 0.95, 4, { rz: -0.5 });
      legT = 0.6; legLen = 0.6; lx = 0.35; lz = 0.6; legCol = 0xe88aa0; break;
    }
    case "deer": {
      b.add(P.ico1, 0xb98150, 0, 1.7, 0, { sx: 1.0, sy: 1.1, sz: 2.2 });
      b.box(0.35, 1.0, 0.4, 0xb98150, 0, 1.9, 1.1, { rx: -0.4 });
      b.box(0.4, 0.4, 0.7, 0xb98150, 0, 2.8, 1.5);
      b.box(0.15, 0.15, 0.2, 0x222222, 0, 2.85, 1.9);
      for (const s of [-1, 1]) {
        b.boxC(0.06, 0.8, 0.06, 0x6b4a2b, s * 0.2, 3.4, 1.3, { rz: -s * 0.4 });
        b.boxC(0.06, 0.4, 0.06, 0x6b4a2b, s * 0.45, 3.5, 1.3, { rz: s * 0.5 });
        b.cone(0.12, 0.35, 0xb98150, s * 0.22, 3.0, 1.2, 4);
      }
      b.ico(0.3, 0xffffff, 0, 1.9, -1.1, 0);
      legT = 1.2; legLen = 1.3; lx = 0.3; lz = 0.8; legW = 0.14; legCol = 0x8a5a33; break;
    }
    case "dog": {
      const c = pick(rng, [0xa86a3b, 0xe8d2a0, 0x3b3b3f]);
      b.box(0.55, 0.55, 1.2, c, 0, 0.45, 0);
      b.box(0.45, 0.45, 0.5, c, 0, 0.85, 0.75);
      b.box(0.22, 0.2, 0.25, 0x222222, 0, 0.9, 1.1);
      b.box(0.14, 0.3, 0.12, 0x6b4a2b, -0.2, 0.95, 0.65); b.box(0.14, 0.3, 0.12, 0x6b4a2b, 0.2, 0.95, 0.65);
      legT = 0.5; legLen = 0.5; lx = 0.2; lz = 0.4; legW = 0.12; legCol = c; tail = true; break;
    }
    case "duck": {
      b.add(P.ico1, 0xf4f0e6, 0, 0.35, 0, { sx: 0.7, sy: 0.55, sz: 1.0 });
      b.ico(0.22, 0x2e7d4f, 0, 0.8, 0.45, 0);
      b.box(0.2, 0.08, 0.25, 0xff9a1f, 0, 0.75, 0.7);
      b.add(P.cone4, 0xf4f0e6, 0, 0.5, -0.55, { rx: -1.3, sx: 0.3, sy: 0.45, sz: 0.15 });
      break;
    }
  }
  const legs: THREE.Group[] = [];
  if (kind !== "duck") {
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const lg = new THREE.Group();
        lg.position.set(sx * lx, legT, sz * lz);
        const lb = new GeoBuilder();
        lb.box(legW, legLen, legW, legCol, 0, -legLen, 0);
        lg.add(lb.build(vc, true)!);
        g.add(lg);
        legs.push(lg);
      }
  }
  g.add(b.build(vc, true)!);
  let tailG: THREE.Group | undefined;
  if (tail) {
    tailG = new THREE.Group();
    const tb = new GeoBuilder();
    tb.box(0.12, 0.6, 0.12, kind === "dog" ? 0x8a5a33 : 0x555555, 0, -0.5, 0, { rx: 0.2 });
    tailG.add(tb.build(vc, false)!);
    tailG.position.set(0, kind === "cow" ? 1.9 : 0.8, kind === "cow" ? -1.5 : -0.6);
    g.add(tailG);
  }
  return { g, legs, tail: tailG };
}

export class Life {
  group = new THREE.Group();
  balloons: Balloon[] = [];
  onHonk: (x: number, y: number, z: number) => void = () => {};
  private cars: Car[] = [];
  private walkers: Walker[] = [];
  private animals: Animal[] = [];
  private birds: Bird[] = [];
  private boats: Boat[] = [];
  private rng = mulberry32(777);
  private hoverFlame!: THREE.MeshBasicMaterial;

  constructor(private scene: THREE.Scene, private particles: Particles) {
    scene.add(this.group);
  }

  build() {
    this.buildCars();
    this.buildPeople();
    this.buildAnimals();
    this.buildBirds();
    this.buildBoats();
    this.buildBalloons();
  }

  private buildCars() {
    const rng = this.rng;
    const colors = [0xe8453c, 0x4f9bd9, 0xf2c14e, 0xffffff, 0x4c9a5f, 0x7c4a7c, 0xff8a3d, 0x2e9ca6, 0xf48fb1];
    const add = (pts: V2[], closed: boolean, count: number, speed: number, dir: number, busEvery = 0) => {
      const path = new Path(pts, closed);
      for (let i = 0; i < count; i++) {
        const bus = busEvery > 0 && i % busEvery === 0;
        const kind = bus ? "bus" : rng() < 0.22 ? "van" : "car";
        const g = carMesh(pick(rng, bus ? [0xf2c14e, 0x2e9ca6] : colors), kind);
        this.group.add(g);
        const axles = g.children.filter((c) => c.type === "Group");
        this.cars.push({
          g, axles, path, dir, v: speed * (bus ? 0.8 : 1), heading: 0, honkCd: rng() * 5, bus,
          s: closed ? (i / count) * path.len : ((i + 0.5) / count) * path.len * (dir > 0 ? 1 : 1),
        });
      }
    };
    add(ROADS.ring, true, 8, 11, 1, 4);
    add(ROADS.ring, true, 6, 9, -1);
    add(ROADS.eastWest, false, 3, 9, 1);
    add(ROADS.eastWest, false, 3, 9, -1);
    add(ROADS.northSouth, false, 3, 9, 1, 3);
    add(ROADS.northSouth, false, 3, 9, -1);
    add(ROADS.toAirfield, false, 2, 10, 1);
    add(ROADS.toLake, false, 3, 12, 1);
    add(ROADS.toLake, false, 2, 12, -1);
    add(ROADS.toFarm, false, 2, 10, 1);
    add(ROADS.toLuckyCat, false, 2, 10, -1);
  }

  private buildPeople() {
    const rng = this.rng;
    const spots: [number, number, number, number][] = [[0, 0, 40, 14], [60, 60, 16, 3], [-60, -60, 16, 3], [-60, 60, 16, 3], [60, -60, 16, 3], [44, 84, 22, 4]];
    for (const [cx, cz, r, n] of spots)
      for (let i = 0; i < n; i++) {
        const g = personMesh(rng);
        const a = rng() * TAU, d = rng() * r;
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        g.position.set(x, groundAt(x, z), z);
        this.group.add(g);
        this.walkers.push({ g, cx, cz, r, tx: x, tz: z, wait: rng() * 4, phase: rng() * 10 });
      }
  }

  private buildAnimals() {
    const rng = this.rng;
    const mk = (kind: AnimalKind, cx: number, cz: number, r: number, speed: number, swim = false) => {
      const a = rng() * TAU, d = Math.sqrt(rng()) * r;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const { g, legs, tail } = animalMesh(kind, rng);
      const sc = kind === "duck" ? 1.2 : 1;
      g.scale.setScalar(sc);
      this.group.add(g);
      this.animals.push({ g, legs, tail, cx, cz, r, tx: x, tz: z, wait: rng() * 5, speed, heading: rng() * TAU, phase: rng() * 10, moving: false, swim, baseY: 0, run: kind === "deer" || kind === "dog" });
      g.position.set(x, swim ? 0.1 : groundAt(x, z), z);
    };
    for (let i = 0; i < 24; i++) mk("sheep", PASTURE.x, PASTURE.z, 125, 1.1);
    for (let i = 0; i < 10; i++) mk("cow", PASTURE.x - 20, PASTURE.z + 20, 110, 0.9);
    for (let i = 0; i < 6; i++) mk("pig", PASTURE.x + 45, PASTURE.z - 70, 24, 1.3);
    for (let i = 0; i < 4; i++) mk("dog", 0, 0, 40, 3.2);
    for (let i = 0; i < 12; i++) mk("duck", LAKE.x, LAKE.z, 75, 1.2, true);
    // deer in forests
    let placed = 0, tries = 0;
    while (placed < 8 && tries++ < 400) {
      const a = rng() * TAU, d = 350 + rng() * 800;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const h = heightAt(x, z);
      if (h < 8 || h > 70 || Math.hypot(x - PASTURE.x, z - PASTURE.z) < 180) continue;
      for (let k = 0; k < (placed % 2 ? 1 : 2); k++) { mk("deer", x, z, 30, 2.2); placed++; }
    }
  }

  private buildBirds() {
    const rng = this.rng;
    const bb = new GeoBuilder();
    bb.add(P.ico0, 0xffffff, 0, 0, 0, { sx: 0.7, sy: 0.6, sz: 1.8 });
    bb.ico(0.22, 0xffffff, 0, 0.1, -0.9, 0);
    bb.box(0.08, 0.08, 0.3, 0xffa51f, 0, 0.05, -1.15);
    bb.add(P.cone4, 0xdddddd, 0, 0, 1.0, { rx: 1.57, sx: 0.4, sy: 0.6, sz: 0.1 });
    const body = bb.build(vc, true)!;
    const wb = new GeoBuilder();
    wb.box(1.6, 0.06, 0.9, 0xffffff, 0.8, 0, 0);
    wb.box(0.7, 0.07, 0.6, 0x555a63, 1.7, 0, 0.1);
    const wingR = wb.build(vc, true)!;
    const flocks: [number, number, number, number, number][] = [
      [560, -330, 110, 55, 9], [0, 0, 230, 105, 9], [900, 120, 160, 70, 8], [-600, 480, 150, 75, 7], [-300, -500, 200, 140, 6],
    ];
    for (const [cx, cz, R, h, n] of flocks)
      for (let i = 0; i < n; i++) {
        const g = new THREE.Group();
        g.add(body.clone());
        const wl = new THREE.Group(), wr = new THREE.Group();
        const mr = wingR.clone();
        const ml = wingR.clone();
        ml.scale.x = -1;
        wr.add(mr); wl.add(ml);
        wr.position.x = 0.2; wl.position.x = -0.2;
        g.add(wl, wr);
        g.scale.setScalar(1.3);
        this.group.add(g);
        this.birds.push({ g, wings: [wl, wr], cx, cz, R: R * (0.85 + rng() * 0.3), w: (0.12 + rng() * 0.04) * (rng() < 0.5 ? 1 : 1), ph: rng() * TAU, h: h + rng() * 20, fl: 5 + rng() * 3 });
      }
  }

  private buildBoats() {
    const rng = this.rng;
    const mk = (cx: number, cz: number, R: number) => {
      const b = new GeoBuilder();
      const col = pick(rng, [0xe8453c, 0x2e9ca6, 0xf2c14e, 0x7c4a7c]);
      b.box(2.2, 0.9, 6, 0xffffff, 0, 0, 0);
      b.box(2.3, 0.3, 6.1, col, 0, 0.9, 0);
      b.cone(1.1, 2, 0xffffff, 0, 0, -3.8, 4, { rx: -Math.PI / 2 });
      b.cyl(0.08, 8, 0x6b4a2b, 0, 0.9, -0.3, 6);
      b.add(P.cyl3, 0xffffff, 0, 5, 0.2, { rx: -Math.PI / 2, ry: Math.PI / 2, sx: 4.2, sy: 0.1, sz: 8 });
      b.add(P.cyl3, col, 0, 4.2, -1.0, { rx: -Math.PI / 2, ry: Math.PI / 2, sx: 2.2, sy: 0.1, sz: 4.5 });
      const g = new THREE.Group();
      g.add(b.build(vc, true)!);
      this.group.add(g);
      this.boats.push({ g, cx, cz, R, w: 0.5 / R * 6, ph: rng() * TAU, wake: 0 });
    };
    mk(LAKE.x, LAKE.z, 55);
    mk(LAKE.x + 10, LAKE.z - 10, 30);
    let n = 0, tries = 0;
    while (n < 4 && tries++ < 600) {
      const a = rng() * TAU, d = 1150 + rng() * 350;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      let ok = true;
      for (let k = 0; k < 12; k++) if (heightAt(x + Math.cos(k * 0.52) * 60, z + Math.sin(k * 0.52) * 60) > -4) { ok = false; break; }
      if (ok) { mk(x, z, 60); n++; }
    }
  }

  private buildBalloons() {
    const rng = this.rng;
    const cols = [[0xe8453c, 0xfff4d6], [0x2e9ca6, 0xf2c14e], [0x7c4a7c, 0xffd1dc], [0x4f7ac7, 0xffffff], [0xff8a3d, 0xfff4d6]];
    const pts: THREE.Vector2[] = [[2.2, 0], [4.5, 2], [7.2, 5], [9, 9.5], [8.6, 14], [6.2, 19], [3, 22.5], [0.01, 24]].map(([x, y]) => new THREE.Vector2(x, y));
    this.hoverFlame = new THREE.MeshBasicMaterial({ color: 0xffa030 });
    const spots: [number, number, number][] = [[120, 80, 110], [-250, -180, 150], [420, 380, 130], [-80, 400, 120], [650, -150, 170]];
    spots.forEach(([x, z, y], i) => {
      const [c1, c2] = cols[i % cols.length];
      const b = new GeoBuilder();
      b.jitter = 0.03;
      for (let k = 0; k < 8; k++) {
        const lg = new THREE.LatheGeometry(pts, 3, (k / 8) * TAU, TAU / 8);
        b.add(lg, k % 2 ? c1 : c2, 0, 0, 0);
        lg.dispose();
      }
      b.box(2.6, 1.7, 2.6, 0x9a6a3b, 0, -5.2, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.boxC(0.08, 3.4, 0.08, 0x5a3a22, sx * 1.1, -2.2, sz * 1.1, { rz: sx * 0.2, rx: -sz * 0.2 });
      const g = new THREE.Group();
      g.add(b.build(vc, true)!);
      const fl = new THREE.Mesh(P.ico0, this.hoverFlame);
      fl.scale.set(0.8, 1.4, 0.8);
      fl.position.y = -0.3;
      g.add(fl);
      g.scale.setScalar(1.3);
      const base = new THREE.Vector3(x, y, z);
      g.position.copy(base);
      this.group.add(g);
      this.balloons.push({ g, base, ph: rng() * TAU, r: 70 + rng() * 80, pos: g.position });
    });
  }

  update(dt: number, t: number, focus: THREE.Vector3, nightF: number) {
    // ---- cars
    for (const c of this.cars) {
      c.s += c.v * c.dir * dt;
      if (!c.path.closed) {
        if (c.s > c.path.len) { c.s = c.path.len; c.dir = -1; }
        if (c.s < 0) { c.s = 0; c.dir = 1; }
      }
      c.path.sample(c.s, tmp);
      const dx = tmp.dx * c.dir, dz = tmp.dz * c.dir;
      const off = c.bus ? 3.4 : 3.0;
      const x = tmp.x - dz * off, z = tmp.z + dx * off;
      const out = Math.hypot(x, z) > VILLAGE_R + 10 ? 0.6 : 0;
      const y = groundAt(x, z) + 0.42 + out;
      const target = Math.atan2(dx, dz);
      c.heading += wrapAngle(target - c.heading) * damp(8, dt);
      c.g.position.set(x, y, z);
      c.g.rotation.y = c.heading;
      c.g.visible = (x - focus.x) ** 2 + (z - focus.z) ** 2 < 900 * 900;
      for (const a of c.axles) a.rotation.x += (c.v / 0.42) * dt;
      c.honkCd -= dt;
      const d2 = (x - focus.x) ** 2 + (z - focus.z) ** 2;
      if (c.honkCd <= 0 && d2 < 55 * 55 && focus.y - y < 45 && focus.y - y > 0) {
        c.honkCd = 9 + Math.random() * 8;
        if (Math.random() < 0.6) this.onHonk(x, y, z);
      }
    }
    // ---- people
    for (const w of this.walkers) {
      w.g.visible = Math.abs(w.g.position.x - focus.x) < 500 && Math.abs(w.g.position.z - focus.z) < 500;
      const dx = w.tx - w.g.position.x, dz = w.tz - w.g.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.5) {
        w.wait -= dt;
        if (w.wait <= 0) {
          const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * w.r;
          w.tx = w.cx + Math.cos(a) * r; w.tz = w.cz + Math.sin(a) * r;
          w.wait = 1 + Math.random() * 5;
        }
        w.g.position.y = groundAt(w.g.position.x, w.g.position.z);
      } else {
        const sp = 1.3 * dt;
        w.g.position.x += (dx / d) * sp; w.g.position.z += (dz / d) * sp;
        w.g.rotation.y += wrapAngle(Math.atan2(dx, dz) - w.g.rotation.y) * damp(6, dt);
        w.phase += dt * 9;
        w.g.position.y = groundAt(w.g.position.x, w.g.position.z) + Math.abs(Math.sin(w.phase)) * 0.07;
        w.g.rotation.z = Math.sin(w.phase) * 0.05;
      }
    }
    // ---- animals
    for (const a of this.animals) {
      const px = a.g.position.x, pz = a.g.position.z;
      const far = Math.abs(px - focus.x) > 600 || Math.abs(pz - focus.z) > 600;
      a.g.visible = !far;
      if (far) continue;
      const dx = a.tx - px, dz = a.tz - pz;
      const d = Math.hypot(dx, dz);
      if (d < 1) {
        a.moving = false;
        a.wait -= dt;
        if (a.wait <= 0) {
          const ang = Math.random() * TAU, r = Math.sqrt(Math.random()) * a.r;
          a.tx = a.cx + Math.cos(ang) * r; a.tz = a.cz + Math.sin(ang) * r;
          if (a.swim && heightAt(a.tx, a.tz) > -2) { a.tx = a.cx; a.tz = a.cz; }
          a.wait = 2 + Math.random() * 8;
          a.moving = true;
          a.run = a.speed > 2 && Math.random() < 0.4;
        }
      } else if (a.moving || d > 1) {
        a.moving = true;
        const sp = a.speed * (a.run ? 2.2 : 1) * dt;
        a.heading += wrapAngle(Math.atan2(dx, dz) - a.heading) * damp(4, dt);
        a.g.position.x += Math.sin(a.heading) * sp;
        a.g.position.z += Math.cos(a.heading) * sp;
        a.phase += dt * a.speed * (a.run ? 6 : 3.2);
      }
      a.g.rotation.y = a.heading;
      if (a.swim) {
        a.g.position.y = 0.05 + Math.sin(t * 1.5 + a.phase) * 0.06;
        a.g.rotation.z = Math.sin(t * 1.3 + a.phase) * 0.04;
      } else {
        a.g.position.y = groundAt(a.g.position.x, a.g.position.z) + (a.moving ? Math.abs(Math.sin(a.phase)) * 0.05 : 0);
        const sw = a.moving ? 0.7 : 0;
        a.legs.forEach((l, i) => { l.rotation.x = Math.sin(a.phase + (i === 0 || i === 3 ? 0 : Math.PI)) * sw; });
      }
      if (a.tail) a.tail.rotation.z = Math.sin(t * 6 + a.phase) * 0.4;
    }
    // ---- birds
    for (const b of this.birds) {
      const th = b.ph + t * b.w;
      const x = b.cx + Math.cos(th) * b.R, z = b.cz + Math.sin(th) * b.R;
      const y = b.h + Math.sin(th * 2.3 + b.ph) * 5;
      b.g.position.set(x, y, z);
      b.g.visible = Math.abs(x - focus.x) < 900 && Math.abs(z - focus.z) < 900;
      b.g.rotation.set(0, Math.atan2(-Math.sin(th), Math.cos(th)) + Math.PI, 0);
      b.g.rotation.z = -0.25;
      const fl = Math.sin(t * b.fl + b.ph) * 0.6;
      b.wings[0].rotation.z = -fl; b.wings[1].rotation.z = fl;
    }
    // ---- boats
    for (const bo of this.boats) {
      const th = bo.ph + t * bo.w;
      const x = bo.cx + Math.cos(th) * bo.R, z = bo.cz + Math.sin(th) * bo.R;
      bo.g.position.set(x, 0.1 + Math.sin(t * 1.2 + bo.ph) * 0.12, z);
      bo.g.rotation.y = Math.PI - th;
      bo.g.rotation.z = Math.sin(t * 0.9 + bo.ph) * 0.05 + 0.08;
      bo.wake -= dt;
      if (bo.wake <= 0 && Math.abs(x - focus.x) < 500 && Math.abs(z - focus.z) < 500) {
        bo.wake = 0.12;
        this.particles.emit(x, 0.3, z, 0, 0.3, 0, 1.6, 1.6, 0.95, 1, 1, 0.6, 0, 0.2, 1.5);
      }
    }
    // ---- balloons
    this.hoverFlame.color.setRGB(1, 0.5 + Math.sin(t * 20) * 0.1, 0.15);
    for (const b of this.balloons) {
      const a = b.ph + t * 0.05;
      b.g.position.set(b.base.x + Math.cos(a) * b.r, b.base.y + Math.sin(t * 0.4 + b.ph) * 6, b.base.z + Math.sin(a) * b.r);
      b.g.rotation.y = t * 0.05;
    }
    void nightF;
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && m.geometry !== P.ico0) m.geometry.dispose();
    });
    this.scene.remove(this.group);
    void rand;
  }
}
