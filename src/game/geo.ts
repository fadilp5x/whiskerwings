import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Shared unit primitives (flat-shaded, un-indexed when added).
const P = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl6: new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
  cyl8: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  cyl12: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  cyl3: new THREE.CylinderGeometry(0.5, 0.5, 1, 3),
  cone5: new THREE.ConeGeometry(0.5, 1, 5),
  cone6: new THREE.ConeGeometry(0.5, 1, 6),
  cone8: new THREE.ConeGeometry(0.5, 1, 8),
  cone4: new THREE.ConeGeometry(0.5, 1, 4),
  ico0: new THREE.IcosahedronGeometry(0.5, 0),
  ico1: new THREE.IcosahedronGeometry(0.5, 1),
  tetra: new THREE.TetrahedronGeometry(0.5, 0),
  torus: new THREE.TorusGeometry(0.5, 0.08, 6, 14),
};
export const PRIM = P;

export interface Xf {
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}

const _m = new THREE.Matrix4();
const _g = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

/**
 * Collects primitives, bakes colour + transform into the vertices and merges everything
 * into ONE geometry (= one draw call).
 */
export class GeoBuilder {
  parts: THREE.BufferGeometry[] = [];
  jitter = 0.05;
  private group = new THREE.Matrix4();
  private hasGroup = false;

  /** Everything added until pop() is transformed by this placement (building-local coordinates). */
  push(x: number, y: number, z: number, ry = 0, scale = 1) {
    _e.set(0, ry, 0);
    _q.setFromEuler(_e);
    this.group.compose(_p.set(x, y, z), _q, _s.set(scale, scale, scale));
    this.hasGroup = true;
    return this;
  }
  pop() {
    this.hasGroup = false;
    return this;
  }

  add(geo: THREE.BufferGeometry, color: number | string, x = 0, y = 0, z = 0, t: Xf = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.deleteAttribute("uv");
    _e.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0, "YXZ");
    _q.setFromEuler(_e);
    _m.compose(_p.set(x, y, z), _q, _s.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1));
    if (this.hasGroup) {
      _g.copy(this.group).multiply(_m);
      g.applyMatrix4(_g);
    } else g.applyMatrix4(_m);
    g.computeVertexNormals();
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    _c.set(color as THREE.ColorRepresentation);
    for (let i = 0; i < n; i += 3) {
      const k = 1 + (Math.random() - 0.5) * 2 * this.jitter;
      for (let j = 0; j < 3; j++) {
        const o = (i + j) * 3;
        col[o] = _c.r * k;
        col[o + 1] = _c.g * k;
        col[o + 2] = _c.b * k;
      }
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.parts.push(g);
    return this;
  }

  // Convenience wrappers: y is the BOTTOM of the primitive.
  box(w: number, h: number, d: number, color: number | string, x = 0, y = 0, z = 0, t: Xf = {}) {
    return this.add(P.box, color, x, y + h / 2, z, { ...t, sx: w, sy: h, sz: d });
  }
  /** Box centred on (x,y,z). */
  boxC(w: number, h: number, d: number, color: number | string, x = 0, y = 0, z = 0, t: Xf = {}) {
    return this.add(P.box, color, x, y, z, { ...t, sx: w, sy: h, sz: d });
  }
  cyl(r: number, h: number, color: number | string, x = 0, y = 0, z = 0, seg: 6 | 8 | 12 = 8, t: Xf = {}) {
    const g = seg === 6 ? P.cyl6 : seg === 12 ? P.cyl12 : P.cyl8;
    return this.add(g, color, x, y + h / 2, z, { ...t, sx: r * 2, sy: h, sz: r * 2 });
  }
  cone(r: number, h: number, color: number | string, x = 0, y = 0, z = 0, seg: 4 | 5 | 6 | 8 = 6, t: Xf = {}) {
    const g = seg === 4 ? P.cone4 : seg === 5 ? P.cone5 : seg === 8 ? P.cone8 : P.cone6;
    return this.add(g, color, x, y + h / 2, z, { ...t, sx: r * 2, sy: h, sz: r * 2 });
  }
  /** Square pyramid roof, edges aligned with the box axes. */
  roof(w: number, h: number, d: number, color: number | string, x = 0, y = 0, z = 0) {
    // cone4 has radius 0.5 to its corners; scale so the base square = w x d.
    return this.add(P.cone4, color, x, y + h / 2, z, { ry: Math.PI / 4, sx: w * Math.SQRT2, sy: h, sz: d * Math.SQRT2 });
  }
  /** Triangular-prism gable roof; ridge runs along local Z (before ry). y = bottom of roof. */
  gable(w: number, h: number, d: number, color: number | string, x = 0, y = 0, z = 0, ry = 0) {
    return this.add(P.cyl3, color, x, y + h / 3, z, { rx: -Math.PI / 2, ry, sx: w / 0.866, sy: d, sz: h / 0.75 });
  }
  ico(r: number, color: number | string, x = 0, y = 0, z = 0, detail: 0 | 1 = 0, t: Xf = {}) {
    return this.add(detail ? P.ico1 : P.ico0, color, x, y, z, { sx: r * 2, sy: r * 2, sz: r * 2, ...t });
  }

  build(material: THREE.Material, shadow = true): THREE.Mesh | null {
    if (!this.parts.length) return null;
    const merged = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    if (!merged) return null;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    return mesh;
  }
}

/** Spatial buckets of builders so merged meshes can still be frustum-culled. */
export class Chunked {
  map = new Map<string, GeoBuilder>();
  constructor(public size = 500, private jitter = 0.05) {}
  at(x: number, z: number) {
    const k = Math.floor(x / this.size) + "," + Math.floor(z / this.size);
    let b = this.map.get(k);
    if (!b) {
      b = new GeoBuilder();
      b.jitter = this.jitter;
      this.map.set(k, b);
    }
    return b;
  }
  buildInto(parent: THREE.Object3D, material: THREE.Material, shadow = true) {
    for (const b of this.map.values()) {
      const m = b.build(material, shadow);
      if (m) parent.add(m);
    }
    this.map.clear();
  }
}
