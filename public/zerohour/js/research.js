// City research: before an apocalypse is generated, look the city up
// (OpenStreetMap / Nominatim, Wikipedia, Wikidata) and turn what we learn
// into a profile that shapes names, money, news, and how the outbreak spreads.
import { distM } from './world.js';

const NOMINATIM = 'https://nominatim.openstreetmap.org';

// ------------------------------------------------------------- locales
export const NAME_POOLS = {
  co: {
    first: ['Valentina', 'Santiago', 'Mariana', 'Sebastián', 'Camila', 'Andrés', 'Daniela', 'Juan Pablo', 'Luisa', 'Alejandro', 'Natalia', 'Felipe', 'Laura', 'Carlos', 'Paula', 'Jhon', 'Manuela', 'Esteban', 'Isabella', 'Cristian', 'Ángela', 'Diego', 'Sara', 'Mateo', 'Gloria', 'Hernán', 'Luz Marina', 'Óscar', 'Yuliana', 'Jorge', 'Sofía', 'Julián', 'Carolina', 'Mauricio', 'Lina', 'Fabio'],
    last: ['Giraldo', 'Restrepo', 'Gómez', 'Rodríguez', 'Ospina', 'Londoño', 'Castaño', 'Hernández', 'Valencia', 'Zuluaga', 'Cardona', 'Arango', 'Montoya', 'Quintero', 'Ramírez', 'Osorio', 'Marín', 'Jaramillo', 'Salazar', 'Henao', 'Álvarez', 'Bedoya', 'Ocampo', 'Patiño', 'Agudelo', 'Duque', 'Loaiza', 'Buitrago'],
    towns: ['Pereira', 'Manizales', 'Calarcá', 'Medellín', 'Cali', 'Bogotá', 'Montenegro', 'La Tebaida', 'Circasia', 'Ibagué', 'Tuluá', 'Filandia', 'Salento', 'Quimbaya'],
  },
  es: {
    first: ['Lucía', 'Pablo', 'María', 'Javier', 'Carmen', 'Alejandro', 'Elena', 'Diego', 'Sofía', 'Miguel', 'Paula', 'Antonio', 'Marta', 'Raúl', 'Ana', 'Luis', 'Isabel', 'Jorge', 'Rocío', 'Héctor'],
    last: ['García', 'Martínez', 'López', 'Sánchez', 'Pérez', 'González', 'Fernández', 'Torres', 'Ramírez', 'Flores', 'Romero', 'Morales', 'Ruiz', 'Vargas', 'Castillo', 'Reyes', 'Ortiz', 'Navarro'],
    towns: ['Sevilla', 'Guadalajara', 'Monterrey', 'Lima', 'Quito', 'Valparaíso', 'Rosario', 'Valencia', 'Puebla', 'Arequipa'],
  },
  pt: {
    first: ['Ana', 'João', 'Beatriz', 'Pedro', 'Mariana', 'Lucas', 'Juliana', 'Rafael', 'Camila', 'Gabriel', 'Larissa', 'Thiago', 'Fernanda', 'Bruno'],
    last: ['Silva', 'Santos', 'Oliveira', 'Souza', 'Pereira', 'Costa', 'Rodrigues', 'Almeida', 'Lima', 'Carvalho', 'Ferreira', 'Ribeiro'],
    towns: ['Recife', 'Porto', 'Salvador', 'Curitiba', 'Fortaleza', 'Coimbra', 'Belém', 'Manaus'],
  },
  fr: {
    first: ['Camille', 'Louis', 'Léa', 'Hugo', 'Manon', 'Lucas', 'Chloé', 'Jules', 'Inès', 'Théo', 'Sarah', 'Nathan'],
    last: ['Martin', 'Bernard', 'Dubois', 'Thomas', 'Robert', 'Richard', 'Petit', 'Durand', 'Leroy', 'Moreau', 'Simon', 'Laurent'],
    towns: ['Lyon', 'Lille', 'Nantes', 'Bordeaux', 'Toulouse', 'Rennes', 'Marseille', 'Dijon'],
  },
  de: {
    first: ['Lena', 'Lukas', 'Anna', 'Jonas', 'Laura', 'Felix', 'Hannah', 'Paul', 'Lea', 'Leon', 'Marie', 'Max'],
    last: ['Müller', 'Schmidt', 'Schneider', 'Fischer', 'Weber', 'Meyer', 'Wagner', 'Becker', 'Schulz', 'Hoffmann', 'Koch', 'Richter'],
    towns: ['Leipzig', 'Bremen', 'Köln', 'Dresden', 'Kassel', 'Graz', 'Hamburg', 'Mainz'],
  },
  it: {
    first: ['Giulia', 'Marco', 'Chiara', 'Luca', 'Sara', 'Matteo', 'Francesca', 'Andrea', 'Elena', 'Davide'],
    last: ['Rossi', 'Russo', 'Ferrari', 'Esposito', 'Bianchi', 'Romano', 'Colombo', 'Ricci', 'Marino', 'Greco'],
    towns: ['Bologna', 'Napoli', 'Torino', 'Bari', 'Verona', 'Palermo', 'Genova'],
  },
  ko: {
    first: ['Min-jun', 'Seo-yeon', 'Ji-ho', 'Ha-eun', 'Do-yun', 'Ji-woo', 'Seo-jun', 'Su-ah', 'Ye-jun', 'Ji-min'],
    last: ['Kim', 'Lee', 'Park', 'Choi', 'Jung', 'Kang', 'Cho', 'Yoon', 'Jang', 'Lim'],
    towns: ['Busan', 'Daegu', 'Incheon', 'Gwangju', 'Daejeon', 'Ulsan', 'Jeonju'],
  },
  ja: {
    first: ['Haruto', 'Yui', 'Sota', 'Aoi', 'Ren', 'Hina', 'Yuto', 'Sakura', 'Kaito', 'Mei'],
    last: ['Sato', 'Suzuki', 'Takahashi', 'Tanaka', 'Watanabe', 'Ito', 'Yamamoto', 'Nakamura', 'Kobayashi', 'Kato'],
    towns: ['Osaka', 'Sapporo', 'Fukuoka', 'Sendai', 'Nagoya', 'Kobe', 'Hiroshima'],
  },
};
const CC_POOL = {
  co: 'co', mx: 'es', es: 'es', ar: 'es', cl: 'es', pe: 'es', ec: 'es', ve: 'es', uy: 'es', py: 'es', bo: 'es', gt: 'es', cr: 'es', pa: 'es', do: 'es', cu: 'es', hn: 'es', sv: 'es', ni: 'es',
  br: 'pt', pt: 'pt', fr: 'fr', be: 'fr', de: 'de', at: 'de', ch: 'de', it: 'it', kr: 'ko', jp: 'ja',
};
const CURRENCY = {
  co: ['COP', 4000, 'es-CO'], mx: ['MXN', 18, 'es-MX'], ar: ['ARS', 1000, 'es-AR'], cl: ['CLP', 950, 'es-CL'], pe: ['PEN', 3.7, 'es-PE'],
  br: ['BRL', 5.5, 'pt-BR'], es: ['EUR', 0.92, 'es-ES'], fr: ['EUR', 0.92, 'fr-FR'], de: ['EUR', 0.92, 'de-DE'], it: ['EUR', 0.92, 'it-IT'],
  pt: ['EUR', 0.92, 'pt-PT'], nl: ['EUR', 0.92, 'nl-NL'], ie: ['EUR', 0.92, 'en-IE'], at: ['EUR', 0.92, 'de-AT'], be: ['EUR', 0.92, 'fr-BE'],
  gb: ['GBP', 0.79, 'en-GB'], kr: ['KRW', 1380, 'ko-KR'], jp: ['JPY', 150, 'ja-JP'], ca: ['CAD', 1.37, 'en-CA'], au: ['AUD', 1.5, 'en-AU'],
  in: ['INR', 84, 'en-IN'], us: ['USD', 1, 'en-US'],
};
const LANG = { co: 'es', mx: 'es', es: 'es', ar: 'es', cl: 'es', pe: 'es', br: 'pt', pt: 'pt', fr: 'fr', de: 'de', it: 'it', kr: 'ko', jp: 'ja' };

// ------------------------------------------------------------- curated: Armenia, Quindío
// Hand-checked basics; live Wikipedia/Wikidata data is layered on top when available.
export const ARMENIA = {
  center: { lat: 4.5339, lng: -75.6811 },
  city: 'Armenia', region: 'Quindío', country: 'Colombia', cc: 'co',
  facts: [
    'Capital of the Quindío department, in Colombia\'s coffee-growing region (the Eje Cafetero).',
    'Known as "Ciudad Milagro" — the Miracle City.',
    'Founded in 1889.',
    'Largely rebuilt after the earthquake of 25 January 1999.',
    'Sits in the Andes, on the western slopes of the Cordillera Central.',
  ],
  media: 'La Crónica del Quindío',
  military: 'the Colombian Army\'s Eighth Brigade',
  police: 'the Policía Nacional',
  rescue: 'Defensa Civil and the Red Cross',
  quakeZone: true,
  rainy: true,
  view3d: true,
};

export function isArmenia(p) { return distM(p, ARMENIA.center) < 15000; }

async function getJSON(url, ms = 12000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

function claimNum(ent, prop) {
  const c = ent?.claims?.[prop];
  if (!c) return null;
  // prefer the most recent "preferred" value
  const best = c.find((x) => x.rank === 'preferred') || c[c.length - 1];
  const v = best?.mainsnak?.datavalue?.value;
  if (!v) return null;
  return v.amount != null ? Math.abs(parseFloat(v.amount)) : null;
}

/**
 * Research a location. Never throws: missing pieces are left out.
 * `stats` are counts of real places found on the map.
 */
export async function researchCity(center, placeName, pois, onStatus = () => {}) {
  const prof = { city: placeName, facts: [], sources: [] };
  const curated = isArmenia(center) ? ARMENIA : null;
  try {
    onStatus('Researching the city: name, region, country…');
    const d = await getJSON(`${NOMINATIM}/reverse?format=jsonv2&zoom=10&addressdetails=1&extratags=1&lat=${center.lat}&lon=${center.lng}`);
    const a = d.address || {};
    prof.city = a.city || a.town || a.village || a.municipality || d.name || placeName;
    prof.region = a.state || a.region || a.county;
    prof.country = a.country;
    prof.cc = (a.country_code || '').toLowerCase();
    prof.wikidata = d.extratags?.wikidata;
    prof.wikipedia = d.extratags?.wikipedia;
    prof.sources.push('OpenStreetMap');
  } catch (e) { console.warn('research: nominatim', e); }
  if (curated) Object.assign(prof, { city: curated.city, region: curated.region, country: curated.country, cc: 'co' });

  // Wikidata: population, area, elevation, Wikipedia titles
  let ent = null;
  try {
    if (prof.wikidata) {
      onStatus(`Researching ${prof.city}: population and geography…`);
      const w = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${prof.wikidata}&props=claims|sitelinks&format=json&origin=*`);
      ent = w.entities?.[prof.wikidata];
      prof.population = claimNum(ent, 'P1082');
      prof.areaKm2 = claimNum(ent, 'P2046');
      prof.elevation = claimNum(ent, 'P2044');
      prof.sources.push('Wikidata');
    }
  } catch (e) { console.warn('research: wikidata', e); }

  // Wikipedia summary (English first, then local language)
  try {
    const lang = LANG[prof.cc] || 'en';
    let title = ent?.sitelinks?.enwiki?.title, wl = 'en';
    if (!title && prof.wikipedia) { [wl, title] = prof.wikipedia.split(':'); }
    if (!title && ent?.sitelinks?.[lang + 'wiki']) { title = ent.sitelinks[lang + 'wiki'].title; wl = lang; }
    if (title) {
      onStatus(`Reading about ${prof.city} on Wikipedia…`);
      const sm = await getJSON(`https://${wl}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`);
      prof.summary = sm.extract;
      prof.wikiUrl = sm.content_urls?.mobile?.page || sm.content_urls?.desktop?.page;
      prof.sources.push('Wikipedia');
    }
  } catch (e) { console.warn('research: wikipedia', e); }

  // What the map itself tells us
  const count = (cats) => pois.filter((p) => cats.includes(p.cat)).length;
  prof.services = {
    hospitals: count(['hospital']), clinics: count(['clinic']), police: count(['police']), fire: count(['fire']),
    schools: count(['school']), worship: count(['worship']), food: count(['supermarket', 'convenience', 'eatery']),
  };

  if (prof.population && prof.areaKm2) prof.density = Math.round(prof.population / prof.areaKm2);
  const cur = CURRENCY[prof.cc] || CURRENCY.us;
  prof.currency = cur[0]; prof.rate = cur[1]; prof.locale = cur[2];
  prof.pool = CC_POOL[prof.cc] || 'en';
  prof.lang = LANG[prof.cc] || 'en';

  // Outbreak tuning from the data
  const dens = prof.density || 3000;
  prof.intensity = Math.max(0.6, Math.min(1.7, 0.55 + dens / 6000));
  const s = prof.services;
  prof.response = Math.max(0.5, Math.min(1.6, 0.6 + s.police * 0.15 + s.fire * 0.08 + s.hospitals * 0.1));

  if (curated) {
    Object.assign(prof, {
      media: curated.media, military: curated.military, policeName: curated.police, rescue: curated.rescue,
      quakeZone: true, rainy: true, view3d: true,
    });
    prof.facts = curated.facts.slice();
  }
  if (prof.population) prof.facts.unshift(`Population about ${Math.round(prof.population / 1000).toLocaleString()} thousand${prof.density ? `, ~${prof.density.toLocaleString()} people per km²` : ''}.`);
  if (prof.elevation) prof.facts.push(`Elevation about ${Math.round(prof.elevation).toLocaleString()} m.`);
  prof.facts.push(`On the map nearby: ${s.hospitals} hospital${s.hospitals === 1 ? '' : 's'}, ${s.clinics} clinics, ${s.police} police station${s.police === 1 ? '' : 's'}, ${s.schools} schools.`);
  return prof;
}

/** A neutral profile when research is not possible. */
export function basicProfile(placeName) {
  const cur = CURRENCY.us;
  return { city: placeName, facts: [], sources: [], currency: cur[0], rate: cur[1], locale: cur[2], pool: 'en', lang: 'en', intensity: 1, response: 1, services: {} };
}
