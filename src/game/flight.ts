import * as THREE from "three";
import { GEAR } from "./planeModel";
import { BOUNDARY_R, FLAT_H, RUNWAY, groundAt, heightAt } from "./terrain";
import { clamp, damp, smoothstep, vnoise } from "./noise";
import type { World } from "./world";

export const G = 9.81;
const LIFT_K = 0.0061;
const DRAG_K = 0.0004;
const THRUST = 7;
const STALL_ALPHA = 0.3;
const REST_PITCH = 0.06;

export interface FlightInput {
  pitch: number; // +1 = nose up
  roll: number; // +1 = bank right
  yaw: number; // +1 = rudder right
  throttleDelta: number; // per second
  brake: boolean;
  reverse?: boolean;
}
export interface FlightEvents {
  bump(strength: number, kind: "building" | "tree" | "ground" | "scrape"): void;
  touchdown(vSpeed: number, onRunway: boolean, water: boolean): void;
  liftoff(): void;
  splash(strength: number): void;
}

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const fwd = new THREE.Vector3();
const up = new THREE.Vector3();
const right = new THREE.Vector3();
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const eul = new THREE.Euler();

const onRunwayRect = (x: number, z: number) =>
  x > RUNWAY.x0 - 15 && x < RUNWAY.x1 + 15 && Math.abs(z - RUNWAY.z) < RUNWAY.w / 2 + 3;
/** Ground height as the wheels see it (runway slab is slightly raised). */
export const wheelGround = (x: number, z: number) => {
  const g = groundAt(x, z);
  return Math.abs(g - FLAT_H) < 0.2 && onRunwayRect(x, z) ? g + 0.58 : g;
};

export class Flight {
  pos = new THREE.Vector3();
  quat = new THREE.Quaternion();
  vel = new THREE.Vector3();
  throttle = 0;
  pitchRate = 0;
  rollRate = 0;
  yawRate = 0;
  assist = true;
  thrustMul = 1;
  grounded = true;
  onWater = false;
  onRunway = false;
  stalled = false;
  outOfBounds = false;
  // telemetry
  speed = 0;
  airspeed = 0;
  alpha = 0;
  gForce = 1;
  agl = 0;
  vsi = 0;
  bankDeg = 0;
  pitchDeg = 0;
  headingDeg = 0;
  private bumpCd = 0;
  private time = 0;
  private airTime = 0;
  events: FlightEvents;

  constructor(private world: World, events: FlightEvents) {
    this.events = events;
    this.reset("runway");
  }

  reset(mode: "runway" | "air") {
    this.vel.set(0, 0, 0);
    this.pitchRate = this.rollRate = this.yawRate = 0;
    if (mode === "runway") {
      this.pos.set(RUNWAY.x1 - 30, FLAT_H + 0.58 + 1.88, RUNWAY.z);
      eul.set(REST_PITCH, Math.PI / 2, 0, "YXZ");
      this.quat.setFromEuler(eul);
      this.throttle = 0;
      this.grounded = true;
    } else {
      this.pos.set(-560, 120, 60);
      eul.set(0.02, -Math.PI / 2 + 0.2, 0, "YXZ");
      this.quat.setFromEuler(eul);
      this.throttle = 0.35;
      fwd.set(0, 0, -1).applyQuaternion(this.quat);
      this.vel.copy(fwd).multiplyScalar(52);
      this.grounded = false;
    }
    this.airTime = 0;
  }

  update(dt: number, inp: FlightInput) {
    // two sub-steps for stability
    const n = dt > 1 / 45 ? 2 : 1;
    for (let i = 0; i < n; i++) this.step(dt / n, inp);
  }

  private step(dt: number, inp: FlightInput) {
    this.time += dt;
    this.bumpCd = Math.max(0, this.bumpCd - dt);
    this.throttle = clamp(this.throttle + inp.throttleDelta * dt * 0.45, 0, 1);

    fwd.set(0, 0, -1).applyQuaternion(this.quat);
    up.set(0, 1, 0).applyQuaternion(this.quat);
    right.set(1, 0, 0).applyQuaternion(this.quat);
    const vF = this.vel.dot(fwd);
    const vUp = this.vel.dot(up);
    const speed = this.vel.length();
    this.speed = speed;
    this.airspeed = vF;
    this.alpha = vF > 2 ? Math.atan2(-vUp, vF) : 0;
    this.stalled = !this.grounded && this.alpha > STALL_ALPHA && vF > 5;

    // ---------------- attitude control (air)
    if (!this.grounded) {
      const auth = clamp(vF / 34, 0.18, 1);
      const boostEst = up.y > 0.1 ? 1 / clamp(up.y, 0.6, 1) : 1;
      let pT = inp.pitch * 1.0 * auth;
      let rT = inp.roll * 2.2 * auth;
      const yT = inp.yaw * 0.6 * auth;
      if (this.assist) {
        // soft bank limit so relaxed turns never stall the wing
        const bankNow = Math.asin(clamp(-right.y, -1, 1));
        const maxBank = clamp(0.45 + (vF - 34) * 0.02, 0.45, 0.95);
        if (rT * bankNow > 0 && Math.abs(bankNow) > maxBank - 0.2 && up.y > 0) rT *= clamp((maxBank - Math.abs(bankNow)) / 0.2, 0, 1);
      }
      // static pitch stability: the nose weathervanes toward the airflow (trim alpha ~ 4 deg)
      let trim = 0.07;
      if (this.assist) {
        // hands-off: hold roughly level flight at any speed (slight climb with power)
        const clReq = G / (LIFT_K * Math.max(vF, 44) ** 2 * Math.max(boostEst, 1));
        trim = clamp((clReq - 0.35) / 4.5 + 0.012 + 0.03 * this.throttle - clamp(this.vsi * 0.005, -0.05, 0.05), 0.02, 0.2);
      }
      pT -= clamp((this.alpha - trim) * (this.assist ? 3.2 : 2.2), -0.6, 0.6) * clamp(vF / 30, 0, 1);
      if (this.assist) {
        if (Math.abs(inp.roll) < 0.05 && up.y > 0.05) rT = clamp(right.y * 2.2, -1, 1) * 1.5 * auth;
        if (this.alpha > 0.25) pT -= clamp((this.alpha - 0.25) * 12, 0, 0.9);
        // gently avoid diving into the ground when hands-off
        if (this.agl < 25 && this.vsi < -6 && inp.pitch <= 0.05) pT += 0.35;
      }
      const k = damp(6, dt);
      this.pitchRate += (pT - this.pitchRate) * k;
      this.rollRate += (rT - this.rollRate) * damp(7, dt);
      this.yawRate += (yT - this.yawRate) * damp(5, dt);
      qa.setFromAxisAngle(X, this.pitchRate * dt);
      qb.setFromAxisAngle(Z, -this.rollRate * dt);
      qa.multiply(qb);
      qb.setFromAxisAngle(Y, -this.yawRate * dt);
      qa.multiply(qb);
      this.quat.multiply(qa);

      // coordinated turn: bank turns the nose
      if (up.y > 0.15) {
        const bank = Math.asin(clamp(-right.y, -1, 1));
        const turn = ((G * Math.tan(clamp(bank, -1.3, 1.3))) / Math.max(vF, 26)) * (this.assist ? 0.95 : 0.55);
        qb.setFromAxisAngle(Y, -turn * dt);
        this.quat.premultiply(qb);
      }
    }
    this.quat.normalize();
    fwd.set(0, 0, -1).applyQuaternion(this.quat);
    up.set(0, 1, 0).applyQuaternion(this.quat);
    right.set(1, 0, 0).applyQuaternion(this.quat);

    // ---------------- forces
    const a = this.alpha;
    let CL: number;
    if (a < STALL_ALPHA) CL = clamp(0.35 + 4.5 * a, -0.8, 1.7);
    else CL = Math.max(0.5, 1.7 - (a - STALL_ALPHA) * 9);
    let boost = 1;
    if (this.assist && up.y > 0.1 && Math.abs(fwd.y) < 0.5) boost = 1 / clamp(up.y, 0.6, 1);
    const vFp = Math.max(vF, 0);
    const lift = LIFT_K * vFp * vFp * CL * boost;
    const thrust = this.throttle * THRUST * this.thrustMul * Math.max(0, 1 - vF / (100 * this.thrustMul));
    const kd = DRAG_K * (1 + 0.9 * CL * CL) + (inp.brake && !this.grounded ? 0.0013 : 0);
    const acc = v3.set(0, -G, 0);
    acc.addScaledVector(fwd, thrust);
    // lift acts perpendicular to the airflow (so a high angle of attack doesn't fake extra drag)
    let liftDir = up;
    if (speed > 8) {
      v2.copy(this.vel).multiplyScalar(1 / speed);
      const l = v1.copy(up).addScaledVector(v2, -up.dot(v2));
      if (l.lengthSq() > 1e-4) liftDir = l.normalize();
    }
    acc.addScaledVector(liftDir, lift);
    if (speed > 0.01) acc.addScaledVector(this.vel, -kd * speed);
    this.gForce = this.grounded ? 1 : clamp(lift / G, -3, 6);

    // turbulence (gentle, more near mountains)
    if (!this.grounded && speed > 15) {
      const mt = clamp(this.pos.y - groundAt(this.pos.x, this.pos.z), 0, 400) < 200 ? 1 : 0.4;
      const amp = (this.assist ? 0.35 : 0.7) * mt * clamp(speed / 50, 0, 1);
      const t = this.time;
      acc.x += (vnoise(t * 0.7, 3.1) - 0.5) * amp;
      acc.y += (vnoise(t * 0.55, 9.7) - 0.5) * amp * 1.6;
      acc.z += (vnoise(t * 0.6, 5.3) - 0.5) * amp;
    }
    // soft ceiling
    if (this.pos.y > 850) acc.y -= (this.pos.y - 850) * 0.02;

    // boundary: steer home
    const r = Math.hypot(this.pos.x, this.pos.z);
    this.outOfBounds = r > BOUNDARY_R;
    if (this.outOfBounds && !this.grounded) {
      v2.set(-this.pos.x, 0, -this.pos.z).normalize();
      const cross = fwd.x * v2.z - fwd.z * v2.x; // >0: target is to the right? (sign handled by test)
      const dot = fwd.x * v2.x + fwd.z * v2.z;
      const turn = clamp(-(cross * 2 + (dot < 0 ? Math.sign(cross || 1) : 0)), -1, 1) * 0.5;
      qb.setFromAxisAngle(Y, turn * dt);
      this.quat.premultiply(qb);
    }

    this.vel.addScaledVector(acc, dt);
    // sideslip damping
    const vSide = this.vel.dot(right);
    if (!this.grounded) {
      this.vel.addScaledVector(right, -vSide * damp(1.6, dt) * clamp(vF / 30, 0, 1));
      const w = clamp(vSide / Math.max(speed, 20), -0.3, 0.3) * 0.8;
      qb.setFromAxisAngle(up, -w * dt);
      this.quat.premultiply(qb);
    }

    this.pos.addScaledVector(this.vel, dt);

    // ---------------- ground
    this.contacts(dt, inp);

    // telemetry
    const gh = groundAt(this.pos.x, this.pos.z);
    this.agl = this.pos.y - gh;
    this.vsi = this.vel.y;
    fwd.set(0, 0, -1).applyQuaternion(this.quat);
    right.set(1, 0, 0).applyQuaternion(this.quat);
    this.pitchDeg = (Math.asin(clamp(fwd.y, -1, 1)) * 180) / Math.PI;
    this.bankDeg = (Math.asin(clamp(-right.y, -1, 1)) * 180) / Math.PI;
    this.headingDeg = (((Math.atan2(fwd.x, -fwd.z) * 180) / Math.PI) + 360) % 360;
  }

  private worldPoint(p: THREE.Vector3, out: THREE.Vector3) {
    return out.copy(p).applyQuaternion(this.quat).add(this.pos);
  }

  private contacts(dt: number, inp: FlightInput) {
    // quick reject when high
    const gc = groundAt(this.pos.x, this.pos.z);
    const wasGrounded = this.grounded;
    let gearMin = Infinity;
    let wingMin = Infinity;
    let water = false;
    let rwy = false;
    if (this.pos.y - gc < 14) {
      for (const p of [GEAR.wheelL, GEAR.wheelR, GEAR.tail]) {
        this.worldPoint(p, v1);
        const g = wheelGround(v1.x, v1.z);
        if (heightAt(v1.x, v1.z) < 0.2) water = true;
        if (onRunwayRect(v1.x, v1.z)) rwy = true;
        gearMin = Math.min(gearMin, v1.y - g);
      }
      for (const p of [GEAR.tipL, GEAR.tipR, GEAR.upperL, GEAR.upperR]) {
        this.worldPoint(p, v1);
        wingMin = Math.min(wingMin, v1.y - wheelGround(v1.x, v1.z));
      }
    }
    const impact = -this.vel.y;
    if (gearMin < 0.05) {
      // touching the ground
      this.pos.y += -gearMin + 0.02;
      if (!wasGrounded || this.airTime > 0.3) {
        if (impact > 1.2) this.events.touchdown(impact, rwy, water);
        if (water && impact > 3) this.events.splash(impact);
      }
      if (impact > 7.5) {
        this.vel.y = impact * 0.28;
        this.events.bump(clamp(impact / 14, 0.2, 1), "ground");
        this.grounded = false;
      } else {
        this.vel.y = Math.max(this.vel.y, 0);
        this.grounded = true;
      }
      this.airTime = 0;
    } else if (gearMin > 0.6) {
      if (this.grounded) this.events.liftoff();
      this.grounded = false;
      this.airTime += dt;
    }
    this.onWater = water && this.grounded;
    this.onRunway = rwy && this.grounded;

    if (wingMin < 0) {
      this.pos.y += -wingMin + 0.05;
      this.vel.multiplyScalar(0.985);
      this.rollRate *= 0.5;
      if (this.bumpCd <= 0) { this.events.bump(0.35, "scrape"); this.bumpCd = 0.5; }
      // level the wings after a scrape
      eul.setFromQuaternion(this.quat, "YXZ");
      eul.z *= 0.9;
      this.quat.setFromEuler(eul);
    }

    if (this.grounded) this.groundDynamics(dt, inp, water, rwy);

    // ---------------- obstacles (buildings + trees)
    if (this.pos.y - gc < 140) this.obstacles();
  }

  private groundDynamics(dt: number, inp: FlightInput, water: boolean, rwy: boolean) {
    fwd.set(0, 0, -1).applyQuaternion(this.quat);
    const fh = v2.set(fwd.x, 0, fwd.z);
    if (fh.lengthSq() < 1e-4) fh.set(0, 0, -1);
    fh.normalize();
    const vF = this.vel.dot(fh);
    // friction
    let fric = rwy ? 0.45 : water ? 2.6 : 2.0;
    if (inp.brake) fric += rwy ? 8 : 6;
    let vh = Math.hypot(this.vel.x, this.vel.z);
    // thrust is applied in step(); remove sideways motion
    const keepV = vF;
    let newV = Math.max(0, Math.abs(keepV) - fric * dt) * Math.sign(keepV || 1);
    if (inp.reverse && keepV < 1.5) newV = Math.max(-6, keepV - 6 * dt);
    vh = Math.abs(newV);
    this.vel.x = fh.x * newV;
    this.vel.z = fh.z * newV;
    // steering
    const steer = clamp(inp.yaw + inp.roll * 0.85, -1.3, 1.3);
    const authority = Math.max(clamp(vh / 5, 0, 1), 0.3) * (1 - clamp(vh / 70, 0, 0.55));
    const yawRate = -steer * 0.85 * authority * (newV < -0.5 ? -1 : 1);
    qb.setFromAxisAngle(Y, yawRate * dt);
    this.quat.premultiply(qb);
    this.yawRate = yawRate;
    this.rollRate *= 0.8;
    this.pitchRate *= 0.8;
    // attitude: align with terrain, allow rotation above rotate speed
    eul.setFromQuaternion(this.quat, "YXZ");
    const psi = eul.y;
    const fx = -Math.sin(psi); // forward horizontal x
    const fz = -Math.cos(psi);
    const hF = wheelGround(this.pos.x + fx * 4, this.pos.z + fz * 4);
    const hB = wheelGround(this.pos.x - fx * 4, this.pos.z - fz * 4);
    const slope = Math.atan2(hF - hB, 8);
    const rotate = smoothstep(24, 36, vh) * Math.max(0, inp.pitch) * 0.22;
    const targetPitch = REST_PITCH + slope + rotate;
    eul.set(clamp(eul.x + (targetPitch - eul.x) * damp(5, dt), -0.4, 0.5), psi, eul.z * 0.8, "YXZ");
    this.quat.setFromEuler(eul);
    if (water && vh > 3 && Math.random() < dt * 30) this.events.splash(0.15);
  }

  private obstacles() {
    const R = 3.4;
    this.world.hash.query(this.pos.x, this.pos.z, R + 24, (c) => {
      const dx = this.pos.x - c.x, dz = this.pos.z - c.z;
      const d = Math.hypot(dx, dz);
      const pen = c.r + R - d;
      if (pen <= 0) return;
      const base = groundAt(c.x, c.z);
      const bottom = this.pos.y - 1.9;
      if (bottom > c.top || this.pos.y + 1.6 < base) return;
      if (bottom > c.top - 2.2 && !c.soft) {
        // skim the roof
        this.pos.y = c.top + 1.95;
        if (this.vel.y < 0) this.vel.y = 0.5;
        return;
      }
      let nx = dx / (d || 1), nz = dz / (d || 1);
      if (d < 0.01) { nx = -this.vel.x; nz = -this.vel.z; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; }
      this.pos.x += nx * pen;
      this.pos.z += nz * pen;
      const vn = this.vel.x * nx + this.vel.z * nz;
      if (vn < 0) {
        this.vel.x -= nx * vn * 1.25;
        this.vel.z -= nz * vn * 1.25;
        const f = c.soft ? 0.9 : 0.68;
        this.vel.multiplyScalar(f);
        if (this.bumpCd <= 0) {
          this.events.bump(clamp(-vn / 40, 0.25, 1), c.soft ? "tree" : "building");
          this.bumpCd = 0.5;
        }
      }
    });
  }
}
