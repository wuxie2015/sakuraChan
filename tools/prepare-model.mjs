import fs from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { MMDParser } from "three/addons/libs/mmdparser.module.js";

// Local study assets; model files stay ignored and are not licensed as app code.
const base = new URL("../.local-assets/", import.meta.url);
const output = new URL("../public/models/", import.meta.url);
await fs.mkdir(output, { recursive: true });
const buffer = gunzipSync(
  await fs.readFile(new URL(process.env.LOCAL_MODEL_PATH || "character-source.pmx.gz", base)),
);
const model = new MMDParser.Parser().parsePmx(
  buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
  true,
);
let start = 0;
for (const material of model.materials) {
  if (/shoes/i.test(material.name)) {
    const positions = [],
      normals = [],
      indices = [],
      remap = new Map();
    for (let f = start; f < start + material.faceCount; f++) {
      for (const source of model.faces[f].indices) {
        if (!remap.has(source)) {
          const v = model.vertices[source];
          remap.set(source, remap.size);
          positions.push(
            v.position[0] * 0.075,
            v.position[1] * 0.075 + 0.0046701799146831036,
            v.position[2] * 0.075,
          );
          normals.push(...v.normal);
        }
        indices.push(remap.get(source));
      }
    }
    await fs.writeFile(
      new URL("shoes.json", output),
      JSON.stringify({ positions, normals, indices }),
    );
    console.log(`Prepared shoes: ${positions.length / 3} vertices`);
  }
  start += material.faceCount;
}
await fs.copyFile(
  new URL("stockings.json", base),
  new URL("stockings.json", output),
);
console.log("Prepared local fabric data");
