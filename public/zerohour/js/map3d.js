// Isometric 2.5D city view (MapLibre GL): satellite ground, extruded buildings,
// street lights, living traffic and pedestrians, emergency vehicles with
// flashing lights, the infected, and the day/night cycle.
/* global maplibregl */
import { CATS } from './data.js';
import { isPost, placeById, routeFor } from './game.js';
import { nightFactor } from './city.js';
import { esc } from './util.js';
import { metersFast } from './roads.js';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const VIEWS = [
  { id: 'iso', label: '🏙️ Isometric city', pitch: 56, bearing: -32 },
  { id: 'top', label: '🛰️ Top-down satellite', pitch: 0, bearing: 0 },
  { id: 'low', label: '🎥 Street level', pitch: 72, bearing: -32 },
];

let mlPromise = null;
/** Load MapLibre on demand (only the 3D city uses it). */
export function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve();
  if (mlPromise) return mlPromise;
  mlPromise = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'vendor/maplibre/maplibre-gl.css';
    document.head.appendChild(css);
    const sc = document.createElement('script');
    sc.src = 'vendor/maplibre/maplibre-gl.js';
    sc.onload = () => resolve();
    sc.onerror = () => reject(new Error('Could not load the 3D engine'));
    document.head.appendChild(sc);
  });
  return mlPromise;
}

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

function darken(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * f), g = Math.round(((n >> 8) & 255) * f), b = Math.round((n & 255) * f);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

// ----------------------------------------------------------- sprites
function sprite(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  return g.getImageData(0, 0, w, h);
}
function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function carSprite(body, opts = {}) {
  const W = opts.w || 26, H = opts.h || 50;
  return sprite(W + 4, H + 4, (g) => {
    g.translate(2, 2);
    g.fillStyle = 'rgba(0,0,0,.35)'; rr(g, 2, 3, W, H, 7); g.fill();
    g.fillStyle = body; rr(g, 0, 0, W, H, 7); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1.5; g.stroke();
    if (opts.stripe) { g.fillStyle = opts.stripe; g.fillRect(0, H * 0.45, W, H * 0.12); }
    g.fillStyle = '#9fd4ff'; rr(g, 4, H * 0.2, W - 8, H * 0.16, 3); g.fill(); // windshield (front is up)
    g.fillStyle = 'rgba(0,0,0,.25)'; rr(g, 4, H * 0.4, W - 8, H * 0.38, 4); g.fill(); // roof
    if (opts.roof) { g.fillStyle = opts.roof; rr(g, 6, H * 0.46, W - 12, H * 0.22, 3); g.fill(); }
    if (opts.lights) {
      const [l, r] = opts.lights;
      g.fillStyle = l; g.fillRect(3, H * 0.4, (W - 6) / 2, 5);
      g.fillStyle = r; g.fillRect(W / 2, H * 0.4, (W - 6) / 2, 5);
    }
    if (opts.cross) { g.fillStyle = '#e53935'; g.fillRect(W / 2 - 2.5, H * 0.58, 5, 14); g.fillRect(W / 2 - 7, H * 0.58 + 4.5, 14, 5); }
    g.fillStyle = '#fff6c0'; g.fillRect(3, 0, 5, 3); g.fillRect(W - 8, 0, 5, 3);
    g.fillStyle = '#ff4a3d'; g.fillRect(3, H - 3, 5, 3); g.fillRect(W - 8, H - 3, 5, 3);
  });
}
function pedSprite(shirt) {
  return sprite(18, 18, (g) => {
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(10, 10, 7, 0, 7); g.fill();
    g.fillStyle = shirt; g.beginPath(); g.arc(9, 9, 6.5, 0, 7); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = '#5a3d2b'; g.beginPath(); g.arc(9, 9, 3, 0, 7); g.fill();
  });
}
function zombieSprite() {
  return sprite(22, 22, (g) => {
    g.fillStyle = 'rgba(255,0,0,.25)'; g.beginPath(); g.arc(11, 11, 10, 0, 7); g.fill();
    g.fillStyle = '#6f8a4a'; g.beginPath(); g.arc(11, 11, 7, 0, 7); g.fill();
    g.strokeStyle = '#b71c1c'; g.lineWidth = 2.2; g.stroke();
    g.fillStyle = '#3b2a1a'; g.beginPath(); g.arc(11, 11, 3, 0, 7); g.fill();
  });
}

export class GameMap3D {
  constructor(el, s, { onPlace, buildings, lamps }) {
    this.el = el;
    this.onPlace = onPlace;
    this.follow = true;
    this.viewIdx = 0;
    this.lastLight = -1;
    this.ready = false;
    this.pins = new Map();
    const v = VIEWS[0];
    this.map = new maplibregl.Map({
      container: el,
      style: {
        version: 8,
        sources: {
          sat: { type: 'raster', tiles: [`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics · Data © OpenStreetMap contributors' },
          ref: { type: 'raster', tiles: [`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19 },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#0f1412' } },
          { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 150 } },
          { id: 'ref', type: 'raster', source: 'ref', paint: { 'raster-opacity': 0.45 } },
        ],
      },
      center: [s.player.lng, s.player.lat], zoom: 16.8, pitch: v.pitch, bearing: v.bearing,
      maxPitch: 75, minZoom: 13, maxZoom: 20, attributionControl: { compact: true }, fadeDuration: 0,
    });
    this.map.on('dragstart', () => this.setFollow(false));
    this.map.on('zoomend', () => this.zoomCls());
    this.map.on('load', () => {
      this.addImages();
      this.addLayers(buildings, lamps);
      this.ready = true;
      this.zoomCls();
      this.update(s);
    });
    // player & safehouse markers
    const me = document.createElement('div');
    me.className = 'me-wrap3d';
    me.innerHTML = '<div class="me"></div>';
    this.me = new maplibregl.Marker({ element: me }).setLngLat([s.player.lng, s.player.lat]).addTo(this.map);
    const home = document.createElement('div');
    home.className = 'pinwrap t0';
    home.innerHTML = '<div class="pin home">🏠<div class="pin-label">Safehouse</div></div>';
    home.addEventListener('click', (e) => { e.stopPropagation(); this.onPlace('home'); });
    this.homeMarker = new maplibregl.Marker({ element: home }).setLngLat([s.home.lng, s.home.lat]).addTo(this.map);
    this.buildPins(s);
  }

  zoomCls() {
    const z = this.map.getZoom();
    this.el.classList.toggle('z16', z >= 16);
    this.el.classList.toggle('z17', z >= 17);
    this.el.classList.toggle('z18', z >= 18);
  }

  addImages() {
    const m = this.map;
    const add = (id, img) => { if (!m.hasImage(id)) m.addImage(id, img, { pixelRatio: 2 }); };
    [['car-white', '#f2f2f0'], ['car-silver', '#aeb4ba'], ['car-red', '#c62828'], ['car-blue', '#1e5aa8'], ['car-black', '#22252a'], ['car-green', '#3d7a4a']]
      .forEach(([id, c]) => add(id, carSprite(c)));
    add('taxi', carSprite('#f7c600', { roof: '#222' }));
    add('bus', carSprite('#2e8b57', { w: 30, h: 76, stripe: '#f4f4f4' }));
    add('police-a', carSprite('#f4f4f4', { stripe: '#1f6b3a', lights: ['#ff2a2a', '#2a5bff'] }));
    add('police-b', carSprite('#f4f4f4', { stripe: '#1f6b3a', lights: ['#2a5bff', '#ff2a2a'] }));
    add('amb-a', carSprite('#ffffff', { w: 28, h: 56, cross: true, lights: ['#ff2a2a', '#ffffff'] }));
    add('amb-b', carSprite('#ffffff', { w: 28, h: 56, cross: true, lights: ['#ffffff', '#ff2a2a'] }));
    add('army', carSprite('#56653a', { w: 30, h: 64, roof: '#47552f' }));
    add('wreck', carSprite('#3b3632', { roof: '#151311' }));
    [['ped-a', '#e53935'], ['ped-b', '#1e88e5'], ['ped-c', '#fdd835'], ['ped-d', '#f5f5f5'], ['ped-panic', '#ff7a00']].forEach(([id, c]) => add(id, pedSprite(c)));
    add('zombie', zombieSprite());
  }

  addLayers(buildings, lamps) {
    const m = this.map;
    const fc = (f = []) => ({ type: 'FeatureCollection', features: f });
    for (const b of buildings) {
      b.properties.cd = darken(b.properties.c, 0.55);
    }
    m.addSource('zone', { type: 'geojson', data: fc() });
    m.addSource('lamps', { type: 'geojson', data: fc(lamps) });
    m.addSource('route', { type: 'geojson', data: fc() });
    m.addSource('planned', { type: 'geojson', data: fc() });
    m.addSource('agents', { type: 'geojson', data: fc() });
    m.addSource('zombies', { type: 'geojson', data: fc() });
    m.addSource('bld', { type: 'geojson', data: fc(buildings) });

    m.addLayer({ id: 'zone', type: 'fill', source: 'zone', paint: { 'fill-color': '#e5483d', 'fill-opacity': 0.12 } });
    m.addLayer({ id: 'lamps', type: 'circle', source: 'lamps', paint: {
      'circle-color': '#ffd27a', 'circle-blur': 1, 'circle-opacity': 0,
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 2, 17, 9, 19, 22], 'circle-pitch-alignment': 'map',
    } });
    m.addLayer({ id: 'route-shadow', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#000', 'line-width': 9, 'line-opacity': 0.4 } });
    m.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#5ea8ff', 'line-width': 5 } });
    m.addLayer({ id: 'planned', type: 'line', source: 'planned', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#f2b134', 'line-width': 3.5, 'line-dasharray': [0.5, 2.5] } });
    m.addLayer({ id: 'agents-glow', type: 'circle', source: 'agents', filter: ['any', ['>', ['get', 'e'], 0], ['==', ['get', 'v'], 1], ['==', ['get', 's'], 1]], paint: {
      'circle-color': ['case', ['==', ['get', 's'], 1], '#fff3b0', ['==', ['get', 'e'], 1], '#ff2a2a', ['==', ['get', 'e'], 2], '#2a6bff', '#ffe9a8'],
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, ['case', ['>', ['get', 'e'], 0], 6, 3], 18, ['case', ['>', ['get', 'e'], 0], 26, 12]],
      'circle-blur': 1, 'circle-opacity': ['case', ['>', ['get', 'e'], 0], 0.85, ['==', ['get', 's'], 1], 0.9, 0], 'circle-pitch-alignment': 'map',
    } });
    const iconSize = ['interpolate', ['linear'], ['zoom'], 14, 0.35, 16, 0.7, 17, 0.95, 18, 1.3, 20, 2.6];
    m.addLayer({ id: 'agents', type: 'symbol', source: 'agents', layout: {
      'icon-image': ['get', 'i'], 'icon-rotate': ['get', 'b'], 'icon-size': iconSize,
      'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
    } });
    m.addLayer({ id: 'zombies', type: 'symbol', source: 'zombies', layout: {
      'icon-image': 'zombie', 'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.55, 16, 0.9, 18, 1.4, 20, 2.6],
      'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
    } });
    m.addLayer({ id: 'bld', type: 'fill-extrusion', source: 'bld', paint: {
      'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': ['get', 'mh'],
      'fill-extrusion-opacity': 0.94, 'fill-extrusion-vertical-gradient': true,
    } });
  }

  // ----------------------------------------------------------- lighting
  applyLight(s) {
    const N = nightFactor(s.t);
    const power = s.flags.power ?? 1;
    const key = Math.round(N * 10) * 100 + Math.round(power * 10);
    if (key === this.lastLight || !this.ready) return;
    this.lastLight = key;
    const m = this.map;
    m.setPaintProperty('sat', 'raster-brightness-max', 1 - 0.72 * N);
    m.setPaintProperty('sat', 'raster-saturation', -0.45 * N);
    m.setPaintProperty('ref', 'raster-opacity', 0.45 * (1 - N * 0.6));
    m.setPaintProperty('lamps', 'circle-opacity', N * power * 0.75);
    m.setPaintProperty('bg', 'background-color', N > 0.5 ? '#05070b' : '#0f1412');
    const lit = (N > 0.15 ? 0.45 : 0) * power;
    if (N < 0.15) m.setPaintProperty('bld', 'fill-extrusion-color', ['get', 'c']);
    else if (N < 0.7) m.setPaintProperty('bld', 'fill-extrusion-color', ['case', ['<', ['get', 'r'], lit], '#f2c46e', ['get', 'cd']]);
    else m.setPaintProperty('bld', 'fill-extrusion-color', ['case', ['<', ['get', 'r'], lit], '#ffcf7a', '#1b202c']);
    m.setPaintProperty('agents-glow', 'circle-opacity', ['case', ['>', ['get', 'e'], 0], 0.85, ['==', ['get', 's'], 1], 0.9, N * 0.75]);
  }

  // ----------------------------------------------------------- pins
  buildPins(s) {
    for (const { mk } of this.pins.values()) mk.remove();
    this.pins.clear();
    for (const p of s.pois) {
      const el = document.createElement('div');
      el.addEventListener('click', (e) => { e.stopPropagation(); this.onPlace(p.id); });
      this.renderPin(el, p, '');
      const mk = new maplibregl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(this.map);
      this.pins.set(p.id, { mk, el, key: '' });
    }
  }
  renderPin(el, p, key) {
    const c = CATS[p.cat] || {};
    const tier = c.tier || 1;
    const cls = ['pin', 't' + tier];
    if (key.includes('o')) cls.push('obj');
    if (key.includes('z')) cls.push('origin');
    if (key.includes('e')) cls.push('evac');
    el.className = `pinwrap t${key.includes('o') || key.includes('e') ? 0 : tier}`;
    el.innerHTML = `<div class="${cls.join(' ')}" style="--c:${c.color}">${key.includes('e') ? '🚁' : c.icon}<div class="pin-label">${esc(p.name)}</div></div>`;
  }

  // ----------------------------------------------------------- per update (≈4 Hz)
  update(s) {
    const pl = [s.player.lng, s.player.lat];
    this.me.setLngLat(pl);
    this.me.getElement().firstChild?.classList.toggle('sleep', !!s.player.sleeping);
    if (!this.ready) return;
    this.applyLight(s);
    if (this.follow && s.cur?.phase === 'travel') {
      const pt = this.map.project(pl);
      const c = this.map.getContainer();
      const w = c.clientWidth, h = c.clientHeight;
      if (pt.x < w * 0.25 || pt.x > w * 0.75 || pt.y < h * 0.3 || pt.y > h * 0.72) this.map.easeTo({ center: pl, duration: 500 });
    }
    // routes
    const c = s.cur;
    const cur = c?.phase === 'travel' && c.path ? [[s.player.lng, s.player.lat], ...c.path.slice((c.seg || 0) + 1).map(([a, b]) => [b, a])] : [];
    this.map.getSource('route').setData({ type: 'FeatureCollection', features: cur.length > 1 ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: cur }, properties: {} }] : [] });
    const legs = [];
    let last = c ? placeById(s, c.place) : { lat: s.player.lat, lng: s.player.lng };
    for (const task of s.queue.slice(0, 5)) {
      const t = placeById(s, task.place);
      if (!t || !last) continue;
      if (Math.abs(t.lat - last.lat) > 1e-6 || Math.abs(t.lng - last.lng) > 1e-6) {
        legs.push(routeFor(s, last, t).pts.map(([a, b]) => [b, a]));
        last = t;
      }
    }
    const legKey = JSON.stringify(legs.map((l) => l.length + ':' + l[l.length - 1]));
    if (legKey !== this.legKey) {
      this.legKey = legKey;
      this.map.getSource('planned').setData({ type: 'FeatureCollection', features: legs.map((coords) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} })) });
    }
    // pins
    const objPlaces = new Set(s.objectives.filter((o) => o.status === 'open' && !o.hidden && o.place).map((o) => o.place));
    const showOrigin = isPost(s) || s.flags.knowsOutbreak;
    for (const p of s.pois) {
      let key = '';
      if (objPlaces.has(p.id)) key += 'o';
      if (showOrigin && p.id === s.apoc.originId) key += 'z';
      if (s.flags.knowsEvac && p.id === s.apoc.evacId) key += 'e';
      const pin = this.pins.get(p.id);
      if (pin && pin.key !== key) { pin.key = key; this.renderPin(pin.el, p, key); }
    }
    // the infected + outbreak zone
    this.map.getSource('zombies').setData({ type: 'FeatureCollection', features: s.zombies.map((z) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [z.lng, z.lat] }, properties: {} })) });
    if (isPost(s)) {
      const o = placeById(s, s.apoc.originId);
      const rad = 400 + ((s.t - s.apoc.outbreakT) / 1440) * 450;
      const ring = [];
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        ring.push([o.lng + (Math.sin(a) * rad) / (111320 * Math.cos((o.lat * Math.PI) / 180)), o.lat + (Math.cos(a) * rad) / 110540]);
      }
      this.map.getSource('zone').setData({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: {} });
    }
  }

  /** Called every animation frame with the city simulation. */
  renderAgents(city, blink) {
    if (!this.ready) return;
    this.map.getSource('agents').setData(city.geojson(blink));
  }

  cameraCenter() { const c = this.map.getCenter(); return { lat: c.lat, lng: c.lng }; }

  setLayer() {}
  cycleLayer() {
    this.viewIdx = (this.viewIdx + 1) % VIEWS.length;
    const v = VIEWS[this.viewIdx];
    this.map.easeTo({ pitch: v.pitch, bearing: v.bearing, duration: 900 });
    return v.label;
  }
  setFollow(on) {
    this.follow = on;
    document.getElementById('fab-me')?.classList.toggle('on', on);
  }
  center(lat, lng, z) { this.map.easeTo({ center: [lng, lat], zoom: z || Math.max(this.map.getZoom(), 17), duration: 700 }); }
  fit(s) {
    const pts = s.pois.filter((p) => (CATS[p.cat]?.tier || 1) === 1).map((p) => [p.lng, p.lat]).concat([[s.home.lng, s.home.lat]]);
    let a = 180, b = 90, c = -180, d = -90;
    for (const [x, y] of pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
    this.map.fitBounds([[a, b], [c, d]], { padding: 40, duration: 900, pitch: this.map.getPitch(), bearing: this.map.getBearing() });
  }
  invalidate() { this.map.resize(); }
  destroy() { this.map.remove(); }
}

/** Street lamps along the road network near the center. */
export function makeLamps(roads, center, radius) {
  const out = [];
  const grid = new Set();
  const CELL = 0.0003; // ~33 m
  for (let i = 0; i < roads.n && out.length < 2600; i++) {
    if (!roads.nodeCar[i]) continue;
    if (metersFast(roads.lat[i], roads.lng[i], center.lat, center.lng) > radius) continue;
    const k = Math.floor(roads.lat[i] / CELL) * 1e7 + Math.floor(roads.lng[i] / CELL);
    if (grid.has(k)) continue;
    grid.add(k);
    out.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [roads.lng[i], roads.lat[i]] }, properties: {} });
  }
  return out;
}
