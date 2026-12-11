import * as T from "three";
import { GeoBuilder } from "./geo";
import { groundAt, ROADS } from "./terrain";
import type { Flight } from "./flight";
const WAVE_SECONDS = 60,
  WAVES = 3;
interface Toy {
  mesh: T.Group;
  tank: boolean;
  alive: boolean;
  turret?: T.Group;
}
interface Bolt {
  mesh: T.Mesh;
  velocity: T.Vector3;
  ttl: number;
  kind: "tracer" | "rocket" | "pulse";
  target: Toy | null;
}
export class SkyPatrol {
  group = new T.Group();
  toys: Toy[] = [];
  private bolts: Bolt[] = [];
  elapsed = 0;
  wave = 1;
  shields = 3;
  score = 0;
  kills = 0;
  best = 0;
  shots = 0;
  rockets = 0;
  result = "";
  lock: Toy | null = null;
  active = false;
  private fireCD = 0;
  private rocketCD = 0;
  private enemyCD = 2;
  private invulnerable = 0;
  private forward = new T.Vector3();
  private right = new T.Vector3();
  private temp = new T.Vector3();
  private origin = new T.Vector3();
  constructor(
    scene: T.Scene,
    private burst: (p: T.Vector3) => void,
    private sound: (type: "shot" | "rocket" | "hit") => void,
  ) {
    try {
      this.best = Number(localStorage.getItem("ww-island-patrol-best")) || 0;
    } catch {}
    const mat = new T.MeshLambertMaterial({ vertexColors: true });
    for (let i = 0; i < 9; i++) {
      const mesh = new T.Group(),
        b = new GeoBuilder(),
        tank = i >= 6;
      let turret: T.Group | undefined;
      if (tank) {
        b.box(5, 1.4, 6.2, 0x809357, 0, 0.8, 0);
        for (const side of [-1, 1])
          b.box(1.3, 1.5, 6.8, 0x454b47, side * 2, 0, 0);
        turret = new T.Group();
        const t = new GeoBuilder();
        t.cyl(1.55, 1.4, 0x9fa56b);
        t.boxC(0.5, 0.45, 4, 0xccbb83, 0, 0.8, -2);
        turret.position.y = 2;
        turret.add(t.build(mat)!);
        mesh.add(turret);
      } else {
        const red = i % 2 ? 0xbb4547 : 0xcf624d;
        b.ico(1, red, 0, 0, 0, 1, { sx: 2, sy: 2, sz: 8 });
        b.boxC(12, 0.3, 2.1, red, 0, 0.34, -0.85);
        b.ico(1, 0x90babd, 0, 0.75, -0.45, 1, { sx: 1.3, sy: 1.4, sz: 2.1 });
        b.boxC(4.2, 0.19, 1.3, 0xffe7bb, 0, 0.34, 3);
        b.boxC(0.28, 1.7, 1.36, red, 0, 0.9, 3);
        for (const side of [-1, 1])
          b.boxC(0.55, 0.32, 2.1, 0xffe6bb, side * 4.65, 0.34, -0.85);
      }
      mesh.add(b.build(mat)!);
      this.group.add(mesh);
      this.toys.push({ mesh, tank, alive: false, turret });
    }
    for (const kind of ["tracer", "rocket", "pulse"] as const) {
      const geo = new T.IcosahedronGeometry(kind === "rocket" ? 1 : 0.45, 0),
        material = new T.MeshBasicMaterial({
          color:
            kind === "pulse"
              ? 0xf09dba
              : kind === "tracer"
                ? 0xffdb6a
                : 0xff9d57,
        });
      const n = kind === "rocket" ? 5 : kind === "pulse" ? 18 : 36;
      for (let i = 0; i < n; i++) {
        const mesh = new T.Mesh(geo, material);
        mesh.scale.z = kind === "tracer" ? 5 : 2;
        mesh.visible = false;
        this.group.add(mesh);
        this.bolts.push({
          mesh,
          kind,
          ttl: 0,
          velocity: new T.Vector3(),
          target: null,
        });
      }
    }
    scene.add(this.group);
    this.group.visible = false;
  }
  start(f: Flight) {
    this.end();
    this.active = this.group.visible = true;
    this.elapsed = 0;
    this.wave = 1;
    this.shields = 3;
    this.shots = this.rockets = this.score = this.kills = 0;
    this.fireCD = this.rocketCD = 0;
    this.enemyCD = 3;
    this.invulnerable = 2;
    this.result = "";
    this.spawn(f);
  }
  end() {
    if (this.score > this.best) {
      this.best = this.score;
      try {
        localStorage.setItem("ww-island-patrol-best", String(this.best));
      } catch {}
    }
    this.active = this.group.visible = false;
    this.lock = null;
    for (const b of this.bolts) {
      b.ttl = 0;
      b.mesh.visible = false;
    }
  }
  private spawn(f: Flight) {
    this.forward.set(0, 0, -1).applyQuaternion(f.quat);
    this.right.set(1, 0, 0).applyQuaternion(f.quat);
    this.toys.forEach((e, i) => {
      e.alive = e.mesh.visible = e.tank ? i - 6 < this.wave : i < this.wave + 2;
      if (e.tank) {
        const road = ROADS.toFarm,
          pt = road[Math.floor(((i - 5) / 4) * (road.length - 1))];
        e.mesh.position.set(pt[0] + 12, groundAt(pt[0] + 12, pt[1]), pt[1]);
      } else {
        e.mesh.position
          .copy(f.pos)
          .addScaledVector(this.forward, 95 + 35 * i)
          .addScaledVector(this.right, ((i % 3) - 1) * 26);
        e.mesh.position.y = Math.max(
          e.mesh.position.y,
          groundAt(e.mesh.position.x, e.mesh.position.z) + 30,
        );
      }
    });
  }
  private launch(
    kind: Bolt["kind"],
    origin: T.Vector3,
    dir: T.Vector3,
    speed: number,
    ttl: number,
    target: Toy | null = null,
  ) {
    const b = this.bolts.find((b) => b.kind === kind && b.ttl <= 0);
    if (!b) return;
    b.ttl = ttl;
    b.target = target;
    b.velocity.copy(dir).multiplyScalar(speed);
    b.mesh.position.copy(origin);
    b.mesh.visible = true;
    b.mesh.quaternion.setFromUnitVectors(Z, dir);
  }
  private pop(e: Toy) {
    if (!e.alive) return;
    e.alive = e.mesh.visible = false;
    this.kills++;
    this.score += e.tank ? 150 : 100;
    this.burst(e.mesh.position);
    this.sound("hit");
  }
  tick(dt: number, f: Flight, fire: boolean, rocket: boolean, clockStep = dt) {
    if (!this.active) return;
    this.elapsed += clockStep;
    this.fireCD -= dt;
    this.rocketCD -= dt;
    this.enemyCD -= dt;
    this.invulnerable -= dt;
    if (this.elapsed >= WAVE_SECONDS * WAVES) {
      this.result = "Patrol complete";
      this.end();
      return;
    }
    const wave = 1 + Math.floor(this.elapsed / WAVE_SECONDS);
    if (wave !== this.wave) {
      this.wave = wave;
      this.shields = Math.min(3, this.shields + 1);
      this.spawn(f);
    }
    this.forward.set(0, 0, -1).applyQuaternion(f.quat);
    this.right.set(1, 0, 0).applyQuaternion(f.quat);
    this.lock = null;
    let best = 0.89;
    for (const [i, e] of this.toys.entries()) {
      if (!e.alive) continue;
      const p = e.mesh.position,
        phase = this.elapsed * 0.13 + i * 1.7;
      if (!e.tank) {
        this.temp
          .copy(f.pos)
          .addScaledVector(this.forward, 120 + i * 32)
          .addScaledVector(this.right, Math.sin(phase) * (18 + i * 7));
        this.temp.y = Math.max(
          groundAt(this.temp.x, this.temp.z) + 20,
          this.temp.y + Math.sin(phase) * 12,
        );
        const dx = this.temp.x - p.x,
          dz = this.temp.z - p.z;
        e.mesh.rotation.set(
          0,
          Math.atan2(-dx, -dz),
          0.23 * Math.sin(phase),
          "YXZ",
        );
        p.lerp(this.temp, 1 - Math.exp(-dt * 0.65));
      } else {
        const pt =
          ROADS.toFarm[Math.floor(((i - 5) / 4) * (ROADS.toFarm.length - 1))];
        p.z = pt[1] + Math.sin(phase) * 8;
        p.y = groundAt(p.x, p.z);
        e.turret!.rotation.y = Math.atan2(p.x - f.pos.x, p.z - f.pos.z);
      }
      this.temp.copy(p).sub(f.pos);
      if (this.temp.lengthSq() < 600 ** 2) {
        const a = this.temp.normalize().dot(this.forward);
        if (a > best) {
          this.lock = e;
          best = a;
        }
      }
    }
    if (fire && this.fireCD <= 0) {
      this.fireCD = 0.13;
      this.shots += 2;
      for (const s of [-1, 1]) {
        this.origin
          .copy(f.pos)
          .addScaledVector(this.right, s * 0.95)
          .addScaledVector(this.forward, 3.8);
        const dir = this.lock
          ? this.temp.copy(this.lock.mesh.position).sub(this.origin).normalize()
          : this.forward;
        this.launch("tracer", this.origin, dir, 195 + f.speed, 1.6);
      }
      this.sound("shot");
    }
    if (rocket && this.rocketCD <= 0) {
      this.rocketCD = 1.45;
      this.rockets++;
      this.launch("rocket", f.pos, this.forward, 120 + f.speed, 4.5, this.lock);
      this.sound("rocket");
    }
    if (this.enemyCD <= 0) {
      this.enemyCD = 3.6 - this.wave * 0.5;
      const nearby = this.toys.filter(
        (e) => e.alive && e.mesh.position.distanceToSquared(f.pos) < 410 ** 2,
      );
      if (nearby.length) {
        const e = nearby[Math.floor(this.elapsed) % nearby.length];
        this.launch(
          "pulse",
          e.mesh.position,
          this.temp.copy(f.pos).sub(e.mesh.position).normalize(),
          56 + this.wave * 3,
          6,
        );
      }
    }
    for (const b of this.bolts) {
      if (b.ttl <= 0) continue;
      b.ttl -= dt;
      const p = b.mesh.position;
      if (b.kind === "rocket" && b.target?.alive) {
        const v = b.velocity.length();
        b.velocity.lerp(
          this.temp
            .copy(b.target.mesh.position)
            .sub(p)
            .normalize()
            .multiplyScalar(v),
          1 - Math.exp(-dt * 3.5),
        );
        b.mesh.quaternion.setFromUnitVectors(
          Z,
          this.temp.copy(b.velocity).normalize(),
        );
      }
      const a = this.origin.copy(p);
      p.addScaledVector(b.velocity, dt);
      const dist2 = (point: T.Vector3) => {
        const along = clamp01(
          this.temp.copy(point).sub(a).dot(b.velocity) /
            (dt * b.velocity.lengthSq() || 1),
        );
        return this.temp
          .copy(a)
          .addScaledVector(b.velocity, along * dt)
          .distanceToSquared(point);
      };
      if (b.kind === "pulse") {
        if (this.invulnerable <= 0 && dist2(f.pos) < 13) {
          this.shields--;
          this.invulnerable = 3;
          b.ttl = 0;
          this.burst(f.pos);
          if (!this.shields) {
            this.result = "Shields depleted";
            this.end();
            return;
          }
        }
      } else {
        const hit = this.toys.find(
          (e) => e.alive && dist2(e.mesh.position) < 36,
        );
        if (
          b.kind === "rocket" &&
          (hit || b.ttl <= 0 || p.y < groundAt(p.x, p.z) + 1)
        ) {
          this.burst(p);
          for (const e of this.toys)
            if (e.alive && p.distanceToSquared(e.mesh.position) < 26 ** 2)
              this.pop(e);
          b.ttl = 0;
        } else if (hit) {
          this.pop(hit);
          b.ttl = 0;
        }
      }
      b.mesh.visible = b.ttl > 0;
    }
  }
}
const Z = new T.Vector3(0, 0, 1),
  clamp01 = (n: number) => Math.max(0, Math.min(1, n));
