// Core simulation. One step = one in-game minute. State is plain JSON so it
// can be saved to localStorage and resumed.
import { RNG } from './rng.js';
import {
  ACTIONS, ARCHETYPES, TRAITS, SKILL_KEYS, SKILL_MAX, STRUCTS, CATS, CAT_STOCK, CAT_DANGER, RES,
} from './data.js';
import {
  DAY, START_T, at, hhmm, dayOf, genCharacter, genNPCs, neighborPoi, poiStory,
  journalEntry, encounterText, echoNote, knockStory, localFirst, ROLES,
} from './lore.js';
import { distM, offset } from './world.js';
import { cumulative, pointAt, metersFast } from './roads.js';
import { money } from './util.js';
import { morning, directorTick } from './director.js';

const STREET_FACTOR = 1.3; // only used when no street network is loaded

// The street network lives outside the saved state (it is large).
let ROADS = null;
export function setRoads(r) { ROADS = r; }
export function getRoads() { return ROADS; }

// ======================================================= creation

export function createRun({ apoc, apocPois, houses = [], home, neighbor, runSeed, runNumber, custom, echoes, profile }) {
  const r = new RNG(runSeed);
  const npoi = neighbor
    ? { ...neighbor, id: 'home-n', cat: 'neighbor', name: `Neighbor · ${neighbor.address ? neighbor.address.split(',')[0] : 'next door'}` }
    : neighborPoi(home);
  const homeIds = new Set([home.osmId, neighbor?.id].filter(Boolean));
  const pois = [
    ...apocPois.map((p) => ({ ...p })),
    ...houses.filter((h) => !homeIds.has(h.id)).map((h) => ({ ...h })),
    npoi,
  ];
  const ch = custom?.character || genCharacter(r.fork('char'), custom);
  const arch = ARCHETYPES[ch.archetype];

  const skills = Object.fromEntries(SKILL_KEYS.map((k) => [k, 0]));
  for (const [k, v] of Object.entries(arch.skills)) skills[k] += v;
  const inv = { food: 3, meds: 1, materials: 0, fuel: 0, ammo: 0 };
  for (const [k, v] of Object.entries(arch.items || {})) inv[k] += v;
  let money = arch.money;
  let morale = 70;
  for (const tk of ch.traits) {
    const fx = TRAITS[tk]?.fx || {};
    for (const [k, v] of Object.entries(fx.skill || {})) skills[k] += v;
    for (const [k, v] of Object.entries(fx.items || {})) inv[k] += v;
    if (fx.money) money += fx.money;
    if (fx.morale) morale += fx.morale;
  }
  for (const [k, v] of Object.entries(custom?.bonus || {})) skills[k] += v;
  for (const k of SKILL_KEYS) skills[k] = Math.max(0, Math.min(SKILL_MAX, skills[k]));

  // Spawn: at work if a matching place exists, else at home.
  const workCands = pois.filter((p) => arch.work.includes(p.cat));
  const spawnPoi = workCands.length && r.chance(0.8) ? r.pick(workCands) : null;

  const s = {
    v: 1,
    apoc, pois, home: {
      lat: home.lat, lng: home.lng, address: home.address, street: home.street, number: home.number,
      structs: { barricade: { lvl: 0, hp: 100 }, alarm: { lvl: 0 }, generator: { lvl: 0 }, water: { lvl: 0 }, infirmary: { lvl: 0 } },
      patrolT: -9999,
    },
    run: { seed: runSeed, number: runNumber, startedAt: Date.now() },
    rngS: r.fork('sim').s,
    t: START_T, speed: 4, paused: false,
    char: ch,
    player: {
      lat: spawnPoi ? spawnPoi.lat : home.lat, lng: spawnPoi ? spawnPoi.lng : home.lng,
      loc: spawnPoi ? spawnPoi.id : 'home',
      health: 100, energy: 85, morale: Math.min(100, morale), money,
      skills, xp: 0, level: 1, points: 1, infectedT: null, sleeping: false,
      vehicle: arch.vehicle, travelMode: arch.vehicle ? 'car' : 'foot', trainCount: 0, alive: true,
    },
    spawnId: spawnPoi ? spawnPoi.id : 'home',
    inv,
    npcs: [], allies: [],
    queue: [], cur: null, nextTaskId: 1,
    objectives: [],
    log: [], journal: [], lore: [],
    zombies: [],
    stock: {},
    counts: {},
    flags: {},
    day: { places: [], bought: [], fights: 0, built: false, newsTitle: null },
    newsIdx: 0,
    events: [], toasts: [],
    echoes: echoes || [],
    stats: { kills: 0, scavenges: 0, encounters: 0, bites: 0 },
    over: null,
  };
  s.npcs = genNPCs(r.fork('npcs'), ch, pois, 'home', s.spawnId);
  for (const p of pois) s.stock[p.id] = { ...(CAT_STOCK[p.cat] || {}) };
  s.objectives = genObjectives(r.fork('obj'), s);

  addLore(s, 'You', ch.story, 'char');
  const fam = s.npcs.find((n) => n.family);
  if (fam) addLore(s, `${fam.first} (${fam.rel})`, fam.story, 'npc');
  log(s, spawnPoi ? `You start the day at ${spawnPoi.name}.` : 'You wake up at home.', 'info');
  s.profile = profile ? { city: profile.city, country: profile.country, media: profile.media, policeName: profile.policeName, military: profile.military } : {};
  s.flags.power = 1;
  morning(s);
  s.events = s.events.filter((e) => !/new objectives/.test(e.title)); // the briefing already lists them
  return s;
}

function genObjectives(r, s) {
  const objs = [];
  const P = (cat) => s.pois.filter((p) => p.cat === cat);
  const apoc = s.apoc;
  const add = (o) => objs.push({ status: 'open', hidden: false, ...o, id: 'o' + objs.length });
  const fam = s.npcs.find((n) => n.family);
  const famPoi = s.pois.find((p) => p.id === fam.poiId);

  add({ kind: 'main', icon: '👪', title: `Bring ${fam.first} home`, desc: `Your ${fam.rel} is at ${famPoi.name}. Talk to them and bring them to the safehouse. After Zero Hour this gets much harder — and after Day 6 it is too late.`, place: famPoi.id, check: { type: 'ally', npc: fam.id }, deadline: at(6, 23, 59), reward: { xp: 90, morale: 20 }, failMorale: 35 });
  add({ kind: 'main', icon: '🥫', title: 'Stock up on food', desc: 'Have at least 15 food in the safehouse before things fall apart.', check: { type: 'have', res: 'food', n: 15 }, deadline: 'outbreak', reward: { xp: 50 } });
  add({ kind: 'main', icon: '🚪', title: 'Fortify the safehouse', desc: 'Build barricades (level 1) at home. You will need materials from a hardware store.', check: { type: 'struct', key: 'barricade', lvl: 1 }, deadline: 'outbreak', reward: { xp: 60, morale: 10 } });
  const ph = r.pick(P('pharmacy'));
  if (ph) {
    const who = r.chance(0.5) ? 'your' : `${fam.first}'s`;
    add({ kind: 'main', icon: '📄', title: `Fill ${who} prescription`, desc: `${who[0].toUpperCase() + who.slice(1)} heart medication is ready at ${ph.name}. Pick it up before the pharmacies close for good.`, place: ph.id, check: { type: 'act', act: 'fill_rx', place: ph.id }, deadline: 'outbreak', reward: { xp: 40, items: { meds: 2 } }, failMorale: 15, failHealth: who === 'your' ? 15 : 0 });
  }
  const evac = s.pois.find((p) => p.id === apoc.evacId);
  add({ kind: 'main', icon: '🚁', title: 'Make the evacuation', desc: `Reach ${evac.name} on Day 10 between 12:00 and 14:00 and board the helicopter.`, place: evac.id, check: { type: 'flag', flag: 'evacuated' }, hidden: true, tag: 'evac', reward: { xp: 200 } });

  const side = [];
  const origin = s.pois.find((p) => p.id === apoc.originId);
  if (origin && ['hospital', 'clinic'].includes(origin.cat)) side.push({ icon: '🔍', title: 'The fever ward', desc: `Something is happening at ${origin.name}. Find out what — and when it gets worse.`, place: origin.id, check: { type: 'act', act: 'investigate', place: origin.id }, deadline: 'outbreak', reward: { xp: 45 } });
  const pol = s.pois.find((p) => p.id === apoc.policeId) || P('fire')[0];
  if (pol) side.push({ icon: '📻', title: 'Quarantine rumors', desc: `People say the authorities have a plan. Ask around at ${pol.name}.`, place: pol.id, check: { type: 'act', act: 'rumors', place: pol.id }, deadline: 'outbreak', reward: { xp: 35, items: { ammo: 6 } } });
  const bank = r.pick(P('bank'));
  if (bank) side.push({ icon: '💵', title: 'Empty the savings account', desc: `Withdraw your savings at ${bank.name} before the banks lock down.`, place: bank.id, check: { type: 'act', act: 'withdraw', place: bank.id }, deadline: 'outbreak', reward: { xp: 20 } });
  const hw = r.pick(P('hardware'));
  if (hw) side.push({ icon: '🔌', title: 'Get a generator', desc: `${hw.name} has generators in stock — for now. Power means light, radio and morale.`, place: hw.id, check: { type: 'struct', key: 'generator', lvl: 1 }, reward: { xp: 40, morale: 10 } });
  const nb = s.npcs.find((n) => n.neighbor);
  if (nb) side.push({ icon: '🏡', title: `Check on ${nb.first}`, desc: `Your neighbor ${nb.name} lives alone. Talk to them, maybe convince them to stick with you.`, place: nb.poiId, check: { type: 'ally', npc: nb.id }, reward: { xp: 45 } });
  const st = s.npcs.find((n) => n.rel === 'stranger');
  if (st) side.push({ icon: '🤝', title: `The watcher at ${s.pois.find((p) => p.id === st.poiId)?.name}`, desc: `Someone named ${st.first} keeps watching the street. Find out what they know.`, place: st.poiId, check: { type: 'met', npc: st.id }, reward: { xp: 30 } });
  const park = r.pick(P('park').concat(P('stadium')));
  if (park) side.push({ icon: '🏃', title: 'Get in shape', desc: `Train twice at ${park.name}. Your legs will matter soon.`, place: park.id, check: { type: 'count', key: 'train', n: 2 }, reward: { xp: 30, skill: { fitness: 1 } } });

  for (const o of r.pickN(side, Math.min(5, side.length))) add({ kind: 'side', ...o });

  // A previous life in this same apocalypse left something behind.
  if (s.echoes.length) {
    const e = r.pick(s.echoes);
    const p = s.pois.find((x) => x.id === e.poiId) || nearestPoi(s, e);
    if (p) add({ kind: 'side', icon: '📓', title: `${e.name.split(' ')[0]}'s notebook`, desc: `In another life, ${e.name} died near ${p.name} on Day ${e.day}. After Zero Hour, scavenge there to find what they left.`, place: p.id, check: { type: 'flag', flag: 'echo_' + e.id }, reward: { xp: 50, items: { meds: 2, ammo: 6, food: 4 } }, echo: e.id });
  }
  return objs;
}

function nearestPoi(s, pt) {
  let best = null, bd = Infinity;
  for (const p of s.pois) { const d = distM(p, pt); if (d < bd) { bd = d; best = p; } }
  return best;
}

// ======================================================= helpers

const rng = (s) => {
  const r = new RNG(s.rngS);
  return { next() { const v = r.next(); s.rngS = r.s; return v; } };
};
const R = (s) => {
  const r = rng(s);
  return {
    next: r.next,
    int: (a, b) => a + Math.floor(r.next() * (b - a + 1)),
    range: (a, b) => a + r.next() * (b - a),
    chance: (p) => r.next() < p,
    pick: (arr) => arr[Math.floor(r.next() * arr.length)],
  };
};

export const isPost = (s) => s.t >= s.apoc.outbreakT;
export const isNight = (t) => { const h = (t % DAY) / 60; return h >= 21 || h < 6; };
export const sk = (s, k) => s.player.skills[k] || 0;
const hasTrait = (s, k) => s.char.traits.includes(k);
const traitFx = (s, key) => s.char.traits.reduce((a, t) => a + (TRAITS[t]?.fx?.[key] || 0), 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function placeById(s, id) {
  if (id === 'home') return { id: 'home', cat: 'home', name: 'Safehouse', lat: s.home.lat, lng: s.home.lng, address: s.home.address };
  return s.pois.find((p) => p.id === id);
}

export function log(s, text, kind = 'info') {
  s.log.push({ t: s.t, text, kind });
  if (s.log.length > 250) s.log.shift();
}
function toast(s, text, kind = 'info') { s.toasts.push({ text, kind }); }
function event(s, ev) { s.events.push(ev); }
export function gameEvent(s, ev) { event(s, ev); }
export function addLoreEntry(s, title, text) { addLore(s, title, text, 'news'); }
function addLore(s, title, text, kind = 'place', key = null) {
  if (key && s.lore.some((l) => l.key === key)) return false;
  s.lore.unshift({ t: s.t, title, text, kind, key });
  return true;
}

export function xpNeed(level) { return 60 + level * 45; }
export function addXP(s, n) {
  let mult = 1 + traitFx(s, 'xp');
  if (s.player.morale < 20) mult *= 0.7; else if (s.player.morale > 75) mult *= 1.1;
  const p = s.player;
  p.xp += Math.round(n * mult);
  while (p.xp >= xpNeed(p.level)) {
    p.xp -= xpNeed(p.level);
    p.level++;
    p.points += 2;
    p.health = Math.min(100, p.health + 10);
    toast(s, `⭐ Level ${p.level}! +2 skill points`, 'good');
    log(s, `Reached level ${p.level}. +2 skill points.`, 'good');
  }
}
export function skillCost(cur) { return cur >= 5 ? 2 : 1; }
export function upgradeSkill(s, k) {
  const cur = s.player.skills[k];
  const c = skillCost(cur);
  if (cur >= SKILL_MAX || s.player.points < c) return false;
  s.player.points -= c;
  s.player.skills[k] = cur + 1;
  return true;
}

function changeMorale(s, d) {
  const floor = traitFx(s, 'moraleFloor');
  s.player.morale = clamp(s.player.morale + d, floor, 100);
}
function hurt(s, d, cause) {
  s.player.health = clamp(s.player.health - d, 0, 100);
  if (s.player.health <= 0) die(s, cause);
}

function priceMult(s) {
  return (s.flags.prices ? 1.5 : 1) * (1 - sk(s, 'charisma') * 0.04);
}
export function actionCost(s, actId, task) {
  const a = ACTIONS[actId];
  let cost = { ...(a.cost || {}) };
  if (actId === 'upgrade' && task?.struct) {
    const st = s.home.structs[task.struct];
    const lv = STRUCTS[task.struct].levels[st.lvl];
    cost = lv ? { ...lv.cost } : {};
    if (cost.materials && sk(s, 'mechanics') >= 4) cost.materials = Math.max(1, cost.materials - 1);
  }
  if (cost.money) cost.money = Math.round(cost.money * priceMult(s));
  return cost;
}
export function canAfford(s, cost) {
  for (const [k, v] of Object.entries(cost)) {
    if (k === 'money') { if (s.player.money < v) return false; }
    else if ((s.inv[k] || 0) < v) return false;
  }
  return true;
}
function pay(s, cost) {
  for (const [k, v] of Object.entries(cost)) {
    if (k === 'money') s.player.money -= v; else s.inv[k] -= v;
  }
}
export function costText(cost) {
  return Object.entries(cost).map(([k, v]) => (k === 'money' ? money(v) : `${v} ${RES[k]?.icon || k}`)).join(' ');
}

export function actionDur(s, actId, task) {
  const a = ACTIONS[actId];
  let d = a.dur;
  if (actId === 'sleep') {
    const tod = s.t % DAY;
    const wake = 7 * 60;
    d = tod < wake ? wake - tod : DAY - tod + wake;
    return Math.max(60, d);
  }
  if (actId === 'upgrade' && task?.struct) {
    const st = s.home.structs[task.struct];
    d = STRUCTS[task.struct].levels[st.lvl]?.dur || 60;
  }
  if (['upgrade', 'maintain'].includes(actId)) d *= 1 - sk(s, 'mechanics') * 0.06;
  if (a.loot || ['forage', 'survivors'].includes(actId)) d *= 1 - sk(s, 'scavenging') * 0.04;
  if (!['sleep', 'nap'].includes(actId)) {
    if (s.player.morale < 20) d *= 1.25;
    if (s.player.energy < 10) d *= 1.3;
  }
  return Math.max(5, Math.round(d));
}

export function travelSpeed(s) {
  const p = s.player;
  if (p.travelMode === 'car' && p.vehicle && (!isPost(s) || s.inv.fuel > 0)) return (isPost(s) ? 260 : 420) * (s.t < (s.flags.roadblockUntil || 0) ? 0.55 : 1);
  let v = 72 * (1 + sk(s, 'fitness') * 0.06);
  if (p.energy < 15) v *= 0.7;
  return v;
}
const drivingNow = (s) => s.player.travelMode === 'car' && s.player.vehicle && (!isPost(s) || s.inv.fuel > 0);

/** Route along real streets (or a straight line if no street data). */
export function routeFor(s, from, to) {
  if (ROADS) {
    const r = ROADS.route(from, to, drivingNow(s));
    if (r) return r;
  }
  return { pts: [[from.lat, from.lng], [to.lat, to.lng]], dist: distM(from, to) * STREET_FACTOR, straight: true };
}
export function travelMins(s, from, to) {
  if (distM(from, to) < 20) return 0;
  const d = routeFor(s, from, to).dist;
  return d < 20 ? 0 : Math.ceil(d / travelSpeed(s));
}

/** Which actions are possible at a place right now, and why not. */
export function placeActions(s, placeId) {
  const place = placeById(s, placeId);
  if (!place) return [];
  const post = isPost(s);
  const out = [];
  for (const [id, a] of Object.entries(ACTIONS)) {
    if (a.at === 'npc' || id === 'go_home' || id === 'upgrade') continue;
    if (place.id === 'home' ? a.at !== 'home' : a.at === 'home') continue;
    if (place.id !== 'home') {
      if (id === 'evacuate') { if (place.id !== s.apoc.evacId || !(s.flags.knowsEvac || s.newsIdx > 9)) continue; }
      else if (a.at !== '*' && !a.at.includes(place.cat)) continue;
    }
    if (a.when === 'pre' && post) continue;
    if (a.when === 'post' && !post) continue;
    if (a.objectiveOnly && !s.objectives.some((o) => o.check.act === id && o.check.place === place.id && o.status === 'open')) continue;
    out.push({ id, ...a, why: whyNot(s, id, place) });
  }
  return out;
}

function whyNot(s, id, place) {
  if (id === 'withdraw' && s.flags.banks) return 'Banks are frozen';
  if (id === 'withdraw' && s.flags.withdrawDay === dayOf(s.t)) return 'Daily limit reached';
  if (id === 'buy_generator' && s.home.structs.generator.lvl) return 'Already have one';
  if (id === 'radio' && isPost(s) && !(s.home.structs.generator.lvl && s.inv.fuel > 0)) return 'Needs generator + fuel';
  if (id === 'treat' && s.inv.meds < 1) return 'No meds';
  if (id === 'maintain' && !s.home.structs.barricade.lvl) return 'No barricades yet';
  if (id === 'evacuate' && (s.t < s.apoc.evacT - 120 || s.t > s.apoc.evacEnd)) return s.t > s.apoc.evacEnd ? 'They left' : 'Not yet (Day 10, 12:00)';
  return null;
}

// ======================================================= queue

export function makeTask(s, act, place, extra = {}) {
  const a = ACTIONS[act];
  const pl = placeById(s, place);
  let label = a.label;
  if (extra.npc) {
    const n = s.npcs.find((x) => x.id === extra.npc);
    const who = n && n.status === 'unmet' && !n.family && !n.neighbor ? 'a stranger' : n?.first;
    label = `${a.label === 'Talk' ? 'Talk to' : a.label + ':'} ${who}`;
  }
  if (extra.struct) label = `Build ${STRUCTS[extra.struct].label} L${s.home.structs[extra.struct].lvl + 1}`;
  return { id: s.nextTaskId++, act, place, label, icon: a.icon, placeName: pl?.name || '', ...extra };
}
export function enqueue(s, task, front = false) {
  if (front) s.queue.unshift(task); else s.queue.push(task);
}
export function removeTask(s, id) { s.queue = s.queue.filter((t) => t.id !== id); }
export function moveTask(s, id, dir) {
  const i = s.queue.findIndex((t) => t.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= s.queue.length) return;
  [s.queue[i], s.queue[j]] = [s.queue[j], s.queue[i]];
}
export function cancelCurrent(s) {
  if (!s.cur) return;
  const c = s.cur;
  s.cur = null;
  s.player.sleeping = false;
  if (c.phase === 'travel') s.player.loc = null;
  log(s, `Stopped: ${c.label}.`, 'info');
}

/** Estimated start/end of every planned task ("order of the day"). */
export function planETA(s) {
  let t = s.t;
  let pos = { lat: s.player.lat, lng: s.player.lng };
  const out = [];
  if (s.cur) {
    if (s.cur.phase === 'travel') t += s.cur.travelTotal - s.cur.travelDone;
    t += s.cur.phase === 'work' ? s.cur.workLeft : actionDur(s, s.cur.act, s.cur);
    const pl = placeById(s, s.cur.place);
    if (pl) pos = pl;
    out.push({ id: s.cur.id, start: s.t, end: t });
  }
  for (const task of s.queue) {
    const pl = placeById(s, task.place);
    const start = t;
    if (pl) { t += travelMins(s, pos, pl); pos = pl; }
    if (task.act === 'sleep') {
      const tod = t % DAY;
      t += tod < 420 ? 420 - tod : DAY - tod + 420;
    } else t += ACTIONS[task.act].dur ? actionDur(s, task.act, task) : 0;
    out.push({ id: task.id, start, end: t, travel: pl ? null : 0 });
  }
  return out;
}

// ======================================================= simulation

export function step(s) {
  if (s.over) return;
  s.t += 1;
  scheduled(s);
  needs(s);
  if (s.over) return;
  if (s.player.collapseLeft > 0) {
    s.player.collapseLeft--;
    s.player.sleeping = true;
    if (s.player.collapseLeft === 0) { s.player.sleeping = false; log(s, 'You come to, groggy.', 'warn'); }
  } else runTask(s);
  if (isPost(s)) zombiesStep(s);
  if (s.player.health <= 0 && !s.over) die(s, 'wounds');
}

function scheduled(s) {
  const tod = s.t % DAY;
  const day = dayOf(s.t);
  // news
  while (s.newsIdx < s.apoc.news.length && s.apoc.news[s.newsIdx].t <= s.t) {
    const n = s.apoc.news[s.newsIdx++];
    handleNews(s, n);
  }
  if (tod === 7 * 60) { dailyMorning(s); morning(s); }
  directorTick(s);
  if (tod === 8 * 60 || tod === 13 * 60 || tod === 19 * 60) meal(s, tod === 13 * 60);
  if (tod === 2 * 60 && isPost(s) && s.t - s.apoc.outbreakT > 240) nightAttack(s);
  if (tod === 0 && s.t > START_T) dayEnd(s, day - 1);
  if (tod % 60 === 0) checkObjectives(s);
  // pre-outbreak omen: the sick turn early near the origin
  if (!isPost(s) && s.apoc.outbreakT - s.t < 600 && s.apoc.outbreakT - s.t > 0 && s.cur?.phase === 'travel') {
    const o = placeById(s, s.apoc.originId);
    if (o && distM(o, s.player) < 900 && R(s).chance(0.004)) startEncounter(s, 1, 'the street', true);
  }
}

function handleNews(s, n) {
  s.day.newsTitle = n.title;
  addLore(s, `📰 Day ${dayOf(n.t)}, ${hhmm(n.t)} — ${n.title}`, n.text, 'news', 'news' + n.t);
  if (n.effect === 'prices') s.flags.prices = true;
  if (n.effect === 'banks') s.flags.banks = true;
  if (n.effect === 'outbreak') return outbreak(s, n);
  if (n.effect === 'evac') {
    s.flags.knowsEvac = true;
    revealEvac(s);
    event(s, { kind: 'news', title: '🚁 ' + n.title, text: n.text + (isPost(s) && !s.home.structs.generator.lvl ? ' (A helicopter scattered leaflets across the rooftops.)' : '') });
    return;
  }
  if (n.title === 'ZERO HOUR') return;
  if (isPost(s)) { changeMorale(s, -4); }
  event(s, { kind: 'news', title: '📰 ' + n.title, text: n.text });
}

function revealEvac(s) {
  const o = s.objectives.find((x) => x.tag === 'evac');
  if (o && o.hidden) { o.hidden = false; toast(s, '🎯 New objective: Make the evacuation', 'good'); }
}

function outbreak(s, n) {
  s.flags.outbreak = true;
  s.flags.power = Math.min(s.flags.power ?? 1, 0.85);
  const lost = s.player.money;
  s.player.money = 0;
  // fail objectives that had to be done before Zero Hour
  for (const o of s.objectives) if (o.status === 'open' && o.deadline === 'outbreak') failObjective(s, o);
  // queued tasks that no longer make sense
  const before = s.queue.length;
  s.queue = s.queue.filter((t) => ACTIONS[t.act].when !== 'pre');
  if (s.cur && ACTIONS[s.cur.act].when === 'pre') { s.cur = null; }
  spawnZombies(s, true);
  // NPCs who were never reached may not survive.
  const r = R(s);
  for (const npc of s.npcs) {
    if (npc.status !== 'ally' && !npc.family && r.chance(0.3)) npc.status = 'dead';
  }
  const where = s.player.loc === 'home' ? 'You are at the safehouse.' : 'You are not at home. Get back — now.';
  event(s, {
    kind: 'outbreak', title: '☣️ ZERO HOUR',
    text: `${n.text}\n\n${where}${lost ? ` Your ${money(lost)} is worthless now.` : ''}${before !== s.queue.length ? ' Some plans no longer make sense and were dropped.' : ''}`,
  });
  log(s, 'ZERO HOUR. The outbreak has begun.', 'bad');
  changeMorale(s, -15);
}

function dailyMorning(s) {
  const st = s.home.structs;
  if (st.water.lvl) { s.inv.food += st.water.lvl; log(s, `Rain barrels & garden: +${st.water.lvl} food.`, 'good'); }
  if (isPost(s)) { changeMorale(s, -5); s.flags.power = Math.max(0.05, (s.flags.power ?? 1) - 0.2); }
  for (const id of s.allies) {
    const n = s.npcs.find((x) => x.id === id);
    if (n?.role === 'cook') changeMorale(s, 6);
    if (n?.role === 'kid') changeMorale(s, 2);
  }
}

function meal(s, lunch) {
  const eaters = 1 + (lunch ? 0 : s.allies.length);
  if (s.inv.food >= eaters) {
    s.inv.food -= eaters;
    s.flags.hunger = 0;
  } else {
    const had = s.inv.food;
    s.inv.food = 0;
    s.flags.hunger = (s.flags.hunger || 0) + 1;
    const pain = 5 + 2 * s.flags.hunger - had;
    hurt(s, pain, 'starvation');
    changeMorale(s, -8);
    log(s, 'Not enough food. Everyone goes hungry.', 'bad');
    toast(s, '🥫 Out of food! Health and morale dropping', 'bad');
  }
}

function needs(s) {
  const p = s.player;
  const homeNow = p.loc === 'home';
  if (p.sleeping) {
    p.energy = Math.min(100, p.energy + 0.25);
    let heal = 0.03;
    if (homeNow) heal *= 1 + 0.5 * s.home.structs.infirmary.lvl;
    if (homeNow && s.allies.some((id) => s.npcs.find((n) => n.id === id)?.role === 'medic')) heal += 0.02;
    if (p.infectedT == null && !s.flags.hunger) p.health = Math.min(100, p.health + heal);
  } else {
    let drain = 0.1 * (1 - sk(s, 'fitness') * 0.03);
    if (s.cur?.phase === 'travel' && p.travelMode === 'foot') drain += 0.05;
    p.energy = Math.max(0, p.energy - drain);
    if (p.energy <= 0) {
      log(s, 'You collapse from exhaustion.', 'bad');
      toast(s, '😵 Collapsed from exhaustion', 'bad');
      if (s.cur) { s.queue.unshift(s.cur); s.cur = null; }
      p.collapseLeft = 240;
      p.energy = 5;
    }
  }
  if (p.infectedT != null) {
    p.health -= 0.06;
    const since = s.t - p.infectedT;
    if (since === 24 * 60 || since === 40 * 60) {
      event(s, { kind: 'info', title: '🩸 The bite is spreading', text: `${since / 60} hours since you were bitten. Black veins crawl up your arm. Get to the safehouse and treat it with meds — you have ${48 - since / 60} hours left.` });
    }
    if (s.t - p.infectedT > 48 * 60) return die(s, 'infection');
    if (p.health <= 0) return die(s, 'infection');
  }
}

// ---- tasks

function runTask(s) {
  const p = s.player;
  if (!s.cur) {
    if (!s.queue.length) return;
    s.cur = s.queue.shift();
    beginTask(s, s.cur);
    if (!s.cur) return;
  }
  const c = s.cur;
  if (c.phase === 'travel') {
    c.travelDone++;
    const f = Math.min(1, c.travelDone / c.travelTotal);
    const pt = pointAt(c.path, c.cum, f * c.cum[c.cum.length - 1], c.seg);
    c.seg = pt.seg;
    p.lat = pt.lat;
    p.lng = pt.lng;
    if (isPost(s) && p.travelMode === 'car' && p.vehicle) {
      c.fuelM = (c.fuelM || 0) + travelSpeed(s);
      if (c.fuelM > 4000 && s.inv.fuel > 0) { s.inv.fuel--; c.fuelM = 0; }
    }
    riskCheck(s, 1);
    if (c.travelDone >= c.travelTotal && s.cur === c) arrive(s, c);
    return;
  }
  if (c.phase === 'work') {
    c.workLeft--;
    const a = ACTIONS[c.act];
    if (a.risk && c.place !== 'home') riskCheck(s, a.risk * (CAT_DANGER[placeById(s, c.place)?.cat] || 1));
    else if (a.risk && c.place === 'home' && isPost(s)) riskCheck(s, a.risk * 0.5);
    if (c.workLeft <= 0 && s.cur === c) finishTask(s, c);
  }
}

function beginTask(s, c) {
  const a = ACTIONS[c.act];
  const post = isPost(s);
  if ((a.when === 'pre' && post) || (a.when === 'post' && !post)) {
    log(s, `Skipped "${c.label}" — no longer possible.`, 'warn');
    s.cur = null;
    return;
  }
  if (c.npc) {
    const n = s.npcs.find((x) => x.id === c.npc);
    if (!n || n.status === 'dead' || n.status === 'lost' || n.status === 'ally') {
      log(s, `Skipped "${c.label}".`, 'warn'); s.cur = null; return;
    }
    c.place = n.poiId;
  }
  const pl = placeById(s, c.place);
  if (!pl) { s.cur = null; return; }
  const route = s.player.loc === c.place || distM(s.player, pl) < 20 ? null : routeFor(s, s.player, pl);
  const mins = route ? Math.ceil(route.dist / travelSpeed(s)) : 0;
  if (mins > 0) {
    c.phase = 'travel';
    c.path = route.pts.map(([a, b]) => [+a.toFixed(6), +b.toFixed(6)]);
    c.cum = cumulative(c.path);
    c.seg = 0;
    c.travelTotal = mins; c.travelDone = 0;
    s.player.loc = null;
    s.player.sleeping = false;
  } else {
    s.player.loc = c.place;
    startWork(s, c);
  }
}

function arrive(s, c) {
  const pl = placeById(s, c.place);
  s.player.lat = pl.lat; s.player.lng = pl.lng;
  s.player.loc = c.place;
  if (c.place !== 'home') s.day.places.push(pl.name);
  s.counts['visit@' + c.place] = (s.counts['visit@' + c.place] || 0) + 1;
  checkObjectives(s);
  startWork(s, c);
}

function startWork(s, c) {
  const a = ACTIONS[c.act];
  if (c.act === 'go_home') { finishTask(s, c); return; }
  const pl = placeById(s, c.place);
  const why = c.npc ? null : whyNot(s, c.act, pl);
  if (why) { log(s, `Couldn't ${c.label.toLowerCase()}: ${why}.`, 'warn'); toast(s, `⚠️ ${c.label}: ${why}`, 'warn'); s.cur = null; return; }
  if (c.act === 'upgrade') {
    const st = s.home.structs[c.struct];
    if (!STRUCTS[c.struct].levels[st.lvl]) { s.cur = null; return; }
  }
  const cost = actionCost(s, c.act, c);
  if (!canAfford(s, cost)) {
    log(s, `Couldn't ${c.label.toLowerCase()}: need ${costText(cost)}.`, 'warn');
    toast(s, `⚠️ Not enough for: ${c.label}`, 'warn');
    s.cur = null; return;
  }
  pay(s, cost);
  c.paid = cost;
  c.phase = 'work';
  c.workLeft = actionDur(s, c.act, c);
  c.workTotal = c.workLeft;
  if (['sleep', 'nap'].includes(c.act)) s.player.sleeping = true;
}

function finishTask(s, c) {
  s.cur = null;
  s.player.sleeping = false;
  const a = ACTIONS[c.act];
  const pl = placeById(s, c.place);
  const r = R(s);
  let msg = null;
  // gains
  for (const [k, v] of Object.entries(a.gain || {})) {
    if (k === 'morale') changeMorale(s, v + sk(s, 'charisma'));
    else { s.inv[k] += v; s.day.bought.push(`${v} ${RES[k].label.toLowerCase()}`); }
  }
  if (a.loot) msg = loot(s, pl, a.loot === true ? 1 : a.loot);
  switch (a.special) {
    case 'generator': s.home.structs.generator.lvl = 1; msg = 'Generator loaded in. Install it at home — it is ready to run.'; break;
    case 'withdraw': {
      const amt = Math.round((ARCHETYPES[s.char.archetype].money * 0.7 + 120) / 10) * 10;
      s.player.money += amt; s.flags.withdrawDay = dayOf(s.t); msg = `Withdrew ${money(amt)}.`; break;
    }
    case 'checkup': s.player.health = Math.min(100, s.player.health + 15); changeMorale(s, 4); msg = 'Patched up and reassured. +15 health.'; break;
    case 'investigate': msg = investigate(s, pl); break;
    case 'rumors': msg = rumors(s, pl); break;
    case 'train': {
      s.player.trainCount++; s.player.energy = Math.max(0, s.player.energy - 18); changeMorale(s, 4);
      if (s.player.trainCount === 3 || s.player.trainCount === 7) { s.player.skills.fitness = Math.min(SKILL_MAX, s.player.skills.fitness + 1); msg = 'Training pays off: +1 Fitness!'; }
      else msg = 'Sore but stronger.';
      break;
    }
    case 'workout': s.player.energy = Math.max(0, s.player.energy - 15); changeMorale(s, 3); msg = 'A good sweat.'; break;
    case 'explore': msg = explore(s, pl); break;
    case 'knock': {
      const k = knockStory(s.run.seed, pl);
      addLore(s, `🚪 ${pl.name}`, k.text, 'place', 'knock-' + pl.id);
      if (k.gift) { s.inv[k.gift.res] += k.gift.n; }
      changeMorale(s, k.mood);
      msg = k.text;
      break;
    }
    case 'survivors': msg = survivors(s, pl); break;
    case 'forage': { const f = r.int(1, 3) + Math.floor(sk(s, 'scavenging') / 3); s.inv.food += f; msg = `Foraged ${f} food.`; break; }
    case 'evacuate': return win(s);
    case 'talk': msg = talk(s, c); break;
    case 'recruit': msg = recruit(s, c); break;
    case 'maintain': {
      const b = s.home.structs.barricade;
      b.hp = Math.min(100, b.hp + 30 + sk(s, 'mechanics') * 4);
      s.day.built = true; msg = `Barricades at ${Math.round(b.hp)}%.`; break;
    }
    case 'patrol': {
      s.home.patrolT = s.t;
      let killed = 0;
      if (isPost(s)) {
        for (let i = s.zombies.length - 1; i >= 0 && killed < 2; i--) {
          if (distM(s.zombies[i], s.home) < 220 && r.chance(0.5 + sk(s, 'combat') * 0.05)) { s.zombies.splice(i, 1); killed++; }
        }
        s.stats.kills += killed;
      }
      msg = killed ? `Perimeter checked. You put down ${killed} of them by the fence.` : 'Perimeter checked. Tonight\'s threat is lower.';
      break;
    }
    case 'treat': msg = treat(s); break;
    case 'radio': msg = radio(s); break;
    case 'upgrade': {
      const st = s.home.structs[c.struct];
      st.lvl++;
      if (c.struct === 'barricade') st.hp = 100;
      s.day.built = true;
      msg = `${STRUCTS[c.struct].label} upgraded to level ${st.lvl}.`;
      break;
    }
    case 'rest': msg = 'Rested.'; break;
  }
  if (a.xp) addXP(s, a.xp);
  const k = c.act;
  s.counts[k] = (s.counts[k] || 0) + 1;
  s.counts[k + '@' + c.place] = (s.counts[k + '@' + c.place] || 0) + 1;
  s.counts['visit@' + c.place] = (s.counts['visit@' + c.place] || 0) + 1;
  log(s, `${a.icon} ${c.label}${pl && c.place !== 'home' ? ' at ' + pl.name : ''}${msg ? ' — ' + msg : '.'}`, 'done');
  if (msg && msg.length > 70) event(s, { kind: 'info', title: `${a.icon} ${c.label}`, text: msg });
  else if (msg) toast(s, `${a.icon} ${msg}`, 'good');
  checkObjectives(s);
}

function loot(s, pl, factor) {
  const r = R(s);
  const stock = s.stock[pl.id] || {};
  const got = [];
  for (const [res, amt] of Object.entries(stock)) {
    if (amt <= 0) continue;
    let take = Math.round(amt * (0.22 + sk(s, 'scavenging') * 0.03) * factor * r.range(0.6, 1.3));
    if (take < 1 && r.chance(0.6)) take = 1;
    take = Math.min(take, amt);
    if (take > 0) { stock[res] -= take; s.inv[res] += take; got.push(`${take} ${RES[res].icon}`); }
  }
  s.stats.scavenges++;
  const echoMsg = findEcho(s, pl);
  if (!got.length) return 'Picked clean. Nothing left here.' + (echoMsg ? ' ' + echoMsg : '');
  return `Found ${got.join(' ')}.` + (echoMsg ? ' ' + echoMsg : '');
}

function findEcho(s, pl) {
  const o = s.objectives.find((x) => x.echo && x.place === pl.id && x.status === 'open');
  if (!o || !isPost(s)) return '';
  const e = s.echoes.find((x) => x.id === o.echo);
  s.flags['echo_' + e.id] = true;
  addLore(s, `📓 ${e.name}'s notebook`, echoNote(e), 'echo', 'echo' + e.id);
  return `You found ${e.name.split(' ')[0]}'s notebook.`;
}

function investigate(s, pl) {
  if (pl.id === s.apoc.originId) {
    s.flags.knowsOutbreak = true;
    const t = s.apoc.outbreakT;
    const txt = `A resident pulls you into a stairwell. "Patient zero is ${s.apoc.p0.name}. ${s.apoc.p0.how[0].toUpperCase() + s.apoc.p0.how.slice(1)}. ` +
      `Every one of them dies — then gets up. The models say the whole ward turns at once. Day ${dayOf(t)}, around ${hhmm(t - (t % 60))}. Get out of the city before that."`;
    addLore(s, `🔍 ${s.apoc.pathogen.name}`, txt, 'secret', 'p0');
    return txt;
  }
  addLore(s, '🔍 Overheard', `A nurse mutters that the real trouble is at ${placeById(s, s.apoc.originId)?.name}.`, 'secret', 'inv-' + pl.id);
  return `A nurse mutters that the real trouble is at ${placeById(s, s.apoc.originId)?.name}.`;
}

function rumors(s, pl) {
  s.flags.knowsEvac = true;
  revealEvac(s);
  const evac = placeById(s, s.apoc.evacId);
  const txt = `An officer, off the record: "If it goes bad, the military will pull people out from ${evac.name}. Day 10, noon. You didn't hear it from me." He slides you a box of shells.`;
  addLore(s, '📻 Off the record', txt, 'secret', 'evac');
  return txt;
}

function explore(s, pl) {
  const post = isPost(s);
  const key = (post ? 'post-' : 'pre-') + pl.id;
  const story = poiStory(s.run.seed, pl, s.apoc, post);
  const isNew = addLore(s, `${CATS[pl.cat]?.icon || '📍'} ${pl.name}`, story, 'place', key);
  const npcsHere = s.npcs.filter((n) => n.poiId === pl.id && n.status === 'unmet');
  let extra = '';
  if (npcsHere.length) extra = ` You notice ${npcsHere.map((n) => n.first).join(' and ')} here.`;
  const r = R(s);
  if (isNew && !post && r.chance(0.35)) { const m = r.int(5, 30); s.player.money += m; extra += ` Found ${money(m)} on the ground.`; }
  if (post) {
    const e = findEcho(s, pl);
    if (e) extra += ' ' + e;
  }
  return story + extra;
}

function survivors(s, pl) {
  const r = R(s);
  const chance = 0.3 + sk(s, 'charisma') * 0.04 + sk(s, 'scavenging') * 0.02 - Math.max(0, (s.t - s.apoc.outbreakT) / DAY) * 0.03;
  if (r.chance(chance) && s.allies.length < 5) {
    const roles = Object.keys(ROLES).filter((k) => k !== 'kid');
    const first = localFirst(r);
    const n = {
      id: 'n' + s.npcs.length, name: first + ' (survivor)', first, age: r.int(17, 66), rel: 'survivor', job: 'survivor', poiId: 'home',
      role: r.pick(roles), secret: 'has seen things they won\'t talk about', status: 'ally', trust: 2,
      story: `Found hiding at ${pl.name}. Hasn't slept in days.`,
    };
    s.npcs.push(n); s.allies.push(n.id);
    changeMorale(s, 10);
    addLore(s, `🧍 ${first}`, n.story, 'npc');
    return `You found ${first}, hiding in a supply room. They join you. (${ROLES[n.role].label}: ${ROLES[n.role].desc})`;
  }
  const f = r.int(0, 2);
  if (f) s.inv.food += f;
  return f ? `No one alive. You find ${f} food in a backpack.` : 'No one alive. Only the dead, and the things they left behind.';
}

function talk(s, c) {
  const n = s.npcs.find((x) => x.id === c.npc);
  const first = n.status === 'unmet';
  if (first) n.status = 'met';
  n.trust = (n.trust || 0) + 1;
  addLore(s, `💬 ${n.name}`, `${n.story} They confide that they ${n.secret}.`, 'npc', 'npc-' + n.id);
  if (/revolver/.test(n.secret) && first) { s.inv.ammo += 4; }
  if (/canned food/.test(n.secret) && first) { s.inv.food += 3; }
  if (n.family) {
    return `${n.first} hugs you, hard. "${isPost(s) ? 'I knew you\'d come.' : 'What\'s going on? Everyone is scared.'}" Ask them to come with you.`;
  }
  return `${n.first} ${first ? 'opens up a little' : 'seems to trust you more'}: they ${n.secret}.`;
}

function recruit(s, c) {
  const n = s.npcs.find((x) => x.id === c.npc);
  const r = R(s);
  const chance = n.family ? 1 : clamp(0.25 + sk(s, 'charisma') * 0.07 + (n.trust || 0) * 0.15 + (isPost(s) ? 0.15 : 0), 0.05, 0.98);
  if (r.chance(chance)) {
    n.status = 'ally';
    n.poiId = 'home';
    s.allies.push(n.id);
    changeMorale(s, n.role === 'kid' ? 10 : 6);
    return `${n.first} joins you at the safehouse. (${ROLES[n.role].label}: ${ROLES[n.role].desc})`;
  }
  n.trust = (n.trust || 0) + 1;
  if (n.status === 'unmet') n.status = 'met';
  return `${n.first} isn't ready to trust you yet. Maybe if you talk more, or try again.`;
}

function treat(s) {
  const p = s.player;
  const inf = s.home.structs.infirmary.lvl;
  if (p.infectedT != null) {
    const need = Math.max(1, 3 - Math.floor(sk(s, 'medicine') / 3) - inf);
    if (s.inv.meds < need) return `The bite needs ${need} meds to clean and treat. You only have ${s.inv.meds}.`;
    s.inv.meds -= need;
    p.infectedT = null;
    p.health = Math.min(100, p.health + 10);
    changeMorale(s, 10);
    return `You scrub the bite, cauterize it and pump yourself full of antibiotics (${need} meds). The fever breaks. You might live.`;
  }
  s.inv.meds -= 1;
  const h = 20 + sk(s, 'medicine') * 3 + inf * 5;
  p.health = Math.min(100, p.health + h);
  return `Cleaned and dressed your wounds. +${h} health.`;
}

/** Instant field dressing, usable anywhere. */
export function useMed(s) {
  if (s.inv.meds < 1) return null;
  s.inv.meds--;
  const h = 10 + sk(s, 'medicine') * 2;
  s.player.health = Math.min(100, s.player.health + h);
  log(s, `Used a med in the field. +${h} health.`, 'good');
  return h;
}

function radio(s) {
  if (!isPost(s)) {
    const last = s.apoc.news[Math.max(0, s.newsIdx - 1)];
    changeMorale(s, -2);
    return `The TV loops the same story: "${last.title}". The anchor's hands are shaking.`;
  }
  const near = zombiesNear(s, s.home, 400);
  changeMorale(s, 6);
  s.flags.knowsEvac = true;
  revealEvac(s);
  const ev = placeById(s, s.apoc.evacId);
  return `Static, then a voice: evacuation at ${ev.name}, Day 10 at 12:00. A ham operator nearby counts ${near} infected within a few blocks of you. Hearing another human voice helps.`;
}

// ---- encounters

export function zombiesNear(s, p, m) {
  let n = 0;
  for (const z of s.zombies) if (Math.abs(z.lat - p.lat) < 0.01 && distM(z, p) < m) n++;
  return n;
}

function riskCheck(s, mult) {
  if (!isPost(s) || s.events.length) return;
  const p = s.player;
  // A visible zombie actually reached you.
  if (p.loc !== 'home' && s.t % 2 === 0) {
    const close = zombiesNear(s, p, 28);
    if (close > 0) {
      const n = Math.min(5, zombiesNear(s, p, 70));
      return startEncounter(s, n, placeById(s, s.cur?.place)?.name);
    }
  }
  const days = (s.t - s.apoc.outbreakT) / DAY;
  let base = (0.0016 + 0.0009 * Math.min(days, 6)) * mult;
  base *= 0.6 + Math.min(6, zombiesNear(s, p, 250)) * 0.3;
  if (isNight(s.t)) base *= 1.6 * (1 - traitFx(s, 'nightStealth'));
  base *= 1 - sk(s, 'stealth') * 0.05;
  base *= s.apoc.intensity || 1;
  if (s.t < (s.flags.rainUntil || 0)) base *= 0.65;
  if (s.cur?.phase === 'travel' && p.travelMode === 'car' && p.vehicle && s.inv.fuel > 0) base *= 0.6;
  if (R(s).chance(Math.min(base, 0.06))) {
    const r = R(s);
    const n = clamp(1 + Math.floor(r.range(0, 1 + days * 0.5)), 1, 5);
    startEncounter(s, n, placeById(s, s.cur?.place)?.name);
  }
}

function startEncounter(s, n, where, omen = false) {
  const r = new RNG(s.rngS);
  s.rngS = r.fork('enc').s;
  const night = isNight(s.t);
  s.stats.encounters++;
  s.day.fights++;
  event(s, {
    kind: 'encounter', n, where, omen,
    title: omen ? '⚠️ Something is wrong' : n === 1 ? '🧟 Infected!' : `🧟 ${n} infected!`,
    text: omen ? `A man in a hospital gown staggers toward you, foaming at the mouth. His eyes are wrong.` : encounterText(r, n, where, night),
    options: encounterOptions(s, n),
  });
}

export function encounterOptions(s, n) {
  const p = s.player;
  const opts = [
    { id: 'sneak', label: 'Sneak away', icon: '🥷', skill: 'stealth', p: clamp(0.30 + sk(s, 'stealth') * 0.065 - (n - 1) * 0.07 + (isNight(s.t) ? traitFx(s, 'nightStealth') * 0.3 : 0), 0.05, 0.95) },
    { id: 'fight', label: 'Fight', icon: '🪓', skill: 'combat', p: clamp(0.28 + sk(s, 'combat') * 0.07 + sk(s, 'fitness') * 0.01 - (n - 1) * 0.09, 0.05, 0.95) },
    { id: 'run', label: 'Run', icon: '🏃', skill: 'fitness', p: clamp(0.35 + sk(s, 'fitness') * 0.06 - (p.energy < 25 ? 0.2 : 0) - (n - 1) * 0.03, 0.05, 0.95) },
  ];
  const ammoNeed = n * 2;
  opts.splice(2, 0, { id: 'shoot', label: `Shoot (${ammoNeed} ammo)`, icon: '🎯', skill: 'firearms', disabled: s.inv.ammo < ammoNeed, p: clamp(0.5 + sk(s, 'firearms') * 0.05 - (n - 1) * 0.04, 0.1, 0.97) });
  if (s.cur?.phase === 'travel' && p.travelMode === 'car' && p.vehicle && s.inv.fuel > 0) {
    opts.unshift({ id: 'drive', label: 'Floor it', icon: '🚗', skill: null, p: 0.85 });
  }
  return opts;
}

export function resolveEncounter(s, ev, optId) {
  const r = R(s);
  const o = ev.options.find((x) => x.id === optId);
  const n = ev.n;
  const ok = r.chance(o.p);
  const lines = [];
  if (optId === 'shoot') s.inv.ammo = Math.max(0, s.inv.ammo - n * 2);
  if (optId === 'run') s.player.energy = Math.max(0, s.player.energy - 15);
  if (optId === 'fight') s.player.energy = Math.max(0, s.player.energy - 10);
  if (optId === 'drive') s.inv.fuel = Math.max(0, s.inv.fuel - (ok ? 0 : 1));
  if (ok) {
    const xp = { sneak: 10 + 5 * n, fight: 15 * n, shoot: 10 * n, run: 8, drive: 6 }[optId];
    addXP(s, xp);
    if (optId === 'fight' || optId === 'shoot') {
      killNear(s, n);
      s.stats.kills += n;
      changeMorale(s, 3);
      lines.push(optId === 'fight' ? `You put ${n === 1 ? 'it' : 'them'} down. Your hands won't stop shaking.` : `Gunshots echo off the buildings. ${n} down — but the noise carries.`);
      if (optId === 'shoot') spawnAround(s, s.player, 4, 250, 450);
    } else {
      scatterNear(s);
      lines.push({ sneak: 'You hold your breath and slip away between the cars.', run: 'You run until your lungs burn. You lost them.', drive: 'You floor it. Something thumps against the bumper — then nothing.' }[optId]);
    }
    lines.push(`+${xp} XP`);
  } else {
    const dmg = r.int(8, 16) + n * 4 - (optId === 'fight' ? sk(s, 'combat') : 0);
    hurt(s, Math.max(4, dmg), 'the infected');
    changeMorale(s, -6);
    lines.push({ sneak: 'A bottle cracks under your foot. They\'re on you.', fight: 'You swing and miss. Teeth snap an inch from your face.', shoot: 'Your shots go wide. You end up fighting hand to hand.', run: 'You trip on the curb. Hands grab your jacket.', drive: 'The car stalls. You have to bail out.' }[optId]);
    lines.push(`You escape — barely. −${Math.max(4, dmg)} health.`);
    const biteP = (optId === 'fight' ? 0.33 : 0.2) * (ev.omen ? 1.2 : 1);
    if (s.player.infectedT == null && r.chance(biteP)) {
      s.player.infectedT = s.t;
      s.stats.bites++;
      changeMorale(s, -15);
      lines.push('🩸 You were BITTEN. Treat the wound at the safehouse with meds within 48 hours.');
      log(s, 'Bitten! Treat it with meds at the safehouse within 48 h.', 'bad');
    }
    scatterNear(s);
  }
  if (ev.omen) addLore(s, '⚠️ The first one', 'Hours before Zero Hour, a patient in a hospital gown attacked you in the street. It was already starting.', 'secret', 'omen');
  return { ok, text: lines.join('\n') };
}

function killNear(s, n) {
  const p = s.player;
  const idx = s.zombies.map((z, i) => [distM(z, p), i]).sort((a, b) => a[0] - b[0]).slice(0, n).filter((x) => x[0] < 150).map((x) => x[1]).sort((a, b) => b - a);
  for (const i of idx) s.zombies.splice(i, 1);
}
function scatterNear(s) {
  const r = R(s);
  for (const z of s.zombies) {
    if (distM(z, s.player) < 120) {
      Object.assign(z, offset(s.player, r.range(180, 320), r.range(0, Math.PI * 2)));
      z.off = 1;
    }
  }
}

// ---- zombies (visible on the map). With street data they walk the roads.

function placeZombie(z) {
  if (!ROADS) return z;
  const i = ROADS.nearest(z);
  if (i >= 0) { z.n = i; z.m = -1; z.f = 0; z.p = -1; z.off = 0; z.lat = ROADS.lat[i]; z.lng = ROADS.lng[i]; }
  return z;
}

function spawnAround(s, c, n, r0, r1) {
  const r = R(s);
  for (let i = 0; i < n; i++) {
    const p = offset(c, r.range(r0, r1), r.range(0, Math.PI * 2));
    s.zombies.push(placeZombie({ lat: p.lat, lng: p.lng, h: r.range(0, Math.PI * 2) }));
  }
}

function spawnZombies(s, initial) {
  const origin = placeById(s, s.apoc.originId);
  if (initial) {
    spawnAround(s, origin, 45, 20, 450);
    spawnAround(s, s.apoc.center, 25, 300, 2200);
    // keep the immediate surroundings of the player calmer for fairness
    s.zombies = s.zombies.filter((z) => distM(z, s.player) > 160);
  }
}

function nextNode(z, chase, p, r) {
  const nb = ROADS.neighbors(z.n);
  if (!nb.length) return -1;
  if (chase) {
    let best = -1, bd = Infinity;
    for (const v of nb) {
      const d = metersFast(ROADS.lat[v], ROADS.lng[v], p.lat, p.lng) + r.range(0, 15);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }
  const fwd = nb.length > 1 ? nb.filter((v) => v !== z.p) : nb;
  return r.pick(fwd);
}

function moveZombie(z, speed, chase, dToPlayer, p, r) {
  if (!ROADS) {
    if (chase) z.h = Math.atan2((p.lng - z.lng) * Math.cos((p.lat * Math.PI) / 180), p.lat - z.lat);
    else z.h += r.range(-0.6, 0.6);
    const np = offset(z, speed, z.h);
    z.lat = np.lat; z.lng = np.lng;
    return;
  }
  // Close enough to lunge: leave the road and go straight for the player.
  if (chase && dToPlayer < 70) {
    const h = Math.atan2((p.lng - z.lng) * Math.cos((p.lat * Math.PI) / 180), p.lat - z.lat);
    const np = offset(z, Math.min(speed, dToPlayer), h);
    z.lat = np.lat; z.lng = np.lng; z.off = 1;
    return;
  }
  if (z.off || z.n == null || z.n >= ROADS.n) placeZombie(z);
  let left = speed, guard = 0;
  while (left > 0 && guard++ < 20) {
    if (z.m == null || z.m < 0) z.m = nextNode(z, chase, p, r);
    if (z.m < 0) break;
    const L = metersFast(ROADS.lat[z.n], ROADS.lng[z.n], ROADS.lat[z.m], ROADS.lng[z.m]) || 1;
    const remain = L * (1 - z.f);
    if (left >= remain) { left -= remain; z.p = z.n; z.n = z.m; z.m = -1; z.f = 0; }
    else { z.f += left / L; left = 0; }
  }
  if (z.m >= 0) {
    z.lat = ROADS.lat[z.n] + (ROADS.lat[z.m] - ROADS.lat[z.n]) * z.f;
    z.lng = ROADS.lng[z.n] + (ROADS.lng[z.m] - ROADS.lng[z.n]) * z.f;
  } else { z.lat = ROADS.lat[z.n]; z.lng = ROADS.lng[z.n]; }
}

const ZCAP = 260;
function zombiesStep(s) {
  const r = R(s);
  const days = (s.t - s.apoc.outbreakT) / DAY;
  if (s.t % 60 === 0 && s.zombies.length < ZCAP) {
    const origin = placeById(s, s.apoc.originId);
    const n = Math.round((5 + days * 3) * (s.apoc.intensity || 1));
    for (let i = 0; i < n; i++) {
      const base = s.zombies.length && r.chance(0.7) ? r.pick(s.zombies) : origin;
      spawnAround(s, base, 1, 30, 300 + days * 150);
    }
  }
  if (s.t % 2) return;
  const p = s.player;
  const outside = p.loc !== 'home';
  for (const z of s.zombies) {
    const d = outside && Math.abs(z.lat - p.lat) < 0.005 ? distM(z, p) : 9999;
    const chase = d < 320;
    const speed = chase ? (isNight(s.t) ? 44 : 34) : 22;
    moveZombie(z, speed, chase, d, p, r);
  }
}

// ---- night attacks

export function threatEstimate(s) {
  if (!isPost(s)) return null;
  const days = Math.max(0, (s.t - s.apoc.outbreakT) / DAY);
  const near = zombiesNear(s, s.home, 400);
  let strength = 14 + 10 * days + near * 3;
  if (s.t - s.home.patrolT < 14 * 60) strength *= s.allies.some((id) => s.npcs.find((n) => n.id === id)?.role === 'scout') ? 0.6 : 0.75;
  return { strength: Math.round(strength), defense: Math.round(defense(s, true)) };
}

export function defense(s, assumeHome = false) {
  const st = s.home.structs;
  let d = st.barricade.lvl * 22 * (st.barricade.hp / 100) + st.alarm.lvl * 10;
  for (const id of s.allies) {
    const n = s.npcs.find((x) => x.id === id);
    d += n?.role === 'fighter' ? 12 : n?.role === 'kid' ? 0 : 5;
  }
  const home = assumeHome || s.player.loc === 'home';
  if (home) {
    d += 6 + sk(s, 'combat') * 2 + traitFx(s, 'nightDefense');
    if (s.inv.ammo >= 3) d += sk(s, 'firearms') * 3;
  }
  if (st.generator.lvl && s.inv.fuel > 0) d += 5;
  return d;
}

function nightAttack(s) {
  const r = R(s);
  const st = s.home.structs;
  // generator burns fuel at night
  if (st.generator.lvl) {
    if (s.inv.fuel > 0) { s.inv.fuel--; changeMorale(s, 8); }
    else log(s, 'The generator sputters out — no fuel.', 'warn');
  }
  const est = threatEstimate(s);
  const strength = est.strength * r.range(0.7, 1.3);
  const def = defense(s);
  const home = s.player.loc === 'home';
  const builder = s.allies.some((id) => s.npcs.find((n) => n.id === id)?.role === 'builder');
  let text;
  if (def >= strength) {
    st.barricade.hp = Math.max(0, st.barricade.hp - r.int(4, 12) * (builder ? 0.5 : 1));
    if (home) addXP(s, 20);
    changeMorale(s, 2);
    text = `Around 2 AM, ${Math.max(3, Math.round(strength / 6))} of them hit the house. ${home ? 'You hold the line' : 'The house holds'}. Barricades at ${Math.round(st.barricade.hp)}%.`;
    log(s, 'Night attack repelled.', 'good');
  } else {
    const gap = strength - def;
    st.barricade.hp = Math.max(0, st.barricade.hp - 20 - gap * 0.4);
    const foodLost = Math.min(s.inv.food, r.int(1, 4));
    s.inv.food -= foodLost;
    let extra = '';
    if (home) {
      const dmg = Math.round(Math.min(45, gap * (0.6 - st.alarm.lvl * 0.1)));
      hurt(s, dmg, 'a night attack');
      extra = ` You fight them off room by room. −${dmg} health.`;
      if (r.chance(0.15) && s.player.infectedT == null) { s.player.infectedT = s.t; s.stats.bites++; extra += ' 🩸 You were bitten.'; }
    }
    const victims = s.allies.filter((id) => s.npcs.find((n) => n.id === id)?.role !== 'fighter');
    if (victims.length && r.chance(0.35 + gap / 100)) {
      const vid = r.pick(victims);
      const v = s.npcs.find((n) => n.id === vid);
      v.status = 'dead';
      s.allies = s.allies.filter((x) => x !== vid);
      changeMorale(s, -25);
      extra += ` ${v.first} didn't make it.`;
    }
    changeMorale(s, -12);
    text = `They broke in around 2 AM.${extra} Lost ${foodLost} food. Barricades at ${Math.round(st.barricade.hp)}%.`;
    log(s, 'The safehouse was breached!', 'bad');
  }
  if (!s.over) event(s, { kind: 'attack', title: '🌙 Night attack', text: `${text}\n\nThreat ${Math.round(strength)} vs defense ${Math.round(def)}.` });
  // barricades decay a little every day after the outbreak
}

function dayEnd(s, day) {
  const r = new RNG(s.run.seed ^ day);
  s.journal.unshift({ day, text: journalEntry(r, s, day, s.day) });
  s.day = { places: [], bought: [], fights: 0, built: false, newsTitle: null };
  const b = s.home.structs.barricade;
  if (isPost(s) && b.lvl) {
    const builder = s.allies.some((id) => s.npcs.find((n) => n.id === id)?.role === 'builder');
    b.hp = Math.max(0, b.hp - (builder ? 3 : 6));
  }
  // family left behind too long
  for (const o of s.objectives) {
    if (o.status === 'open' && typeof o.deadline === 'number' && s.t > o.deadline) failObjective(s, o);
  }
}

// ---- objectives

export function objectiveDone(s, o) {
  const c = o.check;
  switch (c.type) {
    case 'ally': return s.allies.includes(c.npc);
    case 'met': { const n = s.npcs.find((x) => x.id === c.npc); return n && n.status !== 'unmet' && n.status !== 'dead'; }
    case 'have': return s.inv[c.res] >= c.n;
    case 'struct': return s.home.structs[c.key].lvl >= c.lvl;
    case 'act': return (s.counts[c.act + '@' + c.place] || 0) > (c.base0 || 0);
    case 'visit': return (s.counts['visit@' + c.place] || 0) > (c.base0 || 0) && (!c.money || s.player.money >= c.money);
    case 'talked': { const n = s.npcs.find((x) => x.id === c.npc); return !!n && (n.trust || 0) > (c.base0 || 0); }
    case 'kills': return s.stats.kills >= (c.base || 0) + c.n;
    case 'hp': return s.home.structs.barricade.hp >= c.n;
    case 'count': return (s.counts[c.key] || 0) >= c.n;
    case 'flag': return !!s.flags[c.flag];
  }
  return false;
}

export function checkObjectives(s) {
  for (const o of s.objectives) {
    if (o.status !== 'open') continue;
    if (objectiveDone(s, o)) completeObjective(s, o);
  }
}

function completeObjective(s, o) {
  o.status = 'done';
  const rw = o.reward || {};
  if (rw.xp) addXP(s, rw.xp);
  if (rw.morale) changeMorale(s, rw.morale);
  for (const [k, v] of Object.entries(rw.items || {})) s.inv[k] += v;
  for (const [k, v] of Object.entries(rw.skill || {})) s.player.skills[k] = Math.min(SKILL_MAX, s.player.skills[k] + v);
  if (o.check.type === 'visit' && o.check.money) s.player.money -= o.check.money;
  if (rw.money && !isPost(s)) s.player.money += rw.money;
  if (rw.flag) { s.flags[rw.flag] = true; if (rw.flag === 'knowsEvac') revealEvac(s); }
  if (o.lore) addLore(s, o.lore[0], o.lore[1], 'secret');
  const parts = [];
  if (rw.money && !isPost(s)) parts.push('+' + money(rw.money));
  if (rw.xp) parts.push(`+${rw.xp} XP`);
  for (const [k, v] of Object.entries(rw.items || {})) parts.push(`+${v} ${RES[k].icon}`);
  for (const [k, v] of Object.entries(rw.skill || {})) parts.push(`+${v} ${k}`);
  log(s, `✅ Objective complete: ${o.title}`, 'good');
  toast(s, `✅ ${o.title} ${parts.join(' ')}`, 'good');
}

function failObjective(s, o) {
  o.status = 'failed';
  if (o.failMorale) changeMorale(s, -o.failMorale);
  if (o.failHealth) hurt(s, o.failHealth, 'missing medication');
  if (o.check.type === 'ally') {
    const n = s.npcs.find((x) => x.id === o.check.npc);
    if (n && n.status !== 'ally') { n.status = 'lost'; addLore(s, `🕯️ ${n.first}`, `You never made it to ${n.first}. You tell yourself they got out somehow.`, 'npc'); }
  }
  log(s, `❌ Objective failed: ${o.title}`, 'bad');
  toast(s, `❌ Failed: ${o.title}`, 'bad');
}

// ---- endings

function die(s, cause) {
  if (s.over) return;
  s.player.alive = false;
  const lastJ = s.journal[0]?.text?.split('. ').slice(-1)[0];
  s.over = { win: false, cause, t: s.t, last: lastJ };
  log(s, `You died (${cause}).`, 'bad');
}
function win(s) {
  s.over = { win: true, t: s.t };
  s.flags.evacuated = true;
  checkObjectives(s);
  log(s, 'You made it onto the helicopter.', 'good');
}

export function score(s) {
  const done = s.objectives.filter((o) => o.status === 'done').length;
  const days = Math.max(0, (s.t - START_T) / DAY);
  return Math.round(days * 100 + s.player.level * 50 + done * 80 + s.stats.kills * 5 + s.allies.length * 60 + (s.over?.win ? 1000 : 0));
}
