import fs from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { MMDParser } from "three/addons/libs/mmdparser.module.js";

const source = new URL(
  process.env.LOCAL_MODEL_PATH || "../.local-assets/character-source.pmx.gz",
  import.meta.url,
);
const bytes = gunzipSync(await fs.readFile(source));
const model = new MMDParser.Parser().parsePmx(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  true,
);
// Use authored expression deltas to soften the neutral eyelids, without stretching
// an entire head or independently moving the eye surface out of its socket.
const expression = {
  まばたき: -0.25,
  目尻下げ: 0.18,
  平行眉: 0.15,
  瞳大: 0.06,
  上: 0.06,
  ω: 0.20,
  あ: 0.83,
  い: 0.28,
};
for (const morph of model.morphs) {
  const weight = expression[morph.name];
  if (!weight || morph.type !== 1) continue;
  for (const element of morph.elements)
    for (let k = 0; k < 3; k++)
      model.vertices[element.index].position[k] += element.position[k] * weight;
}
const names = new Set([
  "Face",
  "EyebrowUp",
  "Eyebrow2",
  "Eyebrow",
  "Eyewhite",
  "Eye",
  "HairFront",
  "HairBack",
]);
const parts = [];
let start = 0;
for (const material of model.materials) {
  if (names.has(material.name)) {
    const positions = [],
      normals = [],
      uv = [],
      indices = [],
      map = new Map();
    for (let f = start; f < start + material.faceCount; f++)
      for (const sourceIndex of model.faces[f].indices) {
        if (!map.has(sourceIndex)) {
          map.set(sourceIndex, map.size);
          const v = model.vertices[sourceIndex];
          positions.push(...v.position);
          normals.push(...v.normal);
          uv.push(...v.uv);
        }
        indices.push(map.get(sourceIndex));
      }
    parts.push({ name: material.name, positions, normals, uv, indices });
    console.log(
      `${material.name}: ${positions.length / 3} vertices / ${indices.length / 3} faces`,
    );
  }
  start += material.faceCount;
}
const morphs = model.morphs
  .filter((m) => m.type === 1)
  .map((m) => ({ name: m.name, count: m.elements.length }));
const output = new URL("../public/models/head.json", import.meta.url);
await fs.writeFile(
  output,
  JSON.stringify({
    source: "local-character-head",
    expression,
    parts,
    morphs,
  }),
);
