import * as T from "three";

// Segments are sampled in world space. A 90 Hz physics step and a 30 Hz render
// produce the same trail lifetime; a teleport clears the history.
export function wingTrails(scene: T.Scene) {
  const count = 42,
    step = 0.045,
    tip = new T.Vector3();
  let elapsed = 0;
  const ribbons = [-1, 1].map((side) => {
    const positions = new Float32Array(count * 6),
      colors = new Float32Array(count * 8),
      index: number[] = [];
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < 2; j++)
        colors.set(
          [0.84, 0.9, 0.82, 0.52 * (1 - i / (count - 1)) ** 1.7],
          (i * 2 + j) * 4,
        );
      if (i)
        index.push(2 * i - 2, 2 * i, 2 * i - 1, 2 * i - 1, 2 * i, 2 * i + 1);
    }
    const g = new T.BufferGeometry();
    g.setAttribute(
      "position",
      new T.BufferAttribute(positions, 3).setUsage(T.DynamicDrawUsage),
    );
    g.setAttribute("color", new T.BufferAttribute(colors, 4));
    g.setIndex(index);
    const mesh = new T.Mesh(
      g,
      new T.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    );
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, side, positions, g, used: 0, last: new T.Vector3() };
  });
  const fn = function (
    dt: number,
    root: T.Object3D,
    speed: number,
    boost: boolean,
    show: boolean,
  ) {
    elapsed += dt;
    if (!show || speed < 26) {
      for (const r of ribbons) {
        r.used = 0;
        r.mesh.visible = false;
      }
      return;
    }
    if (elapsed < step) return;
    elapsed %= step;
    for (const r of ribbons) {
      root.localToWorld(tip.set(r.side * 5.68, 1.8, -0.5));
      if (r.last.distanceToSquared(tip) > 80) r.used = 0;
      r.last.copy(tip);
      r.positions.copyWithin(6, 0, r.positions.length - 6);
      let wide = boost ? 0.24 : 0.08 + Math.abs(root.rotation.z) * 0.19;
      r.positions.set([tip.x, tip.y + wide, tip.z, tip.x, tip.y - wide, tip.z]);
      r.used = Math.min(count, r.used + 1);
      r.g.attributes.position.needsUpdate = true;
      r.g.setDrawRange(0, (r.used - 1) * 6);
      r.mesh.visible = r.used > 1;
    }
  };
  /** dim the vapour trails at night so they don't glow like white ribbons */
  fn.setBrightness = (k: number) => { for (const r of ribbons) (r.mesh.material as T.MeshBasicMaterial).color.setScalar(k); };
  return fn;
}
export function blastRings(scene: T.Scene) {
  const geometry = new T.TorusGeometry(1, 0.051, 6, 42),
    ringList = Array.from({ length: 10 }, () => {
      const mesh = new T.Mesh(
        geometry,
        new T.MeshBasicMaterial({ transparent: true, depthWrite: false }),
      );
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, age: 2, water: false };
    });
  let idx = 0;
  return {
    spawn(at: T.Vector3, water = false) {
      const r = ringList[idx++ % ringList.length];
      r.age = 0;
      r.water = water;
      r.mesh.position.copy(at);
      r.mesh.visible = true;
      r.mesh.material.color.set(water ? "#a8e9df" : "#ffcb77");
      r.mesh.scale.setScalar(0.1);
      r.mesh.material.opacity = 0.95;
    },
    update(dt: number, camera: T.Camera) {
      for (const r of ringList) {
        if (!r.mesh.visible) continue;
        r.age += dt;
        const f = r.age / (r.water ? 1.8 : 0.72);
        if (f >= 1) {
          r.mesh.visible = false;
          continue;
        }
        if (r.water) {
          r.mesh.rotation.set(-Math.PI / 2, 0, 0);
          r.mesh.position.y = 0.33;
        } else r.mesh.quaternion.copy(camera.quaternion);
        r.mesh.scale.setScalar(0.3 + Math.sqrt(f) * (r.water ? 12 : 6));
        r.mesh.material.opacity = 0.9 * (1 - f);
      }
    },
  };
}
