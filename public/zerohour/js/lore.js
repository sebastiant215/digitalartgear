// Procedural lore: the apocalypse itself (fixed per apocalypse seed),
// and everything per-run: your character, the people around you,
// stories for every real place on the map, and daily journal entries.
import { RNG } from './rng.js';
import { ARCHETYPES, TRAITS, FIRST, LAST, HOMETOWNS, CATS } from './data.js';
import { distM, offset } from './world.js';

export const DAY = 1440;
export const START_T = 7 * 60; // Day 1, 07:00

const PATHO_A = ['Hollow', 'Marrow', 'Grey', 'Lazarus', 'Ashen', 'Cinder', 'Pale', 'Hunger', 'Wake', 'Ferrous'];
const PATHO_B = ['Fever', 'Flu', 'Syndrome', 'Sleep', 'Rot', 'Plague', 'Sickness'];
const PATHO_CODE = ['KR-7', 'H9-Δ', 'NXV-2', 'Strain 31', 'ORV-11', 'P-Zero', 'MDV-4'];
const SYMPTOMS = [
  'a fever that spikes past 41°C, black veins along the neck, and a hunger no IV can satisfy',
  'glassy eyes, chattering teeth, and long stretches of total silence before the violence',
  'grey skin, bleeding gums and a heart rate that drops to almost nothing — then surges',
  'migraines, light sensitivity, and patients who bite orderlies while still sedated',
];
const P0_JOBS = ['a lab courier', 'a cargo-ship deckhand', 'a wildlife researcher', 'a night-shift orderly', 'a university virologist', 'a sanitation worker', 'a long-haul trucker'];
const P0_HOW = [
  'came back from a research expedition with a bandaged hand',
  'collapsed after unloading a refrigerated container nobody had a manifest for',
  'was bitten by a stray dog in an alley nearby — the dog was never found',
  'cut themselves on a broken sample vial during a delivery',
  'went swimming in the reservoir the week the fish started dying',
];

export function hhmm(t) {
  const m = ((t % DAY) + DAY) % DAY;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(Math.floor(m % 60)).padStart(2, '0');
}
export function dayOf(t) { return Math.floor(t / DAY) + 1; }
export function at(day, h, m = 0) { return (day - 1) * DAY + h * 60 + m; }

// Name pool for the current city (set from city research).
let POOL = { first: FIRST, last: LAST, towns: HOMETOWNS };
export function setLocale(pool) { POOL = pool?.first ? pool : { first: FIRST, last: LAST, towns: HOMETOWNS }; }
export function localFirst(r) { return r.pick(POOL.first); }
function personName(r) { return `${r.pick(POOL.first)} ${r.pick(POOL.last)}`; }

/** Same seed + same place => identical apocalypse. */
export function genApocalypse(seed, center, placeName, pois, prof = {}) {
  const r = new RNG(seed);
  const pathogen = {
    name: `${r.pick(PATHO_A)} ${r.pick(PATHO_B)}`,
    code: r.pick(PATHO_CODE),
    symptoms: r.pick(SYMPTOMS),
  };
  const hospitals = pois.filter((p) => p.cat === 'hospital');
  const origin = hospitals.length ? r.pick(hospitals) : r.pick(pois.filter((p) => ['clinic', 'school', 'stadium', 'police'].includes(p.cat)).concat(pois).slice(0, 6));
  const p0 = { name: personName(r), job: r.pick(P0_JOBS), how: r.pick(P0_HOW), age: r.int(24, 61) };

  const outbreakT = at(4, r.int(3, 20), r.pick([0, 15, 30, 45]));
  const evacCands = pois.filter((p) => p.cat === 'stadium' || p.cat === 'park');
  const evac = (evacCands.length ? evacCands : pois).slice().sort((a, b) => distM(b, origin) - distM(a, origin))[0];
  const city = placeName || 'the city';
  const police = pois.find((p) => p.cat === 'police');
  const stadium = pois.find((p) => p.cat === 'stadium') || evac;
  const n1 = r.int(4, 9);

  const src = prof.media ? `${prof.media}: ` : '';
  const army = prof.military || 'National Guard';
  const cops = prof.policeName || 'Police';
  const news = [
    { t: at(1, 7, 40), title: 'Unexplained fever cases', text: `${src}${n1} people have been admitted to ${origin.name} with an unexplained fever. Hospital officials say there is "no cause for public concern."` },
    { t: at(1, 19, 0), title: `"${pathogen.name}"`, text: `Social media has a name for it now: the ${pathogen.name}. A leaked photo from ${origin.name} shows a patient restrained to a bed with zip ties.` },
    { t: at(2, 9, 15), title: 'Health team arrives', text: `A federal health team has arrived in ${city}. The pathogen is being tracked as ${pathogen.code}. Symptoms: ${pathogen.symptoms}.` },
    { t: at(2, 21, 30), title: 'Violent incidents', text: `${src}${cops[0].toUpperCase() + cops.slice(1)} report several violent assaults within a mile of ${origin.name}. Witnesses describe attackers who "didn't stop when they were hit."` },
    { t: at(3, 8, 0), title: 'Panic buying', text: 'Shelves are emptying across town. Expect prices to jump and stock to run short at every store.', effect: 'prices' },
    { t: at(3, 12, 30), title: 'Banks freeze withdrawals', text: 'After a run on cash machines, banks have frozen withdrawals "until further notice".', effect: 'banks' },
    { t: at(3, 21, 0), title: 'Curfew', text: `${src}A dusk-to-dawn curfew is in effect. ${army[0].toUpperCase() + army.slice(1)} trucks were seen staging at ${stadium.name}.` },
    { t: outbreakT, title: 'ZERO HOUR', text: `It happens all at once. Sirens from ${origin.name}, then everywhere. The sick are not sick anymore. They are hunting.`, effect: 'outbreak' },
    { t: at(5, 10, 0), title: 'Emergency broadcast', text: 'A looping message: "Stay indoors. Do not approach the infected. Await instructions."' },
    { t: at(7, 8, 0), title: 'Evacuation announced', text: `${army[0].toUpperCase() + army.slice(1)} will evacuate civilians from ${evac.name} on Day 10 at 12:00. Helicopters will hold until 14:00. Anyone not there will be left behind.`, effect: 'evac' },
    { t: at(9, 18, 0), title: 'Last call', text: `Repeat: evacuation from ${evac.name}, tomorrow 12:00. This is the last broadcast.` },
  ];
  return {
    seed, center, placeName: city, pathogen, p0,
    originId: origin.id, evacId: evac.id, policeId: police?.id || null,
    outbreakT, evacT: at(10, 12, 0), evacEnd: at(10, 14, 0),
    news, intensity: prof.intensity || 1, response: prof.response || 1, quakeZone: !!prof.quakeZone, rainy: !!prof.rainy,
  };
}

// ---------------------------------------------------------------- characters

const REGRETS = [
  'never called their father back after the funeral',
  'left a good job over a stupid argument',
  'owes money to the wrong people',
  'promised to visit home this Christmas and already knows they won\'t',
  'still hasn\'t unpacked from the last move',
  'quit therapy two weeks ago',
  'let a friendship die out of pride',
];
const QUIRKS = [
  'counts steps when nervous', 'hums old songs under their breath', 'keeps a pocketknife from their grandmother',
  'can\'t sleep without the TV on', 'writes everything down', 'collects bus tickets', 'talks to stray cats',
];
const FAMILY_REL = [
  { rel: 'daughter', age: [6, 12], where: 'school' },
  { rel: 'son', age: [7, 15], where: 'school' },
  { rel: 'little sister', age: [14, 19], where: 'school' },
  { rel: 'partner', age: [25, 50], where: 'work' },
  { rel: 'mother', age: [58, 79], where: 'worship' },
  { rel: 'grandfather', age: [72, 88], where: 'clinic' },
];
const NPC_JOBS = ['bus driver', 'retired surgeon', 'barista', 'electrician', 'paralegal', 'roofer', 'sound engineer', 'crossing guard', 'pastry chef', 'security guard', 'vet tech', 'locksmith', 'taxi driver'];
const NPC_SECRETS = [
  'has been hiding a bite on their forearm since yesterday — "just a dog"',
  'keeps a revolver in a shoebox under the bed',
  'stole medication from work last week and won\'t say why',
  'knows a way onto the roof of the building next door',
  'has a ham radio and has been hearing military chatter',
  'was in the ward at the hospital when the first patient woke up',
  'has a cellar full of canned food from a "prepper phase"',
];
const ROLES = {
  fighter: { label: 'Fighter', desc: '+12 defense at night' },
  medic:   { label: 'Medic', desc: 'Heals you while resting' },
  builder: { label: 'Builder', desc: 'Barricades decay half as fast' },
  scout:   { label: 'Scout', desc: 'Patrols cut threat further' },
  cook:    { label: 'Cook', desc: '+6 morale a day' },
  kid:     { label: 'Kid', desc: '+10 morale, needs protecting' },
};
export { ROLES };

export function genCharacter(r, custom = null) {
  const archKey = custom?.archetype || r.pick(Object.keys(ARCHETYPES));
  const arch = ARCHETYPES[archKey];
  const traits = custom?.traits?.length ? custom.traits : r.pickN(Object.keys(TRAITS), 2);
  const name = (custom?.name || '').trim() || personName(r);
  const age = custom?.age || (archKey === 'student' ? r.int(18, 24) : r.int(24, 58));
  const home = r.pick(POOL.towns);
  const years = r.int(1, 14);
  const regret = r.pick(REGRETS);
  const quirk = r.pick(QUIRKS);
  const first = name.split(' ')[0];
  const story =
    `${name}, ${age}. ${arch.label}. Grew up in ${home} and moved here ${years} year${years > 1 ? 's' : ''} ago. ${arch.blurb} ` +
    `${first} ${quirk}, and ${regret}.`;
  return { name, first, age, archetype: archKey, traits, story, hometown: home };
}

export function genNPCs(r, ch, pois, homePoiId, spawnPoiId) {
  const npcs = [];
  const byCat = (cats) => pois.filter((p) => cats.includes(p.cat));
  const used = new Set();
  const mk = (rel, ageRange, poi, role, extra = {}) => {
    let name = personName(r);
    if (/daughter|son|sister|mother|grandfather/.test(rel)) name = `${r.pick(POOL.first)} ${ch.name.split(' ').slice(-1)[0]}`;
    const n = {
      id: 'n' + npcs.length, name, first: name.split(' ')[0], age: r.int(ageRange[0], ageRange[1]), rel,
      job: rel === 'daughter' || rel === 'son' || rel === 'little sister' ? 'student' : r.pick(NPC_JOBS),
      poiId: poi.id, role, secret: r.pick(NPC_SECRETS.filter((s) => !used.has(s))),
      status: 'unmet', trust: 0, ...extra,
    };
    used.add(n.secret);
    n.story = npcStory(r, n, poi);
    npcs.push(n);
    return n;
  };
  // family
  const fam = r.pick(FAMILY_REL);
  let famPoi = fam.where === 'school' ? r.pick(byCat(['school'])) : fam.where === 'work'
    ? r.pick(byCat(['supermarket', 'bank', 'hardware', 'clinic', 'pharmacy', 'fire', 'office', 'eatery', 'store']))
    : r.pick(byCat([fam.where, 'worship', 'clinic', 'park']));
  famPoi ||= r.pick(pois);
  const famRole = fam.age[1] < 16 ? 'kid' : fam.rel === 'partner' ? r.pick(['fighter', 'builder', 'medic']) : fam.rel === 'little sister' ? 'scout' : 'cook';
  mk(fam.rel, fam.age, famPoi, famRole, { family: true });
  // neighbor
  mk('neighbor', [30, 82], pois.find((p) => p.id === homePoiId + '-n') || r.pick(pois), r.pick(['builder', 'medic', 'cook', 'fighter']), { neighbor: true });
  // coworker at spawn
  const spawn = pois.find((p) => p.id === spawnPoiId);
  if (spawn && spawn.id !== homePoiId) mk('coworker', [22, 60], spawn, r.pick(['fighter', 'scout', 'medic']));
  // strangers
  const strangerSpots = r.shuffle(byCat(['worship', 'stadium', 'fire', 'police', 'convenience', 'park', 'eatery', 'hotel', 'house']));
  for (let i = 0; i < 2 && i < strangerSpots.length; i++) mk('stranger', [19, 70], strangerSpots[i], r.pick(['fighter', 'scout', 'builder', 'medic', 'cook']));
  return npcs;
}

function npcStory(r, n, poi) {
  const bits = {
    daughter: [`Your daughter. Draws zombies in the margins of her math homework "because they're funny." Attends ${poi.name}.`],
    son: [`Your son. Obsessed with survival videos and absolutely sure he'd be good at this. Attends ${poi.name}.`],
    'little sister': [`Your little sister. Moved in after a fight with your parents. Takes classes at ${poi.name} and texts you memes at 2am.`],
    partner: [`Your partner, ${n.age}. Works as a ${n.job} near ${poi.name}. You argued this morning about nothing.`],
    mother: [`Your mother. Stubborn, devout, and refuses to own a mobile phone. Spends her afternoons at ${poi.name}.`],
    grandfather: [`Your grandfather. A retired ${n.job} with a bad heart. Has an appointment at ${poi.name} this week.`],
    neighbor: [`${n.age}, a ${n.job}. Lives next door. Waves every morning, borrows tools and never returns them.`],
    coworker: [`A ${n.job} you work with at ${poi.name}. Always early, always talking about the news.`],
    stranger: [
      `A ${n.job}, ${n.age}, who seems to spend a lot of time around ${poi.name}.`,
      `${n.age}. Used to be a ${n.job}. You've seen them at ${poi.name}, watching the street.`,
    ],
  };
  return r.pick(bits[n.rel] || bits.stranger);
}

// ---------------------------------------------------------------- places

const PRE_STORIES = {
  hospital: ['Ambulances stack up at the bay. A security guard turns away visitors with a printed sign: "Isolation Protocol".', 'The ER waiting room is full of people who all have the same cough.'],
  clinic: ['A handwritten note on the door: "No walk-ins with fever. Call ahead."', 'The receptionist wears two masks and doesn\'t look up.'],
  pharmacy: ['The flu medicine aisle is stripped bare. The pharmacist is rationing antiseptics.', 'Line out the door. Someone is arguing about antivirals.'],
  supermarket: ['Carts piled high with water and canned beans. A manager tapes up "LIMIT 4 PER CUSTOMER".', 'Music still plays over the speakers. The bread shelf is empty.'],
  convenience: ['The clerk keeps a baseball bat behind the counter now.', 'Lottery tickets and energy drinks — and a TV looping the news.'],
  hardware: ['Plywood and nails are flying off the shelves. The owner has started taking cash only.', 'A contractor is buying every padlock in the store.'],
  fuel: ['A line of cars wraps around the block. Pump 3 is out of order.', 'The attendant says the tanker didn\'t come this morning.'],
  police: ['Officers carry riot gear into the building. Nobody answers questions at the front desk.', 'The parking lot is full of cruisers that never seem to leave.'],
  fire: ['The trucks are out more than they\'re in. A firefighter smokes alone by the bay door.'],
  school: ['Half the classrooms are empty. Parents keep showing up early to collect kids.', 'A nurse is taking temperatures at the gate.'],
  bank: ['The ATM is out of cash. A queue forms anyway.'],
  worship: ['Candles burn day and night. The congregation doubled overnight.'],
  park: ['Joggers, dog walkers, kids on swings — like nothing is happening.', 'A man on a bench reads the news on his phone, then just stares.'],
  stadium: ['Army trucks idle in the lot. Chain-link fencing goes up around the entrance.'],
  weapons: ['The owner checks IDs twice. The ammo shelf is half empty.'],
  neighbor: ['Lights on, curtains drawn. You hear the TV through the wall.'],
  eatery: ['Half the tables are empty. The cook watches the news on a phone propped against the register.', 'Takeout only, says the sign. Staff wear gloves and won\'t touch the cash.'],
  store: ['The clerk says the batteries and flashlights sold out this morning.', 'A handwritten sign: "Closing early — family emergency."'],
  office: ['Lights on in an empty lobby. Half the staff called in sick.', 'A security guard dozes at the front desk with the radio on.'],
  hotel: ['The lobby is full of stranded travelers arguing about cancelled flights.', 'A guest in room 4 hasn\'t come out since Tuesday. Housekeeping won\'t knock.'],
  civic: ['A line of people waiting for answers nobody here has.', 'Flyers on the board: "Free flu checks". Someone has written "LIES" across them.'],
  garage: ['A mechanic is siphoning fuel into cans "just in case".', 'Cars with smashed windshields wait in the lot. Nobody explains why.'],
  vet: ['A dog won\'t stop howling in the back. The vet looks like she hasn\'t slept.'],
  house: ['Curtains drawn. A car packed with suitcases sits in the driveway.', 'Kids\' bikes on the lawn. Someone is taping the windows from the inside.', 'The porch light is on in broad daylight. A dog barks behind the door.'],
};
const POST_STORIES = {
  hospital: ['Gurneys block the corridors. Something is moving behind every curtain.'],
  clinic: ['The door hangs open. Blood smears lead to the back room.'],
  pharmacy: ['The security gate is half down. Someone tried to get in and didn\'t get back out.'],
  supermarket: ['Shopping carts are overturned in the lot. The automatic doors open and close on a body.'],
  convenience: ['The windows are smashed. The bat is gone from behind the counter.'],
  hardware: ['Plywood barricades from the inside — but the back door is wide open.'],
  fuel: ['A car is still at pump 2, engine running, driver door open.'],
  police: ['The cruisers are gone. The cells are not empty, and the things inside are awake.'],
  fire: ['The bay doors are open. A truck sits with its ladder raised over nothing.'],
  school: ['Backpacks in the hallway. Drawings on the walls. Slow footsteps upstairs.'],
  bank: ['Money on the floor. Nobody bothered to take it.'],
  worship: ['The doors are chained from the inside. Someone is still singing.'],
  park: ['The swings move in the wind. The dead wander between the trees.'],
  stadium: ['Floodlights on. Fences and army trucks, but the soldiers are thinning out.'],
  weapons: ['Gun racks empty. Shells scattered across the floor.'],
  neighbor: ['The TV is still on next door. Nobody is laughing at it.'],
  eatery: ['Chairs stacked against the door. The kitchen smells of rot and something worse.'],
  store: ['Shelves knocked over. Someone took everything useful — almost.'],
  office: ['Elevators stuck between floors. Something is pounding on the doors from inside.'],
  hotel: ['Room doors hang open down every corridor. A suitcase blocks the stairwell.'],
  civic: ['An emergency shelter that didn\'t hold. Cots, blankets, and silence.'],
  garage: ['Tools scattered across the floor. A car on the lift, keys still in it.'],
  vet: ['Empty cages, open doors. The animals got out. So did something else.'],
  house: ['Front door kicked in. Family photos on the floor.', 'Boarded windows, but the back door is open. Too quiet.', 'A note on the door: "Gone to my sister\'s. Don\'t follow."'],
};

export function poiStory(runSeed, poi, apoc, post) {
  const r = new RNG(runSeed ^ hashId(poi.id) ^ (post ? 77 : 11));
  let txt = r.pick((post ? POST_STORIES : PRE_STORIES)[poi.cat] || ['Quiet. Too quiet.']);
  if (poi.id === apoc.originId) {
    txt = post
      ? `Ground zero. This is where ${apoc.p0.name} was brought in. The dead pour out of every exit.`
      : `Patient zero was admitted here: ${apoc.p0.name}, ${apoc.p0.age}, ${apoc.p0.job} who ${apoc.p0.how}. ` + txt;
  }
  return txt;
}

const RESIDENTS = ['an elderly couple', 'a young nurse fresh off a night shift', 'a father with two kids peeking behind him', 'a retired firefighter', 'a nervous college student', 'a woman with a bandaged hand', 'a man in a bathrobe holding a golf club'];
const KNOCK_LINES = [
  { t: 'They\'ve been listening to the police scanner all night. "Something is very wrong downtown," they say.', mood: -2 },
  { t: 'They\'re packing the car to leave the city. They press a few cans of food into your hands. "Take care of yourself."', gift: { res: 'food', n: 2 }, mood: 4 },
  { t: 'They only talk through the chain on the door. "We\'re not opening for anyone. Not anymore."', mood: -3 },
  { t: 'They invite you in for coffee and tell you their cousin works at the hospital. "They\'re not letting anyone leave."', mood: 2 },
  { t: 'They give you a spare first-aid kit. "Just in case. We bought three."', gift: { res: 'meds', n: 1 }, mood: 3 },
  { t: 'Nobody answers. Through the window you see the TV on, a plate of food, an empty chair.', mood: -1 },
];

/** Meeting the people who live in a real house on the map. */
export function knockStory(runSeed, poi) {
  const r = new RNG(runSeed ^ hashId(poi.id) ^ 991);
  const who = r.pick(RESIDENTS);
  const l = r.pick(KNOCK_LINES);
  const first = r.pick(POOL.first);
  const text = l.t.startsWith('Nobody') ? l.t : `${first}, ${who}, opens the door. ${l.t}`;
  return { text, gift: l.gift, mood: l.mood || 0 };
}

function hashId(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

/** Neighbor's house: a pseudo-place right next to home. */
export function neighborPoi(home) {
  const pos = offset(home, 38, 1.2);
  let addr = 'Next door';
  if (home.number && /^\d+$/.test(home.number) && home.street) addr = `${+home.number + 2} ${home.street}`;
  return { id: 'home-n', cat: 'neighbor', name: 'Neighbor\'s house', ...pos, address: addr, real: false, dist: 0 };
}

// ---------------------------------------------------------------- journal

const MOOD = [
  [80, ['Felt strong today. Almost hopeful.', 'Strange how calm I feel.']],
  [55, ['Holding it together.', 'Tired, but okay.']],
  [30, ['Hard to keep my hands from shaking.', 'I keep replaying everything in my head.']],
  [0, ['I don\'t know how much longer I can do this.', 'Everything feels far away.']],
];

export function journalEntry(r, s, day, events) {
  const mood = MOOD.find(([th]) => s.player.morale >= th)[1];
  const parts = [];
  const pre = s.t < s.apoc.outbreakT;
  if (day === 1) parts.push(`Something is wrong in ${s.apoc.placeName}. Everyone is pretending it isn't.`);
  if (events.places.length) parts.push(`Went to ${listJoin([...new Set(events.places)].slice(0, 4))}.`);
  if (events.bought.length) parts.push(`Picked up ${listJoin(events.bought.slice(0, 3))}.`);
  if (events.fights) parts.push(events.fights === 1 ? 'Ran into one of them. Still shaking.' : `Ran into them ${events.fights} times today.`);
  if (events.built) parts.push('Worked on the house. Every nail feels like a vote for staying alive.');
  if (events.newsTitle) parts.push(pre ? `The news: "${events.newsTitle}". ` + r.pick(['Nobody is saying it out loud.', 'I turned it off. Then on again.']) : `Radio said: "${events.newsTitle}".`);
  if (!pre && s.allies.length) parts.push(`${listJoin(s.allies.map((id) => s.npcs.find((n) => n.id === id)?.first).filter(Boolean))} ${s.allies.length > 1 ? 'are' : 'is'} with me.`);
  parts.push(r.pick(mood));
  return parts.join(' ');
}

function listJoin(a) {
  if (a.length <= 1) return a[0] || '';
  return a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
}

export function encounterText(r, n, where, night) {
  const one = [
    `A shape lurches out from behind a parked car${where ? ` near ${where}` : ''}.`,
    'Something in a torn uniform turns its head toward you. Too fast.',
    'You hear wet breathing. One of them is right around the corner.',
  ];
  const many = [
    `${n} of them shamble out of the dark${where ? ` by ${where}` : ''}, drawn by the noise.`,
    `A small pack — ${n} — catches your scent and starts to run.`,
    `${n} figures stand in the road. All at once, they turn.`,
  ];
  return (night ? '🌙 ' : '') + r.pick(n === 1 ? one : many);
}

export function echoNote(e) {
  return `A notebook in the dust. The name on the cover: ${e.name}, ${ARCHETYPES[e.archetype]?.label || 'survivor'}. ` +
    `The last entry is from Day ${e.day}: "${e.last || 'If anyone finds this — don\'t go out at night.'}"`;
}

export function catLabel(cat) { return CATS[cat]?.label || cat; }
