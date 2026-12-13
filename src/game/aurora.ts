import * as THREE from "three";

/**
 * Northern lights: three layered, folded curtains of light on a sky arc.
 *  - vertical ray structure (fine striations that drift and shimmer)
 *  - slow travelling brightness waves along each curtain
 *  - green base, teal middle, violet crown, and a hot pink lower edge when the sky is active
 *  - quiet arc most of the night, with occasional "substorm" bursts that flare and ripple
 *  - additive, so the stars stay visible through it; the planar water reflection picks it up for free
 */
const VERT = `
uniform float time; uniform float phase; uniform float fold;
varying vec2 vUv; varying float vDepth;
void main(){
  vUv = uv;
  vec3 p = position;
  vec3 out3 = normalize(vec3(p.x, 0.0, p.z));
  float u = uv.x, v = uv.y;
  // folds: the curtain rolls in and out along its length, more at the top than at the hem
  float f = sin(u * 13.0 + time * 0.16 + phase) * 90.0 + sin(u * 33.0 - time * 0.10 + phase * 1.7) * 28.0;
  p += out3 * f * (0.25 + v) * fold;
  p.y += sin(u * 19.0 + time * 0.21 + phase) * 38.0 * (1.0 - v);
  vDepth = f;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const FRAG = `
uniform float time; uniform float phase; uniform float gain; uniform float activity; uniform float detail; uniform vec3 tint;
varying vec2 vUv; varying float vDepth;
float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
void main(){
  float u = vUv.x, v = vUv.y;
  // vertical rays: noise in u, almost constant in v, so each ray is a tall thin streak that sways and flickers
  float sway = sin(u * 9.0 + time * 0.12 + phase) * 6.0;
  float rays = n2(vec2(u * 240.0 + sway, time * 0.35 + phase));
  float rays2 = n2(vec2(u * 95.0 - sway * 0.5, v * 1.5 + time * 0.07));
  rays = mix(0.75, pow(rays, 1.5) * 1.6, detail);
  rays2 = mix(0.85, 0.5 + rays2, detail);
  // shading from the fold: brighter where the curtain faces us edge-on, like real folded sheets
  float foldB = 0.55 + 0.45 * sin(u * 38.0 + sin(u * 11.0 + time * 0.2) * 2.6 + time * 0.14 + phase);
  foldB *= 0.8 + 0.2 * clamp(abs(vDepth) / 90.0, 0.0, 1.0);
  // sharp hem, long soft fade towards the crown
  float body = smoothstep(0.0, 0.045, v) * pow(1.0 - v, 1.55);
  // slow brightness waves travelling along the arc
  float wave = 0.55 + 0.45 * sin(u * 7.0 - time * 0.33 + phase * 2.0);
  wave *= 0.75 + 0.25 * sin(u * 17.0 + time * 0.21);
  float ends = smoothstep(0.0, 0.14, u) * smoothstep(1.0, 0.86, u);
  float inten = foldB * rays * rays2 * body * wave * ends;

  vec3 green = vec3(0.12, 1.00, 0.42);
  vec3 teal = vec3(0.08, 0.82, 0.86);
  vec3 violet = vec3(0.56, 0.28, 1.00);
  vec3 pink = vec3(1.00, 0.28, 0.58);
  vec3 col = mix(green, teal, smoothstep(0.22, 0.55, v));
  col = mix(col, violet, smoothstep(0.5, 0.95, v));
  col = mix(col, pink, smoothstep(0.16, 0.0, v) * (0.25 + 0.75 * activity));
  col *= tint;
  // the hem glows hottest
  col += vec3(0.25, 0.35, 0.2) * pow(1.0 - v, 6.0) * body;
  gl_FragColor = vec4(col * 1.25, clamp(inten * gain * (0.85 + 0.7 * activity), 0.0, 1.0));
}`;

interface LayerDef { r: number; base: number; h: number; start: number; len: number; phase: number; tint: [number, number, number]; gain: number; fold: number }
const LAYERS: LayerDef[] = [
  { r: 2700, base: 420, h: 820, start: Math.PI - 1.25, len: 2.5, phase: 0, tint: [1, 1, 1], gain: 0.9, fold: 1 },
  { r: 2560, base: 520, h: 700, start: Math.PI - 0.7, len: 1.9, phase: 2.3, tint: [0.85, 1, 1.1], gain: 0.7, fold: 1.2 },
  { r: 2860, base: 330, h: 900, start: Math.PI - 1.6, len: 3.0, phase: 4.1, tint: [1.05, 0.9, 1.15], gain: 0.5, fold: 0.8 },
];

export class Aurora {
  readonly group = new THREE.Group();
  private mats: THREE.ShaderMaterial[] = [];
  private meshes: THREE.Mesh[] = [];
  /** debug/override: 0..1 forces burst strength when >= 0 */
  force = -1;

  constructor(parent: THREE.Object3D) {
    for (const L of LAYERS) {
      const g = new THREE.CylinderGeometry(L.r, L.r, L.h, 180, 24, true, L.start, L.len);
      const m = new THREE.ShaderMaterial({
        uniforms: {
          time: { value: 0 }, phase: { value: L.phase }, gain: { value: 0 }, activity: { value: 0.3 },
          detail: { value: 1 }, fold: { value: L.fold }, tint: { value: new THREE.Vector3(...L.tint) },
        },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(g, m);
      mesh.position.y = L.base + L.h / 2;
      mesh.renderOrder = -2;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.mats.push(m);
      this.meshes.push(mesh);
    }
    parent.add(this.group);
  }

  /** low = one curtain, no ray noise (cheap); otherwise the full three-layer shader */
  setQuality(q: "low" | "medium" | "high") {
    this.meshes.forEach((m, i) => (m.visible = q === "low" ? i === 0 : true));
    this.mats.forEach((m) => (m.uniforms.detail.value = q === "low" ? 0 : 1));
  }

  /** substorm activity: quiet arc most of the night, bursts every few minutes */
  private activity(t: number) {
    if (this.force >= 0) return this.force;
    const a = 0.5 + 0.5 * Math.sin(t * 0.0113 + 1.1);
    const b = 0.5 + 0.5 * Math.sin(t * 0.0071 + 2.1);
    const s = Math.min(1, Math.max(0, (a * b * 1.3 - 0.55) / 0.35));
    return s * s * (3 - 2 * s);
  }

  update(t: number, night: number) {
    this.group.visible = night > 0.01;
    if (!this.group.visible) return;
    const act = this.activity(t);
    this.mats.forEach((m, i) => {
      m.uniforms.time.value = t * (1 + act * 0.8);
      m.uniforms.activity.value = act;
      m.uniforms.gain.value = night * LAYERS[i].gain * (0.7 + 0.5 * act);
    });
  }

  dispose() {
    this.meshes.forEach((m) => { m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
    this.group.removeFromParent();
  }
}
