import { glowState } from "./glowState";
import * as THREE from "three";
import { GeoBuilder, PRIM as P } from "./geo";
import { Particles } from "./particles";
import { LAKE, LIGHTHOUSE_ISLE, LUCKY_CAT, PALM_ISLE, PASTURE, WINDMILL, groundAt, heightAt } from "./terrain";
import { TAU, mulberry32 } from "./noise";

interface Ring { g: THREE.Group; c: THREE.Vector3; n: THREE.Vector3; done: boolean; mat: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial }
interface Fish { m: THREE.Mesh; c: THREE.Vector3; taken: boolean; ph: number; yaw: number }

export const RING_R = 14;

export class Pickups {
  group = new THREE.Group();
  rings: Ring[] = [];
  fish: Fish[] = [];
  ringsDone = 0;
  fishDone = 0;
  private fishMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private geo = new THREE.TorusGeometry(RING_R, 1.2, 8, 28);
  private geoGlow = new THREE.TorusGeometry(RING_R, 2.6, 6, 28);
  private disposables: { dispose(): void }[] = [];

  constructor(private scene: THREE.Scene, private particles: Particles) {
    scene.add(this.group);
  }

  build() {
    const rng = mulberry32(4242);
    const specials: [number, number, number, number][] = [
      [-690, 0, 42, Math.PI / 2],
      [0, 0, 34, 0],
      [170, 0, 24, Math.PI / 2],
      [LAKE.x, LAKE.z, 14, 0.6],
      [LIGHTHOUSE_ISLE.x, LIGHTHOUSE_ISLE.z, 80, Math.PI / 2],
      [LUCKY_CAT.x, LUCKY_CAT.z, 55, 0.9],
      [WINDMILL.x, WINDMILL.z, 42, 0],
      [PASTURE.x, PASTURE.z, 26, Math.PI / 2],
      [0, -650, 160, 0],
      [PALM_ISLE.x, PALM_ISLE.z, 28, 1.2],
      [0, -170, 30, Math.PI / 2],
      [-170, 0, 22, Math.PI / 2],
    ];
    const list = specials.map(([x, z, dy, th]) => ({ x, z, y: Math.max(heightAt(x, z), 0) + dy, th }));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + 0.26;
      const d = 420 + rng() * 520;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const y = Math.max(groundAt(x, z), 0) + 35 + rng() * 55;
      list.push({ x, z, y, th: a + Math.PI / 2 + (rng() - 0.5) });
    }
    for (const r of list) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x7fc4b8, transparent: true, opacity: 0.7, fog: false });
      const glow = new THREE.MeshBasicMaterial({ color: 0x9fe6d8, transparent: true, opacity: 0.1, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
      const g = new THREE.Group();
      g.add(new THREE.Mesh(this.geo, mat), new THREE.Mesh(this.geoGlow, glow));
      g.position.set(r.x, r.y, r.z);
      g.rotation.y = r.th;
      this.group.add(g);
      const n = new THREE.Vector3(Math.sin(r.th), 0, Math.cos(r.th));
      this.rings.push({ g, c: g.position, n, done: false, mat, glow });
      this.disposables.push(mat, glow);
    }

    // fish
    const fb = new GeoBuilder();
    fb.add(P.ico0, 0x6fd3f0, 0, 0, 0, { sx: 1.8, sy: 2, sz: 4.6 });
    fb.add(P.cone4, 0x3aa8d8, 0, 0, 2.9, { rx: Math.PI / 2, sx: 2.2, sy: 2.2, sz: 0.4 });
    fb.add(P.cone4, 0xffb74d, 0, 1.2, 0, { sx: 0.3, sy: 1.2, sz: 1.8 });
    fb.ico(0.35, 0xffffff, 0.8, 0.3, -1.6, 0);
    fb.ico(0.35, 0xffffff, -0.8, 0.3, -1.6, 0);
    fb.ico(0.18, 0x111111, 0.95, 0.3, -1.7, 0);
    fb.ico(0.18, 0x111111, -0.95, 0.3, -1.7, 0);
    const proto = fb.build(this.fishMat, false)!;
    const place = (x: number, z: number, y: number) => {
      const m = proto.clone();
      m.position.set(x, y, z);
      this.group.add(m);
      this.fish.push({ m, c: m.position, taken: false, ph: rng() * TAU, yaw: rng() * TAU });
    };
    for (let i = 0; i < 14; i++) {
      const a = rng() * TAU, d = 15 + rng() * 90;
      place(LAKE.x + Math.cos(a) * d, LAKE.z + Math.sin(a) * d, 5 + rng() * 9);
    }
    let n = 0, tries = 0;
    while (n < 10 && tries++ < 500) {
      const a = rng() * TAU, d = 1000 + rng() * 380;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (heightAt(x, z) < -3) { place(x, z, 6 + rng() * 14); n++; }
    }
    n = 0; tries = 0;
    while (n < 16 && tries++ < 800) {
      const a = rng() * TAU, d = 80 + rng() * 800;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const h = heightAt(x, z);
      if (h < 3) continue;
      place(x, z, h + 14 + rng() * 40);
      n++;
    }
    proto.geometry.dispose();
  }

  private nearestRingObj(p: THREE.Vector3) {
    let best: Ring | null = null, bd = Infinity;
    for (const r of this.rings) {
      if (r.done) continue;
      const d = r.c.distanceToSquared(p);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }

  nearestRing(p: THREE.Vector3) {
    let best: Ring | null = null, bd = Infinity;
    for (const r of this.rings) {
      if (r.done) continue;
      const d = r.c.distanceToSquared(p);
      if (d < bd) { bd = d; best = r; }
    }
    return best ? { pos: best.c, dist: Math.sqrt(bd) } : null;
  }

  update(dt: number, t: number, p: THREE.Vector3, prev: THREE.Vector3, cb: { ring(i: number, total: number): void; fish(count: number): void; allRings(): void }) {
    void dt;
    const tmp = new THREE.Vector3();
    const next = this.nearestRingObj(p);
    this.rings.forEach((r, i) => {
      const isNext = r === next;
      const s = 1 + Math.sin(t * (isNext ? 4 : 2) + i) * (isNext ? 0.05 : 0.02);
      r.g.scale.setScalar(s);
      if (r.done) return;
      // next ring = warm gold beacon, the rest stay calm muted teal
      r.mat.color.setHex(isNext ? 0xffc83a : 0x7fc4b8);
      r.mat.opacity = isNext ? 0.95 : 0.55;
      r.glow.color.setHex(isNext ? 0xffe08a : 0x9fe6d8);
      r.glow.opacity = (isNext ? 0.22 + 0.1 * Math.sin(t * 4) : 0.07) * glowState.k;
      const s1 = tmp.copy(p).sub(r.c).dot(r.n);
      const s0 = new THREE.Vector3().copy(prev).sub(r.c).dot(r.n);
      if (s0 * s1 < 0) {
        const k = s0 / (s0 - s1);
        const cx = prev.x + (p.x - prev.x) * k - r.c.x;
        const cy = prev.y + (p.y - prev.y) * k - r.c.y;
        const cz = prev.z + (p.z - prev.z) * k - r.c.z;
        if (Math.hypot(cx, cy, cz) < RING_R + 2.5) {
          r.done = true;
          this.ringsDone++;
          r.mat.color.set(0xa8e6c4);
          r.mat.opacity = 0.18;
          r.glow.opacity = 0.03;
          this.particles.burst(r.c.x, r.c.y, r.c.z, 70, 26, 1.4, 2.2, 1, 0.82, 0.2, 4);
          cb.ring(this.ringsDone, this.rings.length);
          if (this.ringsDone >= this.rings.length) cb.allRings();
        }
      }
    });
    for (const f of this.fish) {
      if (f.taken) continue;
      f.m.position.y = f.c.y + Math.sin(t * 1.6 + f.ph) * 0.02;
      f.m.rotation.y = f.yaw + Math.sin(t * 0.8 + f.ph) * 0.4 + t * 0.3;
      f.m.rotation.z = Math.sin(t * 2.4 + f.ph) * 0.12;
      if (f.c.distanceToSquared(p) < 9 * 9) {
        f.taken = true;
        f.m.visible = false;
        this.fishDone++;
        this.particles.burst(f.c.x, f.c.y, f.c.z, 24, 14, 0.9, 1.6, 0.5, 0.9, 1, 3);
        cb.fish(this.fishDone);
      }
    }
  }

  /** After all rings are collected, make them available again. */
  resetRings() {
    this.ringsDone = 0;
    for (const r of this.rings) {
      r.done = false;
      r.mat.color.set(0xffc400);
      r.mat.opacity = 1;
      r.mat.transparent = false;
      r.glow.opacity = 0.18;
    }
  }

  dispose() {
    this.disposables.forEach((d) => d.dispose());
    this.geo.dispose();
    this.geoGlow.dispose();
    this.fishMat.dispose();
    this.scene.remove(this.group);
  }
}
