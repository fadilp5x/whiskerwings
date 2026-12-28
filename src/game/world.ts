import * as THREE from "three";
import { WaterReflection } from "./reflection";
import { buildScenery } from "./scenery";
import { Chunked, GeoBuilder, PRIM as P } from "./geo";
import { Particles } from "./particles";
import { Grass } from "./grass";
import { Aurora } from "./aurora";
import { buildFestival, findFestSite, type FestSite } from "./festival";
import { setConeOpacity, softCone } from "./lightcone";
import { buildWaterfall, findFallSite, type FallSite } from "./waterfall";
import { createPlaneModel } from "./planeModel";
import { makeWorldMaterial, makeFoliageMaterial, seaU } from "./detail";
import { SunShafts } from "./shafts";
import { ContactShadows } from "./contact";
import { TAU, clamp, fbm, hash2, lerp, mulberry32, pick, smoothstep, vnoise } from "./noise";
import {
  FLAT_H, LIGHTHOUSE_ISLE, LUCKY_CAT, PALM_ISLE, PASTURE, PLAZA_R, RING_R, ROADS, RUNWAY,
  VILLAGE_R, WINDMILL, WORLD_HALF, groundAt, heightAt, inAirfield, inLake, type V2,
} from "./terrain";

export interface Collider { x: number; z: number; r: number; top: number; soft: boolean }

export class ColliderHash {
  private cell = 60;
  private map = new Map<number, Collider[]>();
  count = 0;
  forEach(fn: (c: Collider) => void) {
    for (const a of this.map.values()) for (const c of a) fn(c);
  }
  add(c: Collider) {
    const k = Math.floor(c.x / this.cell) * 20011 + Math.floor(c.z / this.cell);
    const a = this.map.get(k);
    if (a) a.push(c);
    else this.map.set(k, [c]);
    this.count++;
  }
  query(x: number, z: number, rad: number, fn: (c: Collider) => void) {
    const i0 = Math.floor((x - rad) / this.cell), i1 = Math.floor((x + rad) / this.cell);
    const j0 = Math.floor((z - rad) / this.cell), j1 = Math.floor((z + rad) / this.cell);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const a = this.map.get(i * 20011 + j);
        if (a) for (const c of a) fn(c);
      }
  }
}

export interface Fountain { x: number; y: number; z: number; s: number }

const WALLS = [0xfff1dc, 0xf6e3c4, 0xffd9c7, 0xd9ecf2, 0xf8e8a8, 0xe9d4f0, 0xffe0b8];
const ROOFS = [0xc9553d, 0x2e9ca6, 0xe0a93b, 0x7c4a7c, 0x4f7ac7, 0xb34040, 0x4c9a5f];
const DOORS = [0x7a4a2b, 0x2e5d8a, 0xa23b3b, 0x2f7d4a];
const FOLIAGE = [0x4fa83d, 0x62b84a, 0x3f9a4a, 0x7bc24f, 0x58b552];
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function ribbon(pts: V2[], w: number, yOff: number, closed = false): THREE.BufferGeometry {
  const n = pts.length;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[closed ? (i - 1 + n) % n : Math.max(i - 1, 0)];
    const b = pts[closed ? (i + 1) % n : Math.min(i + 1, n - 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1;
    tx /= l; tz /= l;
    const nx = -tz, nz = tx;
    const [px, pz] = pts[i];
    const bias = Math.hypot(px, pz) > VILLAGE_R + 10 ? 0.6 : 0;
    const y = groundAt(px, pz) + yOff + bias;
    pos.push(px + nx * w / 2, y, pz + nz * w / 2, px - nx * w / 2, y, pz - nz * w / 2);
  }
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n;
    const l0 = i * 2, r0 = i * 2 + 1, l1 = j * 2, r1 = j * 2 + 1;
    idx.push(l0, l1, r0, r0, l1, r1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export class World {
  group = new THREE.Group();
  hash = new ColliderHash();
  fountains: Fountain[] = [];
  nightF = 0;
  elevation = 1;
  tod = 0.42;
  autoTime = true;
  postTime: (() => void) | null = null;
  auroraK = 1;
  sunDir = new THREE.Vector3(0, 1, 0);
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  windowMat: THREE.MeshLambertMaterial;
  wind = new THREE.Vector2(3.5, 1.2);
  private vcMat = makeWorldMaterial();
  /** plain material for parts that move (world-space noise would swim on them) */
  private vcMatPlain = new THREE.MeshLambertMaterial({ vertexColors: true });
  private foliageMat = makeFoliageMaterial();
  readonly contact = new ContactShadows();
  shafts!: SunShafts;
  /** 0..1 overcast/storm amount, written by Game each frame */
  storm = 0;
  private stat = new Chunked(500, 0.05);
  private glow = new Chunked(500, 0);
  private trees = new Chunked(400, 0.08);
  grass!: Grass;
  fallSite: FallSite | null = null;
  festSite: FestSite | null = null;
  private roads = new GeoBuilder();
  private anim: ((dt: number, t: number) => void)[] = [];
  sky!: THREE.Group;
  aurora?: Aurora;
  skyMat!: THREE.ShaderMaterial;
  sunMesh!: THREE.Mesh;
  moonMesh!: THREE.Mesh;
  stars!: THREE.Points;
  clouds: THREE.Mesh[] = [];
  cloudMat!: THREE.ShaderMaterial;
  private sea!: THREE.Mesh;
  /** planar reflection of the scene for the sea and lakes; null until enabled */
  reflection: WaterReflection | null = null;
  private reflEnabled = false;
  private shoreU = { shoreTex: { value: null as THREE.Texture | null }, shoreTime: { value: 0 } };
  private reflU = { reflectTex: { value: null as THREE.Texture | null }, reflectMat: { value: new THREE.Matrix4() }, reflectK: { value: 0 } };
  private seaPos!: Float32Array;
  private seaBase!: Float32Array;
  private seaGeo!: THREE.BufferGeometry;
  private beam!: THREE.Mesh;
  private fountainAcc = 0;
  private rng = mulberry32(20240607);
  private tmpCol = new THREE.Color();
  private tmpCol2 = new THREE.Color();
  private ownDisposables: { dispose(): void }[] = [];

  constructor(public scene: THREE.Scene, public particles: Particles) {
    this.scene.add(this.group);
    this.windowMat = new THREE.MeshLambertMaterial({ color: 0x9fd0ee, emissive: 0xffc65a, emissiveIntensity: 0 });
    this.hemi = new THREE.HemisphereLight(0xbfe3ff, 0x7a8f5a, 0.9);
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera;
    c.left = -170; c.right = 170; c.top = 170; c.bottom = -170; c.near = 10; c.far = 950;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.5;
    this.sun.shadow.radius = 2.5;
    scene.add(this.hemi, this.sun, this.sun.target);
    scene.fog = new THREE.Fog(0xbfe3ff, 260, 2300);
  }

  async build(progress: (p: number, label: string) => void) {
    progress(0.04, "Sculpting the island…");
    await tick();
    this.buildTerrain();
    progress(0.2, "Filling the sea & painting the sky…");
    await tick();
    this.buildSea();
    this.buildSky();
    progress(0.34, "Raising the village…");
    await tick();
    this.buildRoads();
    this.buildVillage();
    progress(0.55, "Paving the airfield…");
    await tick();
    this.buildAirfield();
    progress(0.68, "Planting forests…");
    await tick();
    const preFall = findFallSite();
    this.festSite = findFestSite([{ x: 0, z: 0, r: VILLAGE_R + 250 }, ...(preFall ? preFall.path.filter((_, i) => i % 8 === 0).map((q) => ({ x: q.x, z: q.z, r: 170 })) : [])]);
    this.buildVegetation();
    progress(0.82, "Placing landmarks…");
    await tick();
    this.buildLandmarks();
    this.buildFarm();
    buildScenery({ material: this.vcMat, group: this.group, anim: this.anim, night: () => this.nightF, addCollider: (x, z, r, top) => this.hash.add({ x, z, r, top, soft: false }) });
    if (this.festSite) buildFestival(this.festSite, { group: this.group, anim: this.anim, night: () => this.nightF, vcMat: this.vcMatPlain, addCollider: (x, z, r, top) => this.hash.add({ x, z, r, top, soft: false }), dispose: this.ownDisposables });
    this.fallSite = buildWaterfall({ group: this.group, anim: this.anim, night: () => this.nightF, tree: (x, z, s, k) => this.tree(x, z, s, k), blocked: (x, z) => this.nearRoad(x, z, 10), dispose: this.ownDisposables }, preFall);
    progress(0.92, "Polishing the pixels…");
    await tick();
    const roadMesh = this.roads.build(this.vcMat, false);
    if (roadMesh) { roadMesh.receiveShadow = true; this.group.add(roadMesh); }
    this.stat.buildInto(this.group, this.vcMat, true);
    this.glow.buildInto(this.group, this.windowMat, false);
    this.trees.buildInto(this.group, this.foliageMat, true);
    this.contact.build(this.group);
    this.grass = new Grass(this.group, (x, z) => this.nearRoad(x, z, 7) || (!!this.festSite && Math.hypot(x - this.festSite.x, z - this.festSite.z) < 60));
    this.setTimeOfDay(this.tod);
  }

  // ------------------------------------------------------------ terrain
  private buildTerrain() {
    const SEG = 320;
    const size = WORLD_HALF * 2;
    const step = size / SEG;
    const hs = new Float32Array((SEG + 1) * (SEG + 1));
    for (let j = 0; j <= SEG; j++)
      for (let i = 0; i <= SEG; i++) hs[j * (SEG + 1) + i] = heightAt(-WORLD_HALF + i * step, -WORLD_HALF + j * step);
    const tris = SEG * SEG * 2;
    const pos = new Float32Array(tris * 9);
    const col = new Float32Array(tris * 9);
    const nor = new Float32Array(tris * 9);
    const W = SEG + 1;
    // smooth per-vertex normals + colours from the height grid: no more one-colour-per-triangle felt
    const vn = new Float32Array(W * W * 3);
    const vc = new Float32Array(W * W * 3);
    const c = new THREE.Color();
    const c2 = new THREE.Color();
    for (let j = 0; j <= SEG; j++)
      for (let i = 0; i <= SEG; i++) {
        const k = j * W + i;
        const hl = hs[j * W + Math.max(i - 1, 0)], hr = hs[j * W + Math.min(i + 1, SEG)];
        const hd = hs[Math.max(j - 1, 0) * W + i], hu = hs[Math.min(j + 1, SEG) * W + i];
        const nx = (hl - hr) / (2 * step), nz = (hd - hu) / (2 * step);
        const nl = Math.hypot(nx, 1, nz);
        const x = -WORLD_HALF + i * step, z = -WORLD_HALF + j * step;
        // rock relief: fine noise bends the normal on steep/high ground so light catches stone ridges
        const rk = hs[k] > 3 ? Math.max(smoothstep(0.85, 0.6, 1 / nl), smoothstep(110, 170, hs[k]) * 0.8) : 0;
        const bx = (vnoise(x * 0.17, z * 0.17) - 0.5) + (vnoise(x * 0.43 + 7, z * 0.43) - 0.5) * 0.5;
        const bz = (vnoise(x * 0.17 + 5, z * 0.17 - 3) - 0.5) + (vnoise(x * 0.43, z * 0.43 + 9) - 0.5) * 0.5;
        const rx = nx + bx * 0.9 * rk, rz = nz + bz * 0.9 * rk;
        const rl = Math.hypot(rx, 1, rz);
        vn[k * 3] = rx / rl; vn[k * 3 + 1] = 1 / rl; vn[k * 3 + 2] = rz / rl;
        this.terrainColor(hs[k], vn[k * 3 + 1], x, z, c, c2);
        const jit = 0.97 + hash2(x * 0.23, z * 0.31) * 0.06;
        vc[k * 3] = c.r * jit; vc[k * 3 + 1] = c.g * jit; vc[k * 3 + 2] = c.b * jit;
      }
    // cavity AO: ground that sits lower than its surroundings (gullies, rock folds, valley floors) is darkened a touch,
    // ridges stay clean. Baked into the vertex colours = free at runtime, identical on every quality tier.
    for (let j = 3; j <= SEG - 3; j++)
      for (let i = 3; i <= SEG - 3; i++) {
        const k = j * W + i;
        if (hs[k] < 2.4) continue;
        const ring = (hs[k - 3] + hs[k + 3] + hs[k - 3 * W] + hs[k + 3 * W]) * 0.25;
        const lap = ring - hs[k];
        const ao = 1 - clamp(lap * 0.03, 0, 0.2) + clamp(-lap * 0.006, 0, 0.04);
        vc[k * 3] *= ao; vc[k * 3 + 1] *= ao; vc[k * 3 + 2] *= ao;
      }
    let o = 0;
    const put = (i0: number, j0: number, i1: number, j1: number, i2: number, j2: number) => {
      const idx = [j0 * W + i0, j1 * W + i1, j2 * W + i2];
      for (let q = 0; q < 3; q++) {
        const k = idx[q];
        const ii = k % W, jj = (k - ii) / W;
        pos[o * 9 + q * 3] = -WORLD_HALF + ii * step;
        pos[o * 9 + q * 3 + 1] = hs[k];
        pos[o * 9 + q * 3 + 2] = -WORLD_HALF + jj * step;
        nor[o * 9 + q * 3] = vn[k * 3]; nor[o * 9 + q * 3 + 1] = vn[k * 3 + 1]; nor[o * 9 + q * 3 + 2] = vn[k * 3 + 2];
        col[o * 9 + q * 3] = vc[k * 3]; col[o * 9 + q * 3 + 1] = vc[k * 3 + 1]; col[o * 9 + q * 3 + 2] = vc[k * 3 + 2];
      }
      o++;
    };
    for (let j = 0; j < SEG; j++)
      for (let i = 0; i < SEG; i++) {
        put(i, j, i, j + 1, i + 1, j);
        put(i + 1, j, i, j + 1, i + 1, j + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.vcMat);
    m.receiveShadow = true;
    this.group.add(m);
  }

  private c3 = new THREE.Color();
  private terrainColor(h: number, ny: number, x: number, z: number, out: THREE.Color, tmp: THREE.Color) {
    const r = Math.hypot(x, z);
    if (h < 2.4) {
      out.set(0xe9dba5);
      if (h < 0) out.lerp(tmp.set(0x2d7ea0), smoothstep(0, -24, h));
      if (h < 0 && h > -2) out.lerp(tmp.set(0xf3e6b3), 0.4);
      return;
    }
    const patch = vnoise(x * 0.012, z * 0.012);
    out.set(0x9bd75a).lerp(tmp.set(0x62ad3d), clamp(patch * 1.3 - 0.1, 0, 1));
    if (r < VILLAGE_R + 20) out.lerp(tmp.set(0xa9de68), 0.6);
    if (Math.hypot(x - PASTURE.x, z - PASTURE.z) < 150) out.lerp(tmp.set(0xb3e070), 0.5);
    if (h > 95) out.lerp(tmp.set(0x8c9199), smoothstep(95, 150, h) * 0.9);
    if (ny < 0.8 || h > 95) {
      // rock: warm/cool strata bands, dark cracks and mossy ledges, so mountains read as stone rather than faceted felt
      const strata = smoothstep(0.3, 0.7, 0.5 + 0.5 * Math.sin(h * 0.42 + vnoise(x * 0.025, z * 0.025) * 7));
      const warm = vnoise(x * 0.018 + 9, z * 0.018 - 4);
      const rock = tmp.set(0x9a9ca3).lerp(this.c3.set(0x5d616b), strata).lerp(this.c3.set(0x93806a), warm * 0.6);
      const crack = Math.max(smoothstep(0.44, 0.5, vnoise(x * 0.1 + 3, z * 0.1 - 1)), smoothstep(0.47, 0.53, vnoise(x * 0.23, z * 0.23 + 4)) * 0.7) * smoothstep(0.9, 0.6, ny);
      rock.multiplyScalar(1 - 0.3 * crack);
      out.lerp(rock, smoothstep(0.8, 0.55, ny) + smoothstep(95, 150, h) * 0.6 > 1 ? 1 : smoothstep(0.8, 0.55, ny) + smoothstep(95, 150, h) * 0.6);
    }
    if (h > 175) out.lerp(tmp.set(0xf4f8ff), smoothstep(175, 215, h));
    if (h < 5) out.lerp(tmp.set(0xe9dba5), smoothstep(5, 2.4, h));
  }

  private buildSea() {
    const mat = new THREE.MeshPhongMaterial({
      color: 0x3bb8d8, specular: 0x99ddff, shininess: 70, transparent: true, opacity: 0.82, flatShading: true,
    });
    // Reuse the live sky gradient and celestial directions in the original sea pass.
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.skyTop = this.skyMat.uniforms.top;
      shader.uniforms.skyRim = this.skyMat.uniforms.horizon;
      shader.uniforms.sunDirection = { value: this.sunDir };
      shader.uniforms.shoreTex = this.shoreU.shoreTex;
      shader.uniforms.shoreTime = this.shoreU.shoreTime;
      shader.uniforms.reflectTex = this.reflU.reflectTex;
      shader.uniforms.reflectMat = this.reflU.reflectMat;
      shader.uniforms.reflectK = this.reflU.reflectK;
      shader.uniforms.seaStorm = seaU.uStorm;
      shader.vertexShader = "varying vec3 waterWorld; varying vec4 reflUv; uniform mat4 reflectMat;\n" + shader.vertexShader.replace(
        "#include <worldpos_vertex>", "#include <worldpos_vertex>\nwaterWorld=(modelMatrix*vec4(transformed,1.0)).xyz; reflUv=reflectMat*vec4(waterWorld,1.0);"
      );
      shader.fragmentShader = "varying vec3 waterWorld; varying vec4 reflUv; uniform vec3 skyTop, skyRim, sunDirection; uniform sampler2D reflectTex; uniform float reflectK; uniform float seaStorm; uniform sampler2D shoreTex; uniform float shoreTime;\n" +
        shader.fragmentShader.replace("#include <opaque_fragment>", `
          vec3 viewRay = normalize(waterWorld-cameraPosition);
          vec3 faceNormal = normalize(cross(dFdx(waterWorld),dFdy(waterWorld)));
          vec3 ray = reflect(viewRay,faceNormal);
          float fresnel = pow(1.0-abs(dot(viewRay,faceNormal)),3.0);
          vec3 reflection = mix(skyRim,skyTop,sqrt(clamp(ray.y,0.0,1.0)));
          reflection += vec3(1.0,.78,.42)*pow(max(dot(ray,sunDirection),0.0),100.0)*smoothstep(-.02,.12,sunDirection.y);
          reflection += vec3(.52,.70,1.0)*pow(max(dot(ray,-sunDirection),0.0),190.0)*smoothstep(.02,.12,-sunDirection.y);
          if (reflectK > 0.5) {
            // real scene reflection, wobbled by the facet normal so the low-poly swell breaks it up
            float camD = length(waterWorld.xz - cameraPosition.xz);
            vec2 wob = faceNormal.xz * (0.055 + seaStorm * 0.11) * reflUv.w;
            vec2 ruv = reflUv.xy + wob;
            // distance + storm blur: the mirror softens far away and when the sea is rough (3 taps, no extra pass)
            float bl = (smoothstep(150.0, 1100.0, camD) * 0.012 + seaStorm * 0.014) * reflUv.w;
            vec3 mirror = texture2DProj(reflectTex, vec4(ruv, reflUv.zw)).rgb;
            if (bl > 0.0006) {
              mirror = mirror * 0.5 + 0.25 * (texture2DProj(reflectTex, vec4(ruv + vec2(bl, bl * 0.6), reflUv.zw)).rgb + texture2DProj(reflectTex, vec4(ruv - vec2(bl, bl * 0.6), reflUv.zw)).rgb);
            }
            float fade = 1.0 - smoothstep(900.0, 2600.0, camD);
            reflection = mix(reflection, mirror, 0.92 * fade * (1.0 - seaStorm * 0.45));
            outgoingLight = mix(outgoingLight,reflection,.16+.62*fresnel);
          } else {
            outgoingLight = mix(outgoingLight,reflection,.08+.43*fresnel);
          }
          // sun glitter: sparkling facets along the sun path, stylised as crisp low-poly glints
          vec2 gc = floor(waterWorld.xz * 0.9 + vec2(shoreTime * 0.35, -shoreTime * 0.22));
          float gr = fract(sin(dot(gc, vec2(127.1, 311.7))) * 43758.5453);
          float gl = smoothstep(0.93, 1.0, gr) * pow(max(dot(ray, sunDirection), 0.0), 14.0) * smoothstep(0.0, 0.15, sunDirection.y);
          outgoingLight += vec3(1.0, 0.93, 0.72) * gl * 2.2;
          // soft scrolling swell tint so open water is never flat
          float swell = sin(waterWorld.x * 0.045 + shoreTime * 0.5) * sin(waterWorld.z * 0.05 - shoreTime * 0.4);
          outgoingLight *= 1.0 + swell * 0.05;
          // shallows + animated shoreline foam from a baked height map of the seabed
          float sh = texture2D(shoreTex, waterWorld.xz / 3400.0 + 0.5).r * 120.0 - 60.0;
          float shallow = smoothstep(-9.0, -0.4, sh);
          outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.62, 1.25, 1.12) + vec3(0.02, 0.09, 0.07), shallow * 0.75);
          vec2 cell = floor(waterWorld.xz * 0.11);
          float rnd = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
          float wave = 0.5 + 0.5 * sin(shoreTime * 1.2 + sh * 2.2 + rnd * 6.28);
          float foam = smoothstep(-1.5, -0.3, sh) * smoothstep(0.35, 0.95, wave * 0.75 + rnd * 0.2) * 0.8;
          foam += smoothstep(-0.55, 0.0, sh) * 0.45;
          outgoingLight = mix(outgoingLight, vec3(0.97, 0.99, 1.0), clamp(foam, 0.0, 1.0) * 0.7);
          #include <opaque_fragment>
        `);
    };
    this.bakeShore();
    const geo = new THREE.PlaneGeometry(3400, 3400, 100, 100);
    geo.rotateX(-Math.PI / 2);
    this.seaGeo = geo;
    this.seaPos = geo.attributes.position.array as Float32Array;
    this.seaBase = this.seaPos.slice();
    this.sea = new THREE.Mesh(geo, mat);
    this.sea.position.y = -0.05;
    this.group.add(this.sea);
    const far = new THREE.Mesh(
      new THREE.PlaneGeometry(30000, 30000).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: 0x2f8fb3 })
    );
    far.position.y = -3;
    this.group.add(far);
    this.ownDisposables.push(mat, geo);
  }

  private buildSky() {
    this.sky = new THREE.Group();
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x3d9bf0) }, horizon: { value: new THREE.Color(0xbfe3ff) }, sunDir: { value: this.sunDir }, glow: { value: new THREE.Color(0xffd9a0) }, glowK: { value: 1 } },
      vertexShader: "varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 glow; uniform float glowK; varying vec3 vP;
        void main(){ vec3 d=normalize(vP); float h=d.y; float t=pow(clamp(h,0.0,1.0),0.5); vec3 c=mix(horizon,top,t);
          float sd=max(dot(d,sunDir),0.0);
          float g=(pow(sd,6.0)*0.28+pow(sd,48.0)*0.5)*glowK*smoothstep(-0.15,0.1,sunDir.y);
          c=mix(c,glow,clamp(g,0.0,0.75)*(1.0-0.5*clamp(h,0.0,1.0)));
          c=mix(c,horizon*1.06,smoothstep(0.18,0.0,abs(h))*0.35);
          gl_FragColor=vec4(c,1.0);
          #include <colorspace_fragment>
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(3600, 24, 14), this.skyMat);
    dome.renderOrder = -10;
    this.sky.add(dome);
    this.sunMesh = new THREE.Mesh(new THREE.SphereGeometry(95, 14, 10), new THREE.MeshBasicMaterial({ color: 0xfff2c0, fog: false }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(190, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffe9a8, fog: false, transparent: true, opacity: 0.18, depthWrite: false }));
    const halo2 = new THREE.Mesh(new THREE.SphereGeometry(330, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffd48a, fog: false, transparent: true, opacity: 0.08, depthWrite: false }));
    this.sunMesh.add(halo, halo2);
    this.moonMesh = new THREE.Mesh(new THREE.SphereGeometry(65, 12, 10), new THREE.MeshBasicMaterial({ color: 0xe6edff, fog: false }));
    this.sky.add(this.sunMesh, this.moonMesh);
    this.shafts = new SunShafts(this.sky);
    const sp = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) {
      const th = Math.random() * TAU, ph = Math.acos(Math.random() * 0.98 + 0.02);
      sp[i * 3] = Math.sin(ph) * Math.cos(th) * 3400; sp[i * 3 + 1] = Math.cos(ph) * 3400; sp[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * 3400;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0, depthWrite: false }));
    this.sky.add(this.stars);
    // Northern lights: layered folded curtains (see aurora.ts)
    this.aurora = new Aurora(this.sky);
    this.ownDisposables.push(this.aurora);
    this.group.add(this.sky);

    // clouds: soft, fresnel-faded puffs (never solid grey blobs)
    this.cloudMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.FrontSide,
      uniforms: {
        uSun: { value: new THREE.Vector3(0, 1, 0) },
        uLit: { value: new THREE.Color(0xffffff) },
        uShade: { value: new THREE.Color(0xa9bbd6) },
        uOpacity: { value: 0.85 },
      },
      vertexShader: `attribute vec3 aN; varying vec3 vN; varying vec3 vV;
        void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vN = normalize(mat3(modelMatrix)*aN); vV = normalize(cameraPosition-wp.xyz); gl_Position = projectionMatrix*viewMatrix*wp; }`,
      fragmentShader: `uniform vec3 uSun,uLit,uShade; uniform float uOpacity; varying vec3 vN; varying vec3 vV;
        void main(){
          vec3 n = normalize(vN); float ndv = abs(dot(n, normalize(vV)));
          float l = dot(n, uSun)*0.5+0.5; l = smoothstep(0.15,0.95,l);
          vec3 col = mix(uShade, uLit, l);
          col += uLit*0.18*pow(1.0-ndv,3.0)*max(dot(-normalize(vV),uSun),0.0); // silver lining
          float a = smoothstep(0.0,0.65,ndv)*uOpacity;
          gl_FragColor = vec4(col, a);
        }`,
    });
    this.ownDisposables.push(this.cloudMat);
    const rng = this.rng;
    const puff = new THREE.IcosahedronGeometry(1, 2).toNonIndexed();
    for (let i = 0; i < 46; i++) {
      const n = 5 + Math.floor(rng() * 5);
      const pos: number[] = [], nor: number[] = [];
      const pp = puff.attributes.position;
      const v = new THREE.Vector3();
      for (let k = 0; k < n; k++) {
        const r = 14 + rng() * 18;
        const cx = (k - n / 2) * 15 + rng() * 8, cy = rng() * 7 + (k % 2) * 3, cz = (rng() - 0.5) * 16;
        const sx = r * 1.6, sy = r * 0.95, sz = r * 1.4;
        for (let j = 0; j < pp.count; j++) {
          v.fromBufferAttribute(pp, j);
          nor.push(v.x, v.y, v.z);
          pos.push(cx + v.x * sx, cy + v.y * sy, cz + v.z * sz);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("aN", new THREE.Float32BufferAttribute(nor, 3));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, this.cloudMat);
      m.frustumCulled = false;
      m.renderOrder = 2;
      m.position.set((rng() - 0.5) * 4200, 230 + rng() * 140, (rng() - 0.5) * 4200);
      m.rotation.y = rng() * TAU;
      this.clouds.push(m);
      this.group.add(m);
      this.ownDisposables.push({ dispose: () => g.dispose() } as never);
    }
    puff.dispose();
  }

  setTimeOfDay(t: number) {
    this.tod = ((t % 1) + 1) % 1;
    const a = (this.tod - 0.25) * TAU;
    const e = Math.sin(a);
    this.elevation = e;
    this.sunDir.set(Math.cos(a) * 0.85, e, 0.5).normalize();
    const dayF = smoothstep(-0.08, 0.3, e);
    const sunset = clamp(1 - Math.abs(e - 0.03) / 0.3, 0, 1) * 0.9;
    const c = this.tmpCol, c2 = this.tmpCol2;
    const top = (this.skyMat.uniforms.top.value as THREE.Color);
    const hor = (this.skyMat.uniforms.horizon.value as THREE.Color);
    top.set(0x040818).lerp(c2.set(0x3d9bf0), dayF).lerp(c2.set(0x44508f), sunset);
    hor.set(0x1a2650).lerp(c2.set(0xbfe3ff), dayF).lerp(c2.set(0xff9d6b), sunset);
    (this.scene.fog as THREE.Fog).color.copy(hor);
    this.scene.background = hor;
    const day = e > 0;
    this.sun.color.set(day ? (sunset > 0.3 ? 0xffa066 : 0xfff1d6) : 0x8fa8ff);
    this.sun.intensity = day ? 2.7 * smoothstep(-0.02, 0.4, e) + 0.12 : 0.95 * smoothstep(0, -0.25, e) + 0.12;
    this.hemi.intensity = lerp(0.8, 0.95, dayF);
    this.hemi.color.set(0x3d4f8c).lerp(c.set(0xbfe3ff), dayF).lerp(c.set(0xffb08a), sunset * 0.5);
    this.hemi.groundColor.set(0x1d2740).lerp(c.set(0x7a8f5a), dayF);
    this.nightF = 1 - smoothstep(-0.16, 0.06, e);
    if (this.cloudMat) {
      const u = this.cloudMat.uniforms;
      (u.uSun.value as THREE.Vector3).copy(this.sunDir);
      (u.uLit.value as THREE.Color).set(0x6f7fb0).lerp(c.set(0xffffff), dayF).lerp(c.set(0xffc49a), sunset * 0.7);
      (u.uShade.value as THREE.Color).set(0x2b3558).lerp(c.set(0x9fb2d2), dayF).lerp(c.set(0xb98aa0), sunset * 0.6);
      u.uOpacity.value = 0.55 + 0.35 * dayF;
    }
    this.windowMat.emissiveIntensity = this.nightF * 1.5;
    this.windowMat.color.set(0x9fd0ee).lerp(c.set(0xffe2a0), this.nightF);
    (this.stars.material as THREE.PointsMaterial).opacity = smoothstep(-0.05, -0.3, e);
    this.sunMesh.position.copy(this.sunDir).multiplyScalar(3200);
    this.moonMesh.position.copy(this.sunDir).multiplyScalar(-3200);
    this.sunMesh.visible = e > -0.12;
    this.moonMesh.visible = e < 0.1;
    if (this.beam) setConeOpacity(this.beam, 0.9 * this.nightF);
    this.postTime?.();
  }

  private islandObjs: THREE.Object3D[] | null = null;
  /** Show/hide the home island (terrain, sea, village...) while keeping sky, sun and clouds. */
  setIslandVisible(v: boolean) {
    if (!this.islandObjs) this.islandObjs = this.group.children.filter((o) => o !== this.sky && !this.clouds.includes(o as THREE.Mesh));
    for (const o of this.islandObjs) o.visible = v;
  }

  // ------------------------------------------------------------ roads & village
  private buildRoads() {
    const r = this.roads;
    r.jitter = 0.015;
    const road = (pts: V2[], w: number, closed = false) => {
      r.add(ribbon(pts, w + 3.2, 0.3, closed), 0xd9d0bd);
      r.add(ribbon(pts, w, 0.42, closed), 0x4b4e57);
    };
    road(ROADS.eastWest, 14);
    road(ROADS.northSouth, 14);
    road(ROADS.ring, 14, true);
    road(ROADS.toAirfield, 12);
    road(ROADS.toLake, 12);
    road(ROADS.toFarm, 12);
    road(ROADS.toLuckyCat, 10);
    // dashes
    const dash = (pts: V2[], every: number, closed = false) => {
      for (let i = 0; i < pts.length - (closed ? 0 : 1); i += every) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const tx = b[0] - a[0], tz = b[1] - a[1];
        const y = groundAt(a[0], a[1]) + 0.5;
        if (Math.hypot(a[0], a[1]) < PLAZA_R + 6) continue;
        r.boxC(4.5, 0.06, 0.35, 0xf4efe0, a[0], y, a[1], { ry: -Math.atan2(tz, tx) });
      }
    };
    dash(ROADS.eastWest, 2); dash(ROADS.northSouth, 2); dash(ROADS.ring, 2, true);
    // plaza + paving
    r.add(P.cyl12, 0xe6dcc6, 0, FLAT_H + 0.25, 0, { sx: PLAZA_R * 2, sy: 0.3, sz: PLAZA_R * 2 });
    r.add(P.cyl12, 0xd8c9ab, 0, FLAT_H + 0.42, 0, { sx: 38, sy: 0.2, sz: 38 });
    r.add(P.cyl12, 0xeadfc8, 0, FLAT_H + 0.52, 0, { sx: 24, sy: 0.2, sz: 24 });
  }

  private lamp(x: number, z: number) {
    const b = this.stat.at(x, z), g = this.glow.at(x, z);
    const y = groundAt(x, z);
    b.cyl(0.18, 6.4, 0x33363d, x, y, z, 6);
    b.box(1.2, 0.2, 0.2, 0x33363d, x, y + 6.3, z);
    g.ico(0.55, 0xfff0c0, x, y + 6.6, z, 0);
  }

  private bench(x: number, z: number, ry: number) {
    const b = this.stat.at(x, z);
    b.push(x, groundAt(x, z), z, ry);
    b.box(2.6, 0.2, 0.8, 0x9a6a3b, 0, 0.7, 0);
    b.box(2.6, 0.7, 0.14, 0x9a6a3b, 0, 0.9, -0.36);
    b.box(0.15, 0.7, 0.7, 0x333333, -1.1, 0, 0);
    b.box(0.15, 0.7, 0.7, 0x333333, 1.1, 0, 0);
    b.pop();
  }

  /** record a contact-AO decal unless the ground is too steep for a flat quad */
  private contactAt(x: number, z: number, y: number, r: number, rz = r, rot = 0) {
    const sl = Math.abs(groundAt(x + 3, z) - groundAt(x - 3, z)) / 6 + Math.abs(groundAt(x, z + 3) - groundAt(x, z - 3)) / 6;
    if (sl > 0.3) return;
    this.contact.add(x, y + sl * r * 0.5, z, r, rz, rot);
  }

  private tree(x: number, z: number, s: number, kind: "round" | "pine" | "palm", collide = true) {
    if (this.festSite && Math.hypot(x - this.festSite.x, z - this.festSite.z) < 56) return;
    const b = this.trees.at(x, z);
    const y = groundAt(x, z);
    const rng = this.rng;
    this.contactAt(x, z, y, (kind === "pine" ? 2.7 : kind === "palm" ? 1.6 : 2.3) * s);
    if (kind === "pine") {
      b.cyl(0.5 * s, 3 * s, 0x7a5232, x, y, z, 6);
      const c = rng() < 0.5 ? 0x2f7d4a : 0x3b8f52;
      b.cone(3.6 * s, 4.2 * s, c, x, y + 2 * s, z, 6);
      b.cone(2.9 * s, 3.8 * s, c, x, y + 4.6 * s, z, 6);
      b.cone(2.0 * s, 3.4 * s, 0x47a05c, x, y + 7 * s, z, 6);
      if (collide) this.hash.add({ x, z, r: 2.4 * s, top: y + 10 * s, soft: true });
    } else if (kind === "round") {
      if (rng() < 0.22) {
        // slim birch: pale trunk, tall narrow light-green crown
        b.cyl(0.38 * s, 4.4 * s, 0xe6e1d3, x, y, z, 6);
        const bc = pick(rng, [0x9ccc65, 0xaed581, 0xc5e17a]);
        b.ico(2.3 * s, bc, x, y + 6.4 * s, z, 0, { sy: 5.2 * s });
        b.ico(1.6 * s, bc, x + 0.6 * s, y + 8.4 * s, z - 0.4 * s, 0);
        if (collide) this.hash.add({ x, z, r: 2.2 * s, top: y + 9.4 * s, soft: true });
        return;
      }
      b.cyl(0.55 * s, 3.4 * s, 0x7a5232, x, y, z, 6);
      const fc = rng() < 0.07 ? pick(rng, [0xe8863a, 0xd9553d, 0xf0b93a]) : pick(rng, FOLIAGE);
      b.ico(3.3 * s, fc, x, y + 5.2 * s, z, 0, { sy: 6.2 * s });
      b.ico(2.3 * s, fc, x + 1.3 * s, y + 7 * s, z + 0.6 * s, 0);
      if (collide) this.hash.add({ x, z, r: 3 * s, top: y + 8.6 * s, soft: true });
    } else {
      // palm
      const lean = (rng() - 0.5) * 0.5, ly = rng() * TAU;
      b.push(x, y, z, ly);
      for (let i = 0; i < 3; i++) b.cyl(0.4 * s, 3.2 * s, 0x9c6b3e, Math.sin(lean) * i * 3 * s * 0.5 * 1, i * 3 * s, 0, 6);
      const tx = Math.sin(lean) * 3 * s * 1.5, ty = 9.4 * s;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU;
        b.boxC(4.6 * s, 0.14, 1.2 * s, 0x3f9a4a, tx + Math.cos(a) * 2.2 * s, ty - 0.4, Math.sin(a) * 2.2 * s, { ry: -a, rz: -0.35 });
      }
      b.ico(0.5 * s, 0x7a5232, tx, ty - 0.5, 0, 0);
      b.pop();
      if (collide) this.hash.add({ x, z, r: 2.2 * s, top: y + 10 * s, soft: true });
    }
  }

  private nearRoad(x: number, z: number, d: number) {
    for (const k of ["toAirfield", "toLake", "toFarm", "toLuckyCat"] as const)
      for (const p of ROADS[k]) if (Math.abs(p[0] - x) < d && Math.abs(p[1] - z) < d && Math.hypot(p[0] - x, p[1] - z) < d) return true;
    return false;
  }

  private win(g: GeoBuilder, b: GeoBuilder, x: number, y: number, z: number, w: number, h: number, side = false) {
    if (!side) {
      b.boxC(w + 0.5, h + 0.5, 0.15, 0xffffff, x, y, z - 0.04);
      g.boxC(w, h, 0.2, 0xffffff, x, y, z);
    } else {
      b.boxC(0.15, h + 0.5, w + 0.5, 0xffffff, x - 0.04 * Math.sign(x), y, z);
      g.boxC(0.2, h, w, 0xffffff, x, y, z);
    }
  }

  private house(style: number, x: number, z: number, ry: number) {
    const rng = this.rng;
    const b = this.stat.at(x, z), g = this.glow.at(x, z);
    const wall = pick(rng, WALLS), roof = pick(rng, ROOFS), door = pick(rng, DOORS);
    let W = 10, D = 9, H = 5.5, RH = 4.2;
    if (style === 1) { W = 8; D = 8; H = 9; RH = 4; }
    if (style === 2) { W = 14; D = 8; H = 5; RH = 3.8; }
    if (style === 3) { W = 8; D = 8; H = 7; RH = 6.5; }
    this.contactAt(x, z, FLAT_H, W * 0.5 + 2.4, D * 0.5 + 2.4, ry);
    b.push(x, FLAT_H, z, ry); g.push(x, FLAT_H, z, ry);
    b.box(W, H, D, wall, 0, 0, 0);
    b.box(W + 0.3, 0.5, D + 0.3, 0xcfc6b4, 0, 0, 0);
    if (style === 3) b.cone(6.4, RH, roof, 0, H, 0, 8);
    else if (style === 0 || rng() < 0.5) b.gable(W + 1.2, RH, D + 1.2, roof, 0, H, 0, 0);
    else b.gable(D + 1.2, RH, W + 1.2, roof, 0, H, 0, Math.PI / 2);
    b.box(1.7, 3.1, 0.3, door, style === 2 ? 2.5 : 0, 0, D / 2 + 0.05);
    b.box(2.8, 0.3, 1.2, 0xbfb5a5, style === 2 ? 2.5 : 0, 0, D / 2 + 0.6);
    const floors = style === 1 ? 2 : 1;
    for (let f = 0; f < floors; f++) {
      const y = 3.4 + f * 3.6;
      if (style === 2) { this.win(g, b, -4.5, y, D / 2 + 0.06, 1.8, 1.8); this.win(g, b, -1, y, D / 2 + 0.06, 1.8, 1.8); this.win(g, b, 5.2, y, D / 2 + 0.06, 1.8, 1.8); }
      else { this.win(g, b, -W / 4 - 0.8, y, D / 2 + 0.06, 1.8, 1.8); if (f > 0 || style !== 0) this.win(g, b, W / 4 + 0.8, y, D / 2 + 0.06, 1.8, 1.8); }
      this.win(g, b, W / 2 + 0.05, y, 0, 1.8, 1.8, true);
      this.win(g, b, -W / 2 - 0.05, y, 0, 1.8, 1.8, true);
    }
    if (style !== 3) b.box(1.2, 3, 1.2, 0x9a5b45, W / 4, H + 1.4, -D / 4);
    if (style === 1) { b.box(3.2, 0.3, 1.4, 0x9a6a3b, 0, 5.4, D / 2 + 0.7); b.box(3.2, 0.7, 0.1, 0x9a6a3b, 0, 5.7, D / 2 + 1.35); }
    b.ico(1.2, pick(rng, FOLIAGE), W / 2 + 0.9, 0.6, D / 2 - 0.5, 0);
    if (rng() < 0.5) b.ico(0.9, pick(rng, [0xf06292, 0xfff176, 0xffffff, 0xba68c8]), -W / 2 - 0.6, 0.5, D / 2 - 0.5, 0);
    // fence bits
    if (rng() < 0.6) for (let i = -2; i <= 2; i++) b.box(0.2, 1.0, 0.2, 0xffffff, i * 2.4, 0, D / 2 + 4.5);
    b.pop(); g.pop();
    this.hash.add({ x, z, r: Math.max(W, D) * 0.62 + 1, top: FLAT_H + H + RH, soft: false });
  }

  private shop(kind: number, x: number, z: number, ry: number) {
    const rng = this.rng;
    const b = this.stat.at(x, z), g = this.glow.at(x, z);
    const W = 13, D = 10, H = 7.2;
    const wall = pick(rng, [0xfff1dc, 0xffe6d2, 0xe9f3f6, 0xf8eecb]);
    const accents = [0xe8453c, 0x2e9ca6, 0xf2a93b, 0x7c4a7c, 0x4f7ac7];
    const acc = accents[kind % accents.length];
    b.push(x, FLAT_H, z, ry); g.push(x, FLAT_H, z, ry);
    b.box(W, H, D, wall, 0, 0, 0);
    b.box(W + 0.8, 0.7, D + 0.8, acc, 0, H, 0);
    b.box(W + 0.4, 0.5, 0.5, 0xffffff, 0, H + 0.7, D / 2 + 0.2);
    for (let i = 0; i < 6; i++) b.boxC(W / 6, 0.15, 3.4, i % 2 ? 0xffffff : acc, -W / 2 + (i + 0.5) * (W / 6), 4.5, D / 2 + 1.5, { rx: 0.32 });
    b.boxC(6.4, 1.5, 0.3, acc, 0, 6.2, D / 2 + 0.2);
    g.boxC(5.6, 0.9, 0.2, 0xffffff, 0, 6.2, D / 2 + 0.4);
    b.box(1.8, 3.2, 0.3, 0x7a4a2b, 0, 0, D / 2 + 0.05);
    this.win(g, b, -4, 2.2, D / 2 + 0.06, 3.6, 2.4);
    this.win(g, b, 4, 2.2, D / 2 + 0.06, 3.6, 2.4);
    this.win(g, b, 0, 5.4 - 0.2, D / 2 + 0.06, 0.1, 0.1);
    this.win(g, b, W / 2 + 0.05, 3.4, 0, 2, 2, true);
    this.win(g, b, -W / 2 - 0.05, 3.4, 0, 2, 2, true);
    b.box(2.6, 0.3, 1.0, 0xbfb5a5, 0, 0, D / 2 + 0.5);
    // kind-specific props
    if (kind === 1) { // cafe
      for (const sx of [-3.6, 3.6]) {
        b.cyl(0.08, 3, 0x888888, sx, 0, D / 2 + 5, 6);
        b.cone(2.2, 0.9, sx > 0 ? 0xe8453c : 0xf2a93b, sx, 2.9, D / 2 + 5, 8);
        b.cyl(0.8, 0.9, 0xffffff, sx, 0, D / 2 + 5, 8);
      }
    } else if (kind === 3) { // flowers
      for (let i = 0; i < 6; i++) { b.box(1, 0.7, 0.8, 0x9a6a3b, -4.5 + i * 1.8, 0, D / 2 + 3.2); b.ico(0.6, pick(rng, [0xf06292, 0xfff176, 0xba68c8, 0xff8a65]), -4.5 + i * 1.8, 1.0, D / 2 + 3.2, 0); }
    } else if (kind === 2) { // fish
      for (let i = 0; i < 3; i++) { b.box(1.6, 0.8, 1, 0x8a6a45, -3 + i * 3, 0, D / 2 + 3); b.ico(0.4, 0xb8c4d0, -3 + i * 3, 1.1, D / 2 + 3, 0, { sx: 1.4 }); }
    } else if (kind === 0) { // bakery
      b.ico(0.7, 0xe0a050, 3.2, 0.6, D / 2 + 3, 0, { sx: 1.6 });
      b.ico(0.7, 0xe0a050, -3.2, 0.6, D / 2 + 3, 0, { sx: 1.6 });
      b.box(0.6, 3.5, 0.6, 0x9a5b45, W / 3, H + 0.5, -2);
    }
    b.pop(); g.pop();
    this.hash.add({ x, z, r: Math.max(W, D) * 0.62 + 1, top: FLAT_H + H + 1.2, soft: false });
  }

  private fountainMesh(x: number, z: number, s: number) {
    const b = this.stat.at(x, z);
    const y = FLAT_H + 0.5;
    b.cyl(9 * s, 1.5 * s, 0xcfd6dd, x, y, z, 12);
    b.cyl(8.2 * s, 0.2, 0x6fd3f0, x, y + 1.4 * s, z, 12);
    b.cyl(1.2 * s, 4.2 * s, 0xcfd6dd, x, y, z, 8);
    b.cyl(4.2 * s, 0.9 * s, 0xcfd6dd, x, y + 3.6 * s, z, 12);
    b.cyl(3.6 * s, 0.15, 0x6fd3f0, x, y + 4.4 * s, z, 12);
    b.cyl(0.5 * s, 1.5 * s, 0xcfd6dd, x, y + 4.4 * s, z, 8);
    // gold cat statue on top
    const gy = y + 5.8 * s;
    b.ico(0.7 * s, 0xffd23f, x, gy + 0.5 * s, z, 0, { sy: 1.5 * s });
    b.ico(0.5 * s, 0xffd23f, x, gy + 1.5 * s, z, 0);
    b.cone(0.2 * s, 0.4 * s, 0xffd23f, x - 0.22 * s, gy + 1.9 * s, z, 4);
    b.cone(0.2 * s, 0.4 * s, 0xffd23f, x + 0.22 * s, gy + 1.9 * s, z, 4);
    this.fountains.push({ x, y: y + 4.5 * s, z, s });
    this.hash.add({ x, z, r: 9.5 * s, top: y + 8 * s, soft: false });
  }

  private buildVillage() {
    const rng = this.rng;
    this.fountainMesh(0, 0, 1);
    // plaza dressing
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2;
      this.bench(Math.cos(a) * 30, Math.sin(a) * 30, -a + Math.PI / 2 + Math.PI);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      const x = Math.cos(a) * 36, z = Math.sin(a) * 36;
      const b = this.stat.at(x, z);
      b.cyl(2.2, 0.8, 0xb8aa92, x, FLAT_H, z, 8);
      this.tree(x, z, 0.9, "round", false);
      b.cyl(0.4, 0.1, 0x6b4a2b, x, FLAT_H + 0.8, z, 6);
    }
    // lamps
    for (let x = -160; x <= 160; x += 40) if (Math.abs(x) > 52) { this.lamp(x, 8.5); this.lamp(x, -8.5); }
    for (let z = -160; z <= 160; z += 40) if (Math.abs(z) > 52) { this.lamp(8.5, z); this.lamp(-8.5, z); }
    for (let i = 0; i < 72; i += 4) { const p = ROADS.ring[i]; const k = (RING_R + 9) / RING_R; this.lamp(p[0] * k, p[1] * k); }
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; this.lamp(Math.cos(a) * 52, Math.sin(a) * 52); }

    // town hall
    {
      const x = -44, z = -86, ry = Math.atan2(44, 86);
      const b = this.stat.at(x, z), g = this.glow.at(x, z);
      b.push(x, FLAT_H, z, ry); g.push(x, FLAT_H, z, ry);
      b.box(26, 10, 13, 0xf4ead2, 0, 0, 0);
      b.gable(27.5, 5, 14.5, 0xb34040, 0, 10, 0, Math.PI / 2);
      b.box(8, 26, 8, 0xf4ead2, 0, 0, 3);
      b.box(9, 1, 9, 0x8a8f98, 0, 26, 3);
      b.cone(6.4, 8, 0x2e9ca6, 0, 27, 3, 4);
      b.cone(0.3, 4, 0xffd23f, 0, 35, 3, 6);
      b.boxC(4.2, 4.2, 0.3, 0xffffff, 0, 21, 7.1);
      b.boxC(0.25, 1.6, 0.2, 0x222222, 0, 21.5, 7.3);
      b.boxC(1.2, 0.25, 0.2, 0x222222, 0.4, 21, 7.3);
      for (let i = -2; i <= 2; i++) b.cyl(0.55, 8, 0xffffff, i * 4.2, 0, 7.2, 8);
      b.box(22, 0.6, 3, 0xcfc6b4, 0, 8, 7.2);
      b.box(24, 0.6, 4, 0xbfb5a5, 0, 0, 8.5);
      for (let i = -2; i <= 2; i++) this.win(g, b, i * 4.2 + 2.1, 5, 6.55, 1.6, 2.4);
      this.win(g, b, 0, 15, 7.12, 2.2, 3);
      b.pop(); g.pop();
      this.hash.add({ x, z, r: 17, top: FLAT_H + 36, soft: false });
    }
    // market square with stalls
    {
      const mx = 44, mz = 84;
      this.stat.at(mx, mz).cyl(26, 0.35, 0xe3d8c0, mx, FLAT_H, mz, 12);
      const cols = [0xe8453c, 0x2e9ca6, 0xf2a93b, 0x7c4a7c, 0x4f7ac7, 0x4c9a5f];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU, sx = mx + Math.cos(a) * 15, sz = mz + Math.sin(a) * 15;
        const b = this.stat.at(sx, sz);
        b.push(sx, FLAT_H + 0.3, sz, -a + Math.PI / 2);
        b.box(5, 1.2, 2.4, 0x9a6a3b, 0, 0, 0);
        for (const px of [-2.4, 2.4]) b.box(0.2, 3.4, 0.2, 0x6b4a2b, px, 0, -1.1);
        b.boxC(5.4, 0.15, 3.4, cols[i], 0, 3.5, 0.2, { rx: 0.18 });
        b.ico(0.6, pick(rng, [0xe8453c, 0xf2a93b, 0x7bc24f]), -1.2, 1.5, 0, 0);
        b.ico(0.6, pick(rng, [0xe8453c, 0xf2a93b, 0x7bc24f]), 0.2, 1.5, 0, 0);
        b.ico(0.6, pick(rng, [0xe8453c, 0xf2a93b, 0x7bc24f]), 1.4, 1.5, 0, 0);
        b.pop();
      }
      this.hash.add({ x: mx, z: mz, r: 6, top: FLAT_H + 5, soft: true });
    }
    // parks
    const parks: [number, number, boolean][] = [[60, 60, true], [-60, -60, true], [-60, 60, false], [60, -60, false]];
    for (const [px, pz, fnt] of parks) {
      const b = this.stat.at(px, pz);
      b.cyl(20, 0.3, 0x7cc34e, px, FLAT_H, pz, 12);
      b.box(40, 0.34, 3, 0xe3d8c0, px, FLAT_H, pz);
      b.box(3, 0.34, 40, 0xe3d8c0, px, FLAT_H, pz);
      if (fnt) this.fountainMesh(px, pz, 0.55);
      else if (px < 0) { // gazebo
        b.cyl(5, 0.4, 0xe3d8c0, px, FLAT_H + 0.2, pz, 6);
        for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; b.cyl(0.22, 4, 0xffffff, px + Math.cos(a) * 4.4, FLAT_H + 0.4, pz + Math.sin(a) * 4.4, 6); }
        b.cone(6, 3, 0xc9553d, px, FLAT_H + 4.4, pz, 6);
        this.hash.add({ x: px, z: pz, r: 5.5, top: FLAT_H + 8, soft: true });
      }
      for (let i = 0; i < (fnt ? 7 : 8); i++) {
        const a = rng() * TAU, d = 9 + rng() * 9;
        const tx = px + Math.cos(a) * d, tz = pz + Math.sin(a) * d;
        if (Math.abs(tx - px) < 3 || Math.abs(tz - pz) < 3) continue;
        this.tree(tx, tz, 0.8 + rng() * 0.5, "round");
      }
      for (let i = 0; i < 14; i++) {
        const a = rng() * TAU, d = 3 + rng() * 15;
        const fx = px + Math.cos(a) * d, fz = pz + Math.sin(a) * d;
        if (Math.abs(fx - px) < 3 || Math.abs(fz - pz) < 3) continue;
        b.ico(0.55, pick(rng, [0xf06292, 0xfff176, 0xffffff, 0xba68c8, 0xff8a65]), fx, FLAT_H + 0.5, fz, 0);
      }
      this.bench(px + 6, pz + 7, 0); this.bench(px - 6, pz - 7, Math.PI);
    }

    // house grid
    const reserved: [number, number, number][] = [[-44, -86, 30], [44, 84, 30]];
    for (let i = -8; i <= 8; i++)
      for (let j = -8; j <= 8; j++) {
        const cx = i * 30, cz = j * 30;
        if (Math.abs(cx) < 24 || Math.abs(cz) < 24) continue;
        const r = Math.hypot(cx, cz);
        if (r < 74 || r > 238 || Math.abs(r - RING_R) < 19) continue;
        if (reserved.some(([rx, rz, rr]) => Math.hypot(cx - rx, cz - rz) < rr)) continue;
        if (Math.abs(Math.abs(cx) - 60) < 1 && Math.abs(Math.abs(cz) - 60) < 1) continue;
        if (this.nearRoad(cx, cz, 18)) continue;
        if (rng() < 0.1) { this.tree(cx, cz, 1 + rng() * 0.4, "round"); continue; }
        const jx = cx + (rng() - 0.5) * 5, jz = cz + (rng() - 0.5) * 5;
        let dx: number, dz: number;
        if (r > RING_R + 18) { dx = -cx; dz = -cz; }
        else if (Math.abs(cx) < Math.abs(cz)) { dx = -Math.sign(cx); dz = 0; }
        else { dx = 0; dz = -Math.sign(cz); }
        const ry = Math.atan2(dx, dz);
        const nearStreet = Math.min(Math.abs(cx), Math.abs(cz)) <= 30 && r < RING_R - 19;
        if (nearStreet && rng() < 0.6) this.shop(Math.floor(rng() * 5), jx, jz, ry);
        else this.house(Math.floor(rng() * 4), jx, jz, ry);
      }
  }

  // ------------------------------------------------------------ airfield
  private buildAirfield() {
    const rw = RUNWAY;
    const cx = (rw.x0 + rw.x1) / 2, len = rw.x1 - rw.x0;
    const r = this.roads;
    const y = FLAT_H + 0.45;
    r.boxC(len + 30, 0.2, rw.w + 6, 0x8f8f86, cx, y - 0.05, rw.z);
    r.boxC(len, 0.25, rw.w, 0x3a3d44, cx, y, rw.z);
    for (let x = rw.x0 + 20; x < rw.x1 - 20; x += 22) r.boxC(10, 0.06, 0.9, 0xf4efe0, x, y + 0.15, rw.z);
    for (const end of [rw.x0 + 8, rw.x1 - 8])
      for (let k = -6; k <= 6; k++) if (k !== 0) r.boxC(7, 0.06, 1.1, 0xf4efe0, end, y + 0.15, rw.z + k * 2.3);
    r.boxC(len, 0.06, 0.5, 0xf4efe0, cx, y + 0.15, rw.z + rw.w / 2 - 1);
    r.boxC(len, 0.06, 0.5, 0xf4efe0, cx, y + 0.15, rw.z - rw.w / 2 + 1);
    // apron + taxi link
    r.boxC(130, 0.25, 44, 0x5a5d66, -430, y - 0.02, -52);
    r.boxC(14, 0.25, 40, 0x5a5d66, -360, y - 0.02, -30);
    // lights
    for (let x = rw.x0; x <= rw.x1; x += 25)
      for (const s of [-1, 1]) this.glow.at(x, 0).boxC(0.7, 0.5, 0.7, 0xffffff, x, y + 0.2, rw.z + s * (rw.w / 2 + 1.5));
    // hangar
    {
      const x = -440, z = -62;
      const b = this.stat.at(x, z);
      b.push(x, FLAT_H, z, 0);
      b.box(40, 8, 28, 0xcfd6dd, 0, 0, 0);
      b.add(P.cyl12, 0xb9c2cc, 0, 8, 0, { rx: Math.PI / 2, sx: 40, sy: 28, sz: 16 });
      b.box(24, 9, 0.4, 0x4f7ac7, 0, 0, 14.05);
      b.box(40.4, 0.8, 0.5, 0xe8453c, 0, 8, 14.1);
      b.pop();
      this.hash.add({ x, z, r: 24, top: FLAT_H + 16, soft: false });
      const pl = createPlaneModel({ body: 0xe8453c, accent: 0xfff4d6, cat: false });
      pl.group.position.set(-420, FLAT_H + 2.3, -30);
      pl.group.rotation.y = 0.5;
      this.group.add(pl.group);
      const pl2 = createPlaneModel({ body: 0x4f9bd9, accent: 0xffffff, cat: false });
      pl2.group.position.set(-465, FLAT_H + 2.3, -36);
      pl2.group.rotation.y = -0.3;
      this.group.add(pl2.group);
      this.hash.add({ x: -420, z: -30, r: 6, top: FLAT_H + 5, soft: true });
      this.hash.add({ x: -465, z: -36, r: 6, top: FLAT_H + 5, soft: true });
    }
    // tower
    {
      const x = -360, z = -68;
      const b = this.stat.at(x, z), g = this.glow.at(x, z);
      b.cyl(3, 20, 0xf4ead2, x, FLAT_H, z, 8);
      b.cyl(5.4, 1.2, 0x8a8f98, x, FLAT_H + 20, z, 8);
      g.cyl(5, 3.6, 0xffffff, x, FLAT_H + 21.2, z, 8);
      b.cone(6, 2.6, 0xe8453c, x, FLAT_H + 24.8, z, 8);
      b.cyl(0.12, 5, 0x555555, x, FLAT_H + 27, z, 6);
      this.hash.add({ x, z, r: 5.6, top: FLAT_H + 32, soft: false });
    }
    // barrels, cones
    for (let i = 0; i < 6; i++) {
      const x = -330 - i * 3, z = -52;
      this.stat.at(x, z).cyl(0.7, 1.2, i % 2 ? 0xe8453c : 0x4f7ac7, x, FLAT_H + 0.3, z, 8);
    }
    for (let i = 0; i < 10; i++) {
      const x = -520 + i * 24, z = 28;
      this.stat.at(x, z).cone(0.6, 1.2, 0xff7a1a, x, FLAT_H + 0.3, z, 6);
    }
    // windsock
    {
      const x = -385, z = 32;
      const b = this.stat.at(x, z);
      b.cyl(0.15, 7, 0xdddddd, x, FLAT_H, z, 6);
      const pivotG = new THREE.Group();
      pivotG.position.set(x, FLAT_H + 7, z);
      const sb = new GeoBuilder();
      sb.add(P.cone8, 0xff7a1a, 1.8, 0, 0, { rz: -Math.PI / 2, sx: 1.5, sy: 3.6, sz: 1.5 });
      sb.add(P.cyl8, 0xffffff, 1.2, 0, 0, { rz: Math.PI / 2, sx: 1.1, sy: 0.5, sz: 1.1 });
      const m = sb.build(this.vcMatPlain, false)!;
      pivotG.add(m);
      this.group.add(pivotG);
      this.anim.push((_dt, t) => {
        pivotG.rotation.y = -Math.atan2(this.wind.y, this.wind.x) + Math.sin(t * 0.8) * 0.12;
        m.rotation.z = Math.sin(t * 3) * 0.05;
      });
    }
  }

  // ------------------------------------------------------------ vegetation
  private buildVegetation() {
    const rng = this.rng;
    // forest
    for (let gx = -1480; gx < 1480; gx += 30)
      for (let gz = -1480; gz < 1480; gz += 30) {
        const x = gx + (rng() - 0.5) * 26, z = gz + (rng() - 0.5) * 26;
        const h = heightAt(x, z);
        if (h < 3.2 || h > 150) continue;
        const d = Math.hypot(x, z);
        if (d < VILLAGE_R + 20 || inAirfield(x, z, 40) || inLake(x, z, 8)) continue;
        if (Math.hypot(x - PASTURE.x, z - PASTURE.z) < 150) continue;
        if (Math.hypot(x - LUCKY_CAT.x, z - LUCKY_CAT.z) < 60) continue;
        if (this.nearRoad(x, z, 12)) continue;
        const dens = fbm(x * 0.007 + 11, z * 0.007 - 3, 3);
        if (rng() > smoothstep(0.42, 0.6, dens) * 0.9 + 0.06) continue;
        if (Math.abs(h - heightAt(x + 7, z)) > 9 || Math.abs(h - heightAt(x, z + 7)) > 9) continue;
        const s = 0.8 + rng() * 0.8;
        if (h > 85 || (h > 40 && rng() < 0.6) || rng() < 0.35) this.tree(x, z, s, "pine");
        else this.tree(x, z, s, "round");
      }
    // rocks
    for (let i = 0; i < 300; i++) {
      const a = rng() * TAU, d = Math.sqrt(rng()) * 1350;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const h = heightAt(x, z);
      if (h < 1 || inAirfield(x, z, 30) || Math.hypot(x, z) < VILLAGE_R + 20) continue;
      const s = 2 + rng() * 6;
      const b = this.trees.at(x, z);
      b.ico(s, h > 100 ? 0x8a8f98 : 0x9a9a92, x, h + s * 0.2, z, 0, { sy: s * 1.2, ry: rng() * 3 });
      if (s > 5) this.hash.add({ x, z, r: s * 0.9, top: h + s * 0.9, soft: true });
    }
    // flowers
    for (let i = 0; i < 700; i++) {
      const a = rng() * TAU, d = 240 + rng() * 700;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const h = heightAt(x, z);
      if (h < 4 || h > 70 || inLake(x, z, 20) || inAirfield(x, z, 20) || this.nearRoad(x, z, 8)) continue;
      this.trees.at(x, z).ico(0.5, pick(rng, [0xf06292, 0xfff176, 0xffffff, 0xba68c8, 0xff8a65]), x, h + 0.4, z, 0);
    }
    // palms on islets & beaches
    for (const isl of [PALM_ISLE, LIGHTHOUSE_ISLE])
      for (let i = 0; i < 9; i++) {
        const a = rng() * TAU, d = 8 + rng() * 40;
        const x = isl.x + Math.cos(a) * d, z = isl.z + Math.sin(a) * d;
        if (heightAt(x, z) > 2.5) this.tree(x, z, 0.9 + rng() * 0.5, "palm");
      }
    for (let i = 0; i < 40; i++) {
      const a = rng() * TAU;
      for (let d = 1500; d > 900; d -= 15) {
        const x = Math.cos(a) * d, z = Math.sin(a) * d;
        const h = heightAt(x, z);
        if (h > 2.6 && h < 6) { this.tree(x, z, 0.9 + rng() * 0.4, "palm"); break; }
        if (h > 6) break;
      }
    }
  }

  // ------------------------------------------------------------ landmarks
  private buildLandmarks() {
    // Lighthouse
    {
      const { x, z } = LIGHTHOUSE_ISLE;
      const y = groundAt(x, z);
      const b = this.stat.at(x, z), g = this.glow.at(x, z);
      for (let i = 0; i < 4; i++) b.cyl(4.6 - i * 0.5, 10, i % 2 ? 0xffffff : 0xe8453c, x, y + i * 10, z, 8);
      b.cyl(5.4, 1, 0x333333, x, y + 40, z, 8);
      g.cyl(2.6, 4, 0xffffff, x, y + 41, z, 8);
      b.cone(3.6, 3.4, 0xe8453c, x, y + 45, z, 8);
      b.box(6, 1.2, 4, 0xf4ead2, x + 7, y, z); b.gable(7, 3, 5, 0xb34040, x + 7, y + 1.2, z);
      this.hash.add({ x, z, r: 6, top: y + 49, soft: false });
      this.beam = softCone(20, 220, 0xfff0b8);
      setConeOpacity(this.beam, 0);
      const pv = new THREE.Group();
      pv.position.set(x, y + 43, z);
      pv.add(this.beam);
      this.group.add(pv);
      this.anim.push((dt) => { pv.rotation.y += dt * 0.9; });
      this.ownDisposables.push(this.beam.geometry, this.beam.material as THREE.Material);
    }
    // Lucky cat statue
    {
      const { x, z } = LUCKY_CAT;
      const y = groundAt(x, z);
      const b = this.stat.at(x, z);
      b.push(x, y, z, Math.atan2(-x, -z) + 0.3);
      b.cyl(11, 3, 0xe8453c, 0, 0, 0, 8); b.cyl(9, 1, 0xffd23f, 0, 3, 0, 8);
      const W = 0xfff6e8;
      b.ico(7, W, 0, 10, 0, 1, { sy: 15 });
      b.ico(6, 0xfff0d0, 0, 10, 4.6, 0, { sx: 8, sy: 9, sz: 3 });
      b.ico(5.2, W, 0, 19.2, 0, 1, { sx: 11.5, sy: 9.6, sz: 9.6 });
      b.cone(1.8, 4, W, -3.4, 22.5, 0, 4); b.cone(1.8, 4, W, 3.4, 22.5, 0, 4);
      b.cone(1.0, 2.6, 0xf29bb0, -3.4, 22.6, 0.8, 4); b.cone(1.0, 2.6, 0xf29bb0, 3.4, 22.6, 0.8, 4);
      b.ico(0.7, 0x222222, -2.2, 19.8, 4.5, 0, { sy: 1.3, sz: 0.5 }); b.ico(0.7, 0x222222, 2.2, 19.8, 4.5, 0, { sy: 1.3, sz: 0.5 });
      b.ico(0.6, 0xf29bb0, 0, 18.4, 4.9, 0);
      b.cyl(5.4, 0.9, 0xe8453c, 0, 14.2, 0, 12);
      b.ico(1.5, 0xffd23f, 0, 13.2, 5.4, 0);
      b.cyl(2.4, 0.5, 0xffd23f, 0, 7, 6, 12, { rx: Math.PI / 2 });
      b.ico(2.2, W, -4.2, 6.2, 5, 0);
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) b.boxC(3.8, 0.1, 0.1, 0x333333, s * 5.2, 18.6 + k * 0.5, 4.5, { rz: s * (0.1 - k * 0.12) });
      b.pop();
      this.hash.add({ x, z, r: 11, top: y + 28, soft: false });
      // waving paw
      const pw = new THREE.Group();
      pw.position.set(x, y, z);
      pw.rotation.y = Math.atan2(-x, -z) + 0.3;
      const pivotArm = new THREE.Group();
      pivotArm.position.set(5.6, 12.5, 3.4);
      const pb = new GeoBuilder();
      pb.cyl(1.4, 6, W, 0, 0, 0, 8);
      pb.ico(2.0, W, 0, 6.4, 0, 1);
      pb.ico(0.7, 0xf29bb0, 0, 6.4, 1.6, 0);
      pivotArm.add(pb.build(this.vcMatPlain, true)!);
      pw.add(pivotArm);
      this.group.add(pw);
      this.anim.push((_dt, t) => { pivotArm.rotation.z = -0.25 + Math.sin(t * 2.6) * 0.35; });
    }
  }

  private buildFarm() {
    const rng = this.rng;
    const { x: px, z: pz } = PASTURE;
    // fence ring
    const R = 150;
    const n = 100;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, a2 = ((i + 1) / n) * TAU;
      const x = px + Math.cos(a) * R, z = pz + Math.sin(a) * R;
      const x2 = px + Math.cos(a2) * R, z2 = pz + Math.sin(a2) * R;
      if (Math.abs(a - Math.PI * 1.5) < 0.12) continue; // gate gap (north)
      const y = groundAt(x, z);
      if (y < 2) continue;
      const b = this.stat.at(x, z);
      b.box(0.4, 2.2, 0.4, 0x9a6a3b, x, y, z);
      const y2 = groundAt(x2, z2);
      for (const hh of [0.8, 1.6]) b.boxC(Math.hypot(x2 - x, z2 - z), 0.22, 0.14, 0xb5833f, (x + x2) / 2, (y + y2) / 2 + hh, (z + z2) / 2, { ry: -Math.atan2(z2 - z, x2 - x) });
    }
    // barn + silo
    {
      const x = px + 45, z = pz - 70, ry = 0.4;
      const b = this.stat.at(x, z);
      const y = groundAt(x, z);
      b.push(x, y, z, ry);
      b.box(18, 8, 13, 0xc4442f, 0, 0, 0);
      b.gable(19.5, 6, 14.5, 0x6b3a2b, 0, 8, 0, Math.PI / 2);
      b.box(6, 6, 0.3, 0xf4ead2, 0, 0, 6.6);
      b.boxC(0.4, 7, 0.2, 0xf4ead2, 0, 3.5, 6.8, { rz: 0.8 }); b.boxC(0.4, 7, 0.2, 0xf4ead2, 0, 3.5, 6.8, { rz: -0.8 });
      b.cyl(3.4, 14, 0xcfd6dd, 14, 0, -2, 12);
      b.ico(3.4, 0xb9c2cc, 14, 14, -2, 1, { sy: 4.5 });
      b.pop();
      this.hash.add({ x, z, r: 12, top: y + 14, soft: false });
    }
    // hay bales
    for (let i = 0; i < 8; i++) {
      const a = rng() * TAU, d = 20 + rng() * 70;
      const x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d;
      this.stat.at(x, z).cyl(1.6, 2, 0xe8c25a, x, groundAt(x, z), z, 8, { rz: Math.PI / 2, ry: rng() * 3 });
    }
    // windmill
    {
      const { x, z } = WINDMILL;
      const y = groundAt(x, z);
      const b = this.stat.at(x, z);
      b.cyl(5.8, 4, 0xe9e1d0, x, y, z, 8);
      b.cone(5.2, 20, 0xf4ead2, x, y + 4, z, 8);
      b.cone(6.4, 6, 0xb34040, x, y + 22, z, 8);
      b.box(1.8, 3, 0.4, 0x7a4a2b, x, y, z + 5.6);
      this.hash.add({ x, z, r: 6, top: y + 28, soft: false });
      const hub = new THREE.Group();
      hub.position.set(x, y + 21, z + 6);
      const bb = new GeoBuilder();
      bb.ico(1.2, 0x7a4a2b, 0, 0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU;
        bb.boxC(0.6, 18, 0.4, 0x7a4a2b, 0, 0, 0, { rz: a });
        bb.boxC(3.4, 14, 0.15, 0xffffff, Math.cos(a) * 0 + Math.cos(a + Math.PI / 2) * -2.3 * -1, 0, 0.1, { rz: a });
      }
      hub.add(bb.build(this.vcMatPlain, true)!);
      this.group.add(hub);
      this.anim.push((dt) => { hub.rotation.z += dt * 0.6; });
    }
  }

  // ------------------------------------------------------------ per-frame
  update(dt: number, t: number, focus: THREE.Vector3, cam: THREE.Vector3) {
    if (this.autoTime) this.setTimeOfDay(this.tod + dt / 480);
    else this.setTimeOfDay(this.tod);
    this.sky.position.copy(cam);this.aurora?.update(t, this.nightF * this.auroraK);
    this.shoreU.shoreTime.value = t;
    this.shafts.update(t, this.sunDir, this.elevation, this.nightF, this.storm);
    // Shadow rig: tight frustum near the ground (sharper), wider when high; origin snapped to shadow texels
    // so shadows stay put instead of shimmering as the plane moves.
    const ext = THREE.MathUtils.clamp(100 + Math.max(0, focus.y - 20) * 0.9, 110, 240);
    const sc = this.sun.shadow.camera;
    if (Math.abs(sc.right - ext) > 6) {
      sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
      sc.updateProjectionMatrix();
    }
    const L = this.sunDir.clone().multiplyScalar(this.elevation > -0.03 ? 1 : -1).normalize();
    const rightV = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), L).normalize();
    const upV = new THREE.Vector3().crossVectors(L, rightV).normalize();
    const texel = (2 * ext) / this.sun.shadow.mapSize.x;
    const fx = focus.dot(rightV), fy = focus.dot(upV);
    const snapped = focus.clone()
      .addScaledVector(rightV, Math.round(fx / texel) * texel - fx)
      .addScaledVector(upV, Math.round(fy / texel) * texel - fy);
    this.sun.position.copy(snapped).addScaledVector(this.sunDir, this.elevation > -0.03 ? 450 : -450);
    this.sun.target.position.copy(snapped);
    this.sun.target.updateMatrixWorld();
    for (const f of this.anim) f(dt, t);

    this.grass?.update(t, cam);
    // clouds drift + wrap
    for (const c of this.clouds) {
      c.position.x += this.wind.x * 2 * dt;
      c.position.z += this.wind.y * 2 * dt;
      if (c.position.x - cam.x > 2200) c.position.x -= 4400;
      if (c.position.z - cam.z > 2200) c.position.z -= 4400;
      if (c.position.x - cam.x < -2200) c.position.x += 4400;
      if (c.position.z - cam.z < -2200) c.position.z += 4400;
    }

    // sea waves (world-anchored)
    const sx = Math.round(cam.x / 34) * 34, sz = Math.round(cam.z / 34) * 34;
    this.sea.position.x = sx; this.sea.position.z = sz;
    const p = this.seaPos, bse = this.seaBase;
    for (let i = 0; i < p.length; i += 3) {
      const wx = bse[i] + sx, wz = bse[i + 2] + sz;
      p[i + 1] = Math.sin(wx * 0.021 + t * 0.9) * 0.5 + Math.sin(wz * 0.027 + t * 1.2) * 0.4 + Math.sin((wx + wz) * 0.012 + t * 0.6) * 0.6;
    }
    this.seaGeo.attributes.position.needsUpdate = true;

    // fountains
    this.fountainAcc += dt;
    const step = 1 / 90;
    while (this.fountainAcc > step) {
      this.fountainAcc -= step;
      for (const f of this.fountains) {
        if (Math.abs(f.x - focus.x) > 380 || Math.abs(f.z - focus.z) > 380) continue;
        const s = f.s;
        const rs = Math.random;
        this.particles.emit(f.x, f.y + 1.6 * s, f.z, (rs() - 0.5) * 1.2, (13 + rs() * 3) * Math.sqrt(s), (rs() - 0.5) * 1.2, 2.2, 1.3 * s + 0.4, 0.7, 0.9, 1, 0.9, 12 * s + 4, 0.1, 0.5);
        const a = rs() * TAU, sp = (3.5 + rs() * 2) * s;
        this.particles.emit(f.x, f.y - 1.6 * s, f.z, Math.cos(a) * sp, (7 + rs() * 2) * s + 2, Math.sin(a) * sp, 1.6, 1.0 * s + 0.4, 0.75, 0.92, 1, 0.8, 14, 0.1, 0.3);
      }
    }
  }

  /** Bake terrain height (clamped around the waterline) into a texture so the sea can draw shallows and foam. */
  private bakeShore() {
    const N = 256, EXT = 3400;
    const data = new Uint8Array(N * N * 4);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const h = heightAt((i / (N - 1) - 0.5) * EXT, (j / (N - 1) - 0.5) * EXT);
        const v = Math.round(((Math.max(-60, Math.min(60, h)) + 60) / 120) * 255);
        const o = (j * N + i) * 4;
        data[o] = v; data[o + 1] = v; data[o + 2] = v; data[o + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    this.shoreU.shoreTex.value = tex;
    this.ownDisposables.push(tex);
  }

  /** Turn the planar reflection on/off and set its cost (scale of the screen, frames to skip). */
  setReflection(on: boolean, scale = 0.4, skip = 0) {
    if (on && !this.reflection) this.reflection = new WaterReflection(scale);
    this.reflection?.configure(scale, skip);
    this.reflEnabled = on;
    this.reflU.reflectK.value = on ? 1 : 0;
  }

  /** Called once per frame before the main render. Skips itself when the reflection would not be visible. */
  renderReflection(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, size: THREE.Vector2) {
    const r = this.reflection;
    if (!r || !this.reflEnabled || !this.sea.visible || !this.group.visible) return;
    // very high up the mirror is just a blur; save the whole extra pass
    if (camera.position.y > 650) {
      this.reflU.reflectK.value = 0.4;
      return;
    }
    this.reflU.reflectK.value = 1;
    r.resize(size.x, size.y);
    r.render(renderer, scene, camera, this.sea.position.y, [this.sea], this.sky);
    this.reflU.reflectTex.value = r.texture;
    this.reflU.reflectMat.value.copy(r.matrix);
  }

  dispose() {
    this.reflection?.dispose();
    this.ownDisposables.forEach((d) => d.dispose());
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.vcMat.dispose();
    this.contact.dispose();
    this.shafts.dispose();
    this.vcMatPlain.dispose();
    this.foliageMat.dispose();
    this.windowMat.dispose();
    this.scene.remove(this.group, this.hemi, this.sun, this.sun.target);
  }
}
