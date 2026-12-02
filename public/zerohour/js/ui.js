// In-game UI: HUD, activity card, bottom sheets, modals and toasts.
import {
  ACTIONS, SKILLS, SKILL_KEYS, SKILL_MAX, STRUCTS, CATS, CAT_STOCK, CAT_DANGER, RES, ARCHETYPES, TRAITS,
} from './data.js';
import {
  isPost, placeById, placeActions, makeTask, enqueue, removeTask, moveTask, cancelCurrent, planETA,
  actionCost, actionDur, canAfford, costText, travelMins, xpNeed, skillCost, upgradeSkill, useMed,
  threatEstimate, resolveEncounter, zombiesNear, sk, routeFor,
} from './game.js';
import { DAY, hhmm, dayOf, ROLES } from './lore.js';
import { distM, reverseGeocode } from './world.js';
import { esc, $, $$, fmtDur, fmtDist, pips, money, moneyShort, store } from './util.js';

const SPEEDS = [
  { v: 0, label: '⏸' }, { v: 1, label: '1×' }, { v: 4, label: '4×' }, { v: 15, label: '15×' }, { v: 40, label: '40×' },
];

export class GameUI {
  constructor(app) {
    this.app = app;
    this.sheet = null;
    this.lastSheetHTML = '';
    this.modalEv = null;
    this.bind();
  }
  get s() { return this.app.s; }

  bind() {
    $('#speed').innerHTML = SPEEDS.map((x) => `<button data-speed="${x.v}">${x.label}</button>`).join('');
    $('#speed').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const v = +b.dataset.speed;
      if (v === 0) this.s.paused = !this.s.paused;
      else { this.s.speed = v; this.s.paused = false; }
      this.renderHUD();
    });
    $('#nav').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const n = b.dataset.nav;
      if (this.sheet?.type === n) this.closeSheet(); else this.openSheet(n);
    });
    $('#sheet-close').addEventListener('click', () => this.closeSheet());
    this.objCollapsed = !!store('zh.objhud');
    $('#obj-hud').addEventListener('click', (e) => {
      const it = e.target.closest('[data-obj]');
      if (it) {
        const o = this.s.objectives.find((x) => x.id === it.dataset.obj);
        if (o?.place) { const p = placeById(this.s, o.place); this.app.map.setFollow(false); this.app.map.center(p.lat, p.lng, 17.5); this.openSheet('place', o.place); }
        else this.openSheet('goals');
        return;
      }
      if (e.target.closest('.oh-head')) { this.objCollapsed = !this.objCollapsed; store('zh.objhud', this.objCollapsed || null); this.renderObjHud(true); }
    });
    $('#activity').addEventListener('click', () => this.openSheet('plan'));
    $('#stats').addEventListener('click', () => this.openSheet('journal', null, 'me'));
    $('#fab-me').addEventListener('click', () => { this.app.map.setFollow(true); this.app.map.center(this.s.player.lat, this.s.player.lng, 17); });
    $('#fab-layer').addEventListener('click', () => this.toastNow(this.app.map.cycleLayer(), 'info'));
    $('#fab-home').addEventListener('click', () => { this.app.map.setFollow(false); this.app.map.center(this.s.home.lat, this.s.home.lng, 18); });
    $('#fab-fit').addEventListener('click', () => { this.app.map.setFollow(false); this.app.map.fit(this.s); });
    $('#sheet-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]'); if (!b || !this.sheet) return;
      this.sheet.tab = b.dataset.tab;
      this.renderSheet(true);
      $('#sheet-body').scrollTop = 0;
    });
    $('#sheet-body').addEventListener('click', (e) => this.onSheetClick(e));
    $('#modal-card').addEventListener('click', (e) => this.onModalClick(e));
    // swipe down on the grab handle / header closes the sheet
    let y0 = null;
    const sh = $('#sheet');
    for (const el of [$('.sheet-grab'), $('.sheet-head')]) {
      el.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
      el.addEventListener('touchmove', (e) => {
        if (y0 == null) return;
        const dy = Math.max(0, e.touches[0].clientY - y0);
        sh.style.transition = 'none';
        sh.style.transform = `translateY(${dy}px)`;
      }, { passive: true });
      el.addEventListener('touchend', (e) => {
        if (y0 == null) return;
        const dy = e.changedTouches[0].clientY - y0;
        sh.style.transition = ''; sh.style.transform = '';
        y0 = null;
        if (dy > 70) this.closeSheet();
      });
    }
    const ro = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--hud-h', $('#hud').offsetHeight + 'px');
      this.app.map?.invalidate();
    });
    ro.observe($('#hud'));
  }

  // ------------------------------------------------------------ HUD
  renderHUD() {
    const s = this.s, p = s.player;
    $('#clk-day').textContent = `DAY ${dayOf(s.t)}`;
    $('#clk-time').textContent = hhmm(s.t);
    const chip = $('#phase-chip');
    const post = isPost(s);
    chip.classList.toggle('post', post);
    if (!post) {
      chip.textContent = s.flags.knowsOutbreak ? `⏳ Zero Hour in ${fmtCountdown(s.apoc.outbreakT - s.t)}` : '😷 Before the outbreak';
    } else if (s.flags.knowsEvac && s.t < s.apoc.evacEnd) {
      chip.textContent = s.t < s.apoc.evacT ? `🚁 Evac in ${fmtCountdown(s.apoc.evacT - s.t)}` : '🚁 EVAC NOW';
    } else chip.textContent = `☣️ Outbreak +${Math.floor((s.t - s.apoc.outbreakT) / DAY)}d`;
    $$('#speed button').forEach((b) => {
      const v = +b.dataset.speed;
      b.classList.toggle('on', v === 0 ? s.paused : !s.paused && s.speed === v);
    });
    const money = post ? `<div class="stat"><div class="sv"><span class="si">🪵</span>${s.inv.materials}</div><div class="bar"><i style="width:0"></i></div></div>`
      : `<div class="stat"><div class="sv"><span class="si">💵</span>${moneyShort(p.money)}</div><div class="bar"><i style="width:0"></i></div></div>`;
    const html =
      stat('❤️', Math.round(p.health), p.health, 'var(--hp)', p.health < 30 || p.infectedT != null) +
      stat('⚡', Math.round(p.energy), p.energy, 'var(--en)', p.energy < 15) +
      stat(moraleIcon(p.morale), Math.round(p.morale), p.morale, 'var(--mo)', p.morale < 20) +
      `<div class="stat ${s.inv.food < 3 ? 'alert' : ''}"><div class="sv"><span class="si">🥫</span>${s.inv.food}</div><div class="bar"><i style="width:${Math.min(100, s.inv.food * 6)}%;background:var(--amber)"></i></div></div>` +
      `<div class="stat ${p.infectedT != null && s.inv.meds < 1 ? 'alert' : ''}"><div class="sv"><span class="si">💊</span>${s.inv.meds}</div><div class="bar"><i style="width:${Math.min(100, s.inv.meds * 10)}%;background:var(--green)"></i></div></div>` +
      money;
    if (html !== this._statsHTML) { $('#stats').innerHTML = html; this._statsHTML = html; }
    const jb = $('#nav [data-nav="journal"]');
    setBadge(jb, p.points || '');
    const newGoals = s.objectives.filter((o) => o.status === 'open' && !o.hidden && !o.seen).length;
    setBadge($('#nav [data-nav="goals"]'), newGoals || '');
    $$('#nav button').forEach((b) => b.classList.toggle('on', this.sheet?.type === b.dataset.nav));
    this.renderActivity();
    this.renderObjHud();
  }

  renderObjHud(force = false) {
    const s = this.s;
    const open = s.objectives.filter((o) => o.status === 'open' && !o.hidden);
    const main = open.filter((o) => o.kind === 'main');
    const daily = open.filter((o) => o.kind === 'daily');
    const side = open.filter((o) => o.kind === 'side');
    const due = (o) => {
      if (typeof o.deadline !== 'number') return o.deadline === 'outbreak' && !isPost(s) ? '⏳' : '';
      const left = o.deadline - s.t;
      return left < 0 ? '' : left < 180 ? `${Math.max(1, Math.round(left / 60))}h` : left < DAY ? 'today' : `D${dayOf(o.deadline)}`;
    };
    const item = (o, cls) => `<button class="oh-item ${cls}" data-obj="${o.id}"><i>${o.icon}</i><b>${esc(o.title)}</b>${due(o) ? `<em>${due(o)}</em>` : ''}</button>`;
    let list = '';
    const more = Math.max(0, main.length - 2) + Math.max(0, daily.length - 2) + Math.max(0, side.length - 1);
    if (main.length) list += '<div class="oh-sec">Main</div>' + main.slice(0, 2).map((o) => item(o, 'main')).join('');
    if (daily.length) list += `<div class="oh-sec">Day ${dayOf(s.t)}</div>` + daily.slice(0, 2).map((o) => item(o, 'daily')).join('');
    if (side.length) list += '<div class="oh-sec">Optional</div>' + side.slice(0, 1).map((o) => item(o, 'side')).join('');
    if (more) list += `<button class="oh-item side" data-obj=""><i>＋</i><b>${more} more</b></button>`;
    const html = `<button class="oh-head"><span>🎯</span><span>Objectives ${main.length + daily.length + side.length}</span><span>${this.objCollapsed ? '▸' : '▾'}</span></button><div class="oh-list">${list || '<div class="oh-sec">All done</div>'}</div>`;
    const el = $('#obj-hud');
    if (!force && html === this._objHTML) return;
    this._objHTML = html;
    el.innerHTML = html;
    el.classList.toggle('collapsed', this.objCollapsed);
  }

  renderActivity() {
    const s = this.s, c = s.cur, el = $('#activity');
    let ico, title, sub, prog = 0;
    if (s.player.collapseLeft > 0) {
      ico = '😵'; title = 'Unconscious'; sub = `Waking in ${fmtDur(s.player.collapseLeft)}`; prog = 1 - s.player.collapseLeft / 240;
    } else if (c) {
      ico = c.icon;
      title = c.label + (c.place !== 'home' && c.placeName ? ` · ${c.placeName}` : c.place === 'home' ? ' · Safehouse' : '');
      if (c.phase === 'travel') {
        const mode = s.player.travelMode === 'car' && s.player.vehicle ? '🚗 Driving' : '🚶 Walking';
        sub = `${mode} · ${fmtDur(c.travelTotal - c.travelDone)} left`;
        prog = c.travelDone / c.travelTotal;
      } else {
        sub = `${c.act === 'sleep' || c.act === 'nap' ? '💤 Sleeping' : 'In progress'} · ${fmtDur(c.workLeft)} left`;
        prog = 1 - c.workLeft / (c.workTotal || 1);
      }
      if (s.queue.length) sub += ` · Next: ${s.queue[0].label}`;
    } else {
      ico = '🕒'; title = 'Waiting for orders';
      sub = 'Tap a place on the map, or open the Plan';
    }
    el.classList.toggle('idle', !c && !(s.player.collapseLeft > 0));
    const html = `<div class="act-ico">${ico}</div><div class="act-main"><div class="act-title">${esc(title)}</div><div class="act-sub">${esc(sub)}</div>${c || s.player.collapseLeft > 0 ? `<div class="bar"><i style="width:${Math.round(prog * 100)}%"></i></div>` : ''}</div><div class="dim">›</div>`;
    if (html !== this._actHTML) { el.innerHTML = html; this._actHTML = html; }
  }

  // ------------------------------------------------------------ toasts & modals
  pumpToasts() {
    const s = this.s;
    while (s.toasts.length) {
      const t = s.toasts.shift();
      const el = document.createElement('div');
      el.className = 'toast ' + (t.kind || '');
      el.textContent = t.text;
      $('#toasts').appendChild(el);
      setTimeout(() => el.remove(), 3200);
      while ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
    }
  }

  pumpEvents() {
    const s = this.s;
    if (this.modalEv || !s.events.length) return;
    const ev = s.events[0];
    this.modalEv = ev;
    const m = $('#modal');
    m.className = 'modal ' + (ev.kind || '');
    if (ev.kind === 'encounter') {
      $('#modal-card').innerHTML = `<h3>${esc(ev.title)}</h3><p class="typewriter">${esc(ev.text)}</p>
        <div class="opts">${ev.options.map((o) => `<button class="opt" data-opt="${o.id}" ${o.disabled ? 'disabled' : ''}>
          <span class="oi">${o.icon}</span><span class="om"><b>${esc(o.label)}</b><span>${o.skill ? `${SKILLS[o.skill].label} ${sk(s, o.skill)}` : 'Vehicle'}</span></span>
          <span class="op ${o.p > 0.66 ? 'good' : o.p > 0.4 ? 'warn' : 'bad'}">${Math.round(o.p * 100)}%</span></button>`).join('')}</div>`;
    } else {
      $('#modal-card').innerHTML = `<h3>${esc(ev.title)}</h3><p class="typewriter">${esc(ev.text)}</p><button class="btn ${ev.kind === 'outbreak' ? 'primary' : ''} block" data-close>${ev.kind === 'outbreak' ? 'Survive' : 'Continue'}</button>`;
    }
    m.classList.remove('hidden');
  }

  onModalClick(e) {
    const s = this.s;
    const opt = e.target.closest('[data-opt]');
    if (opt && this.modalEv?.kind === 'encounter' && !this.modalEv.done) {
      const res = resolveEncounter(s, this.modalEv, opt.dataset.opt);
      this.modalEv.done = true;
      $('#modal-card').innerHTML = `<h3>${res.ok ? '✅ Made it' : '🩸 Hurt'}</h3><p class="typewriter">${esc(res.text)}</p><button class="btn block" data-close>Continue</button>`;
      this.renderHUD();
      return;
    }
    if (e.target.closest('[data-close]')) {
      s.events.shift();
      this.modalEv = null;
      $('#modal').classList.add('hidden');
      this.app.save();
      this.pumpEvents();
      this.renderSheet();
    }
  }

  // ------------------------------------------------------------ sheets
  openSheet(type, arg = null, tab = null) {
    const defaults = { journal: 'me', goals: null };
    this.sheet = { type, arg, tab: tab || defaults[type] || null };
    $('#sheet').classList.add('open');
    $('#sheet').classList.toggle('tall', type === 'journal');
    if (type === 'goals') this.s.objectives.forEach((o) => { if (!o.hidden) o.seen = true; });
    this.renderSheet(true);
    $('#sheet-body').scrollTop = 0;
    this.renderHUD();
    if (type === 'place' && arg !== 'home') this.lookupAddress(arg);
  }
  closeSheet() {
    this.sheet = null;
    $('#sheet').classList.remove('open');
    this.renderHUD();
  }

  renderSheet(force = false) {
    if (!this.sheet) return;
    const { type, arg } = this.sheet;
    let title = '', tabs = '', body = '';
    if (type === 'place') {
      if (arg === 'home') { this.sheet.type = 'base'; return this.renderSheet(true); }
      [title, body] = this.placeSheet(arg);
    } else if (type === 'plan') { title = 'Order of the day'; body = this.planSheet(); }
    else if (type === 'journal') {
      title = 'Journal';
      const t = this.sheet.tab;
      tabs = [['me', 'Character'], ['skills', 'Skills' + (this.s.player.points ? ` (${this.s.player.points})` : '')], ['diary', 'Diary'], ['people', 'People'], ['lore', 'Lore'], ['log', 'Log']]
        .map(([k, l]) => `<button data-tab="${k}" class="${t === k ? 'on' : ''}">${l}</button>`).join('');
      body = this.journalSheet(t);
    } else if (type === 'base') { title = 'Safehouse'; body = this.baseSheet(); }
    else if (type === 'goals') { title = 'Objectives'; body = this.goalsSheet(); }
    const html = title + '|' + tabs + '|' + body;
    if (!force && html === this.lastSheetHTML) return;
    this.lastSheetHTML = html;
    $('#sheet-title').textContent = title;
    $('#sheet-tabs').innerHTML = tabs;
    $('#sheet-tabs').classList.toggle('hidden', !tabs);
    const b = $('#sheet-body');
    const st = b.scrollTop;
    b.innerHTML = body;
    b.scrollTop = st;
  }

  async lookupAddress(id) {
    const p = this.s.pois.find((x) => x.id === id);
    if (!p || p.address || p.cat === 'neighbor' || this.app.offline) return;
    try {
      const r = await reverseGeocode(p);
      if (r?.address) { p.address = r.address; this.renderSheet(); }
    } catch { /* offline: keep coordinates */ }
  }

  actionRow(a, placeId, extra = {}) {
    const s = this.s;
    const tmp = { ...extra, act: a.id };
    const cost = actionCost(s, a.id, tmp);
    const dur = a.id === 'sleep' ? 'until 07:00' : a.dur || a.id === 'upgrade' ? fmtDur(actionDur(s, a.id, tmp)) : '';
    const afford = canAfford(s, cost);
    const why = a.why || (!afford ? 'Need ' + missingText(s, cost) : null);
    const meta = [dur, Object.keys(cost).length ? costText(cost) : null, a.risk && isPost(s) ? '⚠️ risky' : null, why ? `<span class="warn">${esc(why)}</span>` : null].filter(Boolean).join(' · ');
    const data = `data-act="${a.id}" data-place="${placeId}" ${extra.npc ? `data-npc="${extra.npc}"` : ''} ${extra.struct ? `data-struct="${extra.struct}"` : ''}`;
    return `<div class="act-row ${why ? 'disabled' : ''}"><div class="ai">${a.icon}</div><div class="am"><div class="at">${esc(extra.label || a.label)}</div><div class="ad">${meta}</div></div>
      <div class="ab"><button class="btn small" data-do="add" ${data}>＋ Plan</button><button class="btn small amber" data-do="next" ${data}>▶ Next</button></div></div>`;
  }

  placeSheet(id) {
    const s = this.s;
    const p = placeById(s, id);
    if (!p) return ['Unknown', ''];
    const c = CATS[p.cat] || {};
    const d = distM(s.player, p) < 20 ? 0 : routeFor(s, s.player, p).dist;
    const eta = travelMins(s, s.player, p);
    const post = isPost(s);
    const loreKey = (post ? 'post-' : 'pre-') + p.id;
    const story = s.lore.find((l) => l.key === loreKey) || s.lore.find((l) => l.key === 'pre-' + p.id);
    let h = `<div class="place-head"><div class="big">${c.icon || '📍'}</div><div><div class="place-meta">${esc(c.label)}${p.real === false && p.cat !== 'neighbor' ? ' · unmapped' : ''}</div>
      <div class="small">${esc(p.address || (p.cat === 'neighbor' ? 'Next door' : 'Looking up address…'))}</div>
      <div class="place-meta">${s.player.loc === p.id ? '📍 You are here' : `${fmtDist(d)} by street · ${fmtDur(eta)} ${s.player.travelMode === 'car' && s.player.vehicle ? 'by car' : 'on foot'}`}</div></div></div>`;
    h += osmInfo(p);
    if (p.id === s.apoc.originId && (post || s.flags.knowsOutbreak)) h += `<div class="place-story bad">☣️ Ground zero of the ${esc(s.apoc.pathogen.name)}.</div>`;
    if (p.id === s.apoc.evacId && s.flags.knowsEvac) h += `<div class="place-story good">🚁 Evacuation point — Day 10, 12:00–14:00.</div>`;
    h += story ? `<div class="place-story">${esc(story.text)}</div>` : `<div class="place-story dim">You don't know much about this place yet. Look around to learn more.</div>`;
    if (post) {
      const init = Object.values(CAT_STOCK[p.cat] || {}).reduce((a, b) => a + b, 0) || 1;
      const left = Object.values(s.stock[p.id] || {}).reduce((a, b) => a + b, 0);
      const ratio = left / init;
      const z = zombiesNear(s, p, 250);
      const danger = (CAT_DANGER[p.cat] || 1) * (0.6 + Math.min(6, z) * 0.3);
      h += `<div class="sec">Conditions</div><div class="small">🧟 ${z} infected nearby · Danger <b class="${danger > 2 ? 'bad' : danger > 1.2 ? 'warn' : 'good'}">${danger > 2 ? 'High' : danger > 1.2 ? 'Medium' : 'Low'}</b> · Supplies: <b>${ratio > 0.7 ? 'Untouched' : ratio > 0.3 ? 'Picked over' : ratio > 0 ? 'Scraps' : 'Empty'}</b></div>`;
    }
    const people = s.npcs.filter((n) => n.poiId === p.id && !['dead', 'lost', 'ally'].includes(n.status));
    if (people.length) {
      h += '<div class="sec">People here</div>';
      for (const n of people) {
        h += `<div class="person"><div class="pa">${n.family ? '❤️' : n.neighbor ? '🏡' : '🧍'}</div><div class="pm"><b>${n.status === 'unmet' && !n.family && !n.neighbor ? 'Someone' : esc(n.name)}</b> <span class="dim">· ${esc(n.rel)}</span><div class="muted tiny">${n.status === 'unmet' ? 'Not met yet' : `Trust ${n.trust} · ${ROLES[n.role]?.label}`}</div></div></div>`;
        const who = n.status === 'unmet' && !n.family && !n.neighbor ? 'them' : n.first;
        h += this.actionRow({ id: 'talk', ...ACTIONS.talk }, p.id, { npc: n.id, label: `Talk to ${who}` });
        h += this.actionRow({ id: 'recruit', ...ACTIONS.recruit }, p.id, { npc: n.id, label: n.family ? `Bring ${n.first} home` : `Ask ${who} to join` });
      }
    }
    const objs = s.objectives.filter((o) => o.place === p.id && o.status === 'open' && !o.hidden);
    if (objs.length) h += `<div class="sec">Objectives here</div>` + objs.map((o) => `<div class="small">${o.icon} <b>${esc(o.title)}</b> <span class="dim">(${o.kind})</span></div>`).join('');
    const acts = placeActions(s, p.id);
    h += '<div class="sec">Actions</div>' + (acts.length ? acts.map((a) => this.actionRow(a, p.id)).join('') : '<div class="empty">Nothing to do here right now.</div>');
    return [p.name, h];
  }

  planSheet() {
    const s = this.s, p = s.player;
    let h = '';
    if (p.vehicle) {
      const fuelNote = isPost(s) ? ` · ${s.inv.fuel} ⛽` : '';
      h += `<div class="seg" style="margin-bottom:10px"><button data-do="mode" data-mode="foot" class="${p.travelMode === 'foot' ? 'on' : ''}">🚶 On foot</button><button data-do="mode" data-mode="car" class="${p.travelMode === 'car' ? 'on' : ''}">🚗 Car${fuelNote}</button></div>`;
    }
    if (!isPost(s) && s.flags.knowsOutbreak) h += `<div class="place-story bad" style="margin:0 0 10px">⏳ Zero Hour: Day ${dayOf(s.apoc.outbreakT)} around ${hhmm(s.apoc.outbreakT - (s.apoc.outbreakT % 60))}. Be home before then.</div>`;
    const eta = planETA(s);
    const etaOf = (id) => eta.find((e) => e.id === id);
    if (s.cur) {
      const e = etaOf(s.cur.id);
      h += `<div class="q-item cur"><div class="qt"><b>Now</b>→ ${hhmm(e.end)}</div><div class="qm"><div>${s.cur.icon} ${esc(s.cur.label)}</div><div>${esc(s.cur.place === 'home' ? 'Safehouse' : s.cur.placeName)}</div></div><div class="qb"><button data-do="stop" aria-label="Stop">⏹</button></div></div>`;
    }
    if (!s.queue.length) h += `<div class="empty">${s.cur ? 'Nothing planned after this.' : 'No orders yet.'}<br>Tap any place on the map to add tasks, then reorder them here.</div>`;
    s.queue.forEach((t, i) => {
      const e = etaOf(t.id);
      const late = e && t.act !== 'sleep' && dayOf(e.start) !== dayOf(s.t) ? `D${dayOf(e.start)} ` : '';
      h += `<div class="q-item"><div class="qt"><b>${late}${hhmm(e.start)}</b>→ ${hhmm(e.end)}</div><div class="qm"><div>${t.icon} ${esc(t.label)}</div><div>${esc(t.place === 'home' ? 'Safehouse' : t.placeName)}</div></div>
        <div class="qb"><button data-do="up" data-id="${t.id}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button data-do="down" data-id="${t.id}" ${i === s.queue.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button><button data-do="del" data-id="${t.id}" aria-label="Remove">✕</button></div></div>`;
    });
    h += '<div class="sec">Quick orders</div><div class="chips">';
    const quick = [['go_home', '🏠 Go home'], ['sleep', '🛏️ Sleep'], ['patrol', '🔦 Patrol'], ['nap', '🛋️ Rest 2h']];
    if (s.home.structs.barricade.lvl) quick.push(['maintain', '🧰 Maintain']);
    if (s.inv.meds) quick.push(['treat', '🩹 Treat']);
    h += quick.map(([a, l]) => `<button class="chip" data-do="add" data-act="${a}" data-place="home">${l}</button>`).join('');
    h += '</div>';
    if (s.queue.length) h += `<div style="margin-top:14px"><button class="btn small ghost block" data-do="clear">Clear plan</button></div>`;
    return h;
  }

  journalSheet(tab) {
    const s = this.s, p = s.player, ch = s.char, arch = ARCHETYPES[ch.archetype];
    if (tab === 'me') {
      const need = xpNeed(p.level);
      let h = `<div class="char-card"><div class="char-top"><div class="avatar">${arch.icon}</div><div style="flex:1;min-width:0"><div class="char-name">${esc(ch.name)}</div><div class="muted small">${esc(arch.label)} · ${ch.age} · Level ${p.level}</div>
        <div class="bar" style="margin-top:6px"><i style="width:${(p.xp / need) * 100}%;background:var(--violet)"></i></div><div class="tiny dim">${p.xp} / ${need} XP${p.points ? ` · <b class="warn">${p.points} skill points to spend</b>` : ''}</div></div></div></div>`;
      h += '<div class="sec">Condition</div><div class="kv">';
      h += kvRow('❤️ Health', p.health, 'var(--hp)') + kvRow('⚡ Energy', p.energy, 'var(--en)') + kvRow(`${moraleIcon(p.morale)} Morale`, p.morale, 'var(--mo)');
      h += '</div>';
      if (p.infectedT != null) h += `<div class="place-story bad">🩸 Infected ${fmtDur(s.t - p.infectedT)} ago. Treat at the safehouse (${Math.max(1, 3 - Math.floor(sk(s, 'medicine') / 3) - s.home.structs.infirmary.lvl)} meds) before 48 h.</div>`;
      if (s.flags.hunger) h += '<div class="place-story bad">🥫 Starving — find food.</div>';
      h += '<div class="sec">Inventory</div>' + invHTML(s);
      if (!isPost(s)) h += `<div class="small" style="margin-top:6px">💵 ${money(p.money)}${s.flags.prices ? ' · <span class="warn">prices +50%</span>' : ''}</div>`;
      h += `<div style="margin-top:8px"><button class="btn small block" data-do="usemed" ${s.inv.meds ? '' : 'disabled'}>💊 Use a med now (+${10 + sk(s, 'medicine') * 2} health)</button></div>`;
      h += '<div class="sec">Traits</div><div class="chips">' + ch.traits.map((t) => `<span class="chip">${esc(TRAITS[t].label)} · <span class="dim">${esc(TRAITS[t].desc)}</span></span>`).join('') + '</div>';
      h += `<div class="sec">Backstory</div><p class="story">${esc(ch.story)}</p>`;
      h += `<div class="sec">Run</div><div class="small muted">Apocalypse in ${esc(s.apoc.placeName)} · Life #${s.run.number} · ${s.stats.kills} kills · ${s.stats.encounters} encounters</div>`;
      return h;
    }
    if (tab === 'skills') {
      let h = `<div class="small" style="margin-bottom:6px">Skill points: <b class="warn">${p.points}</b> · Level up by completing tasks, objectives and surviving fights. Ranks 6+ cost 2 points.</div>`;
      for (const k of SKILL_KEYS) {
        const v = p.skills[k], c = skillCost(v);
        h += `<div class="skill-row"><div class="si">${SKILLS[k].icon}</div><div class="sm"><b>${SKILLS[k].label}</b> ${pips(v)} <div>${esc(SKILLS[k].desc)}</div></div>
          <button class="plus" data-do="skill" data-k="${k}" ${p.points < c || v >= SKILL_MAX ? 'disabled' : ''}>+${c === 2 ? '²' : ''}</button></div>`;
      }
      return h;
    }
    if (tab === 'diary') {
      let h = '';
      const today = dayOf(s.t);
      const todays = s.log.filter((l) => dayOf(l.t) === today && l.kind !== 'info').slice(-6).map((l) => `${hhmm(l.t)} — ${l.text}`).join('\n');
      h += `<div class="entry"><h4>Day ${today} — today so far</h4><p>${esc(todays || 'Nothing yet.')}</p></div>`;
      for (const j of s.journal) h += `<div class="entry"><h4>Day ${j.day}</h4><p>${esc(j.text)}</p></div>`;
      return h;
    }
    if (tab === 'people') {
      let h = '';
      const allies = s.npcs.filter((n) => n.status === 'ally');
      h += '<div class="sec">With you</div>' + (allies.length ? allies.map((n) => personHTML(n)).join('') : '<div class="empty">Nobody yet. Talk to people and ask them to join.</div>');
      const others = s.npcs.filter((n) => n.status !== 'ally' && (n.status !== 'unmet' || n.family || n.neighbor));
      if (others.length) h += '<div class="sec">Others</div>' + others.map((n) => personHTML(n, s)).join('');
      return h;
    }
    if (tab === 'lore') {
      if (!s.lore.length) return '<div class="empty">Explore places, talk to people and follow the news to uncover the story.</div>';
      return s.lore.map((l) => `<div class="entry"><h4>${esc(l.title)}</h4><p>${esc(l.text)}</p></div>`).join('');
    }
    if (tab === 'log') {
      return s.log.slice().reverse().map((l) => `<div class="logline ${l.kind}"><time>D${dayOf(l.t)} ${hhmm(l.t)}</time><span>${esc(l.text)}</span></div>`).join('');
    }
    return '';
  }

  baseSheet() {
    const s = this.s, st = s.home.structs;
    let h = `<div class="place-head"><div class="big">🏠</div><div><div class="small"><b>${esc(s.home.address)}</b></div><div class="place-meta">${s.player.loc === 'home' ? '📍 You are here' : `${fmtDist(routeFor(s, s.player, s.home).dist)} by street · ${fmtDur(travelMins(s, s.player, s.home))} away`}</div></div></div>`;
    const th = threatEstimate(s);
    if (th) {
      h += `<div class="sec">Tonight (2 AM attack)</div><div class="threat"><div>Threat<b class="bad">~${th.strength}</b></div><div>Defense<b class="${th.defense >= th.strength ? 'good' : 'warn'}">${th.defense}</b></div><div>Barricades<b>${Math.round(st.barricade.hp)}%</b></div></div>`;
      h += `<div class="tiny dim" style="margin-top:4px">Defense counts barricades × integrity, alarms, allies and you — if you're home. Patrols lower the threat.</div>`;
    } else {
      h += `<div class="place-story" style="margin-top:10px">Nothing has happened yet. Use these days to stock up and fortify — once it starts, the dead will come every night.</div>`;
    }
    h += '<div class="sec">Structures</div>';
    for (const [k, def] of Object.entries(STRUCTS)) {
      const cur = st[k].lvl, next = def.levels[cur];
      let lv = '<span class="lvl">' + def.levels.map((_, i) => `<i class="${i < cur ? 'on' : ''}"></i>`).join('') + '</span>';
      h += `<div class="struct"><div class="struct-top"><span class="si">${def.icon}</span><b>${def.label}</b>${lv}</div><p>${esc(def.desc)}${cur ? ` <span class="good">Now: ${esc(def.levels[cur - 1].txt)}.</span>` : ''}</p>`;
      if (next) {
        const blocked = next.postOnly && !isPost(s) ? 'Buy one at a hardware store before the outbreak, or salvage one after.' : null;
        if (blocked) h += `<div class="tiny dim">${blocked}</div>`;
        else h += this.actionRow({ id: 'upgrade', ...ACTIONS.upgrade }, 'home', { struct: k, label: `Build L${cur + 1}: ${next.txt}` });
      } else h += '<div class="tiny good">Fully upgraded</div>';
      h += '</div>';
    }
    h += '<div class="sec">Actions</div>' + placeActions(s, 'home').map((a) => this.actionRow(a, 'home')).join('');
    h += '<div class="sec">Stores</div>' + invHTML(s);
    const allies = s.npcs.filter((n) => n.status === 'ally');
    h += '<div class="sec">Survivors here</div>' + (allies.length ? allies.map((n) => personHTML(n)).join('') : '<div class="empty">Just you.</div>');
    return h;
  }

  goalsSheet() {
    const s = this.s;
    const row = (o) => {
      const p = o.place ? placeById(s, o.place) : null;
      const st = o.status === 'done' ? '✅' : o.status === 'failed' ? '❌' : '⬜';
      const dl = o.deadline === 'outbreak' ? ' · ⏳ before Zero Hour' : typeof o.deadline === 'number' ? ` · ⏳ by Day ${dayOf(o.deadline)} ${hhmm(o.deadline)}` : '';
      return `<button class="goal ${o.status}" data-do="goal" data-place="${o.place || ''}"><span class="gi">${o.icon}</span><span class="gm"><b>${esc(o.title)}</b><p>${esc(o.desc)}</p><p class="tiny">${p ? '📍 ' + esc(p.name) : ''}${dl}</p></span><span class="gs">${st}</span></button>`;
    };
    const vis = s.objectives.filter((o) => !o.hidden);
    let h = '<div class="sec">Main</div>' + vis.filter((o) => o.kind === 'main').map(row).join('');
    const daily = vis.filter((o) => o.kind === 'daily');
    if (daily.length) h += '<div class="sec">Daily — from your story and the city</div>' + daily.slice().reverse().map(row).join('');
    h += '<div class="sec">Side</div>' + vis.filter((o) => o.kind === 'side').map(row).join('');
    if (s.objectives.some((o) => o.hidden)) h += '<div class="tiny dim" style="margin-top:8px">More objectives will appear as the situation develops.</div>';
    return h;
  }

  onSheetClick(e) {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    const s = this.s;
    const d = b.dataset;
    switch (d.do) {
      case 'add': case 'next': {
        const extra = {};
        if (d.npc) extra.npc = d.npc;
        if (d.struct) extra.struct = d.struct;
        const task = makeTask(s, d.act, d.place, extra);
        if (d.do === 'next') {
          enqueue(s, task, true);
          if (s.cur && s.cur.phase === 'travel') { const c = s.cur; cancelCurrent(s); delete c.phase; s.queue.splice(1, 0, c); }
          if (s.paused) s.paused = false;
        } else enqueue(s, task);
        this.toastNow(`${task.icon} ${d.do === 'next' ? 'Next' : 'Planned'}: ${task.label}`);
        break;
      }
      case 'stop': cancelCurrent(s); break;
      case 'up': moveTask(s, +d.id, -1); break;
      case 'down': moveTask(s, +d.id, 1); break;
      case 'del': removeTask(s, +d.id); break;
      case 'clear': s.queue = []; break;
      case 'mode': s.player.travelMode = d.mode; break;
      case 'skill': upgradeSkill(s, d.k); break;
      case 'usemed': { const h = useMed(s); if (h) this.toastNow(`💊 +${h} health`); break; }
      case 'goal': if (d.place) { const p = placeById(s, d.place); this.app.map.center(p.lat, p.lng, 17); this.openSheet('place', d.place); } return;
    }
    this.renderSheet(true);
    this.renderHUD();
    this.app.mapUpdate();
    this.app.save();
  }

  toastNow(text, kind = 'good') { this.s.toasts.push({ text, kind }); this.pumpToasts(); }
}

// ------------------------------------------------------------ helpers
function stat(icon, val, pct, color, alert) {
  return `<div class="stat ${alert ? 'alert' : ''}"><div class="sv"><span class="si">${icon}</span>${val}</div><div class="bar"><i style="width:${Math.max(0, Math.min(100, pct))}%;background:${color}"></i></div></div>`;
}
function kvRow(label, v, color) {
  return `<span>${label}</span><div class="bar"><i style="width:${v}%;background:${color}"></i></div><b>${Math.round(v)}</b>`;
}
const INFO_LABEL = {
  opening_hours: '🕒 Hours', phone: '📞 Phone', website: '🌐 Website', operator: '🏢 Operator', brand: '🏷️ Brand', cuisine: '🍴 Cuisine',
  beds: '🛏️ Beds', emergency: '🚑 Emergency', 'building:levels': '🏗️ Floors', denomination: '⛪ Denomination', capacity: '👥 Capacity',
  stars: '⭐ Stars', 'healthcare:speciality': '🩺 Speciality', description: 'ℹ️',
};
function osmInfo(p) {
  if (!p.real || !p.info) return '';
  const rows = Object.entries(INFO_LABEL).filter(([k]) => p.info[k]).slice(0, 6)
    .map(([k, l]) => {
      let v = String(p.info[k]).replace(/_/g, ' ').replace(/;/g, ', ');
      if (k === 'website') v = v.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
      return `<div class="tiny"><span class="dim">${l}</span> ${esc(v.slice(0, 80))}</div>`;
    });
  const kind = p.info.building && p.cat === 'house' ? `<div class="tiny"><span class="dim">🏠 Building</span> ${esc(p.info.building.replace(/_/g, ' '))}</div>` : '';
  return `<div class="osm-info">${rows.join('')}${kind}<div class="tiny dim">📍 ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)} · OpenStreetMap ${esc(p.id)}</div></div>`;
}
function missingText(s, cost) {
  return Object.entries(cost).map(([k, v]) => {
    const have = k === 'money' ? s.player.money : s.inv[k] || 0;
    if (have >= v) return null;
    return k === 'money' ? `${money(v - have)} more` : `${v - have} more ${RES[k].icon}`;
  }).filter(Boolean).join(', ');
}
function moraleIcon(m) { return m >= 70 ? '🙂' : m >= 40 ? '😐' : m >= 20 ? '😟' : '😩'; }
function setBadge(btn, n) {
  let b = btn.querySelector('.badge');
  if (!n) { b?.remove(); return; }
  if (!b) { b = document.createElement('span'); b.className = 'badge'; btn.appendChild(b); }
  b.textContent = n;
}
function invHTML(s) {
  return '<div class="inv">' + Object.entries(RES).map(([k, r]) => `<div><b>${s.inv[k]}</b>${r.icon} ${r.label}</div>`).join('') + '</div>';
}
function personHTML(n, s) {
  const where = s && n.poiId !== 'home' ? s.pois.find((p) => p.id === n.poiId)?.name : 'Safehouse';
  const st = { ally: '🤝 With you', met: 'Met', unmet: 'Not met', dead: '💀 Dead', lost: '🕯️ Lost' }[n.status];
  return `<div class="person"><div class="pa">${n.family ? '❤️' : n.neighbor ? '🏡' : '🧍'}</div><div class="pm"><b>${esc(n.name)}</b> <span class="dim">· ${esc(n.rel)}, ${n.age}</span>
    <div class="muted tiny">${st}${where ? ' · ' + esc(where) : ''} · ${ROLES[n.role]?.label}: ${ROLES[n.role]?.desc}</div><div class="tiny" style="margin-top:3px">${esc(n.story)}</div></div></div>`;
}
function fmtCountdown(min) {
  min = Math.max(0, Math.round(min));
  const d = Math.floor(min / DAY), h = Math.floor((min % DAY) / 60), m = min % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
