import * as THREE from "three";
import type { Particles } from "./particles";
import { groundAt } from "./terrain";
import { clamp, TAU } from "./noise";

/**
 * Realistic-ish fire & explosion toolkit built from real 3D meshes:
 *  - instanced shader flame tongues (one draw call) with wobble, rim fade and a heat gradient
 *  - fireball + shock-ring meshes, instanced tumbling debris, scorch marks on the ground
 *  - additive glowing sparks/embers, plus the shared alpha smoke particles
 *  - a single flickering point light so fire actually lights its surroundings
 */

export interface Fire {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  size: number;
  ttl: number;
  max: number;
  phase: number[];
  smokeAcc: number;
  emberAcc: number;
  fade: boolean;
}

const time = { value: 0 };

const FLAME_VS = /* glsl */ `
uniform float time;
varying vec3 vN; varying vec3 vV; varying float vH; varying float vSeed;
void main(){
  float ph = instanceColor.r;
  vec3 p = position;
  float h = clamp(p.y, 0.0, 1.0);
  float sway = sin(time*7.0 + ph*6.2831 + h*5.5)*0.20 + sin(time*12.0 + ph*3.1 + h*13.0)*0.09;
  p.x += sway*h*1.2;
  p.z += cos(time*8.5 + ph*5.0 + h*7.0)*0.16*h;
  float pinch = 1.0 + 0.18*sin(time*15.0 + ph*9.0 + h*9.0);
  p.xz *= pinch;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  vN = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
  vV = normalize(-mv.xyz);
  vH = h; vSeed = ph;
  gl_Position = projectionMatrix * mv;
}`;
const FLAME_FS = /* glsl */ `
uniform float time;
varying vec3 vN; varying vec3 vV; varying float vH; varying float vSeed;
void main(){
  float rim = abs(dot(normalize(vN), normalize(vV)));
  float a = pow(rim, 1.25) * (1.0 - vH*vH*0.92);
  vec3 core = mix(vec3(1.0,0.97,0.62), vec3(1.0,0.50,0.09), smoothstep(0.0,0.55,vH));
  vec3 col = mix(core, vec3(0.62,0.09,0.02), smoothstep(0.5,1.0,vH));
  float n = sin(vH*20.0 - time*15.0 + vSeed*6.0)*0.5+0.5;
  col *= 0.82 + 0.38*n;
  gl_FragColor = vec4(col*1.15, a*0.9);
  #include <colorspace_fragment>
}`;

const FIREBALL_VS = /* glsl */ `
uniform float t;
varying vec3 vN; varying vec3 vV; varying float vNoise;
void main(){
  vec3 p = position;
  float n = sin(p.x*5.0 + t*9.0)*sin(p.y*4.0 - t*7.0)*sin(p.z*6.0 + t*5.0);
  p += normal * n * 0.22 * (1.0 - t);
  vNoise = n;
  vec4 mv = modelViewMatrix * vec4(p,1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const FIREBALL_FS = /* glsl */ `
uniform float t;
varying vec3 vN; varying vec3 vV; varying float vNoise;
void main(){
  float rim = abs(dot(normalize(vN), normalize(vV)));
  vec3 hot = vec3(1.0,0.96,0.75);
  vec3 mid = vec3(1.0,0.48,0.08);
  vec3 cool = vec3(0.25,0.05,0.02);
  vec3 c = mix(hot, mid, smoothstep(0.0,0.35,t));
  c = mix(c, cool, smoothstep(0.35,1.0,t));
  c *= 0.85 + 0.3*vNoise;
  float a = (0.35 + 0.65*pow(rim,0.8)) * (1.0 - smoothstep(0.55,1.0,t));
  gl_FragColor = vec4(c*1.3, a);
  #include <colorspace_fragment>
}`;

/** Additive glowing points: sparks, embers, tracer glints. */
class GlowPoints {
  points: THREE.Points;
  private max: number;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private base: Float32Array;
  private heat: Float32Array;
  private head = 0;
  private geo = new THREE.BufferGeometry();
  private mat: THREE.ShaderMaterial;
  constructor(max: number) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max).fill(1);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.base = new Float32Array(max);
    this.heat = new Float32Array(max);
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -9999;
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("size", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { scale: { value: 500 } },
      vertexShader: `attribute float size; attribute vec4 color; varying vec4 vColor; uniform float scale;
        void main(){ vColor=color; vec4 mv=modelViewMatrix*vec4(position,1.0);
        gl_PointSize=size*scale/max(1.0,-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec4 vColor;
        void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d); a*=a;
        if(a<0.01) discard; gl_FragColor=vec4(vColor.rgb*a*vColor.a,1.0); }`,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 12;
  }
  setScale(h: number) {
    this.mat.uniforms.scale.value = h * 0.6;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, heat = 1, grav = 9, drag = 0.4) {
    const i = this.head;
    this.head = (this.head + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life;
    this.base[i] = size; this.size[i] = size; this.heat[i] = heat;
    this.grav[i] = grav; this.drag[i] = drag;
  }
  update(dt: number) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        if (this.pos[i * 3 + 1] > -9000) { this.pos[i * 3 + 1] = -9999; this.size[i] = 0; }
        continue;
      }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i * 3] *= dr;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * dr - this.grav[i] * dt;
      this.vel[i * 3 + 2] *= dr;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = this.base[i] * (0.35 + 0.65 * k);
      const h = this.heat[i] * k;
      // white-yellow -> orange -> deep red as the spark cools
      this.col[i * 4] = 1;
      this.col[i * 4 + 1] = clamp(0.25 + h * 0.85, 0, 1);
      this.col[i * 4 + 2] = clamp((h - 0.55) * 1.8, 0, 1);
      this.col[i * 4 + 3] = Math.min(1, k * 2.5);
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.size as THREE.BufferAttribute).needsUpdate = true;
  }
  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}

interface Ball { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; age: number; dur: number; r: number; on: boolean }
interface Ring { mesh: THREE.Mesh; age: number; dur: number; r: number; on: boolean; ground: boolean }
interface Chunk {
  on: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number; wx: number; wy: number; wz: number; s: number; life: number; burn: boolean; smoke: number;
}
interface Scorch { mesh: THREE.Mesh; age: number; life: number; on: boolean }

const MAX_FIRES = 44;
const TONGUES = 5;
const MAX_CHUNKS = 260;

export class FX {
  group = new THREE.Group();
  fires: Fire[] = [];
  density = 1;
  light: THREE.PointLight;
  onShake: ((amount: number, x: number, y: number, z: number) => void) | null = null;
  private glow: GlowPoints;
  private flames: THREE.InstancedMesh;
  private flameMat: THREE.ShaderMaterial;
  private balls: Ball[] = [];
  private rings: Ring[] = [];
  private scorches: Scorch[] = [];
  private chunks: Chunk[] = [];
  private chunkMesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private flash = 0;
  private flashPos = new THREE.Vector3();
  private glowPos = new THREE.Vector3();
  private ballIdx = 0;
  private ringIdx = 0;
  private scorchIdx = 0;
  private chunkIdx = 0;
  private wind = new THREE.Vector2(3, 1);
  private col = new THREE.Color();

  constructor(private scene: THREE.Scene, private smoke: Particles, glowMax = 2400) {
    this.glow = new GlowPoints(glowMax);
    this.group.add(this.glow.points);

    this.flameMat = new THREE.ShaderMaterial({
      uniforms: { time },
      vertexShader: FLAME_VS,
      fragmentShader: FLAME_FS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const cone = new THREE.ConeGeometry(0.5, 1, 9, 6, true);
    cone.translate(0, 0.5, 0);
    this.flames = new THREE.InstancedMesh(cone, this.flameMat, MAX_FIRES * TONGUES);
    this.flames.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FIRES * TONGUES * 3), 3);
    this.flames.frustumCulled = false;
    this.flames.count = 0;
    this.flames.renderOrder = 11;
    this.group.add(this.flames);

    const ballGeo = new THREE.IcosahedronGeometry(1, 2);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { t: { value: 0 } },
        vertexShader: FIREBALL_VS,
        fragmentShader: FIREBALL_FS,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(ballGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 11;
      this.group.add(mesh);
      this.balls.push({ mesh, mat, age: 0, dur: 1, r: 1, on: false });
    }
    const ringGeo = new THREE.RingGeometry(0.82, 1, 40);
    for (let i = 0; i < 10; i++) {
      const mesh = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
      );
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({ mesh, age: 0, dur: 1, r: 1, on: false, ground: true });
    }
    const scGeo = new THREE.CircleGeometry(1, 11);
    scGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 56; i++) {
      const mesh = new THREE.Mesh(
        scGeo,
        new THREE.MeshBasicMaterial({ color: 0x0b0806, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      );
      mesh.visible = false;
      this.group.add(mesh);
      this.scorches.push({ mesh, age: 0, life: 1, on: false });
    }
    this.chunkMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
      MAX_CHUNKS,
    );
    this.chunkMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CHUNKS * 3), 3);
    this.chunkMesh.frustumCulled = false;
    this.chunkMesh.count = 0;
    this.chunkMesh.castShadow = false;
    this.group.add(this.chunkMesh);
    for (let i = 0; i < MAX_CHUNKS; i++)
      this.chunks.push({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, s: 1, life: 0, burn: false, smoke: 0 });
    for (let i = 0; i < MAX_FIRES; i++)
      this.fires.push({ alive: false, x: 0, y: 0, z: 0, size: 1, ttl: 0, max: 1, phase: Array.from({ length: TONGUES }, () => Math.random()), smokeAcc: 0, emberAcc: 0, fade: true });

    this.light = new THREE.PointLight(0xff8a3a, 0, 520, 1.5);
    this.group.add(this.light);
    scene.add(this.group);
  }

  setScale(h: number) {
    this.glow.setScale(h);
  }
  setWind(x: number, z: number) {
    this.wind.set(x, z);
  }

  // ---------------------------------------------------------------- public API
  fire(x: number, y: number, z: number, size: number, ttl: number, fade = true): Fire | null {
    let f = this.fires.find((q) => !q.alive);
    if (!f) {
      // steal the weakest fire so important blazes always appear
      f = this.fires.reduce((a, b) => (a.ttl < b.ttl ? a : b));
      if (f.ttl > ttl && f.size > size) return null;
    }
    f.alive = true; f.x = x; f.y = y; f.z = z; f.size = size; f.ttl = ttl; f.max = ttl; f.fade = fade;
    f.smokeAcc = 0; f.emberAcc = 0;
    for (let i = 0; i < f.phase.length; i++) f.phase[i] = Math.random();
    return f;
  }

  sparks(x: number, y: number, z: number, n: number, speed: number, heat = 1, life = 0.9, size = 1.1, grav = 22) {
    n = Math.ceil(n * this.density);
    for (let i = 0; i < n; i++) {
      const th = Math.random() * TAU, ph = Math.acos(2 * Math.random() - 1), s = speed * (0.35 + Math.random() * 0.65);
      this.glow.emit(x, y, z, Math.sin(ph) * Math.cos(th) * s, Math.cos(ph) * s * 0.9 + speed * 0.2, Math.sin(ph) * Math.sin(th) * s, life * (0.5 + Math.random() * 0.7), size * (0.5 + Math.random()), heat, grav, 0.5);
    }
  }
  glint(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, heat = 0.8) {
    this.glow.emit(x, y, z, vx, vy, vz, life, size, heat, 0, 0);
  }
  smokePuff(x: number, y: number, z: number, n: number, size: number, dark = 0.14, life = 3.5, rise = 5) {
    n = Math.ceil(n * this.density);
    for (let i = 0; i < n; i++)
      this.smoke.emit(
        x + (Math.random() - 0.5) * size * 0.6, y, z + (Math.random() - 0.5) * size * 0.6,
        this.wind.x * 0.5 + (Math.random() - 0.5) * 2, rise * (0.6 + Math.random() * 0.7), this.wind.y * 0.5 + (Math.random() - 0.5) * 2,
        life * (0.7 + Math.random() * 0.6), size * (0.7 + Math.random() * 0.6), dark, dark * 0.95, dark * 0.9, 0.62, -1.2, 0.5, 2.6,
      );
  }
  /** Trailing fire for a burning aircraft / falling rocket. */
  flameTrail(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number) {
    this.glow.emit(x, y, z, vx * 0.3 + (Math.random() - 0.5) * 4, vy * 0.3 + Math.random() * 3, vz * 0.3 + (Math.random() - 0.5) * 4, 0.55, size * 1.5, 1, -2, 1);
    this.glow.emit(x, y, z, vx * 0.2, vy * 0.2 + 2, vz * 0.2, 0.35, size * 2.3, 0.7, -4, 1.2);
    if (Math.random() < 0.6 * this.density)
      this.smoke.emit(x, y, z, vx * 0.15, vy * 0.15 + 2, vz * 0.15, 2.8, size * 2, 0.1, 0.1, 0.1, 0.6, -0.8, 0.5, 2.4);
  }
  chunksBurst(x: number, y: number, z: number, n: number, speed: number, size: number, palette: number[], burn = false) {
    n = Math.ceil(n * Math.min(1, this.density + 0.2));
    for (let i = 0; i < n; i++) {
      const c = this.chunks[this.chunkIdx++ % MAX_CHUNKS];
      const th = Math.random() * TAU, up = 0.35 + Math.random() * 0.9, s = speed * (0.4 + Math.random() * 0.7);
      c.on = true; c.x = x; c.y = y; c.z = z;
      c.vx = Math.cos(th) * s * (1 - up * 0.3); c.vz = Math.sin(th) * s * (1 - up * 0.3); c.vy = s * up;
      c.rx = Math.random() * TAU; c.ry = Math.random() * TAU; c.rz = Math.random() * TAU;
      c.wx = (Math.random() - 0.5) * 12; c.wy = (Math.random() - 0.5) * 12; c.wz = (Math.random() - 0.5) * 12;
      c.s = size * (0.35 + Math.random() * 0.9); c.life = 4 + Math.random() * 4; c.burn = burn && Math.random() < 0.5; c.smoke = 0;
      this.col.set(palette[Math.floor(Math.random() * palette.length)]);
      const k = 0.8 + Math.random() * 0.4;
      this.chunkMesh.setColorAt(this.chunks.indexOf(c), this.col.multiplyScalar(k));
    }
    if (this.chunkMesh.instanceColor) this.chunkMesh.instanceColor.needsUpdate = true;
  }
  scorch(x: number, z: number, r: number, life = 90) {
    const s = this.scorches[this.scorchIdx++ % this.scorches.length];
    s.on = true; s.age = 0; s.life = life;
    s.mesh.visible = true;
    s.mesh.position.set(x, groundAt(x, z) + 0.35, z);
    s.mesh.rotation.y = Math.random() * TAU;
    s.mesh.scale.set(r * (0.85 + Math.random() * 0.3), 1, r * (0.85 + Math.random() * 0.3));
  }
  /** A proper explosion: fireball, shock ring, sparks, smoke, debris, light flash and camera shake. */
  explode(x: number, y: number, z: number, size: number, o: { ground?: boolean; debris?: boolean; palette?: number[]; burn?: boolean; shake?: number; tint?: number } = {}) {
    const ball = this.balls[this.ballIdx++ % this.balls.length];
    ball.on = true; ball.age = 0; ball.dur = 0.55 + size * 0.035; ball.r = size;
    ball.mesh.visible = true;
    ball.mesh.position.set(x, y + (o.ground ? size * 0.25 : 0), z);
    const ring = this.rings[this.ringIdx++ % this.rings.length];
    ring.on = true; ring.age = 0; ring.dur = 0.5 + size * 0.02; ring.r = size * 3.2; ring.ground = !!o.ground;
    ring.mesh.visible = true;
    ring.mesh.position.set(x, o.ground ? y + 0.6 : y, z);
    this.sparks(x, y, z, 14 + size * 3, 16 + size * 2.2, 1, 1.0 + size * 0.03, 1.2 + size * 0.06);
    this.smokePuff(x, y + size * 0.4, z, 7 + Math.floor(size * 0.8), size * 1.3, 0.1, 3.2 + size * 0.1, 3 + size * 0.2);
    if (o.ground) {
      for (let i = 0; i < 6 + size * 0.5; i++) {
        const a = Math.random() * TAU, sp = 6 + size * 0.9;
        this.smoke.emit(x, y + 0.6, z, Math.cos(a) * sp, 1.2, Math.sin(a) * sp, 2.2, size * 0.7, 0.42, 0.36, 0.28, 0.5, -0.3, 1.4, 2.8);
      }
      this.scorch(x, z, size * 1.5 + 2);
    }
    if (o.debris !== false && size >= 4) this.chunksBurst(x, y + 1, z, Math.min(26, Math.floor(size * 1.6)), 10 + size * 1.4, Math.min(2.2, 0.4 + size * 0.07), o.palette ?? [0x2a2724, 0x3b332c, 0x55483a, 0x1b1b1d], !!o.burn);
    this.flash = Math.max(this.flash, Math.min(1, 0.4 + size * 0.04));
    this.flashPos.set(x, y + 6, z);
    this.onShake?.(o.shake ?? Math.min(1.6, size * 0.06), x, y, z);
    if (o.tint !== undefined) this.light.color.setHex(o.tint);
    else this.light.color.setHex(0xff8a3a);
  }
  /** A tall low-poly style water column + spray, for bombs and wrecks hitting the sea or a lake. */
  splash(x: number, z: number, size = 10) {
    const y = 0.4;
    const n = Math.ceil((14 + size * 2.4) * this.density);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, r = Math.random() * size * 0.35;
      const up = size * (1.1 + Math.random() * 1.4), out = size * (0.15 + Math.random() * 0.45);
      this.smoke.emit(x + Math.cos(a) * r, y, z + Math.sin(a) * r, Math.cos(a) * out, up, Math.sin(a) * out, 1.6 + Math.random() * 1.0, size * (0.28 + Math.random() * 0.3), 0.86, 0.95, 1.0, 0.7, 7.5, 0.35, 1.3);
    }
    for (let i = 0; i < 10 * this.density; i++) {
      const a = Math.random() * TAU, sp = size * (0.7 + Math.random() * 0.9);
      this.smoke.emit(x, y + 0.3, z, Math.cos(a) * sp, 1.0, Math.sin(a) * sp, 2.4, size * 0.55, 0.78, 0.92, 1.0, 0.45, -0.2, 1.2, 2.4);
    }
    this.sparks(x, y + 1, z, 10, size * 1.6, 0.3, 0.9, 0.6, 18);
  }
  /** A brief coloured flash of light (muzzle flash, lightning arc...). */
  pulse(p: THREE.Vector3, amount = 0.5, tint = 0xff8a3a) {
    this.flash = Math.max(this.flash, amount);
    this.flashPos.copy(p);
    this.light.color.setHex(tint);
  }
  nearestFire(x: number, y: number, z: number, maxD: number): Fire | null {
    let best: Fire | null = null;
    let bd = maxD * maxD;
    for (const f of this.fires) {
      if (!f.alive) continue;
      const d = (f.x - x) ** 2 + (f.y - y) ** 2 + (f.z - z) ** 2;
      if (d < bd) { bd = d; best = f; }
    }
    return best;
  }
  clear() {
    for (const f of this.fires) if (f.max < 1e8) f.alive = false;
    for (const b of this.balls) { b.on = false; b.mesh.visible = false; }
    for (const r of this.rings) { r.on = false; r.mesh.visible = false; }
    for (const s of this.scorches) { s.on = false; s.mesh.visible = false; }
    for (const c of this.chunks) c.on = false;
    this.flash = 0;
    this.light.intensity = 0;
  }

  // ---------------------------------------------------------------- per frame
  update(dt: number, t: number, cam: THREE.Camera) {
    time.value = t;
    const d = this.dummy;
    // fires
    let n = 0;
    let nearest: Fire | null = null;
    let nearD = 1e12;
    for (const f of this.fires) {
      if (!f.alive) continue;
      f.ttl -= dt;
      if (f.ttl <= 0) { f.alive = false; continue; }
      const life = f.fade ? clamp(Math.min(f.ttl / (f.max * 0.35), (f.max - f.ttl) / 0.4 + 0.15), 0, 1) : 1;
      const s = f.size * (0.3 + 0.7 * life);
      const dx = f.x - cam.position.x, dz = f.z - cam.position.z, dist2 = dx * dx + dz * dz;
      if (dist2 < nearD) { nearD = dist2; nearest = f; }
      if (dist2 > 1500 * 1500) continue;
      const flick = 0.85 + 0.3 * Math.sin(t * 17 + f.phase[0] * 40) * Math.sin(t * 9.3 + f.phase[1] * 20);
      for (let i = 0; i < TONGUES; i++) {
        const a = f.phase[i] * TAU, r = i === 0 ? 0 : s * 0.38;
        const hgt = s * (i === 0 ? 2.3 : 1.45 + 0.6 * f.phase[i]) * flick * (1 + 0.25 * Math.sin(t * 8 + i * 2));
        d.position.set(f.x + Math.cos(a + t * 0.4) * r, f.y, f.z + Math.sin(a + t * 0.4) * r);
        d.rotation.set(this.wind.y * 0.012, a, -this.wind.x * 0.012);
        const w = s * (i === 0 ? 1.05 : 0.8);
        d.scale.set(w, hgt, w);
        d.updateMatrix();
        this.flames.setMatrixAt(n, d.matrix);
        (this.flames.instanceColor as THREE.InstancedBufferAttribute).setXYZ(n, f.phase[i], 0, 0);
        n++;
      }
      // smoke column + embers
      f.smokeAcc += dt * (3 + s * 1.3) * this.density;
      while (f.smokeAcc > 1) {
        f.smokeAcc -= 1;
        this.smoke.emit(
          f.x + (Math.random() - 0.5) * s * 0.7, f.y + s * 1.6, f.z + (Math.random() - 0.5) * s * 0.7,
          this.wind.x * 0.7 + (Math.random() - 0.5), 3.5 + Math.random() * 3.5, this.wind.y * 0.7 + (Math.random() - 0.5),
          3.4 + Math.random() * 2.4, s * (1.4 + Math.random()), 0.1, 0.1, 0.11, 0.55 * life + 0.15, -0.9, 0.4, 3.2,
        );
      }
      f.emberAcc += dt * (4 + s * 1.6) * this.density;
      while (f.emberAcc > 1) {
        f.emberAcc -= 1;
        this.glow.emit(
          f.x + (Math.random() - 0.5) * s, f.y + s * 0.8, f.z + (Math.random() - 0.5) * s,
          this.wind.x * 0.8 + (Math.random() - 0.5) * 3, 5 + Math.random() * 7, this.wind.y * 0.8 + (Math.random() - 0.5) * 3,
          1 + Math.random() * 1.3, 0.45 + Math.random() * 0.5, 0.9, -1.5, 0.3,
        );
      }
    }
    this.flames.count = n;
    this.flames.instanceMatrix.needsUpdate = true;
    if (this.flames.instanceColor) this.flames.instanceColor.needsUpdate = true;
    this.glow.update(dt);

    // fireballs
    for (const b of this.balls) {
      if (!b.on) continue;
      b.age += dt;
      const k = b.age / b.dur;
      if (k >= 1) { b.on = false; b.mesh.visible = false; continue; }
      b.mat.uniforms.t.value = k;
      b.mesh.scale.setScalar(b.r * (0.25 + Math.sqrt(k) * 1.0));
      b.mesh.position.y += dt * b.r * 0.6;
    }
    for (const r of this.rings) {
      if (!r.on) continue;
      r.age += dt;
      const k = r.age / r.dur;
      if (k >= 1) { r.on = false; r.mesh.visible = false; continue; }
      if (r.ground) r.mesh.rotation.set(-Math.PI / 2, 0, 0);
      else r.mesh.quaternion.copy(cam.quaternion);
      r.mesh.scale.setScalar(r.r * (0.1 + Math.sqrt(k)));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.8;
    }
    for (const s of this.scorches) {
      if (!s.on) continue;
      s.age += dt;
      const k = s.age / s.life;
      if (k >= 1) { s.on = false; s.mesh.visible = false; continue; }
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.72 * (1 - Math.max(0, k - 0.6) / 0.4);
    }

    // debris
    let cn = 0;
    for (let i = 0; i < MAX_CHUNKS; i++) {
      const c = this.chunks[i];
      if (!c.on) continue;
      c.life -= dt;
      if (c.life <= 0) { c.on = false; continue; }
      c.vy -= 26 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      c.rx += c.wx * dt; c.ry += c.wy * dt; c.rz += c.wz * dt;
      const g = groundAt(c.x, c.z) + c.s * 0.4;
      if (c.y < g) {
        c.y = g;
        c.vy = Math.abs(c.vy) > 5 ? -c.vy * 0.32 : 0;
        c.vx *= 0.6; c.vz *= 0.6; c.wx *= 0.5; c.wy *= 0.5; c.wz *= 0.5;
      }
      if ((c.burn || c.life > 3) && Math.random() < dt * 8) {
        this.smoke.emit(c.x, c.y, c.z, 0, 1.5, 0, 1.6, c.s * 1.6, 0.14, 0.14, 0.14, 0.5, -0.6, 0.5, 2);
        if (c.burn) this.glow.emit(c.x, c.y, c.z, 0, 2, 0, 0.5, 0.9, 0.9, -1, 0.3);
      }
      d.position.set(c.x, c.y, c.z);
      d.rotation.set(c.rx, c.ry, c.rz);
      d.scale.set(c.s, c.s * 0.6, c.s * 1.2);
      d.updateMatrix();
      // compact matrices so instanceColor index stays aligned with chunk index
      this.chunkMesh.setMatrixAt(i, d.matrix);
      cn = i + 1;
    }
    for (let i = 0; i < MAX_CHUNKS; i++) {
      if (!this.chunks[i].on) {
        d.position.set(0, -9999, 0);
        d.scale.setScalar(0.0001);
        d.updateMatrix();
        this.chunkMesh.setMatrixAt(i, d.matrix);
      }
    }
    this.chunkMesh.count = Math.max(cn, 0);
    this.chunkMesh.instanceMatrix.needsUpdate = true;

    // light: explosion flash wins, otherwise the nearest blaze
    this.flash = Math.max(0, this.flash - dt * 2.6);
    if (this.flash > 0.02) {
      this.light.position.copy(this.flashPos);
      this.light.intensity = this.flash * 900;
    } else if (nearest && nearD < 420 * 420) {
      this.glowPos.set(nearest.x, nearest.y + nearest.size * 1.5, nearest.z);
      this.light.position.copy(this.glowPos);
      this.light.color.setHex(0xff7a2a);
      this.light.intensity = (110 + nearest.size * 28) * (0.8 + 0.4 * Math.sin(t * 23) * Math.sin(t * 7.1)) * (1 - Math.sqrt(nearD) / 480);
    } else this.light.intensity = 0;
  }

  dispose() {
    this.scene.remove(this.group);
    this.glow.dispose();
    this.flameMat.dispose();
    this.flames.geometry.dispose();
    this.chunkMesh.geometry.dispose();
    this.chunkMesh.dispose();
    for (const b of this.balls) b.mat.dispose();
  }
}
