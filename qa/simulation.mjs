import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { Scene } from "three";

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});
try {
  const { Flight } = await server.ssrLoadModule("/src/game/flight.ts");
  const { SkyPatrol } = await server.ssrLoadModule("/src/game/patrol.ts");
  const { parseCaptions, parseSource, ytError } = await server.ssrLoadModule(
    "/src/game/station.ts",
  );
  const { TouchInput } = await server.ssrLoadModule("/src/game/touch.ts");
  const bytes = await readFile(
    new URL("../src/game/flight.ts", import.meta.url),
  );
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "c6cff292be0285ec81cf177e4fd5351851b40d4f137f199d254d0b858ca5b771",
  );
  const baseline = {
    30: [288, 16, 18],
    60: [577, 32, 36],
    120: [1293, 65, 72],
  };
  for (const hz of [30, 60, 120]) {
    for (const [caseIndex, scenario] of [
      "takeoff",
      "runway",
      "lake",
    ].entries()) {
      let first,
        idx = 0;
      const flight = new Flight(
        { hash: { query() {} } },
        {
          liftoff() {
            if (scenario === "takeoff") first ??= idx;
          },
          touchdown(_v, runway, water) {
            if (
              (scenario === "lake" && water) ||
              (scenario === "runway" && runway)
            )
              first ??= idx;
          },
          splash() {},
          bump() {},
        },
      );
      if (scenario !== "takeoff") {
        flight.pos.set(
          scenario === "lake" ? 560 : -450,
          scenario === "lake" ? 4.5 : 14.7,
          scenario === "lake" ? -330 : 0,
        );
        flight.grounded = false;
        flight.vel.set(-20, -2.2, 0);
      }
      for (idx = 0; idx < 20 * hz; idx++)
        flight.update(1 / hz, {
          pitch:
            scenario === "takeoff" && flight.speed > 32 && idx / hz < 16
              ? 0.85
              : 0,
          roll: 0,
          yaw: 0,
          throttleDelta: scenario === "takeoff" ? 1 : 0,
          brake: scenario !== "takeoff",
        });
      assert.equal(
        first,
        baseline[hz][caseIndex],
        scenario + " event at " + hz + " Hz",
      );
      assert.equal(flight.grounded, scenario !== "takeoff");
      assert.equal(flight.onWater, scenario === "lake");
    }
  }
  console.log(
    "Original flight hash and nine runway/lake regression cases passed.",
  );
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (k, v) => storage.set(k, v),
  };
  const plane = new Flight(
    { hash: { query() {} } },
    { splash() {}, bump() {}, touchdown() {}, liftoff() {} },
  );
  plane.reset("air");
  const patrol = new SkyPatrol(
    new Scene(),
    () => {},
    () => {},
  );
  patrol.start(plane);
  const waves = [1];
  let lock = false;
  for (let i = 0; i < 11000 && patrol.active; i++) {
    patrol.tick(1 / 60, plane, true, i % 94 === 0);
    if (waves.at(-1) !== patrol.wave) waves.push(patrol.wave);
    lock ||= !!patrol.lock;
  }
  assert.deepEqual(waves, [1, 2, 3]);
  assert.equal(patrol.result, "Patrol complete");
  assert.ok(lock && patrol.shots > 0 && patrol.rockets > 0 && patrol.kills > 0);
  assert.equal(+storage.get("ww-island-patrol-best"), patrol.score);
  patrol.start(plane);
  assert.equal(patrol.shields, 3);
  for (let i = 0; i < 180 * 60 && patrol.active; i++)
    patrol.tick(1 / 60, plane, false, false);
  assert.equal(patrol.result, "Shields depleted");
  assert.equal(patrol.shields, 0);
  console.log(
    "Three waves, targeting, weapons, score persistence, replay and shield depletion passed.",
  );
  const touch = new TouchInput();
  ["stick", "boost", "fire", "throttle"].forEach((c, i) =>
    assert.ok(touch.begin(i, c)),
  );
  touch.move(25, -12);
  touch.end(1, true);
  assert.ok(touch.x > 0 && touch.fire && !touch.boost);
  touch.clear();
  assert.equal(touch.owners.size, 0);
  const expected = [{ start: 0.25, end: 1.5, text: "Tower calling" }];
  for (const sample of [
    "1\n00:00:00,250 --> 00:00:01,500\nTower calling",
    "WEBVTT\n\n00:00.250 --> 00:01.500\nTower calling",
    JSON.stringify(expected),
  ])
    assert.deepEqual(parseCaptions(sample), expected);
  for (const code of [101, 150])
    assert.match(ytError(code), /owner disabled embedding/);
  assert.match(ytError(153), /http:\/\/localhost/);
  assert.equal(parseSource("https://youtu.be/aqz-KE-bpKQ").id, "aqz-KE-bpKQ");
  console.log(
    "Pointer ownership, SRT/WebVTT/JSON parsing and YouTube error guidance passed.",
  );
} finally {
  await server.close();
}
