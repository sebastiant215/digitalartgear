// 3D buildings for the isometric view: real OpenStreetMap footprints with
// their tagged heights/levels, estimated heights where tags are missing,
// and generated buildings along streets where the map has no footprints.
import { RNG } from './rng.js';
import { metersFast } from './roads.js';

const PALETTE = {
  house: ['#e3d3b8', '#d9c4a3', '#ecdcc4', '#d2b896', '#e8cfae'],
  apartments: ['#c9ccd0', '#d6d2c8', '#bfc6cc', '#d9d0c0'],
  commercial: ['#cfcac2', '#bfbab2', '#d8d2c6', '#c4c9cf'],
  church: ['#efe6d2'],
  civic: ['#d8d0bc', '#cdd4d9'],
  industrial: ['#a9a49b', '#b4ada1'],
  gen: ['#d6c7ab', '#cdbb9c', '#ddd0b8', '#c9c3b6'],
};

function kindOf(t) {
  const b = t.building;
  if (['house', 'detached', 'terrace', 'semidetached_house', 'bungalow', 'residential', 'farm', 'hut', 'cabin'].includes(b)) return b === 'residential' ? 'apartments' : 'house';
  if (['apartments', 'dormitory', 'hotel'].includes(b)) return 'apartments';
  if (['commercial', 'retail', 'office', 'supermarket', 'kiosk', 'bank'].includes(b)) return 'commercial';
  if (['church', 'cathedral', 'chapel', 'temple', 'mosque'].includes(b) || t.amenity === 'place_of_worship') return 'church';
  if (['hospital', 'school', 'university', 'public', 'government', 'civic', 'college', 'train_station', 'transportation', 'fire_station'].includes(b)) return 'civic';
  if (['industrial', 'warehouse', 'factory', 'garage', 'garages', 'shed', 'roof', 'service', 'carport', 'parking'].includes(b)) return 'industrial';
  return 'yes';
}

function ringArea(ring) {
  // ring of [lng,lat] -> m²
  let a = 0;
  const k = Math.cos((ring[0][1] * Math.PI) / 180) * 111320;
  for (let i = 0; i < ring.length - 1; i++) {
    const x1 = ring[i][0] * k, y1 = ring[i][1] * 110540, x2 = ring[i + 1][0] * k, y2 = ring[i + 1][1] * 110540;
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a / 2);
}

function estimateHeight(t, kind, area, distC, r) {
  const h = parseFloat(t.height);
  if (h > 0 && h < 400) return h;
  const lv = parseFloat(t['building:levels']);
  if (lv > 0 && lv < 120) return lv * 3.1 + 0.8;
  const downtown = distC < 450 ? 1.6 : distC < 900 ? 1.25 : 1;
  const floors = (a, b) => (a + r * (b - a)) * 3.1;
  switch (kind) {
    case 'house': return floors(1, area > 160 ? 3 : 2.2) * (downtown > 1.3 ? 1.2 : 1);
    case 'apartments': return floors(3, 8) * downtown;
    case 'commercial': return floors(1.5, 5) * downtown;
    case 'church': return 12 + r * 14;
    case 'civic': return floors(2, 5);
    case 'industrial': return 4 + r * 4;
    default: return (area < 120 ? floors(1, 2) : area < 500 ? floors(1.5, 3.5) : floors(2.5, 6)) * downtown;
  }
}

/** Overpass `out tags geom` → GeoJSON features with height/color. */
export function parseBuildings(json, center) {
  const feats = [];
  for (const w of json.elements || []) {
    if (w.type !== 'way' || !w.geometry || w.geometry.length < 4) continue;
    const ring = w.geometry.map((g) => [+g.lon.toFixed(6), +g.lat.toFixed(6)]);
    const f0 = ring[0], fl = ring[ring.length - 1];
    if (f0[0] !== fl[0] || f0[1] !== fl[1]) ring.push(f0);
    const t = w.tags || {};
    const area = ringArea(ring);
    if (area < 12) continue;
    let cx = 0, cy = 0;
    for (const p of ring) { cx += p[0]; cy += p[1]; }
    cx /= ring.length; cy /= ring.length;
    const rnd = new RNG(w.id).next();
    const kind = kindOf(t);
    const h = estimateHeight(t, kind, area, metersFast(cy, cx, center.lat, center.lng), rnd);
    const minH = parseFloat(t.min_height) || (parseFloat(t['building:min_level']) || 0) * 3.1;
    const pal = PALETTE[kind] || PALETTE.gen;
    feats.push({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [ring] },
      properties: { h: Math.round(h * 10) / 10, mh: minH, c: t['building:colour'] || pal[Math.floor(rnd * pal.length)], r: rnd, k: kind, real: 1, cx, cy, w: Math.sqrt(area) },
    });
  }
  return feats;
}

/**
 * Fill blocks that have no mapped footprints with plausible buildings lined
 * up along the real streets. Deterministic for a given place.
 */
export function infillBuildings(roads, real, center, radius, pois, cap = 7000) {
  if (!roads) return [];
  const rng = new RNG(Math.floor(center.lat * 1e5) ^ Math.floor(center.lng * 1e5));
  const CELL = 0.00008; // ~9 m
  const occ = new Set();
  const key = (lat, lng) => Math.floor(lat / CELL) * 1e7 + Math.floor(lng / CELL);
  for (const f of real) {
    const ring = f.geometry.coordinates[0];
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const [x, y] of ring) { a = Math.min(a, y); b = Math.max(b, y); c = Math.min(c, x); d = Math.max(d, x); }
    for (let y = a; y <= b + CELL; y += CELL) for (let x = c; x <= d + CELL; x += CELL) occ.add(key(y, x));
  }
  const open = pois.filter((p) => ['park', 'stadium', 'school'].includes(p.cat));
  const out = [];
  const R = roads;
  const kx = Math.cos((center.lat * Math.PI) / 180);
  const seen = new Set();
  for (let a = 0; a < R.n && out.length < cap; a++) {
    if (metersFast(R.lat[a], R.lng[a], center.lat, center.lng) > radius) continue;
    for (let k = R.start[a]; k < R.start[a + 1]; k++) {
      if (!R.car[k]) continue;
      const b = R.to[k];
      const ek = a < b ? a * 1e7 + b : b * 1e7 + a;
      if (seen.has(ek)) continue;
      seen.add(ek);
      const L = R.len[k];
      if (L < 22) continue;
      const dx = (R.lng[b] - R.lng[a]) * kx * 111320, dy = (R.lat[b] - R.lat[a]) * 110540;
      const ux = dx / L, uy = dy / L; // along (meters)
      const nx = -uy, ny = ux; // normal
      for (let t = 9; t < L - 9; t += 13 + rng.next() * 4) {
        for (const side of [-1, 1]) {
          if (rng.next() < 0.12) continue; // a gap: driveway, empty lot
          const depth = 9 + rng.next() * 7, half = 5 + rng.next() * 2.5;
          const setback = 6.5 + rng.next() * 2.5;
          const ox = ux * t + nx * side * (setback + depth / 2), oy = uy * t + ny * side * (setback + depth / 2);
          const clat = R.lat[a] + oy / 110540, clng = R.lng[a] + ox / (kx * 111320);
          if (open.some((p) => metersFast(p.lat, p.lng, clat, clng) < (p.cat === 'park' ? 110 : 70))) continue;
          const corners = [[-half, -depth / 2], [half, -depth / 2], [half, depth / 2], [-half, depth / 2]].map(([u, v]) => {
            const mx = ux * u + nx * side * v, my = uy * u + ny * side * v;
            return [clng + mx / (kx * 111320), clat + my / 110540];
          });
          if ([...corners, [clng, clat]].some(([x, y]) => occ.has(key(y, x)))) continue;
          const nn = R.nearest({ lat: clat, lng: clng });
          if (nn >= 0 && metersFast(R.lat[nn], R.lng[nn], clat, clng) < 7) continue;
          for (const [x, y] of [...corners, [clng, clat]]) occ.add(key(y, x));
          const dc = metersFast(clat, clng, center.lat, center.lng);
          const r = rng.next();
          const floors = dc < 450 ? 2 + r * 5 : dc < 900 ? 1.5 + r * 3 : 1 + r * 1.6;
          corners.push(corners[0]);
          out.push({
            type: 'Feature', geometry: { type: 'Polygon', coordinates: [corners.map(([x, y]) => [+x.toFixed(6), +y.toFixed(6)])] },
            properties: { h: Math.round(floors * 3.1 * 10) / 10, mh: 0, c: PALETTE.gen[Math.floor(r * PALETTE.gen.length)], r, k: 'gen', real: 0, cx: clng, cy: clat, w: half * 2 },
          });
          if (out.length >= cap) break;
        }
      }
    }
  }
  return out;
}
