import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { groundAt, heightAt, inAirfield, inLake, inVillage, surfaceAt } from "./terrain";

const RADIUS = 62;
const CELL = 3.1;
const MAX = 1500;
const PALETTE = [0x5fae4a, 0x6dbb52, 0x4f9a45, 0x7ac45a, 0x86c95e, 0x58a64a];

/** Cheap hash in [0,1) for a lattice cell, so tufts stay put as the camera moves. */
function h2(ix: number, iz: number, k: number) {
  const s = Math.sin(ix * 127.1 + iz * 311.7 + k * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Low-poly grass tufts scattered around the camera in one instanced draw call. Cells are hashed from world
 * position so the field is stable; tufts shrink to nothing at the edge so nothing pops. Only active when the
 * camera is low, and only on open meadow (not roads, runway, village, lake or beach).
 */
export class Grass {
  readonly mesh: THREE.InstancedMesh;
  private time = { value: 0 };
  private lastX = 1e9;
  private lastZ = 1e9;
  private on = true;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();

  constructor(parent: THREE.Object3D, private blocked: (x: number, z: number) => boolean) {
    const blades: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.ConeGeometry(0.2, 1, 3, 1, true);
      g.translate(0, 0.5, 0);
      g.rotateZ((i - 1) * 0.28);
      g.rotateY((i / 3) * Math.PI * 2);
      blades.push(g);
    }
    const geo = mergeGeometries(blades)!;
    const mat = new THREE.MeshLambertMaterial({ flatShading: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.gTime = this.time;
      sh.vertexShader = "uniform float gTime;\n" + sh.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n#ifdef USE_INSTANCING\n transformed.x += sin(gTime * 1.7 + instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.2) * 0.16 * position.y;\n transformed.z += cos(gTime * 1.3 + instanceMatrix[3].z * 0.3) * 0.1 * position.y;\n#endif",
      );
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.count = 0;
    parent.add(this.mesh);
  }

  setEnabled(on: boolean) {
    this.on = on;
    if (!on) this.mesh.visible = false;
  }

  update(t: number, cam: THREE.Vector3) {
    this.time.value = t;
    const agl = cam.y - groundAt(cam.x, cam.z);
    const active = this.on && agl < 85;
    this.mesh.visible = active;
    if (!active) return;
    if (Math.hypot(cam.x - this.lastX, cam.z - this.lastZ) < 10) return;
    this.lastX = cam.x;
    this.lastZ = cam.z;
    this.rebuild(cam.x, cam.z);
  }

  private rebuild(cx: number, cz: number) {
    const r = Math.ceil(RADIUS / CELL);
    const i0 = Math.floor(cx / CELL), j0 = Math.floor(cz / CELL);
    let n = 0;
    for (let di = -r; di <= r && n < MAX; di++) {
      for (let dj = -r; dj <= r && n < MAX; dj++) {
        const ix = i0 + di, iz = j0 + dj;
        if (h2(ix, iz, 1) > 0.72) continue;
        const x = (ix + h2(ix, iz, 2)) * CELL, z = (iz + h2(ix, iz, 3)) * CELL;
        const d = Math.hypot(x - cx, z - cz);
        if (d > RADIUS) continue;
        const y = heightAt(x, z);
        if (y < 3.4 || y > 120) continue;
        if (inVillage(x, z, 6) || inAirfield(x, z, 14) || inLake(x, z, 12)) continue;
        if (surfaceAt(x, z) !== "grass" || this.blocked(x, z)) continue;
        const fade = 1 - Math.min(1, Math.max(0, (d - 38) / (RADIUS - 38)));
        const sc = (0.7 + h2(ix, iz, 4) * 0.9) * fade;
        if (sc < 0.05) continue;
        this.e.set(0, h2(ix, iz, 5) * Math.PI * 2, 0);
        this.q.setFromEuler(this.e);
        this.p.set(x, y - 0.05, z);
        this.s.set(sc, sc * (0.8 + h2(ix, iz, 6) * 0.7), sc);
        this.m.compose(this.p, this.q, this.s);
        this.mesh.setMatrixAt(n, this.m);
        this.mesh.setColorAt(n, this.c.setHex(PALETTE[Math.floor(h2(ix, iz, 7) * PALETTE.length)]));
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}
