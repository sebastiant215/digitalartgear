// Ambient city life for the 3D view: pedestrians, traffic, police, ambulances
// and the army moving on the real street network, reacting to the day/night
// cycle, the news, the outbreak and the infected around them.
import { DAY, dayOf } from './lore.js';
import { metersFast } from './roads.js';
import { isPost } from './game.js';

const VEH = new Set(['car', 'taxi', 'bus', 'police', 'amb', 'army']);
const SPEED = { ped: 5, car: 22, taxi: 24, bus: 16, police: 30, amb: 32, army: 18 }; // visual m per real second at 4×
const CAR_ICONS = ['car-white', 'car-silver', 'car-red', 'car-blue', 'car-black', 'car-green'];
const PED_ICONS = ['ped-a', 'ped-b', 'ped-c', 'ped-d'];

export function nightFactor(t) {
  const h = (t % DAY) / 60;
  if (h >= 19 || h < 5) return 1;
  if (h >= 17.5) return (h - 17.5) / 1.5;
  if (h < 6.5) return 1 - (h - 5) / 1.5;
  return 0;
}

export class CityLife {
  constructor(roads, s, { pois, taxiShare = 0.3 }) {
    this.R = roads;
    this.agents = [];
    this.pois = pois;
    this.taxiShare = taxiShare;
    this.routeBudget = 0;
    this.clock = 0;
    this.stations = {
      police: pois.filter((p) => p.cat === 'police'),
      hospital: pois.filter((p) => p.cat === 'hospital' || p.cat === 'clinic'),
    };
    this.zgrid = new Map();
  }

  // --------------------------------------------------------- population targets
  targets(s) {
    const h = (s.t % DAY) / 60;
    const day = dayOf(s.t);
    const post = isPost(s);
    const since = post ? (s.t - s.apoc.outbreakT) / DAY : -1;
    let act = h < 5 ? 0.12 : h < 7 ? 0.5 : h < 9 ? 0.9 : h < 17 ? 1 : h < 20 ? 0.85 : h < 22 ? 0.45 : 0.2;
    const curfew = !post && s.newsIdx > 6 && (h >= 19 || h < 6);
    if (curfew) act *= 0.12;
    const resp = s.apoc.response || 1;
    const t = { ped: 230 * act, car: 110 * act, police: 1, amb: 1, army: 0 };
    if (!post) {
      t.amb = [1, 2, 4, 6][Math.min(3, day - 1)];
      t.police = Math.round([1, 2, 3, 6][Math.min(3, day - 1)] * resp);
      t.army = day >= 3 && s.newsIdx > 6 ? 4 : 0;
      if (day >= 3) t.car *= 1.2; // everyone is driving somewhere
    } else {
      const civ = Math.max(0, 1 - since * 0.8);
      t.ped = 140 * civ * Math.max(act, 0.3);
      t.car = 70 * civ;
      t.amb = since < 1 ? 5 : since < 2 ? 1 : 0;
      t.police = Math.round((since < 1 ? 7 : since < 2 ? 3 : 0) * resp);
      t.army = s.t < s.apoc.evacEnd && since > 0.3 ? 5 : 0;
    }
    return t;
  }

  // --------------------------------------------------------- spawning
  randomNodeNear(c, maxD, car) {
    const R = this.R;
    for (let i = 0; i < 25; i++) {
      const n = Math.floor(Math.random() * R.n);
      if (car && !R.nodeCar[n]) continue;
      if (metersFast(R.lat[n], R.lng[n], c.lat, c.lng) < maxD) return n;
    }
    return R.nearest(c, car);
  }

  spawn(kind, s, cam) {
    const R = this.R;
    const car = VEH.has(kind);
    let n;
    if (kind === 'police' && this.stations.police.length && Math.random() < 0.6) n = R.nearest(pick(this.stations.police), true);
    else if (kind === 'amb' && this.stations.hospital.length && Math.random() < 0.6) n = R.nearest(pick(this.stations.hospital), true);
    else n = this.randomNodeNear(cam, 1000, car);
    if (n < 0) return;
    let icon = kind;
    if (kind === 'car') {
      if (Math.random() < this.taxiShare) { kind = 'taxi'; icon = 'taxi'; } else if (Math.random() < 0.06) { kind = 'bus'; icon = 'bus'; } else icon = pick(CAR_ICONS);
    }
    if (kind === 'ped') icon = pick(PED_ICONS);
    const a = { kind, icon, n, m: -1, f: 0, p: -1, sp: SPEED[kind] * (0.8 + Math.random() * 0.4), state: 'calm', path: null, pi: 0, wait: 0, side: Math.random() < 0.5 ? 1 : -1, lat: R.lat[n], lng: R.lng[n], b: 0 };
    this.assignGoal(a, s);
    this.agents.push(a);
  }

  assignGoal(a, s) {
    a.path = null;
    if (this.routeBudget <= 0) return;
    const post = isPost(s);
    const h = (s.t % DAY) / 60;
    let dest = null;
    if (a.kind === 'police') {
      const pool = post ? s.zombies : null;
      dest = pool && pool.length && Math.random() < 0.6 ? pick(pool) : this.pois.find((p) => p.id === (s.flags.crowdAt || s.apoc.originId));
      if (!post && Math.random() < 0.5) dest = pick(this.pois);
    } else if (a.kind === 'amb') {
      dest = Math.random() < 0.5 ? this.pois.find((p) => p.id === s.apoc.originId) : pick(this.pois);
    } else if (a.kind === 'army') {
      dest = this.pois.find((p) => p.id === s.apoc.evacId);
    } else if (a.kind === 'ped' && !post && Math.random() < 0.45) {
      const day = dayOf(s.t);
      let cats = h < 9 ? ['office', 'school', 'store', 'eatery'] : h < 14 ? ['store', 'eatery', 'supermarket', 'bank', 'pharmacy', 'park'] : h < 19 ? ['eatery', 'park', 'worship', 'store', 'convenience'] : ['eatery', 'hotel', 'house'];
      if (day >= 3 && h > 7 && h < 20) cats = ['supermarket', 'pharmacy', 'convenience', 'fuel', 'hardware'];
      if (s.flags.crowdAt && Math.random() < 0.4) dest = this.pois.find((p) => p.id === s.flags.crowdAt);
      else {
        const opts = this.pois.filter((p) => cats.includes(p.cat) && metersFast(p.lat, p.lng, a.lat, a.lng) < 900);
        dest = opts.length ? pick(opts) : null;
      }
    }
    if (!dest) return;
    const car = VEH.has(a.kind);
    const b = this.R.nearest(dest, car);
    if (b < 0 || b === a.n) return;
    this.routeBudget--;
    const r = this.R.graphRoute(a.n, b, car);
    if (r && r.nodes.length > 1) { a.path = r.nodes; a.pi = 1; a.m = -1; a.f = 0; }
  }

  // --------------------------------------------------------- per frame
  update(dt, s, speedMul, cam) {
    if (!this.R) return;
    this.clock += dt;
    this.routeBudget = 4;
    const R = this.R;
    const post = isPost(s);
    this.buildZGrid(s);

    // keep population near targets, around the camera
    const want = this.targets(s);
    const have = { ped: 0, car: 0, police: 0, amb: 0, army: 0 };
    for (const a of this.agents) {
      const k = a.kind === 'taxi' || a.kind === 'bus' ? 'car' : a.kind;
      if (k in have && a.state !== 'wreck') have[k]++;
    }
    let spawns = 6;
    for (const k of ['police', 'amb', 'army', 'car', 'ped']) {
      while (have[k] < Math.round(want[k]) && spawns-- > 0) { this.spawn(k, s, cam); have[k]++; }
    }

    const keep = [];
    for (const a of this.agents) {
      const far = metersFast(a.lat, a.lng, cam.lat, cam.lng) > 1500 && a.kind !== 'army';
      const k = a.kind === 'taxi' || a.kind === 'bus' ? 'car' : a.kind;
      const excess = k in have && have[k] > want[k] + 3 && a.state === 'calm' && Math.random() < 0.02;
      if ((far || excess) && a.state !== 'wreck') { if (k in have) have[k]--; continue; }
      if (a.dead) continue;
      this.step(a, dt * speedMul, s, post);
      keep.push(a);
    }
    // wrecks stay put but are capped
    const wrecks = keep.filter((a) => a.state === 'wreck');
    this.agents = wrecks.length > 50 ? keep.filter((a) => a.state !== 'wreck' || wrecks.indexOf(a) >= wrecks.length - 50) : keep;
  }

  buildZGrid(s) {
    this.zgrid.clear();
    for (let i = 0; i < s.zombies.length; i++) {
      const z = s.zombies[i];
      const key = Math.floor(z.lat / 0.001) * 100000 + Math.floor(z.lng / 0.001);
      let arr = this.zgrid.get(key);
      if (!arr) this.zgrid.set(key, (arr = []));
      arr.push(i);
    }
  }
  nearestZombie(s, a, maxD) {
    const cy = Math.floor(a.lat / 0.001), cx = Math.floor(a.lng / 0.001);
    let best = -1, bd = maxD;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const arr = this.zgrid.get((cy + dy) * 100000 + cx + dx);
      if (!arr) continue;
      for (const i of arr) {
        const z = s.zombies[i];
        if (!z) continue;
        const d = metersFast(z.lat, z.lng, a.lat, a.lng);
        if (d < bd) { bd = d; best = i; }
      }
    }
    return best < 0 ? null : { i: best, d: bd };
  }

  step(a, dt, s, post) {
    const R = this.R;
    if (a.state === 'wreck' || a.state === 'parked') { a.flash = a.kind === 'police' && a.state === 'parked'; return; }
    if (a.wait > 0) { a.wait -= dt; return; }

    // reactions to the infected
    let flee = null;
    if (post && s.zombies.length) {
      const z = this.nearestZombie(s, a, a.kind === 'ped' ? 130 : 60);
      if (z) {
        if (a.kind === 'police' || a.kind === 'army') {
          a.state = 'fight';
          if (Math.random() < dt * 0.6 && z.d < 50) { s.zombies.splice(z.i, 1); a.shot = 0.25; this.buildZGrid(s); }
          if (a.kind === 'police' && Math.random() < dt * 0.03) { a.state = 'wreck'; a.icon = 'wreck'; this.infect(s, a); return; }
        } else if (z.d < (VEH.has(a.kind) ? 8 : 12)) {
          if (Math.random() < dt * (VEH.has(a.kind) ? 0.3 : 0.6)) {
            if (VEH.has(a.kind)) { a.state = 'wreck'; a.icon = 'wreck'; }
            else a.dead = true;
            this.infect(s, a);
            return;
          }
        } else if (a.kind === 'ped' || VEH.has(a.kind)) {
          flee = s.zombies[z.i];
          if (a.state !== 'flee') { a.state = 'flee'; a.path = null; a.icon = a.kind === 'ped' ? 'ped-panic' : a.icon; }
        }
      } else if (a.state === 'flee' && Math.random() < dt * 0.2) { a.state = 'calm'; if (a.kind === 'ped') a.icon = pick(PED_ICONS); }
    }
    if (a.shot) a.shot = Math.max(0, a.shot - dt);

    const car = VEH.has(a.kind);
    let speed = a.sp * (a.state === 'flee' ? 1.8 : 1);
    let left = speed * dt, guard = 0;
    while (left > 0 && guard++ < 12) {
      if (a.m < 0) {
        if (a.path && a.pi < a.path.length) a.m = a.path[a.pi++];
        else if (a.path) {
          // arrived
          a.path = null;
          if (a.kind === 'army') { a.state = 'parked'; return; }
          if (a.kind === 'police' && !post && Math.random() < 0.5) { a.wait = 6 + Math.random() * 10; }
          a.wait = Math.max(a.wait, a.kind === 'ped' ? 4 + Math.random() * 12 : 1);
          this.assignGoal(a, s);
          return;
        } else a.m = this.nextNode(a, car, flee);
        if (a.m < 0) { a.wait = 2; return; }
      }
      const L = metersFast(R.lat[a.n], R.lng[a.n], R.lat[a.m], R.lng[a.m]) || 1;
      const remain = L * (1 - a.f);
      if (left >= remain) { left -= remain; a.p = a.n; a.n = a.m; a.m = -1; a.f = 0; }
      else { a.f += left / L; left = 0; }
    }
    if (!a.path && Math.random() < dt * 0.05 && !post) this.assignGoal(a, s);
    // position with lane offset
    const n = a.n, m = a.m >= 0 ? a.m : a.p;
    if (m == null || m < 0) { a.lat = R.lat[n]; a.lng = R.lng[n]; return; }
    const fromN = a.m >= 0 ? n : m, toN = a.m >= 0 ? a.m : n, f = a.m >= 0 ? a.f : 1;
    const lat0 = R.lat[fromN], lng0 = R.lng[fromN], lat1 = R.lat[toN], lng1 = R.lng[toN];
    const kx = Math.cos(lat0 * Math.PI / 180);
    const dx = (lng1 - lng0) * kx, dy = lat1 - lat0;
    const len = Math.hypot(dx, dy) || 1e-9;
    const off = (car ? 2.2 : 5.5 * a.side) / 111320;
    a.lat = lat0 + dy * f + (-dx / len) * off;
    a.lng = lng0 + (dx * f + (dy / len) * off) / kx;
    a.b = (Math.atan2(dx, dy) * 180) / Math.PI;
  }

  nextNode(a, car, flee) {
    const R = this.R;
    let best = -1, bs = Infinity;
    const from = a.p;
    const hx = from >= 0 ? R.lng[a.n] - R.lng[from] : 0, hy = from >= 0 ? R.lat[a.n] - R.lat[from] : 0;
    const hlen = Math.hypot(hx, hy) || 1;
    let options = 0;
    for (let k = R.start[a.n]; k < R.start[a.n + 1]; k++) {
      if (car && !R.car[k]) continue;
      options++;
      const v = R.to[k];
      let score;
      if (flee) score = -metersFast(R.lat[v], R.lng[v], flee.lat, flee.lng) + Math.random() * 10;
      else {
        const vx = R.lng[v] - R.lng[a.n], vy = R.lat[v] - R.lat[a.n];
        const cos = from >= 0 ? (vx * hx + vy * hy) / ((Math.hypot(vx, vy) || 1) * hlen) : 0;
        score = -cos + Math.random() * 1.1 + (v === from ? 3 : 0);
      }
      if (score < bs) { bs = score; best = v; }
    }
    return options ? best : -1;
  }

  infect(s, a) {
    if (s.zombies.length >= 420) return;
    const z = { lat: a.lat, lng: a.lng, h: 0, off: 1 };
    s.zombies.push(z);
    s.cityInfected = (s.cityInfected || 0) + 1;
  }

  /** GeoJSON for the renderer. */
  geojson(blink) {
    const feats = [];
    for (const a of this.agents) {
      let icon = a.icon;
      if ((a.kind === 'police' || a.kind === 'amb') && a.state !== 'wreck') icon = `${a.kind}-${blink ? 'a' : 'b'}`;
      feats.push({
        type: 'Feature', geometry: { type: 'Point', coordinates: [a.lng, a.lat] },
        properties: { i: icon, b: a.b, v: VEH.has(a.kind) && a.state !== 'wreck' ? 1 : 0, e: (a.kind === 'police' || a.kind === 'amb') && a.state !== 'wreck' ? (blink ? 1 : 2) : 0, s: a.shot ? 1 : 0 },
      });
    }
    return { type: 'FeatureCollection', features: feats };
  }
}

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
