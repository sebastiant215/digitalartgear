// Leaflet satellite map: places, safehouse, player, route and the dead.
/* global L */
import { CATS } from './data.js';
import { isPost, placeById } from './game.js';
import { esc } from './util.js';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';

export class GameMap {
  constructor(el, s, { onPlace }) {
    this.onPlace = onPlace;
    this.map = L.map(el, {
      zoomControl: false, preferCanvas: true, attributionControl: true,
      minZoom: 13, maxZoom: 19, zoomSnap: 0.5, tapTolerance: 18,
    }).setView([s.player.lat, s.player.lng], 15.5);
    this.map.attributionControl.setPrefix(false);
    L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, {
      maxZoom: 19, maxNativeZoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics · Places © OpenStreetMap',
    }).addTo(this.map);
    L.tileLayer(`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, opacity: 0.55 }).addTo(this.map);
    L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, opacity: 0.85 }).addTo(this.map);

    this.renderer = L.canvas({ padding: 0.3 });
    this.zLayer = L.layerGroup().addTo(this.map);
    this.zMarkers = [];
    this.pinLayer = L.layerGroup().addTo(this.map);
    this.pins = new Map();
    this.route = L.polyline([], { color: '#5ea8ff', weight: 4, dashArray: '6 8', opacity: 0.9 }).addTo(this.map);
    this.zone = L.circle([0, 0], { radius: 1, color: '#e5483d', weight: 1, fillColor: '#e5483d', fillOpacity: 0.08, interactive: false });

    this.homeMarker = L.marker([s.home.lat, s.home.lng], {
      icon: L.divIcon({ className: '', iconSize: [42, 42], iconAnchor: [21, 21], html: '<div class="pin home">🏠<div class="pin-label">Safehouse</div></div>' }),
      zIndexOffset: 500,
    }).addTo(this.map).on('click', () => this.onPlace('home'));
    this.me = L.marker([s.player.lat, s.player.lng], {
      icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="me"></div>' }),
      zIndexOffset: 1000, interactive: false,
    }).addTo(this.map);

    const toggleLabels = () => el.classList.toggle('show-labels', this.map.getZoom() >= 16.5);
    this.map.on('zoomend', toggleLabels);
    toggleLabels();
    this.buildPins(s);
  }

  buildPins(s) {
    this.pinLayer.clearLayers();
    this.pins.clear();
    for (const p of s.pois) {
      const c = CATS[p.cat] || {};
      const m = L.marker([p.lat, p.lng], { icon: this.pinIcon(s, p), riseOnHover: true }).on('click', () => this.onPlace(p.id));
      m.addTo(this.pinLayer);
      this.pins.set(p.id, { m, key: '' });
      m._c = c;
    }
    this.lastPinKey = null;
  }

  pinIcon(s, p, key = '') {
    const c = CATS[p.cat] || {};
    const cls = ['pin'];
    if (key.includes('o')) cls.push('obj');
    if (key.includes('z')) cls.push('origin');
    if (key.includes('e')) cls.push('evac');
    const icon = key.includes('e') ? '🚁' : c.icon;
    return L.divIcon({
      className: '', iconSize: [34, 34], iconAnchor: [17, 17],
      html: `<div class="${cls.join(' ')}" style="--c:${c.color}">${icon}<div class="pin-label">${esc(p.name)}</div></div>`,
    });
  }

  update(s) {
    const pl = [s.player.lat, s.player.lng];
    this.me.setLatLng(pl);
    const meEl = this.me.getElement()?.firstChild;
    if (meEl) meEl.classList.toggle('sleep', !!s.player.sleeping);

    // route
    const pts = [];
    if (s.cur) {
      const t = placeById(s, s.cur.place);
      if (t) pts.push(pl, [t.lat, t.lng]);
    }
    let last = s.cur ? placeById(s, s.cur.place) : s.player;
    for (const task of s.queue.slice(0, 6)) {
      const t = placeById(s, task.place);
      if (t && last && (t.lat !== last.lat || t.lng !== last.lng)) {
        if (!pts.length) pts.push(pl);
        pts.push([t.lat, t.lng]);
        last = t;
      }
    }
    this.route.setLatLngs(pts);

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
      if (pin && pin.key !== key) { pin.key = key; pin.m.setIcon(this.pinIcon(s, p, key)); }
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

  center(lat, lng, z) { this.map.flyTo([lat, lng], z || Math.max(this.map.getZoom(), 16), { duration: 0.6 }); }
  fit(s) {
    const pts = s.pois.map((p) => [p.lat, p.lng]).concat([[s.home.lat, s.home.lng]]);
    this.map.flyToBounds(L.latLngBounds(pts).pad(0.05), { duration: 0.6 });
  }
  invalidate() { this.map.invalidateSize(); }
  destroy() { this.map.remove(); }
}
