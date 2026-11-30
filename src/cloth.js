import { fittedHeight } from "./proportions.js";

const pickCeiling=fittedHeight(.875);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export const defaultFabric = {
  denier: 0.75,
  stiffness: 0.5,
  toughness: 5,
  runTendency: 1,
  tension: 1,
  adhesion: 0.12,
  wrinkles: true,
};
export const defaultLiquid = {
  flow: 2.1,
  spread: 0.018,
  viscosity: 3,
  surfaceTension: 1,
  absorption: 0.8,
  evaporation: 1,
  transparency: 0.28,
  color: "#ffffff",
};

// A position-based surface solver. Rendering, pointer input, and audio stay outside it.
export class Cloth {
  constructor(data, params = {}) {
    this.params = { ...defaultFabric, ...params };
    this.n = data.positions.length / 3;
    this.body = Float32Array.from(data.positions);
    this.normal = Float32Array.from(data.normals);
    this.rest = Float32Array.from(
      data.positions,
      (x, i) => x + this.normal[i] * 0.0013,
    );
    this.position = this.rest.slice();
    this.previous = this.rest.slice();
    this.indices = Uint32Array.from(data.indices);
    this.pinned = new Uint8Array(this.n);
    for (const i of data.pinned ?? data.waist ?? []) this.pinned[i] = 1;
    this.neighbors = Array.from({ length: this.n }, () => []);
    const edgeMap = new Map(),
      edges = [],
      faces = [];
    this.faceEdges = new Uint32Array(this.indices.length);
    for (let f = 0; f < this.indices.length; f += 3) {
      for (let k = 0; k < 3; k++) {
        const a = this.indices[f + k],
          b = this.indices[f + ((k + 1) % 3)];
        const lo = Math.min(a, b),
          hi = Math.max(a, b),
          key = lo * this.n + hi;
        let e = edgeMap.get(key);
        if (e === undefined) {
          e = edges.length / 2;
          edgeMap.set(key, e);
          edges.push(lo, hi);
          faces.push([]);
          this.neighbors[lo].push([hi, e]);
          this.neighbors[hi].push([lo, e]);
        }
        faces[e].push(f / 3);
        this.faceEdges[f + k] = e;
      }
    }
    this.edges = Uint32Array.from(edges);
    this.edgeFaces = faces;
    this.m = edges.length / 2;
    this.length = new Float32Array(this.m);
    for (let e = 0; e < this.m; e++)
      this.length[e] = Math.max(
        1e-5,
        this.distance(this.rest, edges[e * 2], edges[e * 2 + 1]),
      );
    this.alive = new Uint8Array(this.m).fill(1);
    this.fatigue = new Float32Array(this.m);
    this.peak = new Float32Array(this.m).fill(1);
    this.strain = new Float32Array(this.n).fill(1);
    this.grabbed = new Uint8Array(this.n);
    this.wet = new Float32Array(this.n);
    this.freeWater = new Float32Array(this.n);
    this.absorbed = new Float32Array(this.n);
    this.waterDelta = new Float32Array(this.n);
    this.grabs = new Map();
    this.broken = 0;
    this.version = 0;
    this.fractures = [];
    this.awake = 0;
    this.waterActive = false;
    this.cutStroke = null;
  }

  distance(p, a, b) {
    a *= 3;
    b *= 3;
    return Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
  }

  nearest(point, maxDistance = 0.05) {
    let best = maxDistance ** 2,
      node = -1;
    for (let i = 0; i < this.n; i++) {
      if (this.pinned[i] || this.rest[i * 3 + 1] > pickCeiling) continue;
      const k = i * 3,
        p = this.position;
      const d =
        (p[k] - point[0]) ** 2 +
        (p[k + 1] - point[1]) ** 2 +
        (p[k + 2] - point[2]) ** 2;
      if (d < best) {
        best = d;
        node = i;
      }
    }
    return node;
  }

  grab(id, point, radius = 0.025) {
    const node = this.nearest(point);
    if (node < 0) return false;
    // Geodesic brush: never grab the neighboring leg through empty space.
    const queue = [[node, 0]],
      seen = new Set([node]),
      patch = [];
    for (let q = 0; q < queue.length; q++) {
      const [i, distance] = queue[q];
      if (!this.pinned[i]) {
        const weight = Math.max(0.03, (1 - distance / radius) ** 1.2);
        patch.push({
          node: i,
          weight,
          origin: this.position.slice(i * 3, i * 3 + 3),
        });
      }
      for (const [j, e] of this.neighbors[i]) {
        const next = distance + this.length[e];
        if (next < radius && !seen.has(j) && this.alive[e]) {
          seen.add(j);
          queue.push([j, next]);
        }
      }
    }
    this.grabs.set(id, {
      node,
      origin: [...point],
      target: [0, 0, 0],
      delta: [0, 0, 0],
      patch,
    });
    this.rebuildGrabbed();
    this.awake = 4;
    return true;
  }

  move(id, point) {
    const grab = this.grabs.get(id);
    if (!grab) return;
    for (let k = 0; k < 3; k++) grab.target[k] = point[k] - grab.origin[k];
    const length = Math.hypot(...grab.target);
    if (length > 0.45)
      grab.target = grab.target.map((v) => (v * 0.45) / length);
    this.awake = 4;
  }

  release(id) {
    this.grabs.delete(id);
    this.rebuildGrabbed();
    this.awake = 4;
  }

  rebuildGrabbed() {
    this.grabbed.fill(0);
    for (const g of this.grabs.values())
      for (const p of g.patch) if (p.weight > 0.68) this.grabbed[p.node] = 1;
  }

  applyGrabs() {
    const p = this.position;
    for (const g of this.grabs.values())
      for (const part of g.patch) {
        if (this.pinned[part.node]) continue;
        const k = part.node * 3,
          w = part.weight;
        for (let c = 0; c < 3; c++) {
          const target = part.origin[c] + g.delta[c] * w;
          p[k + c] += (target - p[k + c]) * (w > 0.68 ? 1 : 0.16 * w);
        }
      }
  }

  breakEdge(e, propagate = true) {
    if (!this.alive[e]) return false;
    const a = this.edges[e * 2],
      b = this.edges[e * 2 + 1];
    if (this.pinned[a] || this.pinned[b]) return false;
    this.alive[e] = 0;
    this.broken++;
    this.version++;
    this.awake = 4;
    if (propagate && this.params.runTendency > 0) {
      // Damage follows the local yarn network, with a bias along the leg.
      for (const node of [a, b])
        for (const [j, next] of this.neighbors[node]) {
          if (!this.alive[next]) continue;
          const dy =
            Math.abs(this.rest[node * 3 + 1] - this.rest[j * 3 + 1]) /
            this.length[next];
          this.fatigue[next] = Math.min(
            0.92,
            this.fatigue[next] + this.params.runTendency * (0.14 + dy * 0.27),
          );
        }
    }
    const k = a * 3,
      l = b * 3;
    this.fractures.push([
      (this.position[k] + this.position[l]) / 2,
      (this.position[k + 1] + this.position[l + 1]) / 2,
      (this.position[k + 2] + this.position[l + 2]) / 2,
    ]);
    return true;
  }

  cut(point, radius = 0.009) {
    let count = 0;
    for (let e = 0; e < this.m; e++) {
      if (!this.alive[e]) continue;
      const a = this.edges[e * 2] * 3,
        b = this.edges[e * 2 + 1] * 3;
      let d = 0;
      for (let k = 0; k < 3; k++)
        d +=
          ((this.position[a + k] + this.position[b + k]) / 2 - point[k]) ** 2;
      if (d < radius ** 2 && this.breakEdge(e)) count++;
    }
    return count;
  }

  step(dt = 1 / 60) {
    if (this.awake <= 0 && !this.grabs.size) return false;
    dt = clamp(dt, 1 / 240, 1 / 30);
    this.awake -= dt;
    const p = this.position,
      prev = this.previous,
      rest = this.rest,
      normal = this.normal;
    const damping = Math.exp(-16 * dt),
      params = this.params;
    for (const g of this.grabs.values())
      for (let c = 0; c < 3; c++)
        g.delta[c] += (g.target[c] - g.delta[c]) * (1 - Math.exp(-22 * dt));
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      if (this.pinned[i]) {
        for (let c = 0; c < 3; c++) p[k + c] = prev[k + c] = rest[k + c];
        continue;
      }
      const lift =
        (p[k] - rest[k]) ** 2 +
        (p[k + 1] - rest[k + 1]) ** 2 +
        (p[k + 2] - rest[k + 2]) ** 2;
      const adhesion =
        params.adhesion * Math.exp(-lift / 0.001) * (1 + this.wet[i]);
      for (let c = 0; c < 3; c++) {
        const current = p[k + c];
        p[k + c] +=
          (current - prev[k + c]) * damping +
          (rest[k + c] - current) * adhesion;
        prev[k + c] = current;
      }
      p[k + 1] -= 0.065 * dt * dt;
    }
    this.applyGrabs();
    this.peak.fill(1);
    this.strain.fill(1);
    const edges = this.edges,
      pinned = this.pinned,
      grabbed = this.grabbed;
    const stiffness = 0.12 + params.stiffness * 0.75;
    for (let iteration = 0; iteration < 8; iteration++) {
      for (let e = 0; e < this.m; e++) {
        if (!this.alive[e]) continue;
        const a = edges[e * 2],
          b = edges[e * 2 + 1],
          ia = a * 3,
          ib = b * 3;
        const wa = pinned[a] || grabbed[a] ? 0 : 1,
          wb = pinned[b] || grabbed[b] ? 0 : 1;
        if (!wa && !wb) continue;
        const x = p[ib] - p[ia],
          y = p[ib + 1] - p[ia + 1],
          z = p[ib + 2] - p[ia + 2];
        const length = Math.sqrt(x * x + y * y + z * z) || 1e-6;
        const ratio = length / this.length[e];
        this.peak[e] = Math.max(this.peak[e], ratio);
        const target = this.length[e] * params.tension;
        const correction =
          ((((length - target) / length) * stiffness) / (wa + wb)) *
          (length < target ? 0.3 : 1) *
          (1 - this.fatigue[e] * 0.3);
        p[ia] += x * correction * wa;
        p[ia + 1] += y * correction * wa;
        p[ia + 2] += z * correction * wa;
        p[ib] -= x * correction * wb;
        p[ib + 1] -= y * correction * wb;
        p[ib + 2] -= z * correction * wb;
      }
      // Locally tangent body contact, sufficient for the small garment offset.
      for (let i = 0; i < this.n; i++) {
        if (pinned[i] || grabbed[i]) continue;
        const k = i * 3;
        const d =
          (p[k] - rest[k]) * normal[k] +
          (p[k + 1] - rest[k + 1]) * normal[k + 1] +
          (p[k + 2] - rest[k + 2]) * normal[k + 2];
        if (d < 0) for (let c = 0; c < 3; c++) p[k + c] -= normal[k + c] * d;
      }
      this.applyGrabs();
    }
    let budget = 10;
    for (let e = 0; e < this.m; e++) {
      if (!this.alive[e]) continue;
      const a = edges[e * 2],
        b = edges[e * 2 + 1],
        peak = this.peak[e];
      this.strain[a] = Math.max(this.strain[a], peak);
      this.strain[b] = Math.max(this.strain[b], peak);
      if (
        pinned[a] ||
        pinned[b] ||
        (!this.grabs.size && this.fatigue[e] < 0.65)
      )
        continue;
      const threshold =
        1 + (params.toughness - 1) * (0.48 + 0.22 * Math.sin(e * 12.9898) ** 2);
      const stress = Math.max(0, (peak - 1.15) / (threshold - 1));
      this.fatigue[e] = Math.min(
        1.1,
        this.fatigue[e] + dt * Math.max(0, stress ** 2 * 1.8 - 0.018),
      );
      if (this.fatigue[e] >= 1 && budget > 0 && this.breakEdge(e)) budget--;
    }
    return true;
  }

  visibleIndices() {
    const result = [];
    for (let f = 0; f < this.indices.length; f += 3) {
      if (
        this.alive[this.faceEdges[f]] &&
        this.alive[this.faceEdges[f + 1]] &&
        this.alive[this.faceEdges[f + 2]]
      )
        result.push(this.indices[f], this.indices[f + 1], this.indices[f + 2]);
    }
    return Uint32Array.from(result);
  }

  splash(point, liquid = defaultLiquid) {
    const radius = liquid.spread * 2.3,
      weights = [];
    let total = 0;
    const node = this.nearest(point, 0.08);
    const faceNormal =
      node >= 0 ? this.normal.slice(node * 3, node * 3 + 3) : [0, 0, 1];
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      const d =
        (this.position[k] - point[0]) ** 2 +
        (this.position[k + 1] - point[1]) ** 2 +
        (this.position[k + 2] - point[2]) ** 2;
      const facing =
        this.normal[k] * faceNormal[0] +
        this.normal[k + 1] * faceNormal[1] +
        this.normal[k + 2] * faceNormal[2];
      if (d < radius * radius && facing > 0.2) {
        const weight = Math.exp(-d / (radius * radius * 0.22));
        weights.push([i, weight]);
        total += weight;
      }
    }
    if (!total) return false;
    for (const [i, w] of weights)
      this.freeWater[i] += (liquid.flow * w) / total;
    this.waterActive = true;
    this.awake = 2;
    return true;
  }

  stepWater(dt, liquid = defaultLiquid) {
    if (!this.waterActive) return;
    const free = this.freeWater,
      absorbed = this.absorbed,
      change = this.waterDelta;
    change.fill(0);
    for (let e = 0; e < this.m; e++) {
      if (!this.alive[e]) continue;
      let a = this.edges[e * 2],
        b = this.edges[e * 2 + 1];
      const ya = this.position[a * 3 + 1],
        yb = this.position[b * 3 + 1];
      const pressure =
        (ya - yb) * 0.8 + ((free[a] - free[b]) * 0.35) / liquid.surfaceTension;
      if (pressure < 0) [a, b] = [b, a];
      const transfer = Math.min(
        (free[a] / this.neighbors[a].length) * 0.65,
        (Math.abs(pressure) * dt * 5) / liquid.viscosity,
      );
      change[a] -= transfer;
      change[b] += transfer;
    }
    let total = 0;
    for (let i = 0; i < this.n; i++) {
      free[i] = Math.max(0, free[i] + change[i]);
      const soak = Math.min(
        free[i],
        ((0.025 - absorbed[i]) * dt * liquid.absorption * 1.8) /
          Math.sqrt(liquid.viscosity),
      );
      absorbed[i] += Math.max(0, soak);
      free[i] -= Math.max(0, soak);
      const evaporate = dt * 0.0005 * liquid.evaporation;
      free[i] = Math.max(0, free[i] - evaporate);
      absorbed[i] = Math.max(0, absorbed[i] - evaporate * 0.3);
      this.wet[i] = clamp((free[i] * 0.7 + absorbed[i]) / 0.018, 0, 1);
      total += free[i] + absorbed[i];
    }
    this.waterActive = total > 1e-5;
  }

  clearWater() {
    this.freeWater.fill(0);
    this.absorbed.fill(0);
    this.wet.fill(0);
    this.waterActive = false;
    this.awake = 2;
  }

  reset() {
    this.grabs.clear();
    this.grabbed.fill(0);
    this.position.set(this.rest);
    this.previous.set(this.rest);
    this.alive.fill(1);
    this.fatigue.fill(0);
    this.strain.fill(1);
    this.broken = 0;
    this.version++;
    this.fractures.length = 0;
    this.awake = 1;
    this.clearWater();
  }
}
