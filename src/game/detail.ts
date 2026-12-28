import * as THREE from "three";

/**
 * Shared surface-detail shader patch.
 *
 * The world is built from vertex-coloured, UV-less merged geometry, so texture based noise / normal / roughness
 * maps cannot be sampled. Instead this module patches Lambert / Standard materials (onBeforeCompile) with:
 *   - procedural noise at three scales (stable hash, no per-frame CPU work, no textures to download)
 *   - a derivative based bump (procedural normal detail) that fades out with distance to avoid shimmer
 *   - optional roughness variation (Standard materials)
 *   - optional shallow-water caustics on anything below the sea surface
 *   - optional leaf translucency (back-lit foliage) approximated with a view/light dot term
 * All strengths live in ONE shared uniform set so quality tiers change every material with a single write.
 */

export type DetailQuality = "low" | "medium" | "high";

export const detailU = {
  /** x broad colour, y fine colour, z bump strength, w unused */
  uDetail: { value: new THREE.Vector4(0.14, 0.1, 0.25, 0) },
  uDTime: { value: 0 },
  /** caustic intensity 0..1 (quality x daylight x weather) */
  uCaust: { value: 0 },
  /** translucency 0..1 (quality) */
  uSss: { value: 0 },
};

/** sea shader: storm roughens and blurs the planar reflection */
export const seaU = { uStorm: { value: 0 } };

let tier: DetailQuality = "medium";
let daylight = 1;
let storm = 0;

export function setDetailQuality(q: DetailQuality, isTouch: boolean) {
  tier = q;
  const d = detailU.uDetail.value;
  const t = isTouch ? 0.7 : 1;
  if (q === "low") d.set(0.1, 0, 0, 0);
  else if (q === "medium") d.set(0.15, 0.1 * t, 0.2 * t, 0);
  else d.set(0.17, 0.15 * t, 0.32 * t, 0);
  detailU.uSss.value = q === "low" ? 0 : q === "medium" ? 0.55 : 0.85;
  refreshCaustics();
}

function refreshCaustics() {
  const k = tier === "low" ? 0 : tier === "medium" ? 0.7 : 1;
  detailU.uCaust.value = k * daylight * (1 - storm * 0.75);
}

/** daylight 0..1 (sun height), storm 0..1 (overcast/rain/thunder) */
export function updateDetail(time: number, dayLight: number, stormK: number) {
  detailU.uDTime.value = time;
  seaU.uStorm.value = stormK;
  if (Math.abs(dayLight - daylight) > 0.01 || Math.abs(stormK - storm) > 0.01) {
    daylight = dayLight;
    storm = stormK;
    refreshCaustics();
  }
}

const NOISE = /* glsl */ `
float dHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float dNoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dHash(i), dHash(i + vec2(1.0, 0.0)), f.x), mix(dHash(i + vec2(0.0, 1.0)), dHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// tri-planar-ish: ground-facing surfaces sample XZ, walls sample a slanted XY plane so there is no stretching
float dTri(vec3 p, vec3 n, float s){
  float up = clamp(abs(n.y) * 1.6 - 0.2, 0.0, 1.0);
  return mix(dNoise(vec2(p.x + p.z * 0.7, p.y) * s), dNoise(p.xz * s), up);
}
float dCaustic(vec2 p, float t){
  vec2 q = p * 0.55;
  float a = dNoise(q + vec2(t * 0.22, t * 0.17));
  float b = dNoise(q * 1.9 + vec2(-t * 0.19, t * 0.23) + a * 2.2);
  float c = dNoise(q * 3.7 + vec2(t * 0.3, -t * 0.21) + b * 1.6);
  return pow(1.0 - abs(b * 2.0 - 1.0), 5.0) * 0.8 + pow(1.0 - abs(c * 2.0 - 1.0), 6.0) * 0.5;
}
`;

export interface DetailOpts {
  /** noise space: world (static scenery) or object-local (moving things such as the plane) */
  local?: boolean;
  caustics?: boolean;
  sss?: boolean;
  /** translucency on the whole surface instead of only green foliage (cloth) */
  sssAll?: boolean;
  /** Standard materials only: roughness is varied +-rough by noise */
  rough?: number;
  /** scale for colour/bump strength (plane paint wants it gentler than rock) */
  amount?: number;
  /** bump amount multiplier (0 disables bump) */
  bump?: number;
}

export function patchDetail<M extends THREE.Material>(mat: M, o: DetailOpts = {}): M {
  const amount = (o.amount ?? 1).toFixed(3);
  const bump = (o.bump ?? 1).toFixed(3);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDetail = detailU.uDetail;
    sh.uniforms.uDTime = detailU.uDTime;
    sh.uniforms.uCaust = detailU.uCaust;
    sh.uniforms.uSss = detailU.uSss;
    sh.vertexShader =
      "varying vec3 vDPos; varying vec3 vDW; varying vec3 vDN;\n" +
      sh.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vDW = (modelMatrix * vec4(transformed, 1.0)).xyz;
        ${o.local ? "vDPos = transformed; vDN = objectNormal;" : "vDPos = vDW; vDN = normalize(mat3(modelMatrix) * objectNormal);"}`,
      );
    let f =
      "varying vec3 vDPos; varying vec3 vDW; varying vec3 vDN; uniform vec4 uDetail; uniform float uDTime, uCaust, uSss;\n" +
      NOISE +
      sh.fragmentShader;
    // colour: broad patches + mid + fine breakup (fine fades with distance so flying stays calm)
    f = f.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      {
        float dD = length(vDW - cameraPosition);
        float fineFade = 1.0 - smoothstep(160.0, 650.0, dD);
        float nb = dTri(vDPos, vDN, ${o.local ? "0.35" : "0.03"});
        float nm = dTri(vDPos + 11.0, vDN, ${o.local ? "1.4" : "0.17"});
        float nf = dTri(vDPos + 37.0, vDN, ${o.local ? "4.2" : "0.95"});
        float dv = ((nb - 0.5) * uDetail.x + ((nm - 0.5) * 0.6 + (nf - 0.5) * 0.4) * uDetail.y * fineFade) * ${amount};
        diffuseColor.rgb *= vec3(1.0 + dv * 1.05, 1.0 + dv, 1.0 + dv * 0.8);
        ${
          o.caustics
            ? `
        if (uCaust > 0.002 && vDW.y < 0.4) {
          float depthK = (1.0 - smoothstep(-0.6, 0.4, vDW.y)) * (1.0 - smoothstep(4.0, 17.0, -vDW.y));
          float facing = 0.4 + 0.6 * clamp(abs(vDN.y), 0.0, 1.0);
          float cf = 1.0 - smoothstep(120.0, 520.0, dD);
          diffuseColor.rgb *= 1.0 + dCaustic(vDW.xz, uDTime) * depthK * facing * cf * uCaust * 1.5;
        }`
            : ""
        }
      }`,
    );
    // procedural bump: derivative based, same maths as three's bump map but with a procedural height
    f = f.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
      if (uDetail.z > 0.0) {
        float bD = length(vDW - cameraPosition);
        float bFade = 1.0 - smoothstep(60.0, 300.0, bD);
        if (bFade > 0.0) {
          float hgt = dTri(vDPos + 5.0, vDN, ${o.local ? "2.2" : "0.38"}) * ${o.local ? "0.6" : "2.4"} + dTri(vDPos + 19.0, vDN, ${o.local ? "7.0" : "1.3"}) * ${o.local ? "0.25" : "0.7"};
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          float dhx = dFdx(hgt), dhy = dFdy(hgt);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1) * faceDirection;
          vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
          normal = normalize(abs(det) * normal - grad * uDetail.z * bFade * ${bump});
        }
      }`,
    );
    if (o.rough !== undefined) {
      f = f.replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (dTri(vDPos + 3.0, vDN, ${o.local ? "1.8" : "0.2"}) - 0.5) * ${o.rough.toFixed(3)} * 2.0, 0.04, 1.0);`,
      );
    }
    if (o.sss) {
      // translucency: light passing through thin foliage when the sun is behind it relative to the eye
      f = f.replace(
        "#include <opaque_fragment>",
        `#if defined(USE_COLOR) && NUM_DIR_LIGHTS > 0
        {
          float leaf = ${o.sssAll ? "1.0" : "smoothstep(0.03, 0.18, vColor.g - max(vColor.r, vColor.b) * 0.9)"};
          vec3 Ld = directionalLights[0].direction;
          vec3 Ev = normalize(vViewPosition);
          float back = pow(clamp(-dot(Ev, Ld), 0.0, 1.0), 2.2);
          float thin = 0.35 + 0.65 * (1.0 - clamp(dot(normal, Ld), 0.0, 1.0));
          vec3 glow = diffuseColor.rgb * vec3(1.0, 1.08, 0.55) * directionalLights[0].color;
          outgoingLight += glow * back * thin * leaf * uSss * 0.9;
        }
        #endif
        #include <opaque_fragment>`,
      );
    }
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `detail-${o.local ? "L" : "W"}${o.caustics ? "c" : ""}${o.sss ? (o.sssAll ? "S" : "s") : ""}${o.rough ?? "n"}-${amount}-${bump}`;
  return mat;
}

/** Static scenery: terrain, buildings, roads, props (world-space noise, caustics under the sea). */
export function makeWorldMaterial() {
  return patchDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), { caustics: true });
}
/** Trees: same plus back-light translucency on the foliage. */
export function makeFoliageMaterial() {
  return patchDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), { caustics: true, sss: true, bump: 0.6 });
}
