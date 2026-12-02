// Static game data: skills, archetypes, traits, map categories, actions,
// safehouse structures and name tables.

export const SKILLS = {
  fitness:    { label: 'Fitness',    icon: '🏃', desc: 'Walk faster, tire slower, outrun the dead.' },
  scavenging: { label: 'Scavenging', icon: '🎒', desc: 'More loot, faster searches.' },
  medicine:   { label: 'Medicine',   icon: '🩺', desc: 'Heal more per med, cure bites with fewer meds.' },
  mechanics:  { label: 'Mechanics',  icon: '🔧', desc: 'Build and repair faster, stronger barricades.' },
  combat:     { label: 'Melee',      icon: '🪓', desc: 'Win close fights.' },
  firearms:   { label: 'Firearms',   icon: '🎯', desc: 'Shoot straight. Uses ammo, makes noise.' },
  stealth:    { label: 'Stealth',    icon: '🥷', desc: 'Fewer encounters, slip past the dead.' },
  charisma:   { label: 'Charisma',   icon: '🗣️', desc: 'Better prices, recruit survivors, morale.' },
};
export const SKILL_KEYS = Object.keys(SKILLS);
export const SKILL_MAX = 10;

export const ARCHETYPES = {
  nurse: {
    label: 'ER Nurse', icon: '🩺', money: 520, vehicle: true,
    skills: { medicine: 4, charisma: 2, fitness: 1 },
    items: { meds: 4 }, work: ['hospital', 'clinic'],
    blurb: 'Twelve-hour shifts taught you calm. The fever ward taught you fear.',
  },
  mechanic: {
    label: 'Mechanic', icon: '🔧', money: 450, vehicle: true,
    skills: { mechanics: 4, combat: 2, fitness: 1 },
    items: { materials: 5, fuel: 2 }, work: ['fuel', 'hardware'],
    blurb: 'You can fix anything with an engine. People are harder.',
  },
  veteran: {
    label: 'Army Veteran', icon: '🎖️', money: 360, vehicle: false,
    skills: { firearms: 4, combat: 3, fitness: 2, stealth: 1 },
    items: { ammo: 10 }, work: ['supermarket', 'bank', 'hardware'],
    blurb: 'Two tours overseas. Now night security. The quiet never felt safe.',
  },
  teacher: {
    label: 'Teacher', icon: '📚', money: 600, vehicle: true,
    skills: { charisma: 3, medicine: 1, scavenging: 1, stealth: 1 },
    items: { food: 2 }, work: ['school'],
    blurb: 'Thirty kids, one voice. You know how to keep a room from panicking.',
  },
  student: {
    label: 'Student', icon: '🎓', money: 180, vehicle: false,
    skills: { fitness: 3, stealth: 2, scavenging: 1 },
    items: {}, work: ['school', 'convenience'],
    blurb: 'Broke, fast, and underestimated. Mostly by yourself.',
  },
  cook: {
    label: 'Line Cook', icon: '🍳', money: 400, vehicle: false,
    skills: { scavenging: 3, combat: 1, charisma: 1, medicine: 1 },
    items: { food: 6 }, work: ['supermarket', 'convenience'],
    blurb: 'Knives, heat, chaos. Your kitchen was rehearsal.',
  },
  officer: {
    label: 'Police Officer', icon: '👮', money: 560, vehicle: true,
    skills: { firearms: 3, combat: 2, charisma: 1, fitness: 1 },
    items: { ammo: 14 }, work: ['police'],
    blurb: 'Six years on patrol. The radio has been strange all week.',
  },
  courier: {
    label: 'Delivery Driver', icon: '📦', money: 300, vehicle: true,
    skills: { fitness: 2, stealth: 2, scavenging: 2 },
    items: { food: 2 }, work: ['convenience', 'supermarket', 'pharmacy'],
    blurb: 'You know every back alley and every shortcut in town.',
  },
  pharmacist: {
    label: 'Pharmacist', icon: '💊', money: 820, vehicle: true,
    skills: { medicine: 3, scavenging: 1, charisma: 2 },
    items: { meds: 5 }, work: ['pharmacy'],
    blurb: 'Antiviral prescriptions tripled this week. Nobody asked why.',
  },
  firefighter: {
    label: 'Firefighter', icon: '🚒', money: 500, vehicle: true,
    skills: { fitness: 3, combat: 2, mechanics: 1, medicine: 1 },
    items: { materials: 2, meds: 1 }, work: ['fire'],
    blurb: 'You run toward disasters. This one runs back.',
  },
};

export const TRAITS = {
  athlete:   { label: 'Former athlete', fx: { skill: { fitness: 1 } }, desc: '+1 Fitness' },
  gearhead:  { label: 'Gearhead', fx: { skill: { mechanics: 1 } }, desc: '+1 Mechanics' },
  smooth:    { label: 'Smooth talker', fx: { skill: { charisma: 1 } }, desc: '+1 Charisma' },
  cautious:  { label: 'Cautious', fx: { skill: { stealth: 1 } }, desc: '+1 Stealth' },
  brawler:   { label: 'Bar brawler', fx: { skill: { combat: 1 } }, desc: '+1 Melee' },
  marksman:  { label: 'Hunting trips', fx: { skill: { firearms: 1 } }, desc: '+1 Firearms' },
  firstaid:  { label: 'First-aid course', fx: { skill: { medicine: 1 } }, desc: '+1 Medicine' },
  scrounger: { label: 'Dumpster diver', fx: { skill: { scavenging: 1 } }, desc: '+1 Scavenging' },
  hoarder:   { label: 'Hoarder', fx: { items: { food: 5 } }, desc: '+5 food at start' },
  savings:   { label: 'Rainy-day fund', fx: { money: 400 }, desc: '+$400 at start' },
  optimist:  { label: 'Optimist', fx: { morale: 15, moraleFloor: 20 }, desc: 'Morale never drops below 20' },
  nightowl:  { label: 'Night owl', fx: { nightStealth: 0.35 }, desc: '-35% encounters at night' },
  lightsleep:{ label: 'Light sleeper', fx: { nightDefense: 12 }, desc: '+12 defense during night attacks' },
  asthmatic: { label: 'Asthmatic', fx: { skill: { fitness: -1 }, items: { meds: 2 }, xp: 0.1 }, desc: '-1 Fitness, +2 meds, +10% XP' },
};

// Map categories. `osm` is used to classify OpenStreetMap tags.
export const CATS = {
  hospital:    { label: 'Hospital', icon: '🏥', color: '#ff5c5c' },
  clinic:      { label: 'Clinic', icon: '⚕️', color: '#ff8a8a' },
  pharmacy:    { label: 'Pharmacy', icon: '💊', color: '#7bd389' },
  supermarket: { label: 'Supermarket', icon: '🛒', color: '#f2b134' },
  convenience: { label: 'Corner store', icon: '🏪', color: '#f2cf6b' },
  hardware:    { label: 'Hardware store', icon: '🔨', color: '#c49a6c' },
  fuel:        { label: 'Gas station', icon: '⛽', color: '#e98b3a' },
  police:      { label: 'Police station', icon: '🚓', color: '#5c9dff' },
  fire:        { label: 'Fire station', icon: '🚒', color: '#ff7043' },
  school:      { label: 'School', icon: '🏫', color: '#b48cff' },
  bank:        { label: 'Bank', icon: '🏦', color: '#8fd3c7' },
  worship:     { label: 'Place of worship', icon: '⛪', color: '#d7c7a0' },
  park:        { label: 'Park', icon: '🌳', color: '#5fbf6a' },
  stadium:     { label: 'Stadium / Arena', icon: '🏟️', color: '#9fb4c7' },
  weapons:     { label: 'Outdoor & sports', icon: '🎯', color: '#c0c0c0' },
  neighbor:    { label: 'Neighbor\'s house', icon: '🏡', color: '#e6d3a3' },
};

export function classifyOSM(tags) {
  const a = tags.amenity, s = tags.shop, l = tags.leisure;
  if (a === 'hospital') return 'hospital';
  if (a === 'clinic' || a === 'doctors') return 'clinic';
  if (a === 'pharmacy' || s === 'chemist') return 'pharmacy';
  if (s === 'supermarket') return 'supermarket';
  if (s === 'convenience') return 'convenience';
  if (s === 'hardware' || s === 'doityourself') return 'hardware';
  if (a === 'fuel') return 'fuel';
  if (a === 'police') return 'police';
  if (a === 'fire_station') return 'fire';
  if (a === 'school' || a === 'university' || a === 'college') return 'school';
  if (a === 'bank') return 'bank';
  if (a === 'place_of_worship') return 'worship';
  if (l === 'park') return 'park';
  if (l === 'stadium' || l === 'sports_centre') return 'stadium';
  if (s === 'weapons' || s === 'outdoor' || s === 'sports') return 'weapons';
  return null;
}

// How many of each category to keep (nearest first).
export const CAT_CAP = {
  hospital: 2, clinic: 2, pharmacy: 3, supermarket: 3, convenience: 3, hardware: 2,
  fuel: 3, police: 1, fire: 1, school: 3, bank: 2, worship: 2, park: 3, stadium: 1, weapons: 1,
};
// Categories the game needs; synthesized if the real map has none nearby.
export const CAT_REQUIRED = ['hospital', 'pharmacy', 'supermarket', 'hardware', 'fuel', 'police', 'school', 'bank', 'park'];

// Initial loot stock per category once the outbreak starts.
export const CAT_STOCK = {
  hospital:    { meds: 14, materials: 3 },
  clinic:      { meds: 7 },
  pharmacy:    { meds: 10, food: 2 },
  supermarket: { food: 30, meds: 2, fuel: 1 },
  convenience: { food: 12, meds: 1 },
  hardware:    { materials: 22, fuel: 3 },
  fuel:        { fuel: 14, food: 4 },
  police:      { ammo: 30, meds: 3, materials: 2 },
  fire:        { meds: 5, materials: 8, fuel: 3 },
  school:      { food: 8, meds: 2, materials: 3 },
  bank:        { materials: 2 },
  worship:     { food: 6, meds: 2 },
  park:        { food: 3 },
  stadium:     { food: 6, meds: 3, materials: 4 },
  weapons:     { ammo: 26, materials: 4, food: 3 },
  neighbor:    { food: 5, meds: 1, materials: 2 },
};
// Danger multiplier for being at a place after the outbreak.
export const CAT_DANGER = {
  hospital: 2.6, clinic: 1.6, pharmacy: 1.4, supermarket: 1.5, convenience: 1.0, hardware: 1.1,
  fuel: 1.0, police: 2.0, fire: 1.3, school: 1.6, bank: 0.9, worship: 1.2, park: 0.8, stadium: 1.8,
  weapons: 1.2, neighbor: 0.7,
};

export const RES = {
  food:      { label: 'Food', icon: '🥫' },
  meds:      { label: 'Meds', icon: '💊' },
  materials: { label: 'Materials', icon: '🪵' },
  fuel:      { label: 'Fuel', icon: '⛽' },
  ammo:      { label: 'Ammo', icon: '🔹' },
};

/*
 Actions. `at`: list of categories, or 'home'. `when`: 'pre' | 'post' | 'any'.
 dur: base minutes. cost: resources/money spent. gain: resources gained.
 risk: encounter multiplier while working (post-outbreak only).
 loot: post-outbreak scavenging from the place's stock.
*/
export const ACTIONS = {
  // ---- shopping (pre-outbreak)
  buy_food:      { label: 'Buy groceries', icon: '🛒', at: ['supermarket'], when: 'pre', dur: 45, cost: { money: 70 }, gain: { food: 7 }, xp: 6 },
  stockpile:     { label: 'Stockpile (big cart)', icon: '🛒', at: ['supermarket'], when: 'pre', dur: 90, cost: { money: 190 }, gain: { food: 18 }, xp: 10 },
  buy_snacks:    { label: 'Grab canned food', icon: '🥫', at: ['convenience', 'fuel'], when: 'pre', dur: 15, cost: { money: 30 }, gain: { food: 3 }, xp: 3 },
  buy_meds:      { label: 'Buy first-aid & meds', icon: '💊', at: ['pharmacy'], when: 'pre', dur: 30, cost: { money: 60 }, gain: { meds: 3 }, xp: 6 },
  fill_rx:       { label: 'Fill the prescription', icon: '📄', at: ['pharmacy'], when: 'pre', dur: 25, cost: { money: 40 }, gain: { meds: 1 }, xp: 10, objectiveOnly: true },
  buy_materials: { label: 'Buy lumber & nails', icon: '🪵', at: ['hardware'], when: 'pre', dur: 40, cost: { money: 90 }, gain: { materials: 6 }, xp: 6 },
  buy_generator: { label: 'Buy a generator', icon: '🔌', at: ['hardware'], when: 'pre', dur: 50, cost: { money: 450 }, xp: 20, special: 'generator' },
  buy_fuel:      { label: 'Fill jerry cans', icon: '⛽', at: ['fuel'], when: 'pre', dur: 20, cost: { money: 45 }, gain: { fuel: 4 }, xp: 4 },
  buy_ammo:      { label: 'Buy ammunition', icon: '🔹', at: ['weapons'], when: 'pre', dur: 30, cost: { money: 110 }, gain: { ammo: 15 }, xp: 6 },
  withdraw:      { label: 'Withdraw savings', icon: '💵', at: ['bank'], when: 'pre', dur: 25, xp: 6, special: 'withdraw' },
  checkup:       { label: 'Get a check-up', icon: '🩹', at: ['clinic', 'hospital'], when: 'pre', dur: 50, cost: { money: 40 }, xp: 5, special: 'checkup' },
  // ---- information (pre-outbreak)
  investigate:   { label: 'Ask about the fever cases', icon: '🔍', at: ['hospital', 'clinic'], when: 'pre', dur: 60, xp: 25, special: 'investigate' },
  rumors:        { label: 'Ask about the rumors', icon: '📻', at: ['police', 'fire'], when: 'pre', dur: 35, xp: 20, special: 'rumors' },
  community:     { label: 'Join the vigil', icon: '🕯️', at: ['worship'], when: 'pre', dur: 60, xp: 10, gain: { morale: 15 } },
  train:         { label: 'Train (run & drills)', icon: '🏃', at: ['park', 'stadium'], when: 'any', dur: 60, xp: 22, special: 'train', risk: 0.6 },
  // ---- everywhere
  explore:       { label: 'Look around', icon: '👀', at: '*', when: 'any', dur: 20, xp: 8, special: 'explore', risk: 0.8 },
  // ---- post-outbreak scavenging
  scavenge:      { label: 'Scavenge', icon: '🎒', at: '*', when: 'post', dur: 70, xp: 18, loot: true, risk: 1.0 },
  quick_loot:    { label: 'Quick grab (fast, loud)', icon: '💨', at: '*', when: 'post', dur: 25, xp: 10, loot: 0.45, risk: 1.6 },
  survivors:     { label: 'Search for survivors', icon: '🧍', at: ['school', 'worship', 'stadium', 'hospital', 'police', 'fire'], when: 'post', dur: 60, xp: 20, special: 'survivors', risk: 1.2 },
  forage:        { label: 'Forage & set snares', icon: '🌿', at: ['park'], when: 'post', dur: 90, xp: 12, special: 'forage', risk: 0.5 },
  evacuate:      { label: 'Board the evacuation', icon: '🚁', at: ['evac'], when: 'post', dur: 10, special: 'evacuate' },
  // ---- people
  talk:          { label: 'Talk', icon: '💬', at: 'npc', when: 'any', dur: 20, xp: 8, special: 'talk' },
  recruit:       { label: 'Ask them to join you', icon: '🤝', at: 'npc', when: 'any', dur: 30, xp: 20, special: 'recruit' },
  // ---- safehouse
  sleep:         { label: 'Sleep until 07:00', icon: '🛏️', at: 'home', when: 'any', dur: 0, special: 'sleep' },
  nap:           { label: 'Rest (2 h)', icon: '🛋️', at: 'home', when: 'any', dur: 120, special: 'rest' },
  maintain:      { label: 'Maintenance', icon: '🧰', at: 'home', when: 'any', dur: 60, cost: { materials: 1 }, xp: 8, special: 'maintain' },
  patrol:        { label: 'Perimeter round', icon: '🔦', at: 'home', when: 'any', dur: 25, xp: 8, special: 'patrol', risk: 0.4 },
  cook:          { label: 'Cook a proper meal', icon: '🍲', at: 'home', when: 'any', dur: 40, cost: { food: 1 }, xp: 4, gain: { morale: 12 } },
  treat:         { label: 'Treat wounds', icon: '🩹', at: 'home', when: 'any', dur: 30, xp: 8, special: 'treat' },
  radio:         { label: 'Listen to the radio', icon: '📻', at: 'home', when: 'any', dur: 20, xp: 4, special: 'radio' },
  workout:       { label: 'Workout & drills', icon: '💪', at: 'home', when: 'any', dur: 45, xp: 12, special: 'workout' },
  go_home:       { label: 'Go home', icon: '🏠', at: 'home', when: 'any', dur: 0 },
  upgrade:       { label: 'Upgrade', icon: '🏗️', at: 'home', when: 'any', dur: 0, special: 'upgrade' },
};

// Safehouse structures. Each level: cost & build time (minutes).
export const STRUCTS = {
  barricade: {
    label: 'Barricades', icon: '🚪', desc: 'Boarded doors and windows. Main defense against night attacks.',
    levels: [
      { cost: { materials: 4 }, dur: 90, txt: 'Boarded ground-floor windows' },
      { cost: { materials: 7 }, dur: 120, txt: 'Reinforced doors, braced frames' },
      { cost: { materials: 11 }, dur: 180, txt: 'Steel-plated entry, fenced yard' },
    ],
  },
  alarm: {
    label: 'Alarm & traps', icon: '🔔', desc: 'Can-line alarms and spike traps. Extra defense, less damage when breached.',
    levels: [
      { cost: { materials: 2 }, dur: 45, txt: 'Tin-can tripwires' },
      { cost: { materials: 5, fuel: 1 }, dur: 90, txt: 'Spike pits and motion lights' },
    ],
  },
  generator: {
    label: 'Generator', icon: '🔌', desc: 'Burns 1 fuel per night. Power lifts morale and runs the radio.',
    levels: [
      { cost: { materials: 6, fuel: 2 }, dur: 150, txt: 'Salvaged generator, wired in', postOnly: true },
    ],
  },
  water: {
    label: 'Rain collectors', icon: '💧', desc: 'Each level saves 1 food per day (water and garden).',
    levels: [
      { cost: { materials: 3 }, dur: 60, txt: 'Barrels on the downspouts' },
      { cost: { materials: 6 }, dur: 120, txt: 'Filters and a planter bed' },
    ],
  },
  infirmary: {
    label: 'Infirmary', icon: '🛏️', desc: 'Faster healing while resting; treating bites uses fewer meds.',
    levels: [
      { cost: { materials: 3, meds: 1 }, dur: 60, txt: 'Clean room, cot and supplies' },
      { cost: { materials: 6, meds: 2 }, dur: 120, txt: 'Sterile station with IV stand' },
    ],
  },
};

export const PRESETS = [
  { name: 'Times Square, New York', lat: 40.758, lng: -73.9855 },
  { name: 'Downtown Los Angeles', lat: 34.0459, lng: -118.2508 },
  { name: 'Wicker Park, Chicago', lat: 41.9088, lng: -87.6796 },
  { name: 'Camden Town, London', lat: 51.5392, lng: -0.1426 },
  { name: 'Centro Histórico, CDMX', lat: 19.4326, lng: -99.1332 },
  { name: 'Gangnam, Seoul', lat: 37.4979, lng: 127.0276 },
  { name: 'Shibuya, Tokyo', lat: 35.6595, lng: 139.7005 },
  { name: 'Puerta del Sol, Madrid', lat: 40.4168, lng: -3.7038 },
];

export const FIRST = ['Alex','Maya','Jordan','Elena','Marcus','Priya','Diego','Hana','Owen','Zoe','Malik','Sofia','Theo','Amara','Lucas','Ines','Ravi','Nora','Kenji','Leah','Mateo','Grace','Sam','Yara','Felix','Ruth','Omar','Ivy','Caleb','Lena','Andre','Mira','Jonah','Aisha','Victor','Clara','Tariq','Rosa','Eli','June','Darius','Nina','Hugo','Talia','Wes','Iris','Kofi','Paige','Bruno','Selin','Dmitri','Esme','Rafael','Lucia','Cole','Min-jun','Gabriel','Ada','Nico','Beatriz'];
export const LAST = ['Reyes','Okafor','Novak','Hartley','Chen','Moreau','Kowalski','Bianchi','Nakamura','Sullivan','Haddad','Lindqvist','Castillo','Adeyemi','Fischer','Morales','Park','Delgado','Ward','Petrov','Silva','Brennan','Kaur','Osei','Rossi','Kim','Duarte','Abbott','Varga','Mendes','Holloway','Ibarra','Quinn','Sato','Vance','Ortega','Mbeki','Lund','Navarro','Pike'];
export const HOMETOWNS = ['Tucson','Lisbon','a farm outside Omaha','Manila','Glasgow','Lagos','Monterrey','Busan','Kraków','New Orleans','Detroit','Valparaíso','Accra','Leeds','Medellín','Halifax','Osaka','Marseille','El Paso','Cork'];

// Fallback place names when real map data is unavailable.
export const FAKE_NAMES = {
  hospital: ['St. Agnes Memorial Hospital', 'Mercy General Hospital', 'Riverside Medical Center'],
  clinic: ['Northside Urgent Care', 'Lakeview Family Clinic'],
  pharmacy: ['Corner Rx Pharmacy', 'WellPoint Drugs', 'Lindell Apothecary'],
  supermarket: ['FreshMart', 'ValuGrocer', 'Harvest Foods'],
  convenience: ['Quick Stop', '24/7 Mini Mart', 'Lucky Deli'],
  hardware: ['Benson Hardware', 'BuildRight Supply'],
  fuel: ['Speedline Gas', 'Petro Express', 'Corner Fuel'],
  police: ['12th Precinct'],
  fire: ['Engine Company 9'],
  school: ['Lincoln Elementary', 'Westfield High School', 'Harbor Middle School'],
  bank: ['First Federal Bank', 'Union Savings'],
  worship: ['St. Michael\'s Church', 'Grace Community Chapel'],
  park: ['Memorial Park', 'Riverside Green', 'Oak Hollow Park'],
  stadium: ['Municipal Stadium'],
  weapons: ['Trailhead Outfitters'],
};
