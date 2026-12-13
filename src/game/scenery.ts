import * as THREE from "three";
import { GeoBuilder } from "./geo";
import { heightAt } from "./terrain";

/**
 * Coastal scenery: a striped lighthouse that sweeps a beam at night, a little pier, bobbing sailboats and
 * buoys. Everything is found by scanning the coast so it always sits on real shore and open water.
 */

const TAU = Math.PI * 2;

interface Coast {
  x: number;
  z: number;
  /** unit vector pointing out to sea */
  nx: number;
  nz: number;
  h: number;
}

function scanCoast(): Coast[] {
  const out: Coast[] = [];
  for (let a = 0; a < TAU; a += TAU / 240) {
    const dx = Math.cos(a), dz = Math.sin(a);
    for (let r = 1500; r > 300; r -= 12) {
      const h = heightAt(dx * r, dz * r);
      const hIn = heightAt(dx * (r - 24), dz * (r - 24));
      if (h < -1.2 && hIn > 2.5) {
        out.push({ x: dx * (r - 24), z: dz * (r - 24), nx: dx, nz: dz, h: hIn });
        break;
      }
    }
  }
  return out;
}

export interface SceneryHooks {
  material: THREE.Material;
  group: THREE.Group;
  anim: ((dt: number, t: number) => void)[];
  addCollider: (x: number, z: number, r: number, top: number) => void;
  /** 0 = day, 1 = night; read each frame */
  night: () => number;
}

export function buildScenery(hk: SceneryHooks) {
  const coast = scanCoast().filter((c) => Math.hypot(c.x, c.z) > 420 && !(c.x > -760 && c.x < -240 && Math.abs(c.z) < 200));
  if (!coast.length) return;
  const pick = (f: (c: Coast) => number) => coast.reduce((b, c) => (f(c) > f(b) ? c : b), coast[0]);

  // lighthouse on the highest, most remote headland
  const lh = pick((c) => Math.min(c.h, 22) + Math.hypot(c.x, c.z) * 0.01);
  {
    const b = new GeoBuilder();
    const base = lh.h;
    b.cyl(7.5, 3, 0x8f8a84, 0, base - 2, 0, 8);
    for (let i = 0; i < 4; i++) {
      const r1 = 5.2 - i * 0.55;
      b.cyl(r1, 6, i % 2 ? 0xc43a2e : 0xf6f1e6, 0, base + i * 6, 0, 8);
    }
    b.cyl(5.2, 1.2, 0x30343c, 0, base + 24, 0, 8);
    b.cyl(2.6, 4, 0xfff2b0, 0, base + 25.2, 0, 8);
    b.cone(4.2, 4.2, 0xc43a2e, 0, base + 29.2, 0, 8);
    b.ico(0.7, 0xffd84a, 0, base + 33.4, 0);
    const tower = b.build(hk.material, true)!;
    tower.position.set(lh.x, 0, lh.z);
    hk.group.add(tower);
    hk.addCollider(lh.x, lh.z, 6, base + 34);

    // lamp + sweeping beam (visible at dusk and night)
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0 });
    const lamp = new THREE.Mesh(new THREE.IcosahedronGeometry(2.4, 0), lampMat);
    lamp.position.set(lh.x, base + 27.2, lh.z);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(new THREE.ConeGeometry(14, 190, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -95), beamMat);
    const pivot = new THREE.Group();
    pivot.position.copy(lamp.position);
    pivot.add(beam);
    hk.group.add(lamp, pivot);
    hk.anim.push((dt) => {
      const n = hk.night();
      lampMat.opacity = n;
      beamMat.opacity = n * 0.22;
      pivot.visible = n > 0.05;
      pivot.rotation.y += dt * 0.7;
    });

    // pier running out to sea
    const pb = new GeoBuilder();
    for (let i = 0; i < 9; i++) {
      pb.box(3.4, 0.5, 3, 0x8a5a34, 0, 1.2, i * 3.2);
      if (i % 2 === 0) {
        pb.cyl(0.35, 4, 0x5a3a20, -1.8, -1.5, i * 3.2, 6);
        pb.cyl(0.35, 4, 0x5a3a20, 1.8, -1.5, i * 3.2, 6);
      }
    }
    const pier = pb.build(hk.material, true)!;
    const ang = Math.atan2(lh.nx, lh.nz);
    pier.position.set(lh.x + lh.nx * 12, 0, lh.z + lh.nz * 12);
    pier.rotation.y = ang;
    hk.group.add(pier);
  }

  // sailboats and buoys on open water close to the coast
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const boats: THREE.Object3D[] = [];
  const sailColors = [0xffffff, 0xffe9a8, 0xf4b6b6, 0xbfe3ff];
  for (let k = 0, tries = 0; k < 7 && tries < 200; tries++) {
    const c = coast[Math.floor(rnd() * coast.length)];
    const d = 60 + rnd() * 160;
    const x = c.x + c.nx * d, z = c.z + c.nz * d;
    if (heightAt(x, z) > -6 || Math.hypot(x - lh.x, z - lh.z) < 30) continue;
    const b = new GeoBuilder();
    b.box(2.2, 0.9, 6, 0xf2efe6, 0, 0, 0);
    b.box(2.0, 0.4, 3.5, 0x2c6fb0, 0, 0.9, -0.4);
    b.cyl(0.12, 7.5, 0x6a4a2a, 0, 0.9, 0.4, 6);
    b.box(0.08, 5.6, 3.2, sailColors[k % sailColors.length], 0, 2.3, 1.8);
    b.box(0.08, 3.6, 2.0, 0xffffff, 0, 2.3, -1.4);
    const m = b.build(hk.material, true)!;
    const g = new THREE.Group();
    g.add(m);
    g.position.set(x, 0.1, z);
    g.rotation.y = rnd() * TAU;
    hk.group.add(g);
    boats.push(g);
    k++;
  }
  for (let k = 0, tries = 0; k < 10 && tries < 200; tries++) {
    const c = coast[Math.floor(rnd() * coast.length)];
    const d = 25 + rnd() * 50;
    const x = c.x + c.nx * d, z = c.z + c.nz * d;
    if (heightAt(x, z) > -2) continue;
    const b = new GeoBuilder();
    b.cyl(0.7, 1.4, 0xe0332a, 0, 0, 0, 8);
    b.cone(0.6, 0.9, 0xffffff, 0, 1.4, 0, 8);
    const m = b.build(hk.material, true)!;
    m.position.set(x, 0, z);
    hk.group.add(m);
    boats.push(m);
    k++;
  }
  hk.anim.push((_dt, t) => {
    boats.forEach((o, i) => {
      o.position.y = 0.1 + Math.sin(t * 1.3 + i * 1.7) * 0.28;
      o.rotation.z = Math.sin(t * 1.1 + i) * 0.05;
      o.rotation.x = Math.cos(t * 0.9 + i * 2) * 0.035;
    });
  });
}
