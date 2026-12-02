// Real-world data: GPS, address search, OpenStreetMap places, homes and
// streets (Overpass), and reverse geocoding (Nominatim).
import { CATS, CAT_CAP, CAT_REQUIRED, CAT_QUERY, FAKE_NAMES, classifyOSM } from './data.js';
import { RNG } from './rng.js';
import { rawFromOverpass } from './roads.js';

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

export function distM(a, b) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function offset(p, meters, bearingRad) {
  const dLat = (meters * Math.cos(bearingRad)) / 111320;
  const dLng = (meters * Math.sin(bearingRad)) / (111320 * Math.cos((p.lat * Math.PI) / 180));
  return { lat: p.lat + dLat, lng: p.lng + dLng };
}

async function fetchJSON(url, opts = {}, timeoutMs = 15000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function getGPS() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('No GPS on this device'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      (e) => reject(new Error(e.message || 'Location denied')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 },
    );
  });
}

export async function searchPlace(q, cc = '') {
  const url = `${NOMINATIM}/search?format=jsonv2&limit=6&addressdetails=1&q=${encodeURIComponent(q)}${cc ? `&countrycodes=${cc}` : ''}`;
  const data = await fetchJSON(url, { headers: { 'Accept-Language': navigator.language || 'en' } });
  return data.map((d) => ({ name: d.display_name, lat: +d.lat, lng: +d.lon }));
}

function formatAddress(a, fallback) {
  if (!a) return fallback;
  const street = a.road || a.pedestrian || a.footway || a.residential || a.path;
  const num = a.house_number;
  const area = a.suburb || a.neighbourhood || a.city_district || a.quarter;
  const city = a.city || a.town || a.village || a.municipality;
  const line1 = street ? (num ? `${num} ${street}` : street) : null;
  return [line1, area, city].filter(Boolean).join(', ') || fallback;
}

const revCache = new Map();
let revQueue = Promise.resolve();
/** Reverse geocode, serialized to respect Nominatim's 1 request/second policy. */
export function reverseGeocode(p) {
  const key = p.lat.toFixed(5) + ',' + p.lng.toFixed(5);
  if (revCache.has(key)) return revCache.get(key);
  const job = revQueue.then(async () => {
    const url = `${NOMINATIM}/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${p.lat}&lon=${p.lng}`;
    try {
      const d = await fetchJSON(url, { headers: { 'Accept-Language': navigator.language || 'en' } }, 10000);
      return {
        address: formatAddress(d.address, d.display_name),
        street: d.address && (d.address.road || d.address.pedestrian || d.address.residential),
        number: d.address && d.address.house_number,
        city: d.address && (d.address.city || d.address.town || d.address.village || d.address.municipality),
        area: d.address && (d.address.suburb || d.address.neighbourhood || d.address.city_district),
      };
    } finally {
      await new Promise((r) => setTimeout(r, 1100));
    }
  });
  revQueue = job.catch(() => {});
  revCache.set(key, job);
  job.catch(() => revCache.delete(key));
  return job;
}

/** POST a query to Overpass, trying every mirror, twice. */
async function overpass(query, timeoutMs, onTry) {
  const body = 'data=' + encodeURIComponent(query);
  const errs = [];
  for (let round = 0; round < 2; round++) {
    for (const url of OVERPASS) {
      try {
        onTry?.(new URL(url).host, round);
        const j = await fetchJSON(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, timeoutMs);
        if (j.remark && /runtime error|timed out|out of memory/i.test(j.remark) && !(j.elements || []).length) throw new Error(j.remark);
        return j;
      } catch (e) {
        errs.push(`${new URL(url).host}: ${e.name === 'AbortError' ? 'timeout' : e.message}`);
      }
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  const err = new Error('All map servers failed');
  err.details = errs;
  throw err;
}

const AROUND = (r, c) => `(around:${r},${c.lat},${c.lng})`;

function featureQuery(c) {
  const big = AROUND(2600, c), mid = AROUND(1300, c);
  return `[out:json][timeout:60];(
nwr${big}["amenity"~"^(hospital|clinic|doctors|dentist|pharmacy|police|fire_station|school|university|college|kindergarten|fuel|bank|place_of_worship|veterinary|library|community_centre|townhall|post_office|courthouse)$"]["name"];
nwr${big}["healthcare"~"^(hospital|clinic|doctor|pharmacy|centre)$"]["name"];
nwr${big}["shop"~"^(supermarket|wholesale|hardware|doityourself|trade|chemist|weapons|outdoor|sports|hunting|car_repair)$"]["name"];
nwr${big}["leisure"~"^(park|stadium|sports_centre)$"]["name"];
nwr${mid}["amenity"~"^(restaurant|cafe|fast_food|bar|pub|food_court|ice_cream)$"]["name"];
nwr${mid}["shop"]["name"];
nwr${mid}["office"]["name"];
nwr${mid}["tourism"~"^(hotel|motel|hostel|guest_house)$"]["name"];
);out center tags qt 4000;`;
}

function homesQuery(c) {
  const r = AROUND(900, c);
  return `[out:json][timeout:45];(
way${r}["building"~"^(house|residential|apartments|detached|terrace|semidetached_house|bungalow|dormitory)$"];
nwr${r}["addr:housenumber"]["addr:street"][!"shop"][!"amenity"][!"office"][!"tourism"][!"leisure"][!"healthcare"];
);out center tags 3000;`;
}

function roadsQuery(c, r) {
  const a = AROUND(r, c);
  return `[out:json][timeout:90];
(way${a}["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service|road)$"]["area"!="yes"]["access"!~"^(private|no)$"]["service"!~"^(parking_aisle|drive-through)$"];)->.car;
(way${a}["highway"~"^(pedestrian|footway|path|steps|cycleway|track)$"]["area"!="yes"]["footway"!~"^(sidewalk|crossing)$"]["access"!~"^(private|no)$"];)->.foot;
.car out skel geom qt;
.foot out body geom qt;`;
}

function farQuery(c, cats) {
  const a = AROUND(9000, c);
  const parts = cats.flatMap((k) => CAT_QUERY[k].map((sel) => `nwr${a}${sel}["name"];`));
  return `[out:json][timeout:60];(${parts.join('')});out center tags 300;`;
}

const INFO_KEYS = ['opening_hours', 'phone', 'website', 'operator', 'brand', 'cuisine', 'beds', 'emergency', 'building', 'building:levels', 'denomination', 'religion', 'description', 'wheelchair', 'healthcare:speciality', 'isced:level', 'capacity', 'stars', 'shop', 'amenity', 'office'];

function tagsAddress(t) {
  const street = t['addr:street'] || t['addr:place'];
  if (!street) return null;
  const line = t['addr:housenumber'] ? `${t['addr:housenumber']} ${street}` : street;
  return [line, t['addr:city'] || t['addr:suburb']].filter(Boolean).join(', ');
}

function parsePlaces(data, center, seen = new Set()) {
  const out = [];
  for (const el of data.elements || []) {
    const t = el.tags || {};
    const cat = classifyOSM(t);
    if (!cat) continue;
    const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon;
    if (lat == null) continue;
    const id = `${el.type[0]}${el.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const address = tagsAddress(t);
    let name = t.name;
    if (!name) {
      if (cat !== 'house') continue;
      name = address ? address.split(',')[0] : (t.building === 'apartments' ? 'Apartment building' : 'House');
    }
    const info = {};
    for (const k of INFO_KEYS) if (t[k]) info[k] = t[k];
    out.push({
      id, cat, name, lat, lng, address, real: true, dist: distM(center, { lat, lng }), info,
      street: t['addr:street'] || null, number: t['addr:housenumber'] || null,
    });
  }
  return out;
}

function selectPlaces(all) {
  const byCat = {};
  // de-duplicate chains: the same name in the same category only counts once per 400 m
  for (const p of all.sort((a, b) => a.dist - b.dist)) {
    const list = (byCat[p.cat] ||= []);
    if (list.length >= (CAT_CAP[p.cat] || 2)) continue;
    if (p.cat !== 'house' && list.some((q) => q.name === p.name && distM(q, p) < 400)) continue;
    list.push(p);
  }
  return Object.values(byCat).flat();
}

/** Pick homes spread across the area instead of only the nearest ones. */
function selectHomes(all, center) {
  const withAddr = all.filter((h) => h.address);
  const pool = (withAddr.length >= 25 ? withAddr : all).filter((h) => h.dist > 120 && h.dist < 950);
  pool.sort((a, b) => a.dist - b.dist);
  const cap = CAT_CAP.house;
  if (pool.length <= cap) return pool;
  const step = pool.length / cap;
  const out = [];
  for (let i = 0; i < cap; i++) out.push(pool[Math.floor(i * step)]);
  return out;
}

/**
 * Load everything the game needs about a real place.
 * Throws if no map server answers (the caller decides whether to fall back).
 */
export async function loadWorld(center, onStatus = () => {}) {
  onStatus('Connecting to map servers…');
  const tryMsg = (what) => (host, round) => onStatus(`${what}\n(${host}${round ? ', retrying' : ''})`);
  const feat = await overpass(featureQuery(center), 65000, tryMsg('Scanning landmarks, businesses & hospitals…'));
  const seen = new Set();
  let places = parsePlaces(feat, center, seen);
  let pois = selectPlaces(places.filter((p) => p.cat !== 'house'));

  const missing = CAT_REQUIRED.filter((k) => !pois.some((p) => p.cat === k));
  if (missing.length) {
    try {
      const far = await overpass(farQuery(center, missing), 65000, tryMsg(`Searching further for: ${missing.map((m) => CATS[m].label).join(', ')}…`));
      const farPlaces = parsePlaces(far, center, seen).filter((p) => missing.includes(p.cat));
      for (const k of missing) {
        const best = farPlaces.filter((p) => p.cat === k).sort((a, b) => a.dist - b.dist)[0];
        if (best) pois.push(best);
      }
    } catch (e) { console.warn('far search failed', e); }
  }

  let houses = places.filter((p) => p.cat === 'house');
  try {
    const hj = await overpass(homesQuery(center), 50000, tryMsg('Finding homes and street addresses…'));
    houses = houses.concat(parsePlaces(hj, center, seen).filter((p) => p.cat === 'house'));
  } catch (e) { console.warn('homes query failed', e); }
  houses = selectHomes(houses, center);

  const synth = synthesizeMissing(pois, houses, center);
  pois = pois.concat(synth);

  const keyDist = Math.max(...pois.filter((p) => CATS[p.cat].tier === 1).map((p) => p.dist), 800);
  const roadR = Math.round(Math.min(3000, Math.max(1600, keyDist + 300)));
  let roads = null;
  try {
    const rj = await overpass(roadsQuery(center, roadR), 100000, tryMsg('Mapping every street and footpath…'));
    onStatus('Building the street network…');
    roads = rawFromOverpass(rj);
    if (roads.lat.length < 20) roads = null;
  } catch (e) { console.warn('roads failed', e); }

  return {
    pois, houses, roads, roadR, offline: false, synthesized: synth.length,
    stats: { places: pois.length, homes: houses.length, streets: roads ? roads.lat.length : 0 },
  };
}

/** Last resort when a required kind of place doesn't exist within 9 km. */
function synthesizeMissing(pois, houses, center) {
  const have = new Set(pois.map((p) => p.cat));
  const rng = new RNG(Math.floor(center.lat * 1e4) ^ Math.floor(center.lng * 1e4));
  const hosts = rng.shuffle(houses.slice());
  const out = [];
  for (const cat of CAT_REQUIRED) {
    if (have.has(cat)) continue;
    const host = hosts.pop();
    const pos = host ? { lat: host.lat, lng: host.lng } : offset(center, rng.range(350, 1800), rng.range(0, Math.PI * 2));
    out.push({ id: `x-${cat}`, cat, name: FAKE_NAMES[cat]?.[0] || CATS[cat].label, ...pos, address: host?.address || null, real: false, dist: distM(center, pos), info: {} });
  }
  return out;
}

/** Fully generated world, only used when the player chooses to play offline. */
export function offlineWorld(center) {
  const rng = new RNG(Math.floor(center.lat * 1e4) ^ Math.floor(center.lng * 1e4));
  const pois = [];
  const want = { hospital: 1, clinic: 1, pharmacy: 2, supermarket: 2, convenience: 2, hardware: 1, fuel: 2, police: 1, fire: 1, school: 2, bank: 1, worship: 1, park: 2, stadium: 1, weapons: 1 };
  for (const [cat, n] of Object.entries(want)) {
    for (let i = 0; i < n; i++) {
      const pos = offset(center, rng.range(350, 2000), rng.range(0, Math.PI * 2));
      pois.push({ id: `x-${cat}-${i}`, cat, name: FAKE_NAMES[cat]?.[i] || CATS[cat].label, ...pos, address: null, real: false, dist: distM(center, pos), info: {} });
    }
  }
  return { pois, houses: [], roads: null, roadR: 0, offline: true, synthesized: pois.length, stats: { places: pois.length, homes: 0, streets: 0 } };
}

/** Re-download the street network (used when a saved game is reopened). */
export async function loadRoads(center, r, onStatus = () => {}) {
  const rj = await overpass(roadsQuery(center, r), 100000, (h) => onStatus(`Re-mapping streets…\n(${h})`));
  return rawFromOverpass(rj);
}

/** Building footprints (with tags) for the 3D city view. */
export async function loadBuildingFootprints(center, r, onStatus = () => {}) {
  const q = `[out:json][timeout:90];way(around:${r},${center.lat},${center.lng})["building"];out tags geom qt 30000;`;
  return overpass(q, 100000, (h, round) => onStatus(`Raising ${round ? 'the city (retrying)' : 'the city'}: downloading building footprints…\n(${h})`));
}
