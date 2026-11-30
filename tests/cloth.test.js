import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Cloth, defaultLiquid } from "../src/cloth.js";

const data = JSON.parse(
  fs.readFileSync(new URL("../public/models/stockings.json", import.meta.url)),
);
function frontPoint(cloth, height = 0.62, side = -1) {
  let best = -1,
    score = Infinity;
  for (let i = 0; i < cloth.n; i++) {
    const k = i * 3;
    if (
      cloth.pinned[i] ||
      cloth.rest[k] * side < 0.025 ||
      cloth.normal[k + 2] < 0.7
    )
      continue;
    const d =
      Math.abs(cloth.rest[k + 1] - height) +
      Math.abs(cloth.rest[k] - side * 0.08) * 0.25;
    if (d < score) {
      best = i;
      score = d;
    }
  }
  assert.ok(best >= 0);
  return Array.from(cloth.position.slice(best * 3, best * 3 + 3));
}

test("drag deforms actual garment and preserves pinned body contact", () => {
  const cloth = new Cloth(data);
  const point = frontPoint(cloth);
  assert.ok(cloth.grab(1, point));
  cloth.move(1, [point[0] - 0.1, point[1], point[2] + 0.06]);
  for (let i = 0; i < 30; i++) cloth.step();
  const maxLift = Math.max(
    ...cloth.position.map((p, i) => Math.abs(p - cloth.rest[i])),
  );
  assert.ok(maxLift > 0.025, `Deformation too small: ${maxLift}`);
  assert.ok(cloth.position.every(Number.isFinite));
  for (let i = 0; i < cloth.n; i++)
    if (cloth.pinned[i])
      for (let k = 0; k < 3; k++)
        assert.equal(cloth.position[i * 3 + k], cloth.rest[i * 3 + k]);
});

test("cuts remove triangles permanently until reset", () => {
  const cloth = new Cloth(data),
    originalCount = cloth.indices.length;
  assert.ok(cloth.cut(frontPoint(cloth), 0.014) > 0);
  const broken = cloth.broken;
  assert.ok(cloth.visibleIndices().length < originalCount);
  for (let i = 0; i < 12; i++) cloth.step();
  assert.ok(cloth.broken >= broken);
  cloth.reset();
  assert.equal(cloth.broken, 0);
  assert.equal(cloth.visibleIndices().length, originalCount);
  assert.deepEqual(cloth.position, cloth.rest);
});

test("strong pulling tears fabric without the cut shortcut", () => {
  const cloth = new Cloth(data, { toughness: 2.5, adhesion: 0.08 });
  const point = frontPoint(cloth);
  cloth.grab(1, point);
  cloth.move(1, [point[0] - 0.28, point[1] + 0.02, point[2] + 0.12]);
  for (let i = 0; i < 90; i++) cloth.step();
  assert.ok(cloth.broken > 0, "Strong drag must create a persistent tear");
  assert.ok(cloth.visibleIndices().length < cloth.indices.length);
  assert.ok(cloth.position.every(Number.isFinite));
  cloth.release(1);
  for (let i = 0; i < 60; i++) cloth.step();
  assert.ok(cloth.position.every(Number.isFinite));
});

test("water conserves deposited volume without evaporation and spreads downhill", () => {
  const cloth = new Cloth(data),
    liquid = { ...defaultLiquid, evaporation: 0 };
  cloth.splash(frontPoint(cloth), liquid);
  const total = () =>
    cloth.freeWater.reduce((s, x) => s + x, 0) +
    cloth.absorbed.reduce((s, x) => s + x, 0);
  const initialNodes = cloth.freeWater.filter((v) => v > 0.00001).length;
  assert.ok(Math.abs(total() - liquid.flow) < 1e-5);
  for (let i = 0; i < 90; i++) cloth.stepWater(1 / 30, liquid);
  assert.ok(
    Math.abs(total() - liquid.flow) < 0.0001,
    `Unexpected water loss: ${total()}`,
  );
  assert.ok(cloth.wet.filter((v) => v > 0.001).length > initialNodes);
  assert.ok(cloth.absorbed.some((v) => v > 0));
  assert.ok(cloth.freeWater.every((v) => v >= 0 && Number.isFinite(v)));
  cloth.clearWater();
  assert.equal(total(), 0);
  assert.equal(cloth.wet.some(Boolean), false);
});
