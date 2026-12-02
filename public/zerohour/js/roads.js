// Street network built from OpenStreetMap roads/paths. Used to route the
// player along real streets and to make the infected wander the roads.

const FOOT_ONLY = new Set(['footway', 'path', 'pedestrian', 'steps', 'cycleway', 'corridor', 'bridleway', 'track']);
const CELL = 0.0015; // ~150 m grid cells for nearest-node lookups

function metersFast(aLat, aLng, bLat, bLng) {
  const x = (bLng - aLng) * Math.cos(((aLat + bLat) / 2) * Math.PI / 180) * 111320;
  const y = (bLat - aLat) * 110540;
  return Math.sqrt(x * x + y * y);
}

/** Convert an Overpass `out body geom` response into a compact raw graph. */
export function rawFromOverpass(json) {
  const idx = new Map();
  const lat = [], lng = [], edges = [];
  const node = (id, p) => {
    let i = idx.get(id);
    if (i === undefined) {
      i = lat.length;
      idx.set(id, i);
      lat.push(+p.lat.toFixed(6));
      lng.push(+p.lon.toFixed(6));
    }
    return i;
  };
  for (const w of json.elements || []) {
    if (w.type !== 'way' || !w.geometry || !w.nodes) continue;
    const car = FOOT_ONLY.has(w.tags?.highway) ? 0 : 1;
    let prev = -1;
    for (let k = 0; k < w.nodes.length; k++) {
      const g = w.geometry[k];
      if (!g) { prev = -1; continue; }
      const i = node(w.nodes[k], g);
      if (prev >= 0 && prev !== i) edges.push(prev, i, car);
      prev = i;
    }
  }
  return keepLargestComponent({ lat, lng, edges });
}

function keepLargestComponent(raw) {
  const n = raw.lat.length;
  if (!n) return raw;
  const adj = Array.from({ length: n }, () => []);
  for (let e = 0; e < raw.edges.length; e += 3) { adj[raw.edges[e]].push(raw.edges[e + 1]); adj[raw.edges[e + 1]].push(raw.edges[e]); }
  const comp = new Int32Array(n).fill(-1);
  let best = -1, bestSize = 0, c = 0;
  for (let s = 0; s < n; s++) {
    if (comp[s] >= 0) continue;
    let size = 0;
    const stack = [s];
    comp[s] = c;
    while (stack.length) {
      const u = stack.pop(); size++;
      for (const v of adj[u]) if (comp[v] < 0) { comp[v] = c; stack.push(v); }
    }
    if (size > bestSize) { bestSize = size; best = c; }
    c++;
  }
  const remap = new Int32Array(n).fill(-1);
  const lat = [], lng = [];
  for (let i = 0; i < n; i++) if (comp[i] === best) { remap[i] = lat.length; lat.push(raw.lat[i]); lng.push(raw.lng[i]); }
  const edges = [];
  for (let e = 0; e < raw.edges.length; e += 3) {
    const a = remap[raw.edges[e]], b = remap[raw.edges[e + 1]];
    if (a >= 0 && b >= 0) edges.push(a, b, raw.edges[e + 2]);
  }
  return { lat, lng, edges };
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v;
    const top = v[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0;
      const n = k.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

export class Roads {
  constructor(raw) {
    this.raw = raw;
    const n = (this.n = raw.lat.length);
    this.lat = Float64Array.from(raw.lat);
    this.lng = Float64Array.from(raw.lng);
    const deg = new Int32Array(n);
    const E = raw.edges;
    for (let e = 0; e < E.length; e += 3) { deg[E[e]]++; deg[E[e + 1]]++; }
    this.start = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) this.start[i + 1] = this.start[i] + deg[i];
    const m = this.start[n];
    this.to = new Int32Array(m);
    this.len = new Float32Array(m);
    this.car = new Uint8Array(m);
    this.nodeCar = new Uint8Array(n);
    const fill = this.start.slice(0, n);
    for (let e = 0; e < E.length; e += 3) {
      const a = E[e], b = E[e + 1], c = E[e + 2];
      const d = metersFast(this.lat[a], this.lng[a], this.lat[b], this.lng[b]);
      this.to[fill[a]] = b; this.len[fill[a]] = d; this.car[fill[a]++] = c;
      this.to[fill[b]] = a; this.len[fill[b]] = d; this.car[fill[b]++] = c;
      if (c) { this.nodeCar[a] = 1; this.nodeCar[b] = 1; }
    }
    this.grid = new Map();
    for (let i = 0; i < n; i++) {
      const key = this.cellKey(this.lat[i], this.lng[i]);
      let arr = this.grid.get(key);
      if (!arr) this.grid.set(key, (arr = []));
      arr.push(i);
    }
    this.cache = new Map();
  }

  cellKey(lat, lng) { return Math.floor(lat / CELL) * 100000 + Math.floor(lng / CELL); }

  nearest(p, car = false) {
    const cy = Math.floor(p.lat / CELL), cx = Math.floor(p.lng / CELL);
    let best = -1, bd = Infinity;
    for (let r = 0; r <= 8; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const arr = this.grid.get((cy + dy) * 100000 + (cx + dx));
          if (!arr) continue;
          for (const i of arr) {
            if (car && !this.nodeCar[i]) continue;
            const d = metersFast(p.lat, p.lng, this.lat[i], this.lng[i]);
            if (d < bd) { bd = d; best = i; }
          }
        }
      }
      if (best >= 0 && r >= 1) break;
    }
    return best;
  }

  neighbors(i) {
    const out = [];
    for (let k = this.start[i]; k < this.start[i + 1]; k++) out.push(this.to[k]);
    return out;
  }

  /** A* between node indices. Returns {nodes, dist} or null. */
  graphRoute(a, b, car) {
    const key = a * 2 + (car ? 1 : 0) + ':' + b;
    if (this.cache.has(key)) return this.cache.get(key);
    const n = this.n;
    const g = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const bl = this.lat[b], bg = this.lng[b];
    const h = (i) => metersFast(this.lat[i], this.lng[i], bl, bg);
    const heap = new Heap();
    g[a] = 0;
    heap.push(h(a), a);
    let found = false, iter = 0;
    while (heap.size && iter++ < 400000) {
      const u = heap.pop();
      if (closed[u]) continue;
      if (u === b) { found = true; break; }
      closed[u] = 1;
      for (let k = this.start[u]; k < this.start[u + 1]; k++) {
        if (car && !this.car[k]) continue;
        const v = this.to[k];
        if (closed[v]) continue;
        const nd = g[u] + this.len[k];
        if (nd < g[v]) { g[v] = nd; prev[v] = u; heap.push(nd + h(v), v); }
      }
    }
    let res = null;
    if (found) {
      const nodes = [];
      for (let u = b; u !== -1; u = prev[u]) nodes.push(u);
      nodes.reverse();
      res = { nodes, dist: g[b] };
    }
    if (this.cache.size > 400) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, res);
    return res;
  }

  /** Street route between two lat/lng points. */
  route(p, q, car = false) {
    let a = this.nearest(p, car), b = this.nearest(q, car);
    if (car && (a < 0 || b < 0)) { car = false; a = this.nearest(p); b = this.nearest(q); }
    if (a < 0 || b < 0) return null;
    const direct = metersFast(p.lat, p.lng, q.lat, q.lng);
    const r = a === b ? { nodes: [a], dist: 0 } : this.graphRoute(a, b, car);
    if (!r) return null;
    const pts = [[p.lat, p.lng]];
    for (const i of r.nodes) pts.push([this.lat[i], this.lng[i]]);
    pts.push([q.lat, q.lng]);
    const dist = metersFast(p.lat, p.lng, this.lat[a], this.lng[a]) + r.dist + metersFast(this.lat[b], this.lng[b], q.lat, q.lng);
    // A very short hop doesn't need the street network.
    if (direct < 60 && dist > direct * 2) return { pts: [[p.lat, p.lng], [q.lat, q.lng]], dist: direct };
    return { pts, dist };
  }
}

/** Cumulative distances along a polyline of [lat,lng]. */
export function cumulative(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + metersFast(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  return cum;
}

/** Point at distance d along the polyline. `hint` speeds up sequential calls. */
export function pointAt(pts, cum, d, hint = 0) {
  if (d <= 0) return { lat: pts[0][0], lng: pts[0][1], seg: 0 };
  const total = cum[cum.length - 1];
  if (d >= total) { const l = pts[pts.length - 1]; return { lat: l[0], lng: l[1], seg: pts.length - 2 }; }
  let i = Math.max(0, Math.min(hint, cum.length - 2));
  while (i > 0 && cum[i] > d) i--;
  while (i < cum.length - 2 && cum[i + 1] < d) i++;
  const f = (d - cum[i]) / (cum[i + 1] - cum[i] || 1);
  return { lat: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, lng: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f, seg: i };
}

export { metersFast };
