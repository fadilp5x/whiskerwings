import * as THREE from "three";
import type { World } from "./world";
import type { RealmId, WeatherId } from "./catalog";
import { clamp, smoothstep } from "./noise";
import { groundAt } from "./terrain";

interface WP {
  fogK: number;
  fogNear: number;
  tint: number;
  amt: number;
  sun: number;
  hemi: number;
  cloud: number;
  rain: number;
  snow: number;
  dust: number;
  dustCol: number;
  lightning: boolean;
  wind: number;
}
const W: Record<WeatherId, WP> = {
  clear: { fogK: 1, fogNear: 260, tint: 0xffffff, amt: 0, sun: 1, hemi: 1, cloud: 0, rain: 0, snow: 0, dust: 0, dustCol: 0, lightning: false, wind: 1 },
  cloudy: { fogK: 0.72, fogNear: 200, tint: 0x8d96a1, amt: 0.4, sun: 0.5, hemi: 0.85, cloud: 0.7, rain: 0, snow: 0, dust: 0, dustCol: 0, lightning: false, wind: 2 },
  rain: { fogK: 0.42, fogNear: 90, tint: 0x6d7886, amt: 0.55, sun: 0.32, hemi: 0.8, cloud: 1, rain: 1, snow: 0, dust: 0, dustCol: 0, lightning: false, wind: 3.5 },
  storm: { fogK: 0.32, fogNear: 60, tint: 0x3a4250, amt: 0.7, sun: 0.18, hemi: 0.7, cloud: 1.4, rain: 1.6, snow: 0, dust: 0, dustCol: 0, lightning: true, wind: 6 },
  fog: { fogK: 0.15, fogNear: 12, tint: 0xcfd6dc, amt: 0.7, sun: 0.55, hemi: 0.95, cloud: 0.4, rain: 0, snow: 0, dust: 0, dustCol: 0, lightning: false, wind: 0.5 },
  snow: { fogK: 0.26, fogNear: 40, tint: 0xe3ebf4, amt: 0.65, sun: 0.5, hemi: 1, cloud: 0.8, rain: 0, snow: 1, dust: 0, dustCol: 0, lightning: false, wind: 3 },
  sand: { fogK: 0.2, fogNear: 30, tint: 0xd8934d, amt: 0.85, sun: 0.55, hemi: 0.9, cloud: 0.3, rain: 0, snow: 0, dust: 1, dustCol: 0xd9a05b, lightning: false, wind: 7 },
  ash: { fogK: 0.28, fogNear: 50, tint: 0x4d2c26, amt: 0.65, sun: 0.4, hemi: 0.8, cloud: 1, rain: 0, snow: 0, dust: 0.8, dustCol: 0x6b625e, lightning: false, wind: 2.5 },
};

interface RT {
  top?: number;
  hor?: number;
  topAmt: number;
  horAmt: number;
  fogK: number;
  aurora: boolean;
  ground?: number;
}
const R: Record<RealmId, RT> = {
  island: { topAmt: 0, horAmt: 0, fogK: 1, aurora: true },
  dunes: { top: 0x3b7fcf, hor: 0xf6d3a2, topAmt: 0.25, horAmt: 0.55, fogK: 0.85, aurora: false, ground: 0xb98a55 },
  fjord: { top: 0x2c5b94, hor: 0xcfe3f1, topAmt: 0.4, horAmt: 0.5, fogK: 0.9, aurora: true, ground: 0x8fa9bd },
  jungle: { top: 0x3b8f9e, hor: 0xcdeadb, topAmt: 0.4, horAmt: 0.45, fogK: 0.7, aurora: false, ground: 0x4c7a4a },
  ember: { top: 0x240c10, hor: 0xff5a2a, topAmt: 0.85, horAmt: 0.7, fogK: 0.55, aurora: false, ground: 0x3a1208 },
};

const PRECIP_VS = /* glsl */ `
uniform float time; uniform vec3 cam; uniform vec3 box; uniform vec3 vel; uniform float len; uniform float size; uniform float scale; uniform float sway;
attribute float tip; attribute float seed;
varying float vA; varying float vS;
void main(){
  vec3 p = position + vel * time;
  p.x += sin(time*0.9 + seed*40.0) * sway; p.z += cos(time*0.7 + seed*25.0) * sway;
  p = mod(p - cam + box*0.5, box) - box*0.5;
  vec3 w = cam + p;
  w -= normalize(vel) * len * tip;
  vec4 mv = viewMatrix * vec4(w, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = length(p) / (box.x*0.5);
  vA = (1.0 - smoothstep(0.6, 1.0, d)) * smoothstep(0.02, 0.12, d) * mix(1.0, 0.25, tip);
  vS = seed;
  gl_PointSize = size * scale * (0.6 + seed*0.8) / max(1.0, -mv.z);
}`;
const LINE_FS = /* glsl */ `
uniform vec3 color; uniform float opacity; varying float vA; varying float vS;
void main(){ gl_FragColor = vec4(color, vA*opacity); }`;
const POINT_FS = /* glsl */ `
uniform vec3 color; uniform float opacity; varying float vA; varying float vS;
void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5,0.1,d)*vA*opacity; if(a<0.01) discard;
  vec3 c = color; gl_FragColor = vec4(c, a); }`;

class Precip {
  obj: THREE.Object3D;
  mat: THREE.ShaderMaterial;
  constructor(kind: "rain" | "points", n: number, box: THREE.Vector3, vel: THREE.Vector3, o: { len?: number; size?: number; sway?: number; color: number; blend?: THREE.Blending }) {
    const per = kind === "rain" ? 2 : 1;
    const pos = new Float32Array(n * per * 3);
    const tip = new Float32Array(n * per);
    const seed = new Float32Array(n * per);
    for (let i = 0; i < n; i++) {
      const x = Math.random() * box.x, y = Math.random() * box.y, z = Math.random() * box.z, s = Math.random();
      for (let k = 0; k < per; k++) {
        const j = i * per + k;
        pos.set([x, y, z], j * 3);
        tip[j] = k;
        seed[j] = s;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("tip", new THREE.BufferAttribute(tip, 1));
    g.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        time: { value: 0 }, cam: { value: new THREE.Vector3() }, box: { value: box }, vel: { value: vel },
        len: { value: o.len ?? 0 }, size: { value: o.size ?? 1 }, scale: { value: 800 }, sway: { value: o.sway ?? 0 },
        color: { value: new THREE.Color(o.color) }, opacity: { value: 1 },
      },
      vertexShader: PRECIP_VS,
      fragmentShader: kind === "rain" ? LINE_FS : POINT_FS,
      transparent: true,
      depthWrite: false,
      blending: o.blend ?? THREE.NormalBlending,
    });
    this.obj = kind === "rain" ? new THREE.LineSegments(g, this.mat) : new THREE.Points(g, this.mat);
    this.obj.frustumCulled = false;
    this.obj.renderOrder = 9;
    this.obj.visible = false;
  }
}

export class Atmosphere {
  weather: WeatherId = "clear";
  realm: RealmId = "island";
  flash = 0;
  onThunder: ((dist: number) => void) | null = null;
  density = 1;
  private cur: WP = { ...W.clear };
  private rain: Precip;
  private snow: Precip;
  private dust: Precip;
  private ember: Precip;
  private group = new THREE.Group();
  private tA = new THREE.Color();
  private tB = new THREE.Color();
  private bolt = new THREE.Group();
  private boltT = 0;
  private nextBolt = 6;
  private strobe = 0;
  private clock = 0;
  private scaleH = 800;

  constructor(private scene: THREE.Scene, private world: World) {
    this.rain = new Precip("rain", 3600, new THREE.Vector3(260, 170, 260), new THREE.Vector3(-14, -62, -6), { len: 3.4, color: 0xaec4dc });
    this.snow = new Precip("points", 2600, new THREE.Vector3(240, 150, 240), new THREE.Vector3(-4, -7.5, -2), { size: 1.1, sway: 3.2, color: 0xffffff });
    this.dust = new Precip("points", 1800, new THREE.Vector3(300, 120, 300), new THREE.Vector3(-46, -1.2, -12), { size: 3.4, sway: 4, color: 0xd9a05b });
    this.ember = new Precip("points", 700, new THREE.Vector3(240, 140, 240), new THREE.Vector3(-6, 1.2, -3), { size: 1.7, sway: 6, color: 0xff7a2a, blend: THREE.AdditiveBlending });
    this.group.add(this.rain.obj, this.snow.obj, this.dust.obj, this.ember.obj, this.bolt);
    scene.add(this.group);
    this.bolt.visible = false;
    for (let i = 0; i < 3; i++) {
      const l = new THREE.Line(
        new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(18 * 3), 3)),
        new THREE.LineBasicMaterial({ color: 0xdfe8ff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      );
      l.frustumCulled = false;
      this.bolt.add(l);
    }
    world.postTime = () => this.apply();
  }

  setRealm(r: RealmId) {
    this.realm = r;
    this.world.auroraK = R[r].aurora ? 1 : 0;
  }
  setWeather(w: WeatherId, instant = false) {
    this.weather = w;
    this.nextBolt = 3 + Math.random() * 4;
    if (instant) this.cur = { ...W[w] };
  }
  setScale(h: number) {
    this.scaleH = h * 0.6;
    for (const p of [this.rain, this.snow, this.dust, this.ember]) p.mat.uniforms.scale.value = this.scaleH;
  }
  /** Visibility factor 0..1 (how clearly you can see far targets). */
  get visibility() {
    return clamp(this.cur.fogK * R[this.realm].fogK, 0.1, 1);
  }

  /** Called from World.setTimeOfDay after it has painted the default sky. */
  private apply() {
    const w = this.world, sc = this.scene, tw = W[this.weather], rt = R[this.realm];
    // ease current weather parameters toward the target so changes roll in smoothly
    const c = this.cur;
    const k = 0.04;
    c.fogK += (tw.fogK - c.fogK) * k; c.fogNear += (tw.fogNear - c.fogNear) * k; c.amt += (tw.amt - c.amt) * k;
    c.sun += (tw.sun - c.sun) * k; c.hemi += (tw.hemi - c.hemi) * k; c.cloud += (tw.cloud - c.cloud) * k;
    c.rain += (tw.rain - c.rain) * k; c.snow += (tw.snow - c.snow) * k; c.dust += (tw.dust - c.dust) * k; c.wind += (tw.wind - c.wind) * k;
    c.tint = tw.tint; c.dustCol = tw.dustCol; c.lightning = tw.lightning;

    const top = w.skyMat.uniforms.top.value as THREE.Color;
    const hor = w.skyMat.uniforms.horizon.value as THREE.Color;
    const day = smoothstep(-0.08, 0.3, w.elevation);
    const lightK = 0.16 + 0.84 * day;
    if (rt.top !== undefined) {
      const dk = this.realm === "ember" ? 0.55 + 0.45 * day : lightK;
      top.lerp(this.tA.setHex(rt.top).multiplyScalar(dk), rt.topAmt * (this.realm === "ember" ? 1 : 0.3 + 0.7 * day));
      hor.lerp(this.tA.setHex(rt.hor!).multiplyScalar(dk), rt.horAmt * (this.realm === "ember" ? 1 : 0.35 + 0.65 * day));
    }
    this.tB.setHex(c.tint).multiplyScalar(lightK);
    hor.lerp(this.tB, c.amt);
    top.lerp(this.tA.copy(this.tB).multiplyScalar(0.8), c.amt * 0.9);
    const fl = this.flash;
    if (fl > 0.01) {
      hor.lerp(this.tA.setHex(0xcfd9ff), fl * 0.7);
      top.lerp(this.tA.setHex(0x9aa8e0), fl * 0.6);
    }
    const fog = sc.fog as THREE.Fog;
    fog.near = Math.max(8, c.fogNear * (this.realm === "ember" ? 0.8 : 1));
    fog.far = 2300 * c.fogK * rt.fogK;
    fog.color.copy(hor);
    sc.background = hor;
    w.sun.intensity *= c.sun;
    w.hemi.intensity = w.hemi.intensity * c.hemi + fl * 3.2;
    if (this.realm === "ember") {
      w.hemi.groundColor.lerp(this.tA.setHex(0x5a1a0a), 0.7);
      w.hemi.color.lerp(this.tA.setHex(0xff9060), 0.35);
      w.hemi.intensity += 0.35;
    } else if (rt.ground !== undefined) w.hemi.groundColor.lerp(this.tA.setHex(rt.ground), 0.5 * day);
    // sunlight colour adapts to the realm
    if (this.realm === "dunes") w.sun.color.lerp(this.tA.setHex(0xffc88a), 0.4);
    if (this.realm === "fjord") w.sun.color.lerp(this.tA.setHex(0xcfe4ff), 0.4);
    // clouds: bigger & darker when overcast
    const cm = w.cloudMat;
    const cs = 1 + c.cloud * 0.8;
    const dk = 1 - Math.min(0.55, c.cloud * 0.4);
    (cm.uniforms.uLit.value as THREE.Color).multiplyScalar(dk);
    (cm.uniforms.uShade.value as THREE.Color).multiplyScalar(dk * 0.9);
    cm.uniforms.uOpacity.value = Math.min(0.95, (cm.uniforms.uOpacity.value as number) * (1 + c.cloud * 0.25));
    for (const cl of w.clouds) cl.scale.set(cs, 1 + c.cloud * 0.5, cs);
    (w.stars.material as THREE.PointsMaterial).opacity *= clamp(1 - c.cloud * 0.8, 0, 1);
    const hideSky = clamp(c.cloud * 0.8 + (1 - c.fogK) * 0.7, 0, 1) > 0.6;
    w.sunMesh.visible = w.sunMesh.visible && !hideSky;
    w.moonMesh.visible = w.moonMesh.visible && !hideSky;
    w.wind.set(c.wind * 2.5, c.wind * 0.9);
  }

  update(dt: number, t: number, cam: THREE.Vector3) {
    this.clock += dt;
    this.flash = Math.max(0, this.flash - dt * (this.strobe > 0 ? 3 : 5));
    this.strobe -= dt;
    const c = this.cur;
    const day = smoothstep(-0.08, 0.3, this.world.elevation);
    const dim = 0.3 + 0.7 * day;
    const tt = this.clock % 900;
    const upd = (p: Precip, amount: number, tint?: THREE.Color, dimK = dim) => {
      p.obj.visible = amount > 0.02;
      if (!p.obj.visible) return;
      p.mat.uniforms.time.value = tt;
      p.mat.uniforms.cam.value.copy(cam);
      p.mat.uniforms.opacity.value = clamp(amount, 0, 1) * dimK * this.density;
      if (tint) (p.mat.uniforms.color.value as THREE.Color).copy(tint);
    };
    upd(this.rain, c.rain);
    (this.rain.mat.uniforms.vel.value as THREE.Vector3).set(-c.wind * 3, -62, -c.wind);
    upd(this.snow, c.snow, undefined, 0.55 + 0.45 * day);
    upd(this.dust, c.dust, this.tA.setHex(c.dustCol || 0xd9a05b), this.weather === "ash" ? 0.8 : 0.6 + 0.4 * day);
    upd(this.ember, this.weather === "ash" || this.realm === "ember" ? Math.max(c.dust, this.realm === "ember" ? 0.5 : 0) : 0, undefined, 1);
    // lightning
    if (W[this.weather].lightning) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.nextBolt = 4 + Math.random() * 9;
        this.strike(cam);
      }
    }
    if (this.boltT > 0) {
      this.boltT -= dt;
      this.bolt.visible = this.boltT > 0;
      const o = clamp(this.boltT / 0.25, 0, 1) * (0.7 + 0.3 * Math.sin(t * 90));
      this.bolt.children.forEach((l) => ((l as THREE.Line).material as THREE.LineBasicMaterial).opacity = o);
    }
  }

  private strike(cam: THREE.Vector3) {
    const a = Math.random() * Math.PI * 2, d = 500 + Math.random() * 1100;
    const x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d;
    const gy = groundAt(x, z);
    this.bolt.children.forEach((l, li) => {
      const attr = (l as THREE.Line).geometry.getAttribute("position") as THREE.BufferAttribute;
      let px = x + (li - 1) * 1.6, pz = z + (li - 1) * 1.2;
      for (let i = 0; i < 18; i++) {
        const k = i / 17;
        px += (Math.random() - 0.5) * 55 * (1 - k * 0.5);
        pz += (Math.random() - 0.5) * 55 * (1 - k * 0.5);
        attr.setXYZ(i, px, 760 * (1 - k) + gy * k, pz);
      }
      attr.needsUpdate = true;
    });
    this.boltT = 0.28;
    this.flash = 1;
    this.strobe = 0.3;
    setTimeout(() => (this.flash = Math.max(this.flash, 0.75)), 110);
    this.onThunder?.(d);
  }

  dispose() {
    this.scene.remove(this.group);
    this.world.postTime = null;
  }
}
