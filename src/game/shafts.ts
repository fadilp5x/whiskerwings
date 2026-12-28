import * as THREE from "three";

/**
 * Crepuscular rays: one additive billboard at the sun carrying procedural radial streaks. It lives in the sky group
 * (depth-tested, no depth write) so hills and mountains cut across the rays at sunset, which is what sells them.
 * Intensity follows sun height, the camera looking toward the sun, cloud/storm cover and quality tier.
 * Cost: one quad, one cheap fragment shader. No post pass, no extra render target.
 */
export class SunShafts {
  readonly mesh: THREE.Mesh;
  private u = {
    uK: { value: 0 },
    uTime: { value: 0 },
    uCol: { value: new THREE.Color(1, 0.8, 0.52) },
  };
  private tier = 1;

  constructor(parent: THREE.Object3D) {
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: `varying vec2 vUv; varying float vFace;
        void main(){
          vUv = position.xy;
          vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vFace = smoothstep(0.25, 0.92, -normalize(c.xyz).z);
          gl_Position = projectionMatrix * (c + vec4(position.xy * 5200.0, 0.0, 0.0));
        }`,
      fragmentShader: `uniform float uK, uTime; uniform vec3 uCol; varying vec2 vUv; varying float vFace;
        float h(float n){ return fract(sin(n * 91.345) * 47453.5453); }
        float an(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h(i), h(i + 1.0), f); }
        void main(){
          float r = length(vUv);
          if (r > 1.0) discard;
          float a = atan(vUv.y, vUv.x);
          float t = uTime * 0.012;
          float rays = an(a * 5.0 + t) * 0.6 + an(a * 13.0 - t * 1.7) * 0.4;
          rays = 0.3 + 0.7 * smoothstep(0.25, 0.9, rays);
          float fall = exp(-r * 3.0) * (1.0 - smoothstep(0.55, 1.0, r));
          float core = exp(-r * 14.0) * 0.5;
          float v = (rays * fall + core * fall) * uK * vFace;
          gl_FragColor = vec4(uCol * v, v);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** quality tier: 0 = off (low), 0.7 medium, 1 high */
  setTier(t: number) {
    this.tier = t;
  }

  update(time: number, sunDir: THREE.Vector3, elevation: number, nightF: number, storm: number) {
    // strongest with a low sun, faint at noon, gone at night; storms swallow it
    const low = (1 - THREE.MathUtils.smoothstep(elevation, 0.1, 0.6)) * 0.85 + 0.1;
    const k = this.tier * low * (1 - nightF) * (1 - storm * 0.85) * THREE.MathUtils.smoothstep(elevation, -0.06, 0.05);
    this.u.uK.value = k * 0.5;
    this.u.uTime.value = time;
    // warmer toward the horizon
    const warm = 1 - THREE.MathUtils.smoothstep(elevation, 0.02, 0.35);
    this.u.uCol.value.setRGB(1, 0.86 - warm * 0.18, 0.66 - warm * 0.26);
    this.mesh.visible = k > 0.01;
    this.mesh.position.copy(sunDir).multiplyScalar(3150);
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
