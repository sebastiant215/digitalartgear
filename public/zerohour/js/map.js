// Leaflet satellite map: places, homes, safehouse, player, street routes and the dead.
/* global L */
import { CATS } from './data.js';
import { isPost, placeById, routeFor } from './game.js';
import { esc, store } from './util.js';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const LAYERS = [
  { id: 'hybrid', label: '🛰️ Satellite + streets' },
  { id: 'sat', label: '🛰️ Satellite only' },
  { id: 'street', label: '🗺️ Street map' },
];

export class GameMap {
  constructor(el, s, { onPlace }) {
    this.el = el;
    this.onPlace = onPlace;
    this.follow = true;
    this.map = L.map(el, {
      zoomControl: false, preferCanvas: true, attributionControl: true,
      minZoom: 12, maxZoom: 20, zoomSnap: 0.5, tapTolerance: 18,
    }).setView([s.player.lat, s.player.lng], 17);
    this.map.attributionControl.setPrefix(false);

    this.tiles = {
      imagery: L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, {
        maxZoom: 20, maxNativeZoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics · Data © OpenStreetMap contributors',
      }),
      roads: L.tileLayer(`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 20, maxNativeZoom: 19, opacity: 0.6 }),
      labels: L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 20, maxNativeZoom: 19, opacity: 0.9 }),
      street: L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        maxZoom: 20, subdomains: 'abcd', attribution: '© OpenStreetMap contributors © CARTO',
      }),
    };
    this.setLayer(store('zh.layer') || 'hybrid');

    this.renderer = L.canvas({ padding: 0.3 });
    this.zLayer = L.layerGroup().addTo(this.map);
    this.zMarkers = [];
    this.pinLayer = L.layerGroup().addTo(this.map);
    this.pins = new Map();
    this.routeShadow = L.polyline([], { color: '#000', weight: 8, opacity: 0.45, interactive: false }).addTo(this.map);
    this.route = L.polyline([], { color: '#5ea8ff', weight: 4.5, opacity: 0.95, interactive: false }).addTo(this.map);
    this.planned = L.polyline([], { color: '#f2b134', weight: 3.5, dashArray: '2 8', opacity: 0.9, interactive: false }).addTo(this.map);
    this.zone = L.circle([0, 0], { radius: 1, color: '#e5483d', weight: 1, fillColor: '#e5483d', fillOpacity: 0.08, interactive: false });

    this.homeMarker = L.marker([s.home.lat, s.home.lng], {
      icon: L.divIcon({ className: 'pinwrap t0', iconSize: [42, 42], iconAnchor: [21, 21], html: '<div class="pin home">🏠<div class="pin-label">Safehouse</div></div>' }),
      zIndexOffset: 500,
    }).addTo(this.map).on('click', () => this.onPlace('home'));
    this.me = L.marker([s.player.lat, s.player.lng], {
      icon: L.divIcon({ className: 'me-wrap', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="me"></div>' }),
      zIndexOffset: 1000, interactive: false,
    }).addTo(this.map);

    const zoomCls = () => {
      const z = this.map.getZoom();
      el.classList.toggle('z16', z >= 16);
      el.classList.toggle('z17', z >= 17);
      el.classList.toggle('z18', z >= 18);
    };
    this.map.on('zoomend', zoomCls);
    zoomCls();
    // dragging the map stops following the player
    this.map.on('dragstart', () => this.setFollow(false));
    this.buildPins(s);
  }

  setLayer(id) {
    this.layerId = id;
    for (const t of Object.values(this.tiles)) if (this.map.hasLayer(t)) this.map.removeLayer(t);
    if (id === 'street') this.tiles.street.addTo(this.map);
    else {
      this.tiles.imagery.addTo(this.map);
      if (id === 'hybrid') { this.tiles.roads.addTo(this.map); this.tiles.labels.addTo(this.map); }
    }
    store('zh.layer', id);
  }
  cycleLayer() {
    const i = LAYERS.findIndex((l) => l.id === this.layerId);
    const next = LAYERS[(i + 1) % LAYERS.length];
    this.setLayer(next.id);
    return next.label;
  }
  setFollow(on) {
    this.follow = on;
    document.getElementById('fab-me')?.classList.toggle('on', on);
  }

  buildPins(s) {
    this.pinLayer.clearLayers();
    this.pins.clear();
    for (const p of s.pois) {
      const m = L.marker([p.lat, p.lng], { icon: this.pinIcon(p), riseOnHover: true }).on('click', () => this.onPlace(p.id));
      m.addTo(this.pinLayer);
      this.pins.set(p.id, { m, key: '' });
    }
  }

  pinIcon(p, key = '') {
    const c = CATS[p.cat] || {};
    const tier = c.tier || 1;
    const cls = ['pin', 't' + tier];
    if (key.includes('o')) cls.push('obj');
    if (key.includes('z')) cls.push('origin');
    if (key.includes('e')) cls.push('evac');
    if (key.includes('v')) cls.push('seen');
    const icon = key.includes('e') ? '🚁' : c.icon;
    const size = tier === 1 ? 34 : tier === 2 ? 28 : 24;
    const wrap = `pinwrap t${key.includes('o') || key.includes('e') ? 0 : tier}`;
    return L.divIcon({
      className: wrap, iconSize: [size, size], iconAnchor: [size / 2, size / 2],
      html: `<div class="${cls.join(' ')}" style="--c:${c.color}">${icon}<div class="pin-label">${esc(p.name)}</div></div>`,
    });
  }

  update(s) {
    const pl = [s.player.lat, s.player.lng];
    this.me.setLatLng(pl);
    const meEl = this.me.getElement()?.firstChild;
    if (meEl) meEl.classList.toggle('sleep', !!s.player.sleeping);
    if (this.follow && s.cur?.phase === 'travel') {
      const pt = this.map.latLngToContainerPoint(pl);
      const sz = this.map.getSize();
      if (pt.x < sz.x * 0.25 || pt.x > sz.x * 0.75 || pt.y < sz.y * 0.25 || pt.y > sz.y * 0.7) this.map.panTo(pl, { animate: true, duration: 0.4 });
    }

    // current leg along the streets
    let cur = [];
    const c = s.cur;
    if (c?.phase === 'travel' && c.path) cur = [pl, ...c.path.slice((c.seg || 0) + 1)];
    this.route.setLatLngs(cur);
    this.routeShadow.setLatLngs(cur);
    // upcoming legs (cached street routes)
    const legs = [];
    let last = c ? placeById(s, c.place) : { lat: s.player.lat, lng: s.player.lng };
    for (const task of s.queue.slice(0, 5)) {
      const t = placeById(s, task.place);
      if (!t || !last) continue;
      if (Math.abs(t.lat - last.lat) > 1e-6 || Math.abs(t.lng - last.lng) > 1e-6) {
        legs.push(routeFor(s, last, t).pts);
        last = t;
      }
    }
    this.planned.setLatLngs(legs);

    // pin highlight state (only rebuild icons when something changed)
    const objPlaces = new Set(s.objectives.filter((o) => o.status === 'open' && !o.hidden && o.place).map((o) => o.place));
    const showOrigin = isPost(s) || s.flags.knowsOutbreak;
    const showEvac = s.flags.knowsEvac;
    for (const p of s.pois) {
      let key = '';
      if (objPlaces.has(p.id)) key += 'o';
      if (showOrigin && p.id === s.apoc.originId) key += 'z';
      if (showEvac && p.id === s.apoc.evacId) key += 'e';
      const pin = this.pins.get(p.id);
      if (pin && pin.key !== key) { pin.key = key; pin.m.setIcon(this.pinIcon(p, key)); }
    }

    // the infected
    if (isPost(s)) {
      if (!this.map.hasLayer(this.zone)) this.zone.addTo(this.map);
      const o = placeById(s, s.apoc.originId);
      const days = (s.t - s.apoc.outbreakT) / 1440;
      this.zone.setLatLng([o.lat, o.lng]).setRadius(400 + days * 450);
      const zs = s.zombies;
      while (this.zMarkers.length < zs.length) {
        const m = L.circleMarker([0, 0], {
          renderer: this.renderer, radius: 4.5, color: '#2b0300', weight: 1.5, fillColor: '#ff3b2f', fillOpacity: 0.95, interactive: false,
        });
        m.addTo(this.zLayer);
        this.zMarkers.push(m);
      }
      while (this.zMarkers.length > zs.length) this.zLayer.removeLayer(this.zMarkers.pop());
      for (let i = 0; i < zs.length; i++) this.zMarkers[i].setLatLng([zs[i].lat, zs[i].lng]);
    } else if (this.zMarkers.length) {
      this.zLayer.clearLayers(); this.zMarkers = [];
    }
  }

  center(lat, lng, z) { this.map.flyTo([lat, lng], z || Math.max(this.map.getZoom(), 17), { duration: 0.6 }); }
  fit(s) {
    const pts = s.pois.filter((p) => (CATS[p.cat]?.tier || 1) === 1).map((p) => [p.lat, p.lng]).concat([[s.home.lat, s.home.lng]]);
    this.map.flyToBounds(L.latLngBounds(pts).pad(0.05), { duration: 0.6 });
  }
  invalidate() { this.map.invalidateSize(); }
  destroy() { this.map.remove(); }
}
