import * as THREE from "three";

/**
 * Cheap ambient occlusion: soft dark decals under trees and buildings.
 * One InstancedMesh, one shared radial-gradient texture, one draw call. They darken the ground where an object
 * meets it, which grounds the object even where the sun shadow is thin (overcast, dusk, night, shadow-off Low).
 */
let tex: THREE.CanvasTexture | null = null;
function radialTexture() {
  if (tex) return tex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.25, "rgba(255,255,255,0.62)");
  gr.addColorStop(0.55, "rgba(255,255,255,0.2)");
  gr.addColorStop(0.8, "rgba(255,255,255,0.05)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

export class ContactShadows {
  private items: { x: number; y: number; z: number; rx: number; rz: number; rot: number }[] = [];
  mesh: THREE.InstancedMesh | null = null;

  add(x: number, y: number, z: number, rx: number, rz = rx, rot = 0) {
    this.items.push({ x, y, z, rx, rz, rot });
  }

  build(parent: THREE.Object3D) {
    const n = this.items.length;
    if (!n) return;
    const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x0a1408,
      alphaMap: radialTexture(),
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const m = new THREE.InstancedMesh(geo, mat, n);
    const d = new THREE.Object3D();
    this.items.forEach((it, i) => {
      d.position.set(it.x, it.y + 0.18, it.z);
      d.rotation.set(0, it.rot, 0);
      d.scale.set(it.rx, 1, it.rz);
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.frustumCulled = false;
    m.renderOrder = 1;
    this.mesh = m;
    parent.add(m);
    this.items = [];
  }

  /** Low quality skips them entirely */
  setEnabled(on: boolean) {
    if (this.mesh) this.mesh.visible = on;
  }

  dispose() {
    if (!this.mesh) return;
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
