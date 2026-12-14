import * as THREE from "three";
import { glowTexture } from "./lightcone";
import { clamp, mulberry32, smoothstep } from "./noise";
import { LAKE, VILLAGE_R, WORLD_HALF, groundAt, heightAt, inAirfield } from "./terrain";

export interface FallSite {
  /** stream path from the saddle between two peaks down to the pool */
  path: { x: number; z: number; y: number }[];
  peakA: { x: number; z: number; y: number };
  peakB: { x: number; z: number; y: number };
  pool: { x: number; z: number; y: number };
}

/**
 * Finds a notch between two high peaks and follows the steepest descent from it down to open ground.
 * Deterministic (terrain is), so the waterfall is always in the same place.
 */
export function findFallSite(): FallSite | null {
  const STEP = 20, R = 1500;
  const n = Math.floor((R * 2) / STEP);
  const H = (i: number, j: number) => heightAt(-R + i * STEP, -R + j * STEP);
  const peaks: { x: number; z: number; y: number }[] = [];
  const hs: number[] = new Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) hs[j * (n + 1) + i] = H(i, j);
  for (let j = 6; j < n - 6; j++)
    for (let i = 6; i < n - 6; i++) {
      const h = hs[j * (n + 1) + i];
      if (h < 120 || h > 320) continue;
      let top = true;
      for (let dj = -5; dj <= 5 && top; dj++) for (let di = -5; di <= 5; di++) if (hs[(j + dj) * (n + 1) + i + di] > h) { top = false; break; }
      if (top) peaks.push({ x: -R + i * STEP, z: -R + j * STEP, y: h });
    }
  let best: FallSite | null = null;
  let bestScore = 0;
  for (let a = 0; a < peaks.length; a++)
    for (let b = a + 1; b < peaks.length; b++) {
      const A = peaks[a], B = peaks[b];
      const d = Math.hypot(A.x - B.x, A.z - B.z);
      if (d < 150 || d > 480) continue;
      // the saddle: lowest point along the ridge line between them
      let sx = 0, sz = 0, sy = 1e9;
      for (let t = 0.25; t <= 0.75; t += 0.05) {
        const x = A.x + (B.x - A.x) * t, z = A.z + (B.z - A.z) * t, h = heightAt(x, z);
        if (h < sy) { sy = h; sx = x; sz = z; }
      }
      const low = Math.min(A.y, B.y);
      if (sy < 70 || low - sy < 35) continue;
      if (Math.hypot(sx, sz) < VILLAGE_R + 200 || inAirfield(sx, sz, 160)) continue;
      if (Math.hypot(sx - LAKE.x, sz - LAKE.z) < 200) continue;
      // follow steepest descent, starting off the ridge on whichever side falls away further
      let path: { x: number; z: number; y: number }[] = [];
      const rx = (B.x - A.x) / d, rz = (B.z - A.z) / d;
      for (const side of [1, -1]) {
        const trial: { x: number; z: number; y: number }[] = [{ x: sx, z: sz, y: sy }];
        let x = sx, z = sz, dirX = -rz * side, dirZ = rx * side;
        for (let k = 0; k < 220; k++) {
          const e = 22;
          let gx = heightAt(x - e, z) - heightAt(x + e, z), gz = heightAt(x, z - e) - heightAt(x, z + e);
          const gl = Math.hypot(gx, gz);
          
          if (gl > 0) { gx /= gl; gz /= gl; const w = k < 6 ? 0.15 : 0.45; dirX = dirX * (1 - w) + (gx * 0.7 - rz * side * 0.3) * w; dirZ = dirZ * (1 - w) + (gz * 0.7 + rx * side * 0.3) * w; }
          const dl = Math.hypot(dirX, dirZ) || 1;
          x += (dirX / dl) * 6; z += (dirZ / dl) * 6;
          if (Math.abs(x) > WORLD_HALF - 120 || Math.abs(z) > WORLD_HALF - 120) break;
          const y = heightAt(x, z);
          trial.push({ x, z, y });
          if (y < 8) break;
        }
        const dropT = sy - trial[trial.length - 1].y;
        const prev = path.length ? sy - path[path.length - 1].y : -1;
        if (dropT > prev) path = trial;
      }
      const end = path[path.length - 1];
      const drop = sy - end.y;
      if (path.length < 14 || drop < 55 || end.y < 3.5) continue;
      if (Math.hypot(end.x, end.z) < VILLAGE_R + 60) continue;
      const score = Math.min(drop, 170) * (low - sy) * (Math.hypot(sx, sz) < 1100 ? 1.3 : 1);
      if (score > bestScore) { bestScore = score; best = { path, peakA: A, peakB: B, pool: { x: end.x, z: end.z, y: end.y } }; }
    }
  return best;
}

interface Ctx {
  group: THREE.Group;
  anim: ((dt: number, t: number) => void)[];
  night: () => number;
  tree: (x: number, z: number, s: number, kind: "round" | "pine" | "palm") => void;
  blocked: (x: number, z: number) => boolean;
  dispose: { dispose(): void }[];
}

export function buildWaterfall(ctx: Ctx, found?: FallSite | null): FallSite | null {
  const site = found ?? findFallSite();
  if (!site) return null;
  const { path } = site;

  // ---- the stream ribbon, hugging the ground, widening as it falls ----
  const COLS = 4;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let acc = 0;
  for (let k = 0; k < path.length; k++) {
    const p = path[k], q = path[Math.min(k + 1, path.length - 1)], r = path[Math.max(k - 1, 0)];
    let tx = q.x - r.x, tz = q.z - r.z;
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const nx = -tz, nz = tx;
    const w = 4.6 + smoothstep(0, path.length, k) * 4.5;
    if (k) acc += Math.hypot(p.x - r.x, p.z - r.z);
    for (let c = 0; c <= COLS; c++) {
      const u = c / COLS - 0.5;
      const x = p.x + nx * u * 2 * w, z = p.z + nz * u * 2 * w;
      // lift the middle slightly so the stream reads as a rounded flow
      pos.push(x, heightAt(x, z) + 2.3 + (1 - Math.abs(u) * 2) * 0.4, z);
      uv.push(c / COLS, acc / 14);
    }
  }
  for (let k = 0; k < path.length - 1; k++)
    for (let c = 0; c < COLS; c++) {
      const a = k * (COLS + 1) + c, b = a + 1, d = a + COLS + 1, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, lit: { value: 1 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: `uniform float time; uniform float lit; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){
        float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
        float flow = n(vec2(vUv.x * 7.0, vUv.y * 2.4 - time * 2.6)) * 0.65 + n(vec2(vUv.x * 15.0, vUv.y * 5.0 - time * 4.2)) * 0.35;
        float streak = smoothstep(0.45, 0.85, flow);
        vec3 deep = vec3(0.18, 0.55, 0.78), foam = vec3(0.95, 0.99, 1.0);
        vec3 c = mix(deep, foam, streak * 0.85 + 0.12);
        c *= mix(0.32, 1.0, lit);
        gl_FragColor = vec4(c, edge * 0.93);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const ribbon = new THREE.Mesh(geo, mat);
  ribbon.frustumCulled = false;
  ribbon.renderOrder = 2;
  ctx.group.add(ribbon);
  ctx.dispose.push(geo, mat);

  // ---- plunge pool at the bottom ----
  const pool = site.pool;
  const poolMat = new THREE.MeshBasicMaterial({ color: 0x2aa3c9, transparent: true, opacity: 0.88, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const poolMesh = new THREE.Mesh(new THREE.CircleGeometry(15, 20).rotateX(-Math.PI / 2), poolMat);
  const py = pool.y;
  poolMesh.position.set(pool.x, py + 2.2, pool.z);
  poolMesh.renderOrder = 2;
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(10, 15.5, 24).rotateX(-Math.PI / 2), ringMat);
  ring.position.set(pool.x, py + 2.3, pool.z);
  ctx.group.add(poolMesh, ring);
  ctx.dispose.push(poolMat, ringMat, poolMesh.geometry, ring.geometry);

  // ---- mist: soft additive puffs at the base and along the steepest run ----
  const mistMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xe6f6ff, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
  const mist: { s: THREE.Sprite; ph: number; bx: number; by: number; bz: number }[] = [];
  const rng = mulberry32(777);
  const steep: number[] = [];
  for (let k = 1; k < path.length; k++) if (path[k - 1].y - path[k].y > 3.2) steep.push(k);
  for (let i = 0; i < 26; i++) {
    const atBase = i < 14;
    const p = atBase ? pool : path[steep.length ? steep[Math.floor(rng() * steep.length)] : Math.floor(path.length / 2)];
    const sp = new THREE.Sprite(mistMat);
    const bx = p.x + (rng() - 0.5) * 18, bz = p.z + (rng() - 0.5) * 18, by = groundAt(bx, bz) + 2;
    sp.position.set(bx, by, bz);
    sp.scale.setScalar(16 + rng() * 14);
    ctx.group.add(sp);
    mist.push({ s: sp, ph: rng() * 6.28, bx, by, bz });
  }
  ctx.dispose.push(mistMat);

  ctx.anim.push((_dt, t) => {
    mat.uniforms.time.value = t;
    mat.uniforms.lit.value = 1 - 0.65 * ctx.night();
    poolMat.color.setHex(0x2aa3c9).multiplyScalar(1 - 0.6 * ctx.night());
    mistMat.opacity = 0.42 - 0.22 * ctx.night();
    for (const m of mist) {
      const u = (t * 0.12 + m.ph) % 1;
      m.s.position.set(m.bx + Math.sin(t * 0.4 + m.ph) * 2, m.by + u * 14, m.bz + Math.cos(t * 0.3 + m.ph) * 2);
      m.s.scale.setScalar((16 + 10 * u) * (1 - Math.abs(u - 0.5) * 0.6));
    }
  });

  // ---- forest: dense mixed woodland following the whole stream corridor ----
  const r2 = mulberry32(4242);
  const near = (x: number, z: number) => {
    let d = 1e9;
    for (let k = 0; k < path.length; k += 1) d = Math.min(d, Math.hypot(path[k].x - x, path[k].z - z));
    return d;
  };
  const cx = (path[0].x + pool.x) / 2, cz = (path[0].z + pool.z) / 2;
  const reach = Math.max(180, Math.hypot(path[0].x - pool.x, path[0].z - pool.z) * 0.7 + 120);
  let placed = 0;
  for (let i = 0; i < 2600 && placed < 520; i++) {
    const a = r2() * Math.PI * 2, rr = Math.sqrt(r2()) * reach;
    const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
    const h = heightAt(x, z);
    if (h < 3.6 || h > 150) continue;
    if (ctx.blocked(x, z) || inAirfield(x, z, 40)) continue;
    if (Math.abs(h - heightAt(x + 7, z)) > 10 || Math.abs(h - heightAt(x, z + 7)) > 10) continue;
    const dStream = near(x, z);
    if (dStream < 12) continue;
    const s = clamp(0.8 + r2() * 0.9, 0.7, 1.7);
    const kind = h > 70 || r2() < 0.45 ? "pine" : "round";
    ctx.tree(x, z, s, kind);
    placed++;
  }
  return site;
}

