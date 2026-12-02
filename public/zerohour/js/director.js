// The director: every morning it writes new objectives from your character's
// story, the people you've met and the state of the city — and it schedules
// city-wide events (blackouts, looting, tremors, roadblocks…).
import { RNG } from './rng.js';
import { DAY, at, dayOf, hhmm } from './lore.js';
import { CATS } from './data.js';
import { distM } from './world.js';
import { money } from './util.js';
import { isPost, placeById, log, gameEvent, addLoreEntry, zombiesNear } from './game.js';

function nearest(s, cats, from) {
  const f = from || s.home;
  let best = null, bd = Infinity;
  for (const p of s.pois) {
    if (!cats.includes(p.cat)) continue;
    const d = distM(f, p);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}
const endOfDay = (s, extra = 0) => at(dayOf(s.t) + extra, 23, 59);
const npcBy = (s, re) => s.npcs.find((n) => re.test(n.secret) && !['dead', 'lost'].includes(n.status));

// ------------------------------------------------------------- personal (character lore)
const PERSONAL = [
  {
    id: 'shift', when: 'pre', test: (s) => ['nurse', 'pharmacist', 'firefighter', 'officer', 'teacher'].includes(s.char.archetype),
    make(s) {
      const map = { nurse: ['hospital', 'clinic'], pharmacist: ['pharmacy'], firefighter: ['fire'], officer: ['police'], teacher: ['school'] };
      const p = nearest(s, map[s.char.archetype]);
      if (!p) return null;
      const why = {
        nurse: 'The ER is drowning. Your supervisor begs you to cover an extra shift.',
        pharmacist: 'The owner needs you behind the counter — people are fighting over antivirals.',
        firefighter: 'Your captain calls everyone in. The calls aren\'t fires anymore.',
        officer: 'All leave is cancelled. Report for duty.',
        teacher: 'Parents are panicking. The principal needs every teacher at school.',
      }[s.char.archetype];
      return { icon: '🧑‍⚕️', title: `Answer the call at ${p.name}`, desc: `${why} Show up today.`, place: p.id, check: { type: 'visit', place: p.id }, reward: { xp: 45, money: 120, items: s.char.archetype === 'officer' ? { ammo: 8 } : { meds: 2 } } };
    },
  },
  {
    id: 'boss', when: 'pre', test: (s) => s.spawnId !== 'home',
    make(s) {
      const p = placeById(s, s.spawnId);
      return { icon: '💼', title: 'Pick up your last paycheck', desc: `Your boss at ${p.name} is paying everyone in cash today, "before the banks close." Go get it.`, place: p.id, check: { type: 'visit', place: p.id }, reward: { money: 180, xp: 15 } };
    },
  },
  {
    id: 'debt', when: 'pre', test: (s) => /wrong people/.test(s.char.story),
    make(s) {
      const p = nearest(s, ['eatery', 'convenience', 'store']);
      if (!p) return null;
      return { icon: '💸', title: 'Settle your debt', desc: `The people you owe want ${money(200)} — today, at ${p.name}. In a city falling apart, they'll come collecting either way.`, place: p.id, check: { type: 'visit', place: p.id, money: 200 }, reward: { xp: 30, morale: 15 }, failHealth: 15, failMorale: 10 };
    },
  },
  {
    id: 'father', when: 'any', test: (s) => /father/.test(s.char.story),
    make(s) {
      const p = nearest(s, ['worship', 'park']);
      if (!p) return null;
      return { icon: '🕯️', title: 'Make peace with your father', desc: `You never called him back. Light a candle for him at ${p.name} and say what you never said.`, place: p.id, check: { type: 'visit', place: p.id }, reward: { morale: 20, xp: 20 } };
    },
  },
  {
    id: 'home_call', when: 'pre', test: (s) => /visit home|Christmas/.test(s.char.story),
    make(s) {
      const p = nearest(s, ['eatery', 'hotel', 'civic']);
      if (!p) return null;
      return { icon: '📞', title: `Call home to ${s.char.hometown}`, desc: `The phone lines are jammed. ${p.name} still has working wifi — make a video call while you can.`, place: p.id, check: { type: 'visit', place: p.id }, reward: { morale: 15, xp: 15 } };
    },
  },
  {
    id: 'fix_car', when: 'pre', test: (s) => s.char.archetype === 'mechanic' || s.player.vehicle,
    make(s) {
      const p = nearest(s, ['garage', 'fuel']);
      if (!p) return null;
      return { icon: '🚗', title: 'Get the car road-ready', desc: `Spare tire, full tank, cans in the trunk. ${p.name} can sort it out today.`, place: p.id, check: { type: 'have', res: 'fuel', n: 3 }, reward: { xp: 25, items: { materials: 1 } } };
    },
  },
];

// ------------------------------------------------------------- people you know
const PEOPLE = [
  {
    id: 'ham', test: (s) => npcBy(s, /ham radio/),
    make(s) {
      const n = npcBy(s, /ham radio/);
      const p = placeById(s, n.poiId);
      return { icon: '📻', title: `Borrow ${n.status === 'unmet' ? 'the' : n.first + '\'s'} ham radio`, desc: `Someone at ${p?.name || 'your safehouse'} has a ham radio and has been hearing military chatter. Talk to them.`, place: n.poiId, check: { type: 'talked', npc: n.id }, reward: { xp: 30, flag: 'knowsEvac' } };
    },
  },
  {
    id: 'cellar', test: (s) => npcBy(s, /canned food/),
    make(s) {
      const n = npcBy(s, /canned food/);
      return { icon: '🥫', title: 'The prepper\'s cellar', desc: `Word is someone near ${placeById(s, n.poiId)?.name} has a cellar full of canned food. Talk to them.`, place: n.poiId, check: { type: 'talked', npc: n.id }, reward: { xp: 20, items: { food: 6 } } };
    },
  },
  {
    id: 'bite', test: (s) => npcBy(s, /bite/),
    make(s) {
      const n = npcBy(s, /bite/);
      return { icon: '🩹', title: `"Just a dog bite"`, desc: `Someone near ${placeById(s, n.poiId)?.name} is hiding a wound. Find out before it's too late.`, place: n.poiId, check: { type: 'talked', npc: n.id }, reward: { xp: 30 }, lore: ['🩹 The hidden bite', `${n.first} showed you the wound. Grey skin, black veins. They begged you not to tell anyone.`] };
    },
  },
  {
    id: 'revolver', test: (s) => npcBy(s, /revolver/),
    make(s) {
      const n = npcBy(s, /revolver/);
      return { icon: '🔫', title: 'The shoebox under the bed', desc: `Someone near ${placeById(s, n.poiId)?.name} keeps a revolver hidden. They might share — if they trust you.`, place: n.poiId, check: { type: 'talked', npc: n.id }, reward: { xp: 20, items: { ammo: 6 } } };
    },
  },
];

// ------------------------------------------------------------- situation
const SITUATION = [
  { id: 'food', when: 'any', test: (s) => s.inv.food < 8, make: (s) => ({ icon: '🥫', title: 'Refill the pantry', desc: `You're down to ${s.inv.food} food. Get it to 12.`, check: { type: 'have', res: 'food', n: 12 }, reward: { xp: 25 } }) },
  { id: 'meds', when: 'any', test: (s) => s.inv.meds < 2, make: (s) => { const p = nearest(s, ['pharmacy', 'vet', 'clinic']); return p && { icon: '💊', title: 'Medicine cabinet is empty', desc: `Get at least 4 meds. ${p.name} is closest.`, place: p.id, check: { type: 'have', res: 'meds', n: 4 }, reward: { xp: 25 } }; } },
  { id: 'infected', when: 'post', test: (s) => s.player.infectedT != null, make: (s) => { const p = nearest(s, ['vet', 'pharmacy', 'hospital'], s.player); return p && { icon: '🩸', title: 'Antibiotics, now', desc: `The bite is spreading. ${p.name} may still have antibiotics. Get 3 meds and treat it at home.`, place: p.id, check: { type: 'have', res: 'meds', n: 3 }, reward: { xp: 30 } }; } },
  { id: 'repair', when: 'post', test: (s) => s.home.structs.barricade.lvl && s.home.structs.barricade.hp < 60, make: () => ({ icon: '🧰', title: 'Patch the barricades', desc: 'Last night hurt. Get the barricades back above 80%.', place: 'home', check: { type: 'hp', n: 80 }, reward: { xp: 25 } }) },
  { id: 'clear', when: 'post', test: (s) => zombiesNear(s, s.home, 350) >= 4, make: (s) => ({ icon: '🪓', title: 'Clear your street', desc: `${zombiesNear(s, s.home, 350)} infected are wandering around your block. Put down 3 of them.`, place: 'home', check: { type: 'kills', n: 3, base: s.stats.kills }, reward: { xp: 60, morale: 8 } }) },
  { id: 'fuel', when: 'post', test: (s) => s.inv.fuel < 2, make: (s) => { const p = nearest(s, ['fuel', 'garage']); return p && { icon: '⛽', title: `Secure fuel at ${p.name}`, desc: 'Generators and cars run on it. Scavenge the station before someone else does.', place: p.id, check: { type: 'act', act: 'scavenge', place: p.id }, reward: { xp: 30 } }; } },
  { id: 'radio_voice', when: 'post', test: (s) => s.allies.length < 4, make: (s) => { const p = nearest(s, ['hotel', 'office', 'school', 'civic', 'worship'], s.player); return p && { icon: '📡', title: 'A voice on the radio', desc: `Someone is broadcasting from ${p.name}: "We're trapped on the top floor." Search for survivors there.`, place: p.id, check: { type: 'act', act: 'survivors', place: p.id }, reward: { xp: 50, morale: 10 } }; } },
  { id: 'morale', when: 'post', test: (s) => s.player.morale < 40, make: () => ({ icon: '🍲', title: 'A real dinner', desc: 'Everyone is falling apart. Cook a proper meal at the safehouse tonight.', place: 'home', check: { type: 'act', act: 'cook', place: 'home' }, reward: { morale: 12, xp: 15 } }) },
  { id: 'scout', when: 'pre', test: () => true, make: (s) => { const p = nearest(s, ['stadium', 'park']); return p && { icon: '🔭', title: 'Scout the escape routes', desc: `Walk to ${p.name} and see what the army is doing there.`, place: p.id, check: { type: 'visit', place: p.id }, reward: { xp: 25 }, lore: ['🔭 Escape routes', `Fences and green tents at ${p.name}. Soldiers turn everyone away — for now.`] }; } },
  { id: 'battery', when: 'pre', test: () => true, make: (s) => { const p = nearest(s, ['store', 'convenience', 'hardware']); return p && { icon: '🔦', title: 'Flashlights and batteries', desc: `Rumors of blackouts. Stock up at ${p.name}.`, place: p.id, check: { type: 'visit', place: p.id }, reward: { xp: 15, items: { materials: 1 } } }; } },
];

/** Called each morning at 07:00 (and once at the start of a run). */
export function morning(s) {
  s.dir ||= { used: [], events: [] };
  const day = dayOf(s.t);
  const r = new RNG(s.run.seed ^ (day * 7919));
  const post = isPost(s);
  const active = s.objectives.filter((o) => o.kind === 'daily' && o.status === 'open').length;
  const slots = Math.max(0, 3 - active);
  const fits = (t) => (t.when || 'any') === 'any' || (t.when === 'post') === post;
  const out = [];
  // situational objectives may come back once the previous one is resolved
  const openTpl = new Set(s.objectives.filter((o) => o.status === 'open' && o.tpl).map((o) => o.tpl));
  s.dir.used = s.dir.used.filter((id) => !SITUATION.some((t) => t.id === id) || openTpl.has(id));
  const tryPick = (list) => {
    const cands = r.shuffle(list.filter((t) => fits(t) && !s.dir.used.includes(t.id) && t.test(s)));
    for (const t of cands) {
      const o = t.make(s, r);
      if (o) { s.dir.used.push(t.id); o.tpl = t.id; return o; }
    }
    return null;
  };
  if (slots > 0) { const o = tryPick(PERSONAL) || tryPick(PEOPLE); if (o) out.push(o); }
  if (slots > 1) { const o = tryPick(SITUATION); if (o) out.push(o); }
  if (slots > 2 && r.chance(0.5)) { const o = tryPick(PEOPLE); if (o) out.push(o); }
  for (const o of out) {
    const c = o.check;
    if (c.type === 'visit') c.base0 = s.counts['visit@' + c.place] || 0;
    if (c.type === 'act') c.base0 = s.counts[c.act + '@' + c.place] || 0;
    if (c.type === 'talked') c.base0 = s.npcs.find((n) => n.id === c.npc)?.trust || 0;
    s.objectives.push({ ...o, kind: 'daily', status: 'open', id: 'd' + s.objectives.length, deadline: o.deadline || endOfDay(s, o.days || 0), day });
  }
  if (out.length) {
    gameEvent(s, { kind: 'info', title: `📅 Day ${day} — new objectives`, text: out.map((o) => `${o.icon} ${o.title}\n${o.desc}`).join('\n\n') });
    log(s, `New objectives for Day ${day}: ${out.map((o) => o.title).join(', ')}.`, 'info');
  }
  scheduleEvents(s, r, day);
}

// ------------------------------------------------------------- city events
const EVENTS = {
  ambulances: { when: 'pre', minDay: 1, run: (s) => ({ title: '🚑 Sirens all morning', text: `Ambulances keep racing toward ${placeById(s, s.apoc.originId)?.name}. Nobody on the street talks about anything else.` }) },
  roadblock: {
    when: 'pre', minDay: 2,
    run: (s) => { s.flags.roadblockUntil = s.t + 18 * 60; return { title: '🚧 Roadblocks', text: `${s.profile?.policeName ? s.profile.policeName[0].toUpperCase() + s.profile.policeName.slice(1) : 'Police'} have closed main roads around the city center. Driving is slow for the rest of the day.` }; },
  },
  protest: { when: 'pre', minDay: 2, run: (s) => { s.flags.crowdAt = s.apoc.originId; return { title: '📢 Crowd at the hospital', text: `Hundreds of people gather outside ${placeById(s, s.apoc.originId)?.name}, demanding to see sick relatives.` }; } },
  tremor: {
    when: 'any', minDay: 2, test: (s) => s.apoc.quakeZone,
    run: (s) => {
      s.home.structs.barricade.hp = Math.max(0, s.home.structs.barricade.hp - 15);
      return { title: '🌋 Tremor', text: 'The ground shakes for six long seconds. Car alarms everywhere. Old people in the street cross themselves — the city remembers 1999. Your barricades took some damage.', morale: -5 };
    },
  },
  downpour: {
    when: 'any', minDay: 1, test: (s) => s.apoc.rainy,
    run: (s) => { s.flags.rainUntil = s.t + 6 * 60; return { title: '🌧️ Afternoon downpour', text: 'A tropical downpour hammers the city. Visibility drops to nothing — the dead can\'t see you either. Fewer encounters for the next 6 hours.' }; },
  },
  blackout: {
    when: 'post', minDay: 4,
    run: (s) => { s.flags.power = Math.min(s.flags.power ?? 1, 0.1); return { title: '🌑 Blackout', text: 'The grid fails district by district until the whole city goes dark. Only generators hum now.', morale: -8 }; },
  },
  looters: {
    when: 'post', minDay: 4,
    run: (s) => {
      const p = s.pois.filter((x) => ['supermarket', 'pharmacy', 'convenience'].includes(x.cat)).sort(() => 0.5 - Math.random())[0];
      if (!p) return null;
      for (const k of Object.keys(s.stock[p.id] || {})) s.stock[p.id][k] = Math.floor(s.stock[p.id][k] / 3);
      return { title: '🛒 Looters', text: `Looters stripped ${p.name}. Whatever is left there won't last.` };
    },
  },
  gunfire: {
    when: 'post', minDay: 4,
    run: (s) => {
      const p = s.pois.filter((x) => CATS[x.cat]?.tier === 1)[Math.floor(Math.random() * 10)];
      if (!p) return null;
      let moved = 0;
      for (const z of s.zombies) { if (moved > 25) break; if (distM(z, p) < 1500 && Math.random() < 0.5) { z.lat = p.lat + (Math.random() - 0.5) * 0.002; z.lng = p.lng + (Math.random() - 0.5) * 0.002; z.off = 1; moved++; } }
      return { title: '💥 Gunfire', text: `Long bursts of gunfire near ${p.name}. Dozens of the dead turn toward the sound. Stay away from there — or use the distraction.` };
    },
  },
  helicopter: { when: 'post', minDay: 5, run: (s) => ({ title: '🚁 Helicopter', text: `A helicopter sweeps low over the rooftops toward ${placeById(s, s.apoc.evacId)?.name}. Someone is still out there.`, morale: 6 }) },
};

function scheduleEvents(s, r, day) {
  const post = isPost(s) || at(day, 23) > s.apoc.outbreakT;
  const fired = s.dir.firedIds || [];
  const pool = Object.entries(EVENTS).filter(([id, e]) => day >= e.minDay
    && (e.when === 'any' || (e.when === 'post') === post)
    && (!e.test || e.test(s))
    && (id === 'downpour' || !fired.includes(id)));
  const n = Math.min(pool.length, post ? 2 : 1);
  for (const [id] of r.shuffle(pool).slice(0, n)) {
    const t = at(day, r.int(9, 20), r.pick([0, 15, 30, 45]));
    if (t > s.t) s.dir.events.push({ t, id });
  }
}

/** Called every game minute from the simulation. */
export function directorTick(s) {
  if (!s.dir?.events?.length) return;
  for (let i = s.dir.events.length - 1; i >= 0; i--) {
    const e = s.dir.events[i];
    if (e.t > s.t) continue;
    s.dir.events.splice(i, 1);
    const def = EVENTS[e.id];
    if (!def) continue;
    const res = def.run(s);
    if (!res) continue;
    (s.dir.firedIds ||= []).push(e.id);
    if (res.morale) s.player.morale = Math.max(0, Math.min(100, s.player.morale + res.morale));
    addLoreEntry(s, `${res.title} — Day ${dayOf(s.t)}, ${hhmm(s.t)}`, res.text);
    gameEvent(s, { kind: 'news', title: res.title, text: res.text });
  }
}
