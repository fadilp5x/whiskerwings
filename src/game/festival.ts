import * as THREE from "three";
import { GeoBuilder, PRIM as P } from "./geo";
import { glowTexture } from "./lightcone";
import { glowState } from "./glowState";
import { mulberry32, TAU } from "./noise";
import { LAKE, VILLAGE_R, heightAt, inAirfield } from "./terrain";

export interface FestSite { x: number; z: number; top: number; r: number }

/** Flattest high shoulder of the mountains, 400-950 m from the village, away from the airfield, lake and stream. */
export function findFestSite(avoid: { x: number; z: number; r: number }[]): FestSite | null {
  let best: FestSite | null = null;
  let bestScore = -1e9;
  for (let rr = 420; rr <= 950; rr += 40)
    for (let a = 0; a < TAU; a += 0.07) {
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      if (inAirfield(x, z, 160) || Math.hypot(x - LAKE.x, z - LAKE.z) < 220) continue;
      if (avoid.some((v) => Math.hypot(x - v.x, z - v.z) < v.r)) continue;
      let mn = 1e9, mx = -1e9, sum = 0;
      for (let k = 0; k < 12; k++) {
        const h = heightAt(x + Math.cos((k / 12) * TAU) * 40, z + Math.sin((k / 12) * TAU) * 40);
        mn = Math.min(mn, h); mx = Math.max(mx, h); sum += h;
      }
      const c = heightAt(x, z);
      mn = Math.min(mn, c); mx = Math.max(mx, c);
      const mean = sum / 12;
      if (mean < 60 || mean > 150 || mx - mn > 24) continue;
      const score = -(mx - mn) * 2 + Math.min(mean, 120) * 0.35 - rr * 0.02;
      if (score > bestScore) { bestScore = score; best = { x, z, top: mx + 1.2, r: 40 }; }
    }
  return best;
}

interface Ctx {
  group: THREE.Group;
  anim: ((dt: number, t: number) => void)[];
  night: () => number;
  vcMat: THREE.Material;
  addCollider: (x: number, z: number, r: number, top: number) => void;
  dispose: { dispose(): void }[];
}

const WARM = [0xffb347, 0xff8a3d, 0xffd45e, 0xff6a4d];

export function buildFestival(site: FestSite, ctx: Ctx) {
  const rng = mulberry32(9090);
  const { x: cx, z: cz, top: Y } = site;
  const vx = -cx, vz = -cz, vl = Math.hypot(vx, vz) || 1;
  const fest = new THREE.Group();
  fest.position.set(cx, Y, cz);
  fest.rotation.y = Math.atan2(vx / vl, vz / vl); // local +z faces the village
  ctx.group.add(fest);

  const bulbMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const haloMat = new THREE.PointsMaterial({ map: glowTexture(), size: 7, sizeAttenuation: true, color: 0xffc070, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  ctx.dispose.push(bulbMat, haloMat);

  const stone = new GeoBuilder(), glow = new GeoBuilder();
  const halos: number[] = [];
  const halo = (x: number, y: number, z: number) => halos.push(x, y, z);

  // ---- terraced stone platform: walls reach down to the lowest ground so no gap shows ----
  let low = Y;
  for (let k = 0; k < 16; k++) low = Math.min(low, heightAt(cx + Math.cos((k / 16) * TAU) * 46, cz + Math.sin((k / 16) * TAU) * 46));
  const wallH = Y - low + 4;
  stone.cyl(46, wallH * 0.6, 0x8d8f96, 0, -wallH, 0, 12);
  stone.cyl(41.5, wallH, 0xa6a39b, 0, -wallH, 0, 12);
  stone.cyl(40, 0.5, 0xd8c9a8, 0, -0.5, 0, 12); // cobbled deck
  stone.cyl(38, 0.25, 0xcdbd98, 0, 0, 0, 12);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    stone.boxC(5.2, 1.0, 1.0, 0x9a968c, Math.cos(a) * 39.5, 0.5, Math.sin(a) * 39.5, { ry: -a + Math.PI / 2 });
  }

  // ---- giant wheel ----
  const R = 24, HUBY = R + 5;
  const wheelB = new GeoBuilder(), wheelGlow = new GeoBuilder();
  const SEG = 32;
  for (const zz of [-1.8, 1.8]) {
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * TAU;
      wheelB.boxC(TAU * R / SEG * 1.08, 0.7, 0.7, 0xf1ead8, Math.cos(a) * R, Math.sin(a) * R, zz, { rz: a + Math.PI / 2 });
      wheelGlow.ico(0.42, i % 2 ? 0xfff0b0 : 0xffb347, Math.cos(a) * (R + 0.5), Math.sin(a) * (R + 0.5), zz, 0);
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + 0.1;
      wheelB.boxC(R, 0.28, 0.28, 0xdad2c0, Math.cos(a) * R / 2, Math.sin(a) * R / 2, zz, { rz: a });
    }
  }
  for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; wheelB.boxC(0.4, 0.4, 3.6, 0xdad2c0, Math.cos(a) * R, Math.sin(a) * R, 0); }
  wheelB.cyl(2.2, 5.2, 0xe8453c, 0, 0, 0, 12, { rx: Math.PI / 2 });
  wheelB.ico(1.3, 0xffd45e, 0, 0, 3, 0);
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, HUBY, 0);
  const wm = wheelB.build(ctx.vcMat, true), wg = wheelGlow.build(bulbMat, false);
  if (wm) wheelGroup.add(wm);
  if (wg) wheelGroup.add(wg);
  // gondolas, kept upright by counter-rotating
  const gondolas: THREE.Group[] = [];
  const palette = [0xe8453c, 0x4f9bd9, 0xffc93a, 0x6cc27a, 0xb06ad8, 0xff8a3d];
  const rimHalo: number[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const gb = new GeoBuilder(), gl = new GeoBuilder();
    const col = palette[i % palette.length];
    gb.boxC(0.15, 2.2, 0.15, 0x6b5a45, 0, -0.9, 0);
    gb.boxC(3.2, 2.0, 2.8, col, 0, -2.4, 0);
    gb.boxC(3.5, 0.3, 3.1, 0xf4ead2, 0, -3.5, 0);
    gb.cone(2.6, 1.3, 0xf4ead2, 0, -1.4, 0, 4, { ry: Math.PI / 4 });
    gl.boxC(2.2, 0.8, 2.9, 0xfff0b0, 0, -2.3, 0);
    const g = new THREE.Group();
    const m1 = gb.build(ctx.vcMat, true), m2 = gl.build(bulbMat, false);
    if (m1) g.add(m1);
    if (m2) g.add(m2);
    g.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
    wheelGroup.add(g);
    gondolas.push(g);
  }
  for (let i = 0; i < SEG; i += 2) { const a = (i / SEG) * TAU; for (const zz of [-1.8, 1.8]) rimHalo.push(Math.cos(a) * (R + 0.5), Math.sin(a) * (R + 0.5), zz); }
  const rimGeo = new THREE.BufferGeometry();
  rimGeo.setAttribute("position", new THREE.Float32BufferAttribute(rimHalo, 3));
  const rimPts = new THREE.Points(rimGeo, haloMat);
  rimPts.frustumCulled = false;
  wheelGroup.add(rimPts);
  ctx.dispose.push(rimGeo);
  // A-frame supports
  const legAng = Math.atan2(HUBY, 15), legLen = Math.hypot(HUBY, 15);
  for (const zz of [-4.6, 4.6]) {
    stone.boxC(legLen, 1.1, 1.1, 0xc9bda6, -7.5, HUBY / 2, zz, { rz: legAng });
    stone.boxC(legLen, 1.1, 1.1, 0xc9bda6, 7.5, HUBY / 2, zz, { rz: -legAng });
    stone.box(3, 0.8, 3, 0x8d8f96, -15, 0, zz);
    stone.box(3, 0.8, 3, 0x8d8f96, 15, 0, zz);
    ctx.addCollider(cx + Math.cos(fest.rotation.y) * 15 + Math.sin(fest.rotation.y) * zz, cz - Math.sin(fest.rotation.y) * 15 + Math.cos(fest.rotation.y) * zz, 2.4, Y + HUBY * 0.5);
    ctx.addCollider(cx - Math.cos(fest.rotation.y) * 15 + Math.sin(fest.rotation.y) * zz, cz + Math.sin(fest.rotation.y) * 15 + Math.cos(fest.rotation.y) * zz, 2.4, Y + HUBY * 0.5);
  }
  stone.boxC(0.8, 0.8, 9.8, 0xc9bda6, 0, HUBY, 0);
  fest.add(wheelGroup);
  // the wheel stands towards the back of the deck so it frames the sky
  wheelGroup.position.z = 0;
  const wheelOffset = new THREE.Group();
  fest.remove(wheelGroup);
  wheelOffset.position.set(0, 0, -12);
  wheelOffset.add(wheelGroup);
  fest.add(wheelOffset);

  // ---- pagoda ----
  const px = -26, pz = 14;
  stone.cyl(6.5, 1.6, 0x9a968c, px, 0, pz, 12);
  let ty = 1.6, w = 8;
  for (let t = 0; t < 4; t++) {
    stone.box(w, 3.4, w, t % 2 ? 0xf0e4c8 : 0xe6d6b0, px - w / 2, ty, pz - w / 2);
    stone.cone(w * 0.95, 1.9, 0xc93a33, px, ty + 3.4, pz, 4, { ry: Math.PI / 4 });
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) glow.boxC(dx ? 0.2 : 1.6, 1.5, dx ? 1.6 : 0.2, 0xffd88a, px + dx * (w / 2 + 0.05), ty + 1.8, pz + dz * (w / 2 + 0.05));
    halo(px, ty + 1.8, pz);
    ty += 5; w -= 1.2;
  }
  stone.cyl(0.25, 4, 0xe8c050, px, ty - 3.4, pz, 6);
  ctx.addCollider(cx + Math.cos(fest.rotation.y) * px + Math.sin(fest.rotation.y) * pz, cz - Math.sin(fest.rotation.y) * px + Math.cos(fest.rotation.y) * pz, 6.5, Y + ty);

  // ---- ring of posts with hanging paper lanterns ----
  const posts: [number, number][] = [];
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU + 0.3; posts.push([Math.cos(a) * 33, Math.sin(a) * 33]); }
  posts.forEach(([x, z], i) => {
    stone.cyl(0.28, 7.5, 0x6b5036, x, 0, z, 6);
    glow.ico(0.7, WARM[i % 4], x, 8, z, 0, { sy: 1.25 });
    halo(x, 8, z);
    const [nx, nz] = posts[(i + 1) % posts.length];
    for (let k = 1; k < 8; k++) {
      const u = k / 8;
      const lx = x + (nx - x) * u, lz = z + (nz - z) * u, ly = 7.3 - Math.sin(u * Math.PI) * 1.9;
      stone.boxC(0.06, 0.06, 0.06, 0x3a2a1a, lx, ly + 0.3, lz);
      glow.ico(0.5, WARM[(i + k) % 4], lx, ly - 0.2, lz, 0, { sy: 1.25 });
      halo(lx, ly - 0.2, lz);
    }
  });

  // ---- tents, bonfire, candle border ----
  for (let i = 0; i < 5; i++) {
    const a = 0.9 + i * 0.5, x = Math.cos(a) * 22, z = Math.sin(a) * 22 + 6;
    stone.cyl(2.6, 1.4, [0xe8453c, 0x4f9bd9, 0xffc93a, 0xb06ad8, 0x6cc27a][i], x, 0, z, 8);
    stone.cone(3.3, 3.4, [0xf4ead2, 0xf4ead2, 0xe8453c, 0xf4ead2, 0xf4ead2][i], x, 1.4, z, 8);
    glow.boxC(0.8, 1.0, 0.1, 0xffd88a, x + Math.cos(a + Math.PI) * 2.6, 0.8, z + Math.sin(a + Math.PI) * 2.6);
  }
  for (let i = 0; i < 7; i++) stone.boxC(2.4, 0.4, 0.4, 0x5a3f28, Math.cos(i) * 1.2 + 10, 0.4, Math.sin(i) * 1.2 + 14, { ry: i * 0.9 });
  const fireMesh = new THREE.Mesh(new THREE.ConeGeometry(1.5, 4.2, 7), new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.9, depthWrite: false }));
  fireMesh.position.set(10, 2.6, 14);
  fest.add(fireMesh);
  const fireLight = new THREE.PointLight(0xff9a40, 0, 90, 2);
  fireLight.position.set(10, 4, 14);
  fest.add(fireLight);
  ctx.dispose.push(fireMesh.geometry, fireMesh.material as THREE.Material);
  halo(10, 3, 14);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU, x = Math.cos(a) * 36.6, z = Math.sin(a) * 36.6;
    stone.cyl(0.14, 0.7, 0xf6f0e0, x, 0.25, z, 6);
    glow.ico(0.17, 0xffc040, x, 1.1, z, 0, { sy: 1.6 });
    if (i % 3 === 0) halo(x, 1.1, z);
  }

  const sm = stone.build(ctx.vcMat, true), gm = glow.build(bulbMat, false);
  if (sm) { sm.receiveShadow = true; fest.add(sm); }
  if (gm) fest.add(gm);
  const hGeo = new THREE.BufferGeometry();
  hGeo.setAttribute("position", new THREE.Float32BufferAttribute(halos, 3));
  const hPts = new THREE.Points(hGeo, haloMat);
  hPts.frustumCulled = false;
  fest.add(hPts);
  ctx.dispose.push(hGeo);

  // ---- candle-lit stair path winding down towards the village ----
  const pathB = new GeoBuilder(), pathG = new GeoBuilder();
  const pHalo: number[] = [];
  const ux = vx / vl, uz = vz / vl, nx = -uz, nz = ux;
  for (let t = 0; t < 34; t++) {
    const d = 44 + t * 5;
    const wob = Math.sin(t * 0.45) * 7;
    const x = cx + ux * d + nx * wob, z = cz + uz * d + nz * wob;
    for (const side of [-1, 1]) {
      const sx = x + nx * side * 2.4, sz = z + nz * side * 2.4, h = heightAt(sx, sz);
      if (h < 3) continue;
      pathB.cyl(0.13, 0.75, 0xf6f0e0, sx, h, sz, 6);
      pathG.ico(0.17, 0xffc040, sx, h + 1.15, sz, 0, { sy: 1.6 });
      if (t % 2 === 0) pHalo.push(sx, h + 1.15, sz);
      if (t % 5 === 0 && side === 1) {
        pathB.cyl(0.4, 1.7, 0xa6a39b, sx + nx * 1.2, h, sz + nz * 1.2, 6);
        pathG.ico(0.5, 0xffd45e, sx + nx * 1.2, h + 2.0, sz + nz * 1.2, 0);
        pHalo.push(sx + nx * 1.2, h + 2.0, sz + nz * 1.2);
      }
    }
  }
  const pm = pathB.build(ctx.vcMat, false), pg = pathG.build(bulbMat, false);
  if (pm) ctx.group.add(pm);
  if (pg) ctx.group.add(pg);
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.Float32BufferAttribute(pHalo, 3));
  const pPts = new THREE.Points(pGeo, haloMat);
  pPts.frustumCulled = false;
  ctx.group.add(pPts);
  ctx.dispose.push(pGeo);

  // ---- floating sky lanterns drifting up from the deck ----
  const N = 46;
  const lantMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
  const lantMesh = new THREE.InstancedMesh(P.ico0, lantMat, N);
  lantMesh.frustumCulled = false;
  const lp = new Float32Array(N * 3), ls = new Float32Array(N), lph = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    lp[i * 3] = cx + (rng() - 0.5) * 80; lp[i * 3 + 1] = Y + rng() * 260; lp[i * 3 + 2] = cz + (rng() - 0.5) * 80;
    ls[i] = 2.2 + rng() * 2; lph[i] = rng() * TAU;
  }
  const lGeo = new THREE.BufferGeometry();
  const lAttr = new THREE.Float32BufferAttribute(lp.slice(), 3);
  lGeo.setAttribute("position", lAttr);
  const lantHalo = new THREE.PointsMaterial({ map: glowTexture(), size: 14, sizeAttenuation: true, color: 0xffb347, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const lPts = new THREE.Points(lGeo, lantHalo);
  lPts.frustumCulled = false;
  ctx.group.add(lantMesh, lPts);
  ctx.dispose.push(lantMat, lGeo, lantHalo);
  const dm = new THREE.Object3D();

  ctx.anim.push((dt, t) => {
    const n = ctx.night();
    wheelGroup.rotation.z -= dt * 0.11;
    for (const g of gondolas) g.rotation.z = -wheelGroup.rotation.z;
    bulbMat.color.setScalar(0.62 + 0.5 * n);
    const flick = 0.82 + 0.18 * Math.sin(t * 9.3) * Math.sin(t * 5.1 + 1);
    haloMat.opacity = Math.min(1, n * 1.3) * flick * 0.85 * glowState.k;
    haloMat.size = 6 + Math.sin(t * 7) * 0.4;
    fireMesh.scale.set(1 + Math.sin(t * 13) * 0.12, 1 + Math.sin(t * 11 + 1) * 0.18, 1 + Math.cos(t * 12) * 0.12);
    fireLight.intensity = n * 380 * flick;
    lantMesh.visible = n > 0.12;
    lantHalo.opacity = Math.min(1, n * 1.4) * 0.7 * glowState.k;
    for (let i = 0; i < N; i++) {
      lp[i * 3 + 1] += ls[i] * dt;
      lp[i * 3] += Math.sin(t * 0.3 + lph[i]) * dt * 2.4 + dt * 1.2;
      lp[i * 3 + 2] += Math.cos(t * 0.25 + lph[i]) * dt * 1.6;
      if (lp[i * 3 + 1] > Y + 300) { lp[i * 3] = cx + (rng() - 0.5) * 70; lp[i * 3 + 1] = Y + 2; lp[i * 3 + 2] = cz + (rng() - 0.5) * 70; }
      dm.position.set(lp[i * 3], lp[i * 3 + 1], lp[i * 3 + 2]);
      dm.scale.set(1.1, 1.6, 1.1);
      dm.updateMatrix();
      lantMesh.setMatrixAt(i, dm.matrix);
      (lAttr.array as Float32Array).set([lp[i * 3], lp[i * 3 + 1], lp[i * 3 + 2]], i * 3);
    }
    lantMesh.instanceMatrix.needsUpdate = true;
    lAttr.needsUpdate = true;
  });
  return { VILLAGE_R };
}
