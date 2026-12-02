// Real-world data: geolocation, address search, OpenStreetMap places
// (Overpass), reverse geocoding (Nominatim). Falls back to generated
// places when the network or the APIs are unavailable.
import { CATS, CAT_CAP, CAT_REQUIRED, FAKE_NAMES, classifyOSM } from './data.js';
import { RNG } from './rng.js';

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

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
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => reject(new Error(e.message || 'Location denied')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
}

export async function searchPlace(q) {
  const url = `${NOMINATIM}/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`;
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
let lastRev = 0;
export async function reverseGeocode(p) {
  const key = p.lat.toFixed(5) + ',' + p.lng.toFixed(5);
  if (revCache.has(key)) return revCache.get(key);
  // Nominatim usage policy: max 1 request per second.
  const wait = Math.max(0, lastRev + 1100 - Date.now());
  if (wait) await new Promise((r) => setTimeout(r, wait));
  lastRev = Date.now();
  const url = `${NOMINATIM}/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${p.lat}&lon=${p.lng}`;
  const d = await fetchJSON(url, { headers: { 'Accept-Language': navigator.language || 'en' } }, 10000);
  const out = {
    address: formatAddress(d.address, d.display_name),
    street: d.address && (d.address.road || d.address.pedestrian || d.address.residential),
    number: d.address && d.address.house_number,
    city: d.address && (d.address.city || d.address.town || d.address.village || d.address.municipality),
    area: d.address && (d.address.suburb || d.address.neighbourhood || d.address.city_district),
  };
  revCache.set(key, out);
  return out;
}

function buildQuery(c, r) {
  const around = `(around:${r},${c.lat},${c.lng})`;
  return `[out:json][timeout:25];(
nwr${around}["amenity"~"^(hospital|clinic|doctors|pharmacy|police|fire_station|school|university|college|fuel|bank|place_of_worship)$"]["name"];
nwr${around}["shop"~"^(supermarket|convenience|hardware|doityourself|chemist|weapons|outdoor|sports)$"]["name"];
nwr${around}["leisure"~"^(park|stadium|sports_centre)$"]["name"];
);out center tags 400;`;
}

async function overpass(c, r) {
  const body = 'data=' + encodeURIComponent(buildQuery(c, r));
  let lastErr;
  for (const url of OVERPASS) {
    try {
      return await fetchJSON(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 28000);
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

function tagsAddress(t) {
  const street = t['addr:street'];
  if (!street) return null;
  return [t['addr:housenumber'] ? `${t['addr:housenumber']} ${street}` : street, t['addr:city']].filter(Boolean).join(', ');
}

/** Fetch real places around a center point and keep a playable set. */
export async function loadPlaces(center, onStatus = () => {}) {
  let real = [];
  let offline = false;
  try {
    onStatus('Scanning satellite map for landmarks…');
    let data = await overpass(center, 2200);
    real = parseOverpass(data, center);
    if (real.length < 12) {
      onStatus('Few landmarks nearby — widening the search…');
      data = await overpass(center, 4500);
      real = parseOverpass(data, center);
    }
  } catch (e) {
    console.warn('Overpass failed', e);
    offline = true;
  }
  const pois = selectPlaces(real, center);
  const synth = fillMissing(pois, center);
  return { pois: [...pois, ...synth], offline, synthesized: synth.length };
}

function parseOverpass(data, center) {
  const seen = new Set();
  const out = [];
  for (const el of data.elements || []) {
    const t = el.tags || {};
    const cat = classifyOSM(t);
    if (!cat || !t.name) continue;
    const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon;
    if (lat == null) continue;
    const key = cat + ':' + t.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const p = { lat, lng };
    out.push({
      id: `${el.type[0]}${el.id}`, cat, name: t.name, lat, lng,
      address: tagsAddress(t), real: true, dist: distM(center, p),
    });
  }
  return out;
}

function selectPlaces(all, center) {
  const byCat = {};
  for (const p of all.sort((a, b) => a.dist - b.dist)) {
    (byCat[p.cat] ||= []);
    if (byCat[p.cat].length < (CAT_CAP[p.cat] || 2)) byCat[p.cat].push(p);
  }
  return Object.values(byCat).flat();
}

function fillMissing(pois, center) {
  const have = new Set(pois.map((p) => p.cat));
  const rng = new RNG(Math.floor(center.lat * 1e4) ^ Math.floor(center.lng * 1e4));
  const synth = [];
  const want = [...CAT_REQUIRED, 'convenience', 'clinic', 'worship', 'stadium', 'weapons', 'fire'];
  for (const cat of want) {
    if (have.has(cat)) continue;
    const count = pois.length === 0 && ['supermarket', 'pharmacy', 'school', 'fuel', 'park'].includes(cat) ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const pos = offset(center, rng.range(350, 2100), rng.range(0, Math.PI * 2));
      synth.push({
        id: `x-${cat}-${i}`, cat, name: FAKE_NAMES[cat]?.[i] || CATS[cat].label, ...pos,
        address: null, real: false, dist: distM(center, pos),
      });
    }
  }
  return synth;
}
