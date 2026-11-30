import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("head has separate authored face, eye and eyelid topology", () => {
  const head = JSON.parse(
    fs.readFileSync(new URL("../public/models/head.json", import.meta.url)),
  );
  const parts = new Map(head.parts.map((p) => [p.name, p]));
  for (const name of [
    "Face",
    "Eyewhite",
    "Eye",
    "Eyebrow",
    "HairFront",
    "HairBack",
  ])
    assert.ok(parts.has(name), `Missing ${name}`);
  assert.ok(parts.get("Face").indices.length / 3 > 10000);
  for (const part of parts.values()) {
    assert.equal(part.normals.length, part.positions.length);
    assert.equal(part.uv.length, (part.positions.length / 3) * 2);
    assert.ok(part.positions.every(Number.isFinite));
    assert.ok(
      part.indices.every(
        (i) => Number.isInteger(i) && i >= 0 && i < part.positions.length / 3,
      ),
    );
  }
});
