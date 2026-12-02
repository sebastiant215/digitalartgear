// App flow: title → location → character → briefing → game → end → retry.
import { RNG, newSeed } from './rng.js';
import { ARCHETYPES, TRAITS, SKILLS, SKILL_KEYS, PRESETS, COUNTRIES, RES, LAST } from './data.js';
import { researchCity, basicProfile, NAME_POOLS } from './research.js';
import { GameMap3D, loadMapLibre, webglAvailable, makeLamps } from './map3d.js';
import { CityLife } from './city.js';
import { parseBuildings, infillBuildings } from './buildings.js';
import { genApocalypse, genCharacter, hhmm, dayOf, START_T, setLocale } from './lore.js';
import { getGPS, searchPlace, loadWorld, offlineWorld, loadRoads, loadBuildingFootprints, reverseGeocode, offset, distM } from './world.js';
import { Roads } from './roads.js';
import { createRun, step, score, placeById, setRoads, getRoads } from './game.js';
import { GameMap } from './map.js';
import { GameUI } from './ui.js';
import { esc, $, store, pips, money as fmtMoney, setCurrency } from './util.js';

const K_APOC = 'zh.apoc.v2';
const K_SAVE = 'zh.save.v2';
const K_ROADS = 'zh.roads.v2';

const app = {
  s: null, map: null, ui: null, timer: null, offline: false,
  save() { if (this.s && !this.s.over) store(K_SAVE, this.s); },
  mapUpdate() { if (this.map && this.s) this.map.update(this.s); },
};
window.zh = app; // handy for debugging on device
app.step = step;

function show(id) {
  document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('active', el.id === id));
}
function loading(text) {
  $('#loading').classList.toggle('hidden', text == null);
  if (text != null) $('#loading-text').textContent = text;
}

// =================================================================== title
function titleScreen() {
  const rec = store(K_APOC);
  const sv = store(K_SAVE);
  const canContinue = sv && !sv.over && rec && sv.apoc?.seed === rec.seed;
  $('#scr-title').innerHTML = `<div class="setup">
    <div class="title-hero">
      <h1 class="logo">ZERO<br><span>HOUR</span></h1>
      <p class="tagline">It starts on your street. On the real map. You have a few days before it happens — maybe.</p>
    </div>
    <div class="title-actions">
      ${canContinue ? `<button class="btn primary block" id="t-cont">▶ Continue — ${esc(sv.char.name)}, Day ${dayOf(sv.t)} ${hhmm(sv.t)}</button>` : ''}
      ${rec ? `<button class="btn ${canContinue ? '' : 'primary'} block" id="t-retry">↻ Relive this apocalypse — new life</button>` : ''}
      <button class="btn ${rec ? 'ghost' : 'primary'} block" id="t-new">☣️ New apocalypse</button>
      ${rec ? `<div class="apoc-info">Current apocalypse: <b>${esc(rec.apoc.pathogen.name)}</b> in ${esc(rec.placeName)} · ${rec.lives} li${rec.lives === 1 ? 'fe' : 'ves'} lost</div>` : ''}
    </div>
  </div>`;
  show('scr-title');
  $('#t-cont')?.addEventListener('click', () => startGame(sv));
  $('#t-retry')?.addEventListener('click', () => {
    if (canContinue && !confirm('Abandon the current life and start a new one in this apocalypse?')) return;
    store(K_SAVE, null);
    charScreen(rec);
  });
  $('#t-new').addEventListener('click', () => {
    if (rec && !confirm('Start a brand-new apocalypse? Your current one (and its echoes) will be replaced.')) return;
    locationScreen();
  });
}

// =================================================================== location
function locationScreen() {
  $('#scr-loc').innerHTML = `<div class="setup scroll">
    <h2>Where does it begin?</h2>
    <p class="sub">Pick a real place. The satellite map, streets and landmarks around it become your world.</p>
    <button class="btn primary block" id="l-gps">📍 Use my current location</button>
    <form class="search-row" id="l-form"><select class="cc" id="l-cc" aria-label="Country">${COUNTRIES.map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join('')}</select><input id="l-q" type="search" placeholder="City or address…" autocomplete="off" enterkeyhint="search"><button class="btn" type="submit">🔍</button></form>
    <div class="list" id="l-results"></div>
    <div class="sec">Or start in</div>
    <div class="list">${PRESETS.map((p, i) => `<button class="list-item ${p.featured ? 'featured' : ''}" data-preset="${i}"><span class="li-icon">${p.featured ? '🏙️' : '🌆'}</span><span class="li-main"><span class="li-title">${esc(p.name)}</span>${p.note ? `<div class="li-sub warn">${esc(p.note)}</div>` : ''}</span><span class="dim">›</span></button>`).join('')}</div>
    <button class="btn ghost block" id="l-back">← Back</button>
  </div>`;
  show('scr-loc');
  $('#l-back').addEventListener('click', titleScreen);
  $('#l-gps').addEventListener('click', async () => {
    loading('Getting your location…');
    try {
      const c = await getGPS();
      await buildApocalypse(c, null);
    } catch (e) {
      loading(null);
      alert('Could not get your location: ' + e.message + '\nTry searching for an address instead.');
    }
  });
  $('#l-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('#l-q').value.trim();
    if (!q) return;
    $('#l-q').blur();
    $('#l-results').innerHTML = '<div class="muted small">Searching…</div>';
    try {
      const res = await searchPlace(q, $('#l-cc').value);
      $('#l-results').innerHTML = res.length ? res.map((r, i) => `<button class="list-item" data-res="${i}"><span class="li-icon">📍</span><span class="li-main"><span class="li-title">${esc(r.name.split(',')[0])}</span><div class="li-sub">${esc(r.name)}</div></span></button>`).join('') : '<div class="muted small">No results.</div>';
      $('#l-results').onclick = (ev) => {
        const b = ev.target.closest('[data-res]'); if (!b) return;
        const r = res[+b.dataset.res];
        buildApocalypse({ lat: r.lat, lng: r.lng }, r.name.split(',').slice(0, 2).join(','));
      };
    } catch (err) {
      $('#l-results').innerHTML = '<div class="warn small">Search is unavailable (offline?). Try a preset city.</div>';
    }
  });
  $('#scr-loc').addEventListener('click', (e) => {
    const b = e.target.closest('[data-preset]'); if (!b) return;
    const p = PRESETS[+b.dataset.preset];
    buildApocalypse({ lat: p.lat, lng: p.lng }, p.name);
  });
}

async function buildApocalypse(center, name, forceOffline = false) {
  loading('Connecting to map servers…');
  let world;
  if (forceOffline) world = offlineWorld(center);
  else {
    try {
      world = await loadWorld(center, (t) => loading(t));
    } catch (e) {
      console.error(e, e.details);
      loading(null);
      const pick = await choice('📡 No map connection',
        `Couldn't reach the OpenStreetMap servers to load real places for this location.\n\n${(e.details || [e.message]).slice(-4).join('\n')}\n\nCheck your connection and try again. You can also play on a generated map (no real addresses).`,
        [['retry', '↻ Try again', 'primary'], ['offline', 'Play on a generated map', ''], ['back', 'Back', 'ghost']]);
      if (pick === 'retry') return buildApocalypse(center, name);
      if (pick === 'offline') return buildApocalypse(center, name, true);
      return;
    }
  }
  let placeName = name;
  if (!world.offline) {
    try {
      loading('Reading street names…');
      const g = await reverseGeocode(center);
      placeName = [g.area, g.city].filter(Boolean).join(', ') || name;
    } catch { /* keep name */ }
  }
  placeName ||= 'your city';
  let profile = basicProfile(placeName);
  if (!world.offline) profile = await researchCity(center, placeName, world.pois, (t) => loading(t));
  if (profile.city && profile.region) placeName = `${profile.city}, ${profile.region}`;
  applyProfile(profile);
  const seed = newSeed();
  const st = world.stats;
  loading(`Found ${st.places} places, ${st.homes} homes and ${st.streets.toLocaleString()} street points.\nWriting the end of the world…`);
  const apoc = genApocalypse(seed, center, placeName, world.pois, profile);
  const rec = {
    seed, center, placeName, pois: world.pois, houses: world.houses, roadR: world.roadR,
    offline: world.offline, stats: st, apoc, deaths: [], lives: 0, created: Date.now(), profile,
    view3d: !!profile.view3d && !!world.roads,
  };
  saveRoads(seed, world.roads);
  store(K_APOC, rec);
  store(K_SAVE, null);
  await new Promise((r) => setTimeout(r, 700));
  loading(null);
  charScreen(rec);
}

function applyProfile(prof) {
  setLocale(NAME_POOLS[prof?.pool]);
  setCurrency(prof);
}

function saveRoads(seed, raw) {
  app.roads = raw ? { seed, raw } : null;
  if (raw) store(K_ROADS, { seed, raw }); else store(K_ROADS, null);
}

/** Small choice dialog using the shared modal. Resolves with the chosen id. */
function choice(title, text, buttons) {
  return new Promise((resolve) => {
    const m = $('#modal');
    m.className = 'modal';
    $('#modal-card').innerHTML = `<h3>${esc(title)}</h3><p class="small muted">${esc(text)}</p><div class="opts">${buttons.map(([id, label, cls]) => `<button class="btn block ${cls}" data-choice="${id}">${esc(label)}</button>`).join('')}</div>`;
    const onClick = (e) => {
      const b = e.target.closest('[data-choice]'); if (!b) return;
      $('#modal-card').removeEventListener('click', onClick);
      m.classList.add('hidden');
      resolve(b.dataset.choice);
    };
    $('#modal-card').addEventListener('click', onClick);
    m.classList.remove('hidden');
  });
}

// =================================================================== character
function charScreen(rec) {
  applyProfile(rec.profile);
  const st = { mode: 'given', runSeed: newSeed(), custom: { name: '', archetype: 'nurse', traits: [], bonus: {} } };
  const render = () => {
    const r = new RNG(st.runSeed);
    let ch, bonus = {};
    if (st.mode === 'given') ch = genCharacter(r.fork('char'));
    else {
      ch = genCharacter(r.fork('char'), { name: st.custom.name, archetype: st.custom.archetype, traits: st.custom.traits.length === 2 ? st.custom.traits : ['cautious', 'firstaid'] });
      bonus = st.custom.bonus;
    }
    st.ch = ch; st.bonus = bonus;
    const arch = ARCHETYPES[ch.archetype];
    const skills = Object.fromEntries(SKILL_KEYS.map((k) => [k, (arch.skills[k] || 0) + (bonus[k] || 0) + ch.traits.reduce((a, t) => a + (TRAITS[t].fx.skill?.[k] || 0), 0)]));
    const used = Object.values(st.custom.bonus).reduce((a, b) => a + b, 0);
    const money = arch.money + ch.traits.reduce((a, t) => a + (TRAITS[t].fx.money || 0), 0);
    const items = Object.entries(arch.items).map(([k, v]) => `${v} ${RES[k].icon}`).join(' ');

    let h = `<div class="setup scroll">
      <h2>Who are you?</h2>
      <p class="sub">${rec.lives ? `Life #${rec.lives + 1} in this apocalypse. Same outbreak — different people, different stories.` : 'Take the person fate hands you, or make your own.'}</p>
      <div class="seg"><button data-mode="given" class="${st.mode === 'given' ? 'on' : ''}">🎲 Assigned</button><button data-mode="custom" class="${st.mode === 'custom' ? 'on' : ''}">✏️ Create your own</button></div>`;
    if (st.mode === 'custom') {
      h += `<label class="field">Name<input id="c-name" maxlength="28" placeholder="Leave empty for a random name" value="${esc(st.custom.name)}"></label>
        <div class="sec">Occupation</div><div class="arch-grid">${Object.entries(ARCHETYPES).map(([k, a]) => `<button class="arch-btn ${st.custom.archetype === k ? 'on' : ''}" data-arch="${k}"><b>${a.icon} ${a.label}</b><span>${Object.entries(a.skills).map(([s, v]) => `${SKILLS[s].label} ${v}`).join(', ')}</span></button>`).join('')}</div>
        <div class="sec">Traits — pick 2 (${st.custom.traits.length}/2)</div><div class="chips">${Object.entries(TRAITS).map(([k, t]) => `<button class="chip ${st.custom.traits.includes(k) ? 'on' : ''}" data-trait="${k}">${t.label} <span class="${st.custom.traits.includes(k) ? '' : 'dim'}">${t.desc}</span></button>`).join('')}</div>
        <div class="sec">Bonus skill points (${3 - used} left)</div>
        <div class="card">${SKILL_KEYS.map((k) => `<div class="skill-mini" style="padding:4px 0">${SKILLS[k].icon} ${SKILLS[k].label} <span class="stepper" style="margin-left:auto"><button data-bonus="${k}" data-d="-1">−</button><b style="width:18px;text-align:center">${skills[k]}</b><button data-bonus="${k}" data-d="1">+</button></span></div>`).join('')}</div>`;
    }
    h += `<div class="card char-card">
        <div class="char-top"><div class="avatar">${arch.icon}</div><div style="min-width:0"><div class="char-name">${esc(ch.name)}</div><div class="muted small">${esc(arch.label)} · ${ch.age} · ${fmtMoney(money)}${items ? ' · ' + items : ''}${arch.vehicle ? ' · 🚗' : ''}</div></div></div>
        <div class="chips" style="margin-top:10px">${ch.traits.map((t) => `<span class="chip">${esc(TRAITS[t].label)}</span>`).join('')}</div>
        <div class="skill-grid">${SKILL_KEYS.map((k) => `<div class="skill-mini">${SKILLS[k].icon} ${SKILLS[k].label}${pips(Math.max(0, skills[k]))}</div>`).join('')}</div>
        <p class="story">${esc(ch.story)}</p>
      </div>
      <div class="btn-row">${st.mode === 'given' ? '<button class="btn" id="c-reroll">🎲 Someone else</button>' : ''}<button class="btn primary" id="c-go">Play as ${esc(ch.first)} →</button></div>
      <button class="btn ghost block" id="c-back">← Back</button>
    </div>`;
    $('#scr-char').innerHTML = h;
    $('#c-name')?.addEventListener('change', (e) => { st.custom.name = e.target.value; render(); });
  };
  $('#scr-char').onclick = (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.mode) { st.mode = t.dataset.mode; render(); }
    else if (t.dataset.arch) { st.custom.archetype = t.dataset.arch; render(); }
    else if (t.dataset.trait) {
      const k = t.dataset.trait, tr = st.custom.traits;
      if (tr.includes(k)) tr.splice(tr.indexOf(k), 1); else { tr.push(k); if (tr.length > 2) tr.shift(); }
      render();
    } else if (t.dataset.bonus) {
      const k = t.dataset.bonus, d = +t.dataset.d, b = st.custom.bonus;
      const used = Object.values(b).reduce((a, x) => a + x, 0);
      if (d > 0 && used < 3) b[k] = (b[k] || 0) + 1;
      if (d < 0 && b[k]) b[k]--;
      render();
    } else if (t.id === 'c-reroll') { st.runSeed = newSeed(); render(); }
    else if (t.id === 'c-back') titleScreen();
    else if (t.id === 'c-go') {
      if (st.mode === 'custom') st.custom.name = $('#c-name')?.value || st.custom.name;
      beginRun(rec, st);
    }
  };
  render();
  show('scr-char');
}

async function beginRun(rec, st) {
  loading('Moving you into your home…');
  const r = new RNG(st.runSeed).fork('home');
  const all = rec.houses || [];
  const cands = all.filter((h) => h.dist > 150 && h.dist < 950);
  let home, neighbor = null;
  if (cands.length) {
    const withNum = cands.filter((h) => h.address && h.number);
    const pick = r.pick(withNum.length >= 5 ? withNum : cands);
    home = { lat: pick.lat, lng: pick.lng, address: pick.address, street: pick.street, number: pick.number, osmId: pick.id, kind: pick.info?.building };
    neighbor = all.filter((h) => h.id !== pick.id).map((h) => [distM(h, pick), h]).filter(([d]) => d < 150).sort((a, b) => a[0] - b[0])[0]?.[1] || null;
  } else {
    const pos = offset(rec.center, r.range(250, 850), r.range(0, Math.PI * 2));
    home = { ...pos, address: null, street: null, number: null };
  }
  if (!rec.offline && (!home.address || !home.number)) {
    try {
      const g = await reverseGeocode(home);
      if (g.address) Object.assign(home, { address: g.address, street: g.street, number: g.number });
    } catch { /* keep what we have */ }
  }
  if (!rec.offline && neighbor && !neighbor.address) {
    try { const g = await reverseGeocode(neighbor); neighbor = { ...neighbor, address: g.address }; } catch { /* fine */ }
  }
  if (!home.address) {
    home.street = home.street || `${r.pick(LAST)} ${r.pick(['Street', 'Avenue', 'Lane', 'Road'])}`;
    home.number = String(r.int(12, 980));
    home.address = `${home.number} ${home.street}`;
  }
  let ch = st.ch;
  if (st.mode === 'custom' && st.custom.name.trim() && ch.name !== st.custom.name.trim()) {
    ch = genCharacter(new RNG(st.runSeed).fork('char'), { ...st.custom, traits: st.custom.traits.length === 2 ? st.custom.traits : ch.traits });
  }
  const s = createRun({
    apoc: rec.apoc, apocPois: rec.pois, houses: all, home, neighbor, runSeed: st.runSeed, runNumber: rec.lives + 1,
    custom: { character: ch, bonus: st.bonus }, echoes: rec.deaths, profile: rec.profile,
  });
  store(K_SAVE, s);
  loading(null);
  briefing(s, rec);
}

function briefing(s, rec) {
  const spawn = placeById(s, s.spawnId);
  const objs = s.objectives.filter((o) => !o.hidden);
  $('#scr-brief').innerHTML = `<div class="setup scroll">
    <div class="h-display" style="color:var(--amber);font-size:14px">Day 1 · ${hhmm(START_T)}</div>
    <h2>${esc(rec.placeName)}</h2>
    <p class="typewriter" style="margin:0;color:#d9d4c7;line-height:1.55">Something is wrong in ${esc(rec.placeName)}. A few people are sick. Everyone is pretending it's nothing. You don't know how long you have — only that you should get ready.</p>
    <div class="card">
      <div class="small"><b>${esc(s.char.name)}</b> · ${esc(ARCHETYPES[s.char.archetype].label)}</div>
      <div class="small muted" style="margin-top:4px">📍 You start at: <b>${esc(s.spawnId === 'home' ? 'home' : spawn.name)}</b></div>
      <div class="small muted">🏠 Safehouse: <b>${esc(s.home.address)}</b></div>
      ${rec.offline ? '<div class="tiny warn" style="margin-top:6px">⚠️ Generated map — places are not real.</div>' : `<div class="tiny dim" style="margin-top:6px">🛰️ Real map: ${rec.stats?.places || rec.pois.length} places · ${rec.stats?.homes || 0} homes · ${rec.stats?.streets ? 'every street mapped' : 'no street data'}</div>`}
    </div>
    ${dossierHTML(rec)}
    <div class="card"><div class="sec" style="margin-top:0">Objectives</div>${objs.map((o) => `<div class="brief-obj"><span class="ico">${o.icon}</span><div><b class="small">${esc(o.title)}</b> <span class="tiny dim">${o.kind}</span><div class="tiny muted">${esc(o.desc)}</div></div></div>`).join('')}</div>
    <div class="card small muted">
      <b style="color:var(--text)">How to play</b><br>
      • Tap places on the map to queue tasks. Open <b>📋 Plan</b> to reorder your day.<br>
      • Time runs in real time — use ⏸ / 1× … 40× at the top.<br>
      • <b>📓 Journal</b>: stats, skills, diary and lore. <b>🏠 Safehouse</b>: build, repair, patrol.<br>
      • When you die, try again: same apocalypse, a new life — and your old one leaves something behind.
    </div>
    <button class="btn primary block" id="b-go">Begin</button>
  </div>`;
  show('scr-brief');
  $('#b-go').addEventListener('click', () => startGame(s));
}

function dossierHTML(rec) {
  const p = rec.profile;
  if (!p || (!p.summary && !p.facts?.length)) return '';
  const summary = p.summary ? p.summary.split('. ').slice(0, 3).join('. ').replace(/\.?$/, '.') : '';
  return `<div class="card dossier"><div class="sec" style="margin-top:0">City dossier — ${esc(p.city || rec.placeName)}${p.country ? ', ' + esc(p.country) : ''}</div>
    ${summary ? `<p>${esc(summary)}</p>` : ''}
    ${p.facts?.length ? `<ul>${p.facts.slice(0, 7).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    <div class="tiny dim" style="margin-top:6px">Outbreak tuned to the city: spread ×${(rec.apoc.intensity || 1).toFixed(2)}, emergency response ×${(rec.apoc.response || 1).toFixed(2)}${p.currency ? ` · prices in ${esc(p.currency)}` : ''}${p.sources?.length ? ` · sources: ${esc(p.sources.join(', '))}` : ''}</div>
    ${rec.view3d ? '<div class="tiny warn" style="margin-top:4px">🏙️ This city plays in full 3D: buildings, traffic, people and lights.</div>' : ''}
  </div>`;
}

// =================================================================== game
async function startGame(s) {
  const rec = store(K_APOC);
  app.offline = !!rec?.offline;
  applyProfile(rec?.profile);
  await ensureRoads(rec);
  app.s = s;
  if (app.map) { app.map.destroy(); app.map = null; }
  cancelAnimationFrame(app.raf);
  app.city = null;
  $('#map').className = '';
  let use3d = !!rec?.view3d && !!getRoads() && webglAvailable();
  if (use3d) {
    try {
      loading('Loading the 3D engine…');
      await loadMapLibre();
      const feats = await ensureBuildings(rec);
      show('scr-game');
      $('#map').classList.add('mode3d');
      const lamps = makeLamps(getRoads(), rec.center, 1800);
      app.map = new GameMap3D($('#map'), s, { onPlace: (id) => app.ui.openSheet('place', id), buildings: feats, lamps });
      app.city = new CityLife(getRoads(), s, { pois: s.pois, taxiShare: rec.profile?.cc === 'co' ? 0.35 : 0.08 });
      cityLoop();
    } catch (e) {
      console.error('3D failed, falling back to 2D', e);
      use3d = false;
    }
    loading(null);
  }
  show('scr-game');
  if (!use3d) app.map = new GameMap($('#map'), s, { onPlace: (id) => app.ui.openSheet('place', id) });
  if (!app.ui) app.ui = new GameUI(app);
  app.ui.closeSheet();
  const note = $('#offline-note');
  const msg = app.offline ? '⚠️ Offline map — generated places' : !getRoads() ? '⚠️ Street data unavailable — straight-line travel' : '';
  note.classList.toggle('hidden', !msg);
  note.innerHTML = msg ? `<span class="chip">${msg}</span>` : '';
  app.map.update(s);
  app.ui.renderHUD();
  requestAnimationFrame(() => app.map.invalidate());
  loop();
}

async function ensureBuildings(rec) {
  if (app.buildings?.seed === rec.seed) return app.buildings.feats;
  const R = getRoads();
  let real = [];
  try {
    const j = await loadBuildingFootprints(rec.center, 1500, (t) => loading(t));
    real = parseBuildings(j, rec.center);
  } catch (e) { console.warn('building footprints unavailable', e); }
  loading(`Raising the city: ${real.length.toLocaleString()} mapped buildings, filling the gaps along the streets…`);
  await new Promise((r) => setTimeout(r, 30));
  const gen = infillBuildings(R, real, rec.center, 1500, rec.pois, Math.max(1500, 9000 - real.length));
  const feats = real.concat(gen);
  app.buildings = { seed: rec.seed, feats, real: real.length, gen: gen.length };
  return feats;
}

/** Animation loop for the 3D city's people and traffic (~20 fps). */
function cityLoop() {
  let last = performance.now(), acc = 0, blinkT = 0, blink = false;
  const frame = (now) => {
    app.raf = requestAnimationFrame(frame);
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    acc += dt; blinkT += dt;
    if (acc < 0.05) return;
    const s = app.s;
    if (!s || !app.city || !app.map?.ready) { acc = 0; return; }
    const running = !s.paused && !app.ui?.modalEv && !s.events.length && !s.over;
    const mul = running ? Math.max(0.4, Math.min(2.5, Math.sqrt(s.speed / 4))) : 0;
    if (blinkT > 0.35) { blinkT = 0; blink = !blink; }
    app.city.update(acc, s, mul, app.map.cameraCenter());
    app.map.renderAgents(app.city, blink);
    acc = 0;
  };
  app.raf = requestAnimationFrame(frame);
}

async function ensureRoads(rec) {
  setRoads(null);
  if (!rec || rec.offline) return;
  let raw = app.roads?.seed === rec.seed ? app.roads.raw : null;
  if (!raw) { const saved = store(K_ROADS); if (saved?.seed === rec.seed) raw = saved.raw; }
  if (!raw && rec.roadR) {
    try {
      loading('Re-mapping streets…');
      raw = await loadRoads(rec.center, rec.roadR, (t) => loading(t));
      saveRoads(rec.seed, raw);
    } catch (e) { console.warn('roads unavailable', e); }
    loading(null);
  }
  if (raw && raw.lat.length) { app.roads = { seed: rec.seed, raw }; setRoads(new Roads(raw)); }
}

function loop() {
  clearInterval(app.timer);
  let last = performance.now(), acc = 0, mapT = 0, sheetT = 0, saveT = 0;
  app.timer = setInterval(() => {
    const s = app.s; if (!s) return;
    const now = performance.now();
    const dt = Math.min(1, (now - last) / 1000);
    last = now;
    const ui = app.ui;
    if (!s.paused && !ui.modalEv && !s.events.length && !s.over) {
      let rate = s.speed;
      if (s.player.sleeping || s.player.collapseLeft > 0) rate = Math.min(120, rate * 4);
      acc += dt * rate;
      let n = Math.min(400, Math.floor(acc));
      acc -= n;
      while (n-- > 0) {
        step(s);
        if (s.events.length || s.over) { acc = 0; break; }
      }
    }
    ui.renderHUD();
    ui.pumpToasts();
    ui.pumpEvents();
    mapT += dt; sheetT += dt; saveT += dt;
    if (mapT > 0.25) { mapT = 0; app.map.update(s); }
    if (sheetT > 1) { sheetT = 0; ui.renderSheet(); }
    if (saveT > 15) { saveT = 0; app.save(); }
    if (s.over && !ui.modalEv && !s.events.length) endRun(s);
  }, 100);
}

function endRun(s) {
  clearInterval(app.timer);
  cancelAnimationFrame(app.raf);
  const rec = store(K_APOC);
  if (rec && rec.seed === s.apoc.seed) {
    rec.lives = (rec.lives || 0) + (s.over.win ? 0 : 1);
    if (!s.over.win) {
      let best = null, bd = Infinity;
      for (const p of s.pois) { if (p.cat === 'neighbor') continue; const d = distM(p, s.player); if (d < bd) { bd = d; best = p; } }
      rec.deaths.push({
        id: 'e' + s.run.seed, name: s.char.name, archetype: s.char.archetype, day: dayOf(s.t),
        poiId: best?.id, lat: s.player.lat, lng: s.player.lng, last: s.over.last,
      });
      rec.deaths = rec.deaths.slice(-8);
    }
    store(K_APOC, rec);
  }
  store(K_SAVE, null);
  const win = s.over.win;
  const near = (() => { let b = null, bd = Infinity; for (const p of s.pois) { const d = distM(p, s.player); if (d < bd) { bd = d; b = p; } } return bd < 400 ? b : null; })();
  const where = s.player.loc === 'home' ? 'at the safehouse' : near ? `near ${near.name}` : 'in the streets';
  const cause = { 'the infected': 'Torn apart by the infected', infection: 'Turned — the bite won', starvation: 'Starved', 'a night attack': 'Overrun in the night', wounds: 'Bled out', 'missing medication': 'Without medication' }[s.over.cause] || 'Died';
  const done = s.objectives.filter((o) => o.status === 'done').length;
  const days = ((s.t - START_T) / 1440).toFixed(1);
  $('#scr-end').innerHTML = `<div class="setup scroll">
    <div class="end-hero ${win ? 'win' : 'dead'}"><h1>${win ? 'EVACUATED' : 'YOU DIED'}</h1>
      <p class="typewriter muted">${win ? `${esc(s.char.name)} climbs aboard as the rotors scream. ${s.allies.length ? `${s.allies.length} survivor${s.allies.length > 1 ? 's' : ''} with you.` : 'Alone, but alive.'}` : `${cause} ${where}. Day ${dayOf(s.t)}, ${hhmm(s.t)}.`}</p></div>
    <div class="stat-grid">
      <div><b>${days}</b>days</div><div><b>${s.player.level}</b>level</div><div><b>${s.stats.kills}</b>kills</div>
      <div><b>${done}/${s.objectives.length}</b>objectives</div><div><b>${s.allies.length}</b>allies</div><div><b>${score(s)}</b>score</div>
    </div>
    <div class="card"><div class="small"><b>${esc(s.char.name)}</b> · ${esc(ARCHETYPES[s.char.archetype].label)}</div><p class="story">${esc(s.journal[0]?.text || s.char.story)}</p></div>
    ${win ? '' : `<p class="small muted" style="margin:0">The ${esc(s.apoc.pathogen.name)} will happen again, the same way. Next time you'll be someone else — and ${esc(s.char.first)}'s notebook will be waiting.</p>`}
    <button class="btn primary block" id="e-retry">↻ Try again — same apocalypse, new life</button>
    <button class="btn block" id="e-new">☣️ New apocalypse</button>
    <button class="btn ghost block" id="e-title">Title screen</button>
  </div>`;
  show('scr-end');
  $('#e-retry').addEventListener('click', () => charScreen(store(K_APOC)));
  $('#e-new').addEventListener('click', locationScreen);
  $('#e-title').addEventListener('click', titleScreen);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && app.s && !app.s.over) { app.s.paused = true; app.save(); }
});
window.addEventListener('pagehide', () => app.save());

titleScreen();
