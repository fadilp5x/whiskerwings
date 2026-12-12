import * as THREE from "three";

/**
 * Planar water reflection.
 *
 * The scene is rendered a second time from a camera mirrored through the water plane into a small render
 * target; the sea material samples it (see World.buildSea). The pass is deliberately cheap: it renders at a
 * fraction of the screen size, reuses the existing shadow map, clips everything below the water line, and the
 * caller skips it when the camera is too high for the reflection to be visible.
 */

const mirrorNormal = new THREE.Vector3(0, 1, 0);
const planePoint = new THREE.Vector3();
const camPos = new THREE.Vector3();
const view = new THREE.Vector3();
const lookAt = new THREE.Vector3();
const target = new THREE.Vector3();
const rot = new THREE.Matrix4();
const plane = new THREE.Plane();
const clip = new THREE.Vector4();
const q = new THREE.Vector4();

export class WaterReflection {
  readonly texture: THREE.Texture;
  /** world position -> projective texture coords of the mirrored view */
  readonly matrix = new THREE.Matrix4();
  private rt: THREE.WebGLRenderTarget;
  private cam = new THREE.PerspectiveCamera();
  private scale: number;
  private frameSkip = 0;
  private counter = 0;
  /** true once the target holds a valid image */
  ready = false;

  constructor(scale = 0.4) {
    this.scale = scale;
    this.rt = new THREE.WebGLRenderTarget(256, 256, { depthBuffer: true, samples: 0 });
    this.rt.texture.generateMipmaps = false;
    this.rt.texture.minFilter = THREE.LinearFilter;
    this.rt.texture.magFilter = THREE.LinearFilter;
    this.texture = this.rt.texture;
  }

  /** `skip` = render once every (skip+1) frames. */
  configure(scale: number, skip: number) {
    this.scale = scale;
    this.frameSkip = skip;
  }

  resize(width: number, height: number) {
    const w = Math.max(64, Math.round(width * this.scale)),
      h = Math.max(64, Math.round(height * this.scale));
    if (w !== this.rt.width || h !== this.rt.height) this.rt.setSize(w, h);
  }

  /**
   * Render the mirrored scene. `hide` objects (the water itself) are made invisible for the pass and `sky`
   * is re-centred on the mirrored camera so the dome reflects correctly.
   */
  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    waterY: number,
    hide: THREE.Object3D[],
    sky: THREE.Object3D | null,
  ) {
    if (this.counter++ % (this.frameSkip + 1) !== 0 && this.ready) return;
    camera.updateMatrixWorld();
    planePoint.set(0, waterY, 0);
    camPos.setFromMatrixPosition(camera.matrixWorld);
    view.subVectors(planePoint, camPos);
    if (view.dot(mirrorNormal) > 0) return; // camera is under the water

    view.reflect(mirrorNormal).negate().add(planePoint);
    rot.extractRotation(camera.matrixWorld);
    lookAt.set(0, 0, -1).applyMatrix4(rot).add(camPos);
    target.subVectors(planePoint, lookAt).reflect(mirrorNormal).negate().add(planePoint);

    const vc = this.cam;
    vc.position.copy(view);
    vc.up.set(0, 1, 0).applyMatrix4(rot).reflect(mirrorNormal);
    vc.lookAt(target);
    vc.far = camera.far;
    vc.near = camera.near;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);

    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.matrix.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);

    // oblique near plane: clip everything below the water
    plane.setFromNormalAndCoplanarPoint(mirrorNormal, planePoint).applyMatrix4(vc.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const pm = vc.projectionMatrix.elements;
    q.x = (Math.sign(clip.x) + pm[8]) / pm[0];
    q.y = (Math.sign(clip.y) + pm[9]) / pm[5];
    q.z = -1;
    q.w = (1 + pm[10]) / pm[14];
    clip.multiplyScalar(2 / clip.dot(q));
    pm[2] = clip.x;
    pm[6] = clip.y;
    pm[10] = clip.z + 1 - 0.003;
    pm[14] = clip.w;

    const prevVis = hide.map((o) => o.visible);
    hide.forEach((o) => (o.visible = false));
    const skyPos = sky ? sky.position.clone() : null;
    if (sky) sky.position.copy(vc.position);
    const shadowAuto = renderer.shadowMap.autoUpdate;
    const prevTarget = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, vc);
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = shadowAuto;
    renderer.xr.enabled = prevXr;
    if (sky && skyPos) sky.position.copy(skyPos);
    hide.forEach((o, i) => (o.visible = prevVis[i]));
    this.ready = true;
  }

  dispose() {
    this.rt.dispose();
  }
}
