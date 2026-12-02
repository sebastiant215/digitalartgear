export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function store(key, val) {
  try {
    if (val === undefined) return JSON.parse(localStorage.getItem(key) || 'null');
    if (val === null) localStorage.removeItem(key);
    else {
      const json = JSON.stringify(val);
      try {
        localStorage.setItem(key, json);
      } catch (quota) {
        // The cached street network is the biggest item and can be re-downloaded:
        // drop it so saves and the apocalypse record always fit.
        if (key === 'zh.roads.v2') throw quota;
        localStorage.removeItem('zh.roads.v2');
        localStorage.setItem(key, json);
      }
    }
  } catch (e) {
    console.warn('storage unavailable', e);
    return null;
  }
  return val;
}

export function fmtDur(min) {
  min = Math.max(0, Math.round(min));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
export function fmtDist(m) {
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
}
export function pips(n, max = 10) {
  let h = '<span class="pips">';
  for (let i = 0; i < max; i++) h += `<i class="${i < n ? 'on' : ''}"></i>`;
  return h + '</span>';
}

// Money is stored in USD internally and shown in the local currency.
let CUR = { code: 'USD', rate: 1, locale: 'en-US' };
export function setCurrency(prof) {
  CUR = prof?.currency ? { code: prof.currency, rate: prof.rate || 1, locale: prof.locale || 'en-US' } : { code: 'USD', rate: 1, locale: 'en-US' };
}
export function money(usd) {
  let v = usd * CUR.rate;
  if (CUR.rate >= 100) v = Math.round(v / 500) * 500;
  try {
    return new Intl.NumberFormat(CUR.locale, { style: 'currency', currency: CUR.code, maximumFractionDigits: 0 }).format(v);
  } catch { return 'USD ' + Math.round(v); }
}
/** Compact form for the HUD (e.g. "$2.4 M"). */
export function moneyShort(usd) {
  const v = usd * CUR.rate;
  try {
    return new Intl.NumberFormat(CUR.locale, { style: 'currency', currency: CUR.code, notation: 'compact', maximumFractionDigits: 1 }).format(v);
  } catch { return String(Math.round(v)); }
}
