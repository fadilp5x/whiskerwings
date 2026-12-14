import * as THREE from "three";

/**
 * Soft volumetric-looking light cone: additive, fades along its length and towards its silhouette edge, so
 * beams read as glowing air instead of a solid white slab. The apex is at the origin and the cone opens along -Z.
 */
export function softCone(radius: number, length: number, color: number, segments = 18): THREE.Mesh {
  const g = new THREE.ConeGeometry(radius, length, segments, 1, true);
  g.translate(0, -length / 2, 0); // apex at origin, opens towards -Y
  g.rotateX(-Math.PI / 2); // ... now opens towards -Z
  const m = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, op: { value: 0 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vT;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position,1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        vT = clamp(-position.z / ${length.toFixed(1)}, 0.0, 1.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 color; uniform float op; varying vec3 vN; varying vec3 vV; varying float vT;
      void main(){
        float edge = smoothstep(0.12, 0.85, abs(dot(normalize(vN), normalize(vV))));
        float along = smoothstep(0.0, 0.08, vT) * pow(1.0 - vT, 1.5);
        gl_FragColor = vec4(color, edge * along * op);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

export const setConeOpacity = (m: THREE.Mesh, v: number) => {
  (m.material as THREE.ShaderMaterial).uniforms.op.value = v;
  m.visible = v > 0.002;
};

let glowTex: THREE.CanvasTexture | null = null;
/** Shared soft round glow texture for nav-light flares. */
export function glowTexture(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.25, "rgba(255,255,255,0.55)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}
