import * as T from "three";
import { GeoBuilder } from "./geo";
import { groundAt, normalAt, surfaceAt, ROADS, type V2 } from "./terrain";
import { clamp, damp } from "./noise";
import type { World } from "./world";

const lastDry = (route: V2[]) =>
  [...route].reverse().find(([x, z]) => surfaceAt(x, z) !== "water")!;
export const STAMPS = [
  {
    name: "Village Plaza",
    point: ROADS.eastWest.reduce((a, b) =>
      Math.abs(a[0] - 37) < Math.abs(b[0] - 37) ? a : b,
    ),
  },
  { name: "Windmill Farm", point: lastDry(ROADS.toFarm) },
  { name: "Lake Dock", point: lastDry(ROADS.toLake) },
];

export class Roadster {
  group = new T.Group();
  speed = 0;
  yaw = 0;
  pedal = 0;
  stamps = new Set<number>();
  markers: T.Group[] = [];
  private wheels: T.Group[] = [];
  private normal = new T.Vector3();
  private material = new T.MeshLambertMaterial({ vertexColors: true });
  constructor(private world: World) {
    try {
      const data: unknown = JSON.parse(
        localStorage.getItem("ww-island-stamps") || "[]",
      );
      if (Array.isArray(data))
        for (const i of data)
          if (Number.isInteger(i) && STAMPS[i]) this.stamps.add(i);
    } catch {}
    const b = new GeoBuilder(),
      cream = 0xfff0cc,
      red = 0xc94f39;
    b.box(2.8, 0.75, 5.2, red, 0, 0.64, 0);
    b.ico(1, red, 0, 1.32, -1.49, 1, { sx: 2.75, sy: 0.56, sz: 2.15 });
    b.box(2.1, 0.65, 1.8, 0x685044, 0, 1.22, 0.66);
    b.boxC(2.27, 0.82, 0.12, 0x93c7d0, 0, 1.97, -0.48, { rx: -0.22 });
    b.box(2.7, 0.19, 0.23, 0xc7c5ba, 0, 0.77, 2.65);
    b.box(2.7, 0.19, 0.23, 0xc7c5ba, 0, 0.77, -2.65);
    for (const s of [-1, 1]) {
      b.box(0.16, 0.035, 1.81, cream, s * 0.33, 1.61, -1.48);
      b.box(0.35, 0.31, 0.13, cream, s * 0.85, 1.07, -2.62);
      b.box(0.33, 0.23, 0.13, 0xa3312f, s * 0.9, 1.04, 2.61);
      for (const z of [-1.6, 1.54]) {
        const wheel = new T.Group(),
          hub = new GeoBuilder();
        hub.cyl(0.54, 0.3, 0x343e40, 0, -0.15, 0, 12, { rz: Math.PI / 2 });
        hub.boxC(0.33, 0.16, 0.69, cream, 0, 0, 0);
        wheel.add(hub.build(this.material)!);
        wheel.position.set(s * 1.33, 0.55, z);
        this.group.add(wheel);
        this.wheels.push(wheel);
      }
    }
    // Milo in the open driver's seat, with brass goggles, ears and a scarf.
    b.ico(0.68, 0x424652, 0, 2.22, 0.54, 1);
    b.ico(0.71, 0x885b36, 0, 2.52, 0.59, 1, { sy: 0.73 });
    for (const s of [-1, 1]) {
      b.cone(0.24, 0.59, 0x373c44, s * 0.39, 2.63, 0.53, 4);
      b.ico(0.21, 0xe1b356, s * 0.28, 2.44, -0.025);
      b.ico(0.14, 0x5b777d, s * 0.28, 2.45, -0.15);
    }
    b.cyl(0.54, 0.16, 0xd85738, 0, 1.74, 0.48);
    b.boxC(0.25, 0.12, 0.88, 0xc44e3d, -0.34, 1.83, 1.1);
    this.group.add(b.build(this.material)!);
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff8e7";
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = "#253f37";
    ctx.textAlign = "center";
    ctx.font = "bold 47px sans-serif";
    ctx.fillText("MILO 07", 128, 48);
    const texture = new T.CanvasTexture(c);
    texture.colorSpace = T.SRGBColorSpace;
    const plate = new T.Mesh(
      new T.PlaneGeometry(1.16, 0.3),
      new T.MeshBasicMaterial({ map: texture }),
    );
    plate.position.set(0, 1.04, 2.61);
    this.group.add(plate);
    world.scene.add(this.group);
    this.place(-332, 21, Math.PI / 2);
    STAMPS.forEach(({ point: [x, z] }, i) => {
      const mark = new T.Group(),
        kit = new GeoBuilder();
      kit.cyl(0.15, 4, 0x946441, 0, 0, 0);
      kit.box(2.4, 1.6, 0.17, 0x20766d, 0, 2.9, 0);
      kit.boxC(1.6, 0.94, 0.18, cream, 0, 3.74, 0);
      kit.boxC(0.84, 0.12, 0.21, red, 0.18, 3.77, 0);
      mark.add(kit.build(this.material)!);
      mark.position.set(x, groundAt(x, z), z);
      mark.visible = false;
      world.scene.add(mark);
      this.markers.push(mark);
      mark.userData.index = i;
    });
  }
  place(x: number, z: number, yaw: number) {
    this.group.position.set(x, groundAt(x, z) + 0.35, z);
    this.yaw = yaw;
    this.speed = 0;
    this.pedal = 0;
    this.group.rotation.set(0, yaw, 0, "YXZ");
  }
  showStops(on: boolean) {
    this.markers.forEach((g, i) => (g.visible = on && !this.stamps.has(i)));
  }
  update(
    dt: number,
    steer: number,
    gas: number,
    boost: boolean,
    brake: boolean,
  ) {
    this.pedal = gas;
    const target = brake ? 0 : gas * (gas >= 0 ? (boost ? 48 : 33) : 10);
    this.speed +=
      (target - this.speed) * damp(brake ? 5 : gas ? 1.15 : 0.8, dt);
    this.yaw -= steer * clamp(this.speed / 9, -1, 1) * dt * 1.45;
    const p = this.group.position,
      x = p.x - Math.sin(this.yaw) * this.speed * dt,
      z = p.z - Math.cos(this.yaw) * this.speed * dt;
    let blocked = surfaceAt(x, z) === "water";
    this.world.hash.query(x, z, 35, (c) => {
      if (Math.hypot(x - c.x, z - c.z) < c.r + 1.12) blocked = true;
    });
    if (blocked) {
      this.speed *= 0.3;
    } else {
      p.x = x;
      p.z = z;
    }
    normalAt(p.x, p.z, this.normal);
    p.y = groundAt(p.x, p.z) + 0.39;
    const forwardSlope =
      this.normal.x * Math.sin(this.yaw) + this.normal.z * Math.cos(this.yaw);
    const sideSlope =
      this.normal.x * Math.cos(this.yaw) - this.normal.z * Math.sin(this.yaw);
    this.group.rotation.set(
      Math.atan2(forwardSlope, this.normal.y),
      this.yaw,
      -Math.atan2(sideSlope, this.normal.y) -
        steer * 0.045 * clamp(this.speed / 18, -1, 1),
      "YXZ",
    );
    this.wheels.forEach((w) => (w.rotation.x -= (this.speed * dt) / 0.54));
    for (const [i, m] of this.markers.entries())
      if (
        !this.stamps.has(i) &&
        Math.abs(this.speed) < 10 &&
        p.distanceToSquared(m.position) < 11 ** 2
      ) {
        this.stamps.add(i);
        m.visible = false;
        try {
          localStorage.setItem(
            "ww-island-stamps",
            JSON.stringify([...this.stamps]),
          );
        } catch {}
        return STAMPS[i].name;
      }
  }
}
