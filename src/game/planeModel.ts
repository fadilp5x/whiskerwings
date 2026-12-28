import * as THREE from "three";
import { glowState } from "./glowState";
import { glowTexture, setConeOpacity, softCone } from "./lightcone";
import { GeoBuilder, PRIM as P } from "./geo";
import { clamp, damp } from "./noise";
import { patchDetail } from "./detail";

// Plane-local axes: forward = -Z, up = +Y, right = +X.
export const GEAR = {
  wheelL: new THREE.Vector3(-1.45, -1.85, -1.0),
  wheelR: new THREE.Vector3(1.45, -1.85, -1.0),
  tail: new THREE.Vector3(0, -1.5, 5.0),
  tipL: new THREE.Vector3(-5.5, -0.5, -0.3),
  tipR: new THREE.Vector3(5.5, -0.5, -0.3),
  upperL: new THREE.Vector3(-5.6, 1.8, -0.5),
  upperR: new THREE.Vector3(5.6, 1.8, -0.5),
};

const YEL = 0xffc91f;
const RED = 0xe8453c;
const CREAM = 0xfff4d6;
const DARK = 0x2b2d33;
const WOOD = 0x5a3a22;
const CHAR = 0x3b3f4a;
const BELLY = 0x8d939e;
const LEATHER = 0x8b5a2b;

const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
// airframe: painted metal. Standard material so the sun gets a real (rough) specular lobe, with noise-varied
// roughness + a fine orange-peel bump in object space so the paint is not one flat value. The cat keeps Lambert fur.
const airMat = patchDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.12 }), {
  local: true,
  rough: 0.16,
  amount: 0.5,
  bump: 0.35,
});
const tailGeo = new THREE.CylinderGeometry(0.12, 0.8, 1, 8);

export interface PlaneVisual {
  throttle: number;
  speed: number;
  pitchIn: number;
  rollIn: number;
  yawIn: number;
  pitchRate: number;
  rollRate: number;
  yawRate: number;
  meow: number; // 1 -> 0 timer
  lights: boolean;
  /** 0 = bright day, 1 = full night; drives nav-light glow and beam visibility */
  dark?: number;
  time: number;
}

export interface PlaneModel {
  group: THREE.Group;
  update(dt: number, s: PlaneVisual): void;
  /** enable shadows from the nose searchlight (quality gated) */
  setLightShadows(on: boolean): void;
  dispose(): void;
}

function mesh(b: GeoBuilder, shadow = true, material: THREE.Material = mat) {
  const m = b.build(material, shadow)!;
  m.castShadow = shadow;
  return m;
}
function pivot(x: number, y: number, z: number) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  return g;
}

export function createPlaneModel(opts: { body?: number; accent?: number; cat?: boolean; rig?: boolean } = {}): PlaneModel {
  const body = opts.body ?? YEL;
  const acc = opts.accent ?? RED;
  const withCat = opts.cat ?? true;
  const root = new THREE.Group();
  const disposables: { dispose(): void }[] = [];

  // ---------- Fuselage, wings, tail ----------
  const B = new GeoBuilder();
  B.jitter = 0.035;
  const rx90 = Math.PI / 2;
  B.add(P.cyl12, body, 0, 0, -2.9, { rx: rx90, sx: 2.15, sy: 1.5, sz: 2.15 });
  B.add(P.cyl12, acc, 0, 0, -3.72, { rx: rx90, sx: 2.2, sy: 0.22, sz: 2.2 });
  B.add(P.cyl12, body, 0, 0, -1.0, { rx: rx90, sx: 1.95, sy: 2.3, sz: 1.95 });
  B.add(P.cyl8, body, 0, 0, 1.05, { rx: rx90, sx: 1.65, sy: 2.2, sz: 1.65 });
  B.add(P.cyl8, CREAM, 0, 0, 2.2, { rx: rx90, sx: 1.68, sy: 0.22, sz: 1.68 });
  B.add(tailGeo, body, 0, 0, 3.9, { rx: rx90, sy: 3.2 });
  // cockpit tub + coaming
  B.boxC(1.0, 0.1, 1.9, DARK, 0, 0.82, 1.05);
  B.boxC(0.12, 0.24, 2.0, body, -0.56, 0.88, 1.05);
  B.boxC(0.12, 0.24, 2.0, body, 0.56, 0.88, 1.05);
  B.boxC(1.24, 0.24, 0.12, body, 0, 0.88, 0.1);
  B.boxC(1.24, 0.34, 0.14, body, 0, 0.92, 2.05);
  // lower wing
  B.boxC(10.2, 0.16, 1.9, body, 0, -0.55, -0.3);
  B.boxC(0.5, 0.18, 1.9, acc, -5.3, -0.55, -0.3);
  B.boxC(0.5, 0.18, 1.9, acc, 5.3, -0.55, -0.3);
  // upper wing
  B.boxC(11.0, 0.2, 2.1, body, 0, 1.75, -0.55);
  B.boxC(0.55, 0.22, 2.1, acc, -5.6, 1.75, -0.55);
  B.boxC(0.55, 0.22, 2.1, acc, 5.6, 1.75, -0.55);
  B.boxC(2.2, 0.22, 0.4, CREAM, 0, 1.76, -0.55);
  // struts
  for (const sx of [-1, 1]) {
    B.boxC(0.1, 2.3, 0.1, DARK, sx * 2.0, 0.6, -0.5);
    B.boxC(0.1, 2.3, 0.1, DARK, sx * 4.2, 0.6, -0.5);
    B.boxC(0.1, 1.5, 0.1, DARK, sx * 0.62, 1.3, -1.05, { rz: -sx * 0.38 });
    B.boxC(0.1, 1.5, 0.1, DARK, sx * 0.62, 1.3, -0.25, { rz: -sx * 0.38 });
    // landing gear legs
    B.boxC(0.12, 1.5, 0.12, DARK, sx * 1.0, -1.15, -1.0, { rz: sx * 0.42 });
    B.boxC(0.1, 1.2, 0.1, DARK, sx * 0.95, -1.05, -0.55, { rz: sx * 0.5, rx: 0.3 });
    // exhaust stubs
    B.boxC(0.16, 0.16, 0.7, 0x6b6f78, sx * 0.9, 0.05, -2.5);
  }
  B.boxC(2.9, 0.1, 0.1, DARK, 0, -1.72, -1.0);
  // tail fin + stabiliser
  B.boxC(0.14, 1.45, 1.5, body, 0, 1.05, 4.4);
  B.boxC(0.16, 0.3, 0.95, acc, 0, 1.85, 4.6);
  B.boxC(3.8, 0.1, 1.2, body, 0, 0.35, 4.4);
  B.boxC(0.4, 0.12, 1.2, acc, -1.95, 0.35, 4.4);
  B.boxC(0.4, 0.12, 1.2, acc, 1.95, 0.35, 4.4);
  // tail wheel strut
  B.boxC(0.1, 1.35, 0.1, DARK, 0, -0.75, 4.95, { rx: -0.12 });
  const bodyMesh = mesh(B, true, airMat);
  root.add(bodyMesh);

  // windscreen
  const glassMat = new THREE.MeshStandardMaterial({ color: 0xaadcff, transparent: true, opacity: 0.38, roughness: 0.06, metalness: 0.0 });
  const glass = new THREE.Mesh(P.box, glassMat);
  glass.scale.set(1.15, 0.5, 0.05);
  glass.position.set(0, 1.18, 0.3);
  glass.rotation.x = 0.5;
  root.add(glass);
  disposables.push(glassMat);

  // control surfaces
  const mkSurface = (w: number, d: number, color: number, px: number, py: number, pz: number) => {
    const p = pivot(px, py, pz);
    const sb = new GeoBuilder();
    sb.boxC(w, 0.09, d, color, 0, 0, d / 2);
    p.add(mesh(sb, true, airMat));
    root.add(p);
    return p;
  };
  const ailL = mkSurface(3.1, 0.5, acc, -3.1, -0.55, 0.65);
  const ailR = mkSurface(3.1, 0.5, acc, 3.1, -0.55, 0.65);
  const elev = mkSurface(3.6, 0.6, acc, 0, 0.35, 5.0);
  const rudB = new GeoBuilder();
  rudB.boxC(0.1, 1.35, 0.7, acc, 0, 0, 0.35);
  const rudder = pivot(0, 1.05, 5.15);
  rudder.add(mesh(rudB, true, airMat));
  root.add(rudder);

  // wheels
  const wheels: THREE.Group[] = [];
  const mkWheel = (x: number, y: number, z: number, r: number, w: number) => {
    const wb = new GeoBuilder();
    wb.add(P.cyl12, 0x25262b, 0, 0, 0, { rz: rx90, sx: r * 2, sy: w, sz: r * 2 });
    wb.add(P.cyl8, CREAM, 0, 0, 0, { rz: rx90, sx: r * 1.0, sy: w + 0.06, sz: r * 1.0 });
    const g = pivot(x, y, z);
    g.add(mesh(wb, true, airMat));
    root.add(g);
    wheels.push(g);
  };
  mkWheel(-1.45, -1.35, -1.0, 0.5, 0.32);
  mkWheel(1.45, -1.35, -1.0, 0.5, 0.32);
  mkWheel(0, -1.3, 5.0, 0.2, 0.12);

  // propeller
  const prop = pivot(0, 0, -3.88);
  const pb = new GeoBuilder();
  pb.add(P.cone8, acc, 0, 0, -0.45, { rx: -rx90, sx: 1.1, sy: 0.9, sz: 1.1 });
  pb.boxC(0.28, 2.7, 0.07, WOOD, 0, 0, 0.05);
  pb.boxC(0.3, 0.4, 0.08, body, 0, 1.15, 0.05);
  pb.boxC(0.3, 0.4, 0.08, body, 0, -1.15, 0.05);
  prop.add(mesh(pb, true, airMat));
  const blurMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
  const blur = new THREE.Mesh(new THREE.CircleGeometry(1.4, 20), blurMat);
  blur.position.z = 0.03;
  prop.add(blur);
  disposables.push(blurMat, blur.geometry);
  root.add(prop);

  // nav + landing lights
  const redMat = new THREE.MeshBasicMaterial({ color: 0xff3030 });
  const greenMat = new THREE.MeshBasicMaterial({ color: 0x30ff60 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x77776c });
  const navL = new THREE.Mesh(P.ico0, redMat);
  navL.scale.setScalar(0.32);
  navL.position.set(-5.65, 1.75, -0.55);
  const navR = new THREE.Mesh(P.ico0, greenMat);
  navR.scale.setScalar(0.32);
  navR.position.set(5.65, 1.75, -0.55);
  const lampA = new THREE.Mesh(P.ico0, lampMat);
  lampA.scale.setScalar(0.34);
  lampA.position.set(-1.8, -0.5, -1.3);
  const lampB = lampA.clone();
  lampB.position.x = 1.8;
  root.add(navL, navR, lampA, lampB);
  disposables.push(redMat, greenMat, lampMat);

  // ---------- night light rig: left + right wing landing lights and a front searchlight ----------
  interface Lamp { spot: THREE.SpotLight; cone: THREE.Mesh; max: number; coneK: number }
  const rig: Lamp[] = [];
  let lampFlareRef: THREE.SpriteMaterial[] = [];
  const flares: { sp: THREE.Sprite; mat: THREE.SpriteMaterial; strobe: boolean }[] = [];
  if (opts.rig) {
    const mk = (x: number, y: number, z: number, pitch: number, yaw: number, angle: number, max: number, dist: number, coneR: number, coneL: number) => {
      const spot = new THREE.SpotLight(0xfff1d0, 0, dist, angle, 0.85, 2);
      spot.position.set(x, y, z);
      const d = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
      spot.target.position.set(x + d.x * 10, y + d.y * 10, z + d.z * 10);
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.camera.near = 2;
      spot.shadow.bias = -0.0004;
      spot.shadow.normalBias = 0.3;
      const cone = softCone(coneR, coneL, 0xfff0cc, 16);
      cone.position.set(x, y, z);
      cone.lookAt(spot.target.position.clone().add(root.position));
      cone.lookAt(x + d.x, y + d.y, z + d.z);
      root.add(spot, spot.target, cone);
      rig.push({ spot, cone, max, coneK: 1 });
      disposables.push({ dispose: () => (cone.material as THREE.Material).dispose() });
    };
    // left / right wing landing lights, angled slightly outwards and down
    mk(-2.6, 0.9, -1.2, 0.16, -0.12, 0.62, 9000, 520, 26, 230);
    mk(2.6, 0.9, -1.2, 0.16, 0.12, 0.62, 9000, 520, 26, 230);
    // front searchlight: narrow, long reach, the one that casts shadows on high quality
    mk(0, 0.4, -1.6, 0.07, 0, 0.3, 22000, 800, 34, 420);
    rig[2].spot.castShadow = false;
    const flare = (mat: THREE.Color, x: number, y: number, z: number, strobe: boolean) => {
      const sm = new THREE.SpriteMaterial({ map: glowTexture(), color: mat, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, fog: false });
      const sp = new THREE.Sprite(sm);
      sp.position.set(x, y, z);
      sp.scale.setScalar(strobe ? 3.4 : 2.6);
      root.add(sp);
      flares.push({ sp, mat: sm, strobe });
      disposables.push(sm);
    };
    const lampFlares: THREE.SpriteMaterial[] = [];
    for (const [lx, ly, lz] of [[-1.8, -0.5, -1.3], [1.8, -0.5, -1.3], [0, 0.4, -1.7]]) {
      const sm = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xfff0c0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, fog: false });
      const sp = new THREE.Sprite(sm);
      sp.position.set(lx, ly, lz);
      sp.scale.setScalar(5.5);
      root.add(sp);
      lampFlares.push(sm);
      disposables.push(sm);
    }
    lampFlareRef = lampFlares;
    flare(new THREE.Color(0xff3a3a), -5.65, 1.75, -0.55, false);
    flare(new THREE.Color(0x3aff70), 5.65, 1.75, -0.55, false);
    flare(new THREE.Color(0xffffff), 0, 2.2, 4.6, true);
  }

  // ---------- The cat ----------
  const cat = new THREE.Group();
  cat.position.set(0, 0.8, 1.05);
  let head: THREE.Group | null = null;
  let earL: THREE.Group | null = null;
  let earR: THREE.Group | null = null;
  let eyes: THREE.Group | null = null;
  let mouth: THREE.Mesh | null = null;
  let torso: THREE.Mesh | null = null;
  let stick: THREE.Group | null = null;
  const tailSegs: THREE.Group[] = [];
  // ---- scarf: verlet chain, wind from airspeed, gravity, rotational inertia, deck collision ----
  const SN = 8, SL = 0.38;
  const sPos: THREE.Vector3[] = [], sPrev: THREE.Vector3[] = [];
  for (let i = 0; i < SN; i++) { sPos.push(new THREE.Vector3(0.2, 1.8, 1.25 + i * SL)); sPrev.push(sPos[i].clone()); }
  const scarfGeo = new THREE.BufferGeometry();
  const sVerts = new Float32Array(SN * 2 * 3);
  const sCols = new Float32Array(SN * 2 * 3);
  const sIdx: number[] = [];
  for (let i = 0; i < SN; i++) {
    const c = new THREE.Color(i % 2 ? 0xc93a33 : RED);
    for (let k = 0; k < 2; k++) { sCols[(i * 2 + k) * 3] = c.r; sCols[(i * 2 + k) * 3 + 1] = c.g; sCols[(i * 2 + k) * 3 + 2] = c.b; }
    if (i < SN - 1) { const a0 = i * 2; sIdx.push(a0, a0 + 2, a0 + 1, a0 + 1, a0 + 2, a0 + 3); }
  }
  scarfGeo.setAttribute("position", new THREE.BufferAttribute(sVerts, 3));
  scarfGeo.setAttribute("color", new THREE.BufferAttribute(sCols, 3));
  scarfGeo.setIndex(sIdx);
  const scarfMat = patchDetail(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { local: true, sss: true, sssAll: true, amount: 0.3, bump: 0 });
  const scarfMesh = new THREE.Mesh(scarfGeo, scarfMat);
  scarfMesh.frustumCulled = false;
  scarfMesh.castShadow = false;
  disposables.push(scarfGeo, scarfMat);
  const gLocal = new THREE.Vector3(), qInv = new THREE.Quaternion(), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
  const stepScarf = (dt: number, s: PlaneVisual, anchor: THREE.Vector3, sp: number) => {
    const h = Math.min(dt, 1 / 30);
    qInv.copy(root.quaternion).invert();
    gLocal.set(0, -1, 0).applyQuaternion(qInv);
    sPos[0].copy(anchor); sPrev[0].copy(anchor);
    const wind = 3 + 52 * sp + s.throttle * 6;
    for (let i = 1; i < SN; i++) {
      const p = sPos[i], q = sPrev[i];
      const vx = (p.x - q.x) * 0.965, vy = (p.y - q.y) * 0.965, vz = (p.z - q.z) * 0.965;
      q.copy(p);
      const tip = i / (SN - 1);
      // air streams back (+z in plane space) with turbulence that grows with speed and towards the tip
      const turb = (0.35 + sp) * tip;
      let ax = gLocal.x * 5 + Math.sin(s.time * 17 + i * 2.1) * 9 * turb;
      let ay = gLocal.y * 5 + Math.sin(s.time * 13 + i * 1.3) * 7 * turb + 3.5 * sp;
      let az = gLocal.z * 5 + wind;
      // rotating frame: pitch/yaw/roll rates fling the scarf the opposite way
      tmpA.set(p.x - anchor.x, p.y - anchor.y, p.z - anchor.z);
      tmpB.set(s.pitchRate, -s.yawRate, s.rollRate).cross(tmpA);
      ax -= tmpB.x * 3; ay -= tmpB.y * 3; az -= tmpB.z * 3;
      p.x += vx + ax * h * h; p.y += vy + ay * h * h; p.z += vz + az * h * h;
    }
    for (let it = 0; it < 5; it++) {
      for (let i = 1; i < SN; i++) {
        const a0 = sPos[i - 1], b0 = sPos[i];
        tmpA.subVectors(b0, a0);
        const d = tmpA.length() || 1e-4;
        const diff = (d - SL) / d;
        if (i === 1) b0.addScaledVector(tmpA, -diff);
        else { a0.addScaledVector(tmpA, diff * 0.5); b0.addScaledVector(tmpA, -diff * 0.5); }
      }
      // collision: stay above the rear deck, outside the cat's back and fin-free of the fuselage
      for (let i = 1; i < SN; i++) {
        const p = sPos[i];
        if (Math.abs(p.x) < 0.7 && p.z > 1.0 && p.y < 1.45) p.y = 1.45;
        if (p.z < anchor.z - 0.05 && Math.abs(p.x) < 0.7 && p.y < 2.9) p.z = anchor.z - 0.05;
      }
      sPos[0].copy(anchor);
    }
    for (let i = 0; i < SN; i++) {
      const prev = sPos[Math.max(i - 1, 0)], next = sPos[Math.min(i + 1, SN - 1)];
      tmpA.subVectors(next, prev).normalize();
      // width direction: sideways, twisting slightly with flutter so the ribbon catches the light
      tmpB.set(1, 0, 0).addScaledVector(tmpA, -tmpA.x);
      tmpB.y += Math.sin(s.time * 11 + i * 1.7) * 0.5 * sp * (i / SN);
      tmpB.normalize().multiplyScalar(0.17 * (1 - 0.35 * (i / SN)));
      sVerts[(i * 2) * 3] = sPos[i].x - tmpB.x; sVerts[(i * 2) * 3 + 1] = sPos[i].y - tmpB.y; sVerts[(i * 2) * 3 + 2] = sPos[i].z - tmpB.z;
      sVerts[(i * 2 + 1) * 3] = sPos[i].x + tmpB.x; sVerts[(i * 2 + 1) * 3 + 1] = sPos[i].y + tmpB.y; sVerts[(i * 2 + 1) * 3 + 2] = sPos[i].z + tmpB.z;
    }
    scarfGeo.attributes.position.needsUpdate = true;
    scarfGeo.computeVertexNormals();
  };

  if (withCat) {
    const CB = new GeoBuilder();
    CB.jitter = 0.04;
    CB.add(P.ico1, CHAR, 0, 0.5, 0.05, { sx: 1.0, sy: 1.2, sz: 0.95 });
    CB.add(P.ico0, BELLY, 0, 0.5, -0.34, { sx: 0.6, sy: 0.85, sz: 0.4 });
    CB.add(P.cyl8, RED, 0, 1.0, -0.02, { sx: 0.82, sy: 0.22, sz: 0.74 });
    CB.boxC(0.17, 0.17, 0.75, CHAR, -0.3, 0.62, -0.42, { rx: 0.2 });
    CB.boxC(0.17, 0.17, 0.75, CHAR, 0.3, 0.62, -0.42, { rx: 0.2 });
    torso = mesh(CB);
    cat.add(torso);

    // stick with paws
    stick = pivot(0, 0.1, -0.78);
    const SB = new GeoBuilder();
    SB.cyl(0.045, 0.6, DARK, 0, 0, 0, 6);
    SB.ico(0.09, RED, 0, 0.62, 0, 0);
    SB.ico(0.14, BELLY, -0.12, 0.55, -0.04, 0);
    SB.ico(0.14, BELLY, 0.12, 0.55, -0.04, 0);
    stick.add(mesh(SB, false));
    cat.add(stick);

    // head
    head = pivot(0, 1.42, -0.05);
    const HB = new GeoBuilder();
    HB.jitter = 0.04;
    HB.add(P.ico1, CHAR, 0, 0, 0, { sx: 0.98, sy: 0.82, sz: 0.88 });
    HB.add(P.ico0, BELLY, 0, -0.2, -0.38, { sx: 0.46, sy: 0.3, sz: 0.28 });
    HB.add(P.ico0, BELLY, -0.22, -0.2, -0.32, { sx: 0.3, sy: 0.26, sz: 0.26 });
    HB.add(P.ico0, BELLY, 0.22, -0.2, -0.32, { sx: 0.3, sy: 0.26, sz: 0.26 });
    HB.add(P.ico0, 0xf29bb0, 0, -0.12, -0.52, { sx: 0.13, sy: 0.09, sz: 0.08 });
    // leather cap
    HB.add(P.ico1, LEATHER, 0, 0.2, 0.1, { sx: 1.02, sy: 0.55, sz: 0.95 });
    HB.boxC(0.08, 0.34, 0.14, LEATHER, -0.48, -0.08, 0.05);
    HB.boxC(0.08, 0.34, 0.14, LEATHER, 0.48, -0.08, 0.05);
    // goggles on the forehead
    HB.add(P.torus, 0xc9a24b, -0.2, 0.24, -0.4, { sx: 0.46, sy: 0.46, sz: 0.46 });
    HB.add(P.torus, 0xc9a24b, 0.2, 0.24, -0.4, { sx: 0.46, sy: 0.46, sz: 0.46 });
    HB.add(P.ico0, 0x9fe3ff, -0.2, 0.24, -0.4, { sx: 0.27, sy: 0.27, sz: 0.06 });
    HB.add(P.ico0, 0x9fe3ff, 0.2, 0.24, -0.4, { sx: 0.27, sy: 0.27, sz: 0.06 });
    // whiskers
    for (const s of [-1, 1])
      for (let k = 0; k < 3; k++)
        HB.boxC(0.55, 0.014, 0.014, 0xf2f2f2, s * 0.5, -0.17 + k * 0.05, -0.38, { rz: s * (0.18 - k * 0.18), ry: s * 0.25 });
    head.add(mesh(HB));

    const mkEar = (s: number) => {
      const g = pivot(s * 0.32, 0.38, 0.02);
      const eb = new GeoBuilder();
      eb.add(P.cone4, CHAR, 0, 0.22, 0, { sx: 0.46, sy: 0.52, sz: 0.2, ry: 0 });
      eb.add(P.cone4, 0xe8a0b4, 0, 0.19, -0.05, { sx: 0.28, sy: 0.34, sz: 0.1 });
      g.add(mesh(eb, false));
      g.rotation.z = -s * 0.28;
      head!.add(g);
      return g;
    };
    earL = mkEar(-1);
    earR = mkEar(1);

    eyes = new THREE.Group();
    const EB = new GeoBuilder();
    EB.jitter = 0;
    for (const s of [-1, 1]) {
      EB.add(P.ico0, 0xffd23f, s * 0.22, 0.03, -0.41, { sx: 0.22, sy: 0.27, sz: 0.1 });
      EB.add(P.ico0, 0x111111, s * 0.22, 0.03, -0.455, { sx: 0.07, sy: 0.21, sz: 0.04 });
    }
    eyes.add(mesh(EB, false));
    head.add(eyes);

    const MB = new GeoBuilder();
    MB.ico(0.2, 0x7a2b3a, 0, -0.33, -0.46, 0, { sy: 0.3, sz: 0.2 });
    mouth = mesh(MB, false);
    mouth.scale.setScalar(0.001);
    head.add(mouth);
    cat.add(head);

    // tail (chain)
    let parent: THREE.Object3D = cat;
    for (let i = 0; i < 5; i++) {
      const seg = pivot(0, i === 0 ? 0.22 : 0, i === 0 ? 0.55 : 0.34);
      const tb = new GeoBuilder();
      tb.boxC(0.16, 0.16, 0.38, i === 4 ? BELLY : CHAR, 0, 0, 0.17);
      seg.add(mesh(tb, false));
      seg.rotation.x = -0.38;
      parent.add(seg);
      parent = seg;
      tailSegs.push(seg);
    }
    // scarf is a verlet ribbon simulated in plane space (see below)
    root.add(cat);
    root.add(scarfMesh);
  }

  let blink = 2 + Math.random() * 3;
  let blinkT = 0;
  let lookYaw = 0;
  let smThrottle = 0;
  let aL = 0, aR = 0, el = 0, ru = 0;

  const update = (dt: number, s: PlaneVisual) => {
    smThrottle += (s.throttle - smThrottle) * damp(3, dt);
    const rpm = 14 + smThrottle * 85;
    prop.rotation.z += rpm * dt;
    blurMat.opacity = clamp(0.05 + smThrottle * 0.22, 0, 0.3);
    const k = damp(12, dt);
    aR += (-s.rollIn * 0.45 - aR) * k;
    aL += (s.rollIn * 0.45 - aL) * k;
    el += (-s.pitchIn * 0.5 - el) * k;
    ru += (s.yawIn * 0.5 - ru) * k;
    ailR.rotation.x = aR;
    ailL.rotation.x = aL;
    elev.rotation.x = el;
    rudder.rotation.y = ru;
    for (let i = 0; i < 2; i++) wheels[i].rotation.x += (s.speed / 0.5) * dt * (s.speed > 1 ? 1 : 0);
    wheels[2].rotation.x += (s.speed / 0.2) * dt;
    lampMat.color.set(s.lights ? 0xfff6b0 : 0x77776c);
    const blinkOn = Math.sin(s.time * 6) > 0.6;
    redMat.color.set(blinkOn ? 0xff3030 : 0x992020);
    greenMat.color.set(blinkOn ? 0x30ff60 : 0x1f8a3a);
    if (opts.rig) {
      const dark = s.dark ?? 0;
      const kk = 1 - Math.exp(-dt * 7);
      for (const l of rig) {
        const target = s.lights ? l.max : 0;
        l.spot.intensity += (target - l.spot.intensity) * kk;
        // beams only read as glowing air in the dark; a faint hint remains by day so L always gives feedback
        l.coneK += ((s.lights ? 0.12 + 0.42 * dark : 0) - l.coneK) * kk;
        setConeOpacity(l.cone, Math.max(0, l.coneK));
      }
      for (const lf of lampFlareRef) lf.opacity += ((s.lights ? 0.95 * glowState.k : 0) - lf.opacity) * kk;
      const strobeOn = (s.time % 1.4) < 0.09 || (s.time % 1.4) > 0.22 && (s.time % 1.4) < 0.29;
      for (const f of flares) f.mat.opacity = glowState.k * Math.min(1, dark * 1.4) * (f.strobe ? (strobeOn ? 1 : 0) : blinkOn ? 1 : 0.55);
    }

    if (!withCat) return;
    const sp = clamp(s.speed / 70, 0, 1);
    if (stick) {
      stick.rotation.x += (s.pitchIn * 0.45 - stick.rotation.x) * k;
      stick.rotation.z += (-s.rollIn * 0.45 - stick.rotation.z) * k;
    }
    if (head) {
      const target = clamp(-s.yawRate * 0.7 - s.rollIn * 0.35, -0.7, 0.7);
      lookYaw += (target - lookYaw) * damp(4, dt);
      head.rotation.y = lookYaw;
      head.rotation.z = -s.rollRate * 0.05 + Math.sin(s.time * 1.3) * 0.02;
      head.rotation.x = clamp(s.pitchRate * 0.12, -0.2, 0.2) + Math.sin(s.time * 8) * 0.004 * smThrottle;
    }
    if (earL && earR) {
      const flat = sp * 0.55 + Math.sin(s.time * 2.1) * 0.03;
      earL.rotation.x = flat + (Math.sin(s.time * 0.7) > 0.96 ? 0.25 : 0);
      earR.rotation.x = flat;
      earL.rotation.z = 0.28 + sp * 0.35;
      earR.rotation.z = -0.28 - sp * 0.35;
    }
    if (eyes) {
      blink -= dt;
      if (blink < 0) {
        blinkT = 0.14;
        blink = 2 + Math.random() * 4;
      }
      blinkT = Math.max(0, blinkT - dt);
      eyes.scale.y = blinkT > 0 ? 0.08 : 1;
    }
    if (mouth) mouth.scale.setScalar(s.meow > 0 ? 1 : 0.001);
    if (torso) torso.scale.y = 1 + Math.sin(s.time * 2.2) * 0.015;
    tailSegs.forEach((sg, i) => {
      sg.rotation.y = Math.sin(s.time * 4 - i * 0.7) * (0.18 + 0.1 * (1 - sp)) * (i * 0.35 + 0.4) - s.rollRate * 0.05 * (i * 0.3 + 0.3);
      sg.rotation.x = -0.34 - Math.sin(s.time * 2 - i) * 0.05;
    });
    // body dynamics: lean into banks, pressed back under power, lifted in dives
    cat.updateMatrix();
    const leanZ = clamp(s.rollRate * 0.08 - s.rollIn * 0.12, -0.22, 0.22);
    const leanX = clamp(-s.pitchRate * 0.18, -0.14, 0.14) + (smThrottle - 0.4) * 0.05;
    cat.rotation.z += (leanZ - cat.rotation.z) * damp(5, dt);
    cat.rotation.x += (leanX - cat.rotation.x) * damp(5, dt);
    cat.updateMatrix();
    tmpA.set(0.2, 1.0, 0.2).applyMatrix4(cat.matrix);
    stepScarf(dt, s, tmpA, sp);
  };

  const dispose = () => {
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && m.geometry !== P.box && m.geometry !== P.ico0) m.geometry.dispose();
    });
    disposables.forEach((d) => d.dispose());
  };

  const setLightShadows = (on: boolean) => {
    if (rig[2] && rig[2].spot.castShadow !== on) rig[2].spot.castShadow = on;
  };

  return { group: root, update, setLightShadows, dispose };
}
