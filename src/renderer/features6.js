// Soirées jeu entre amis : planifier, retrouver les jeux en commun, rappels, invitation à copier.
/* global state, api, VIEWS, ICONS, esc, render, go, load, loading, emptyBox, byId, games, toast, toastUndo, modal, doAction,
   gamePanels, tagName */

Object.assign(ICONS, { party: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="m9.5 15 1.8 1.8L15 13"/></svg>' });
state.cache.parties = undefined;
const partyList = () => { const p = load('parties', null, () => api.partyList()); return Array.isArray(p) ? p : p === 'loading' ? 'loading' : []; };
api.onPartiesChanged(() => { delete state.cache.parties; render({ quiet: true }); });
const refreshParties = () => { delete state.cache.parties; render({ quiet: true }); };

const MULTI = /multijoueur|coop|en ligne|jcj|massivement|battle royale/i;
const isMulti = (g) => MULTI.test((g.tags || []).map((t) => tagKey(t)).join(' '));
const pad2 = (n) => String(n).padStart(2, '0');
// « 21h30 » en français, « 21:30 » ou « 9:30 PM » en anglais selon Windows
const clock = (d) => (getLang() === 'fr' ? `${d.getHours()}h${d.getMinutes() ? pad2(d.getMinutes()) : ''}` : d.toLocaleTimeString(getLocale(), { hour: 'numeric', minute: '2-digit' }));
function whenText(t) {
  const d = new Date(t);
  const now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffD = Math.round((day(d) - day(now)) / 86400000);
  const label = diffD === 0 ? tr('moment.evening') : diffD === 1 ? tr('party.tomorrow') : diffD > 1 && diffD < 7 ? capital(weekday(d.getDay())) : fmtDay(d, { weekday: 'short', day: 'numeric', month: 'short' });
  return tr('party.at', { day: diffD === 0 && d.getHours() < 18 ? tr('time.today') : label, time: clock(d) });
}
function countdown(t) {
  const ms = t - Date.now();
  if (ms <= 0) return ms > -3 * 3600000 ? tr('common.running') : tr('party.over');
  const m = Math.round(ms / 60000);
  if (m < 60) return tr('party.inMin', { n: m });
  const h = Math.round(m / 60);
  if (h < 48) return tr('party.inH', { n: h });
  return tr('party.inDays', { n: Math.round(h / 24) });
}
function inviteText(ev) {
  const g = byId(ev.key);
  const d = new Date(ev.time);
  const date = fmtDay(d, { weekday: 'long', day: 'numeric', month: 'long' });
  const appid = g && (g.store === 'steam' ? g.appid : g.steamAppId);
  return `${tr('party.invite', { name: ev.name, date, time: clock(d) })}${ev.note ? `\n${ev.note}` : ''}${appid ? `\nhttps://store.steampowered.com/app/${appid}` : ''}`;
}
async function copyInvite(ev) {
  try { await navigator.clipboard.writeText(inviteText(ev)); toast(tr('party.copied')); } catch { toast(tr('party.copyFailed')); }
}

function partyCard(ev, big) {
  const g = byId(ev.key);
  const img = g ? g.art.hero || g.art.header : '';
  const live = ev.time <= Date.now() && ev.time > Date.now() - 3 * 3600000;
  const friends = ev.friends || [];
  return `<article class="party-card ${big ? 'big' : ''} ${live ? 'live' : ''}">
    ${img ? `<img class="pc-bg" src="${esc(img)}" alt="">` : ''}<div class="pc-shade"></div>
    <div class="pc-body">
      <span class="pc-when">${live ? '<span class="lamp live"></span>' : ''}${esc(whenText(ev.time))} · ${esc(countdown(ev.time))}</span>
      <h3>${esc(ev.name)}</h3>
      ${friends.length ? `<div class="pc-friends">${friends.slice(0, 6).map((f) => (f.avatar ? `<img src="${esc(f.avatar)}" alt="" title="${esc(f.name)}">` : `<span title="${esc(f.name)}">${esc(f.name.slice(0, 1).toUpperCase())}</span>`)).join('')}<em>${esc(friends.map((f) => f.name).slice(0, 3).join(', '))}${friends.length > 3 ? ` ${tr('party.others', { n: friends.length - 3 })}` : ''}</em></div>` : `<div class="pc-friends"><em>${tr('party.inviteHint')}</em></div>`}
      ${ev.note ? `<p class="pc-note">${esc(ev.note)}</p>` : ''}
      <div class="actions">
        ${g && g.installed ? `<button type="button" class="btn ${live ? 'btn-primary' : 'btn-glass'}" data-act="play" data-id="${esc(g.key)}">${ICONS.play}${tr('common.play')}</button>` : g ? `<button type="button" class="btn btn-glass" data-act="install" data-id="${esc(g.key)}">${ICONS.download}${tr('common.install')}</button>` : ''}
        <button type="button" class="btn btn-glass" data-party-copy="${esc(ev.id)}">${tr('party.copy')}</button>
        <button type="button" class="btn btn-glass btn-sq" data-party-edit="${esc(ev.id)}" aria-label="${tr('party.edit')}" title="${tr('party.edit')}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>
        <button type="button" class="btn btn-glass btn-sq" data-party-del="${esc(ev.id)}" aria-label="${tr('party.delete')}" title="${tr('party.delete')}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>
      </div>
    </div></article>`;
}

VIEWS.party = () => {
  const list = partyList();
  const head = `<div class="toolbar"><div class="stack-6"><h1>${tr('party.title')}</h1><span class="sub">${tr('party.sub')}</span></div><button type="button" class="btn btn-primary" data-act="party-plan">${ICONS.plus || ''}${tr('party.plan')}</button></div>`;
  if (list === 'loading') return head + loading();
  const now = Date.now();
  const next = list.filter((e) => e.time > now - 3 * 3600000);
  if (!next.length) {
    const ideas = games().filter((g) => g.installed && isMulti(g)).sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0)).slice(0, 6);
    return head + `<div class="party-empty"><div class="pe-ic">${ICONS.party}</div><h2>${tr('party.none')}</h2><p>${tr('party.noneHint')}</p>
      <button type="button" class="btn btn-primary" data-act="party-plan">${tr('party.plan')}</button></div>
      ${ideas.length ? `<section class="stack"><h2 class="section">${tr('party.ideas')}</h2><div class="grid">${ideas.map((g) => `<button type="button" class="card" data-act="party-plan" data-id="${esc(g.key)}"><div class="cover"><img src="${esc(g.art.cover)}" alt="" loading="lazy"></div><span class="t">${esc(g.name)}</span><span class="s">${tr('party.plan')}</span></button>`).join('')}</div></section>` : ''}`;
  }
  return head + `<div class="party-list">${next.map((e, i) => partyCard(e, i === 0)).join('')}</div>`;
};

// ---------- Planificateur ----------
let friendsCache = null;
async function openPlanner(key, editId) {
  const ev = editId ? (partyList() || []).find((e) => e.id === editId) : null;
  const g0 = byId(key || (ev && ev.key));
  const base = ev ? new Date(ev.time) : (() => { const d = new Date(); d.setHours(21, 0, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); return d; })();
  const dateVal = `${base.getFullYear()}-${pad2(base.getMonth() + 1)}-${pad2(base.getDate())}`;
  const timeVal = `${pad2(base.getHours())}:${pad2(base.getMinutes())}`;
  const all = games().slice().sort((a, b) => (isMulti(b) - isMulti(a)) || (b.lastPlayed || 0) - (a.lastPlayed || 0));
  const hasKey = !!(state.lib && state.lib.hasApiKey);
  const chosen = new Map((ev ? ev.friends : []).map((f) => [f.id || f.name, f]));
  modal(`<div class="planner">
    <h2>${ev ? tr('party.editTitle') : tr('party.planTitle')}</h2>
    <label class="field">${tr('list.game')}<input name="game" list="pl-games" value="${esc(g0 ? g0.name : (ev ? ev.name : ''))}" placeholder="${tr('party.pickGame')}" required autocomplete="off"></label>
    <datalist id="pl-games">${all.map((g) => `<option value="${esc(g.name)}">${isMulti(g) ? tr('party.multi') : ''}</option>`).join('')}</datalist>
    <div class="pl-row"><label class="field">${tr('party.day')}<input type="date" name="date" value="${dateVal}" required></label><label class="field">${tr('party.time')}<input type="time" name="time" value="${timeVal}" required></label>
      <label class="field">${tr('party.reminder')}<select name="remind">${[[0, tr('party.noReminder')], [10, tr('party.r10')], [15, tr('party.r15')], [30, tr('party.r30')], [60, tr('party.r60')]].map(([v, l]) => `<option value="${v}" ${Number(ev ? ev.remind : 15) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div class="field"><span>${tr('party.withWho')}</span>
      ${hasKey ? '<div class="pl-friends" id="pl-friends"><div class="skeleton" style="height:56px"></div></div>' : `<input name="names" value="${esc((ev ? ev.friends : []).map((f) => f.name).join(', '))}" placeholder="${tr('party.names')}"><small>${tr('party.needKey')}</small>`}
    </div>
    ${hasKey ? '<div class="pl-common" id="pl-common"></div>' : ''}
    <label class="field">${tr('party.note')}<input name="note" maxlength="200" value="${esc(ev ? ev.note : '')}" placeholder="${tr('party.noteExample')}"></label>
    <div class="m-actions"><button type="button" class="btn btn-ghost" data-close>${tr('common.cancel')}</button><button type="submit" class="btn btn-primary">${ev ? tr('common.save') : tr('party.planBtn')}</button></div></div>`,
  async (dlg, form) => {
    dlg.classList.add('planner-dlg');
    dlg.addEventListener('close', () => dlg.classList.remove('planner-dlg'), { once: true });
    if (hasKey) {
      const box = form.querySelector('#pl-friends');
      const common = form.querySelector('#pl-common');
      if (!friendsCache) friendsCache = await api.friends().catch(() => ({ error: tr('friends.unavailable') }));
      const fl = friendsCache && friendsCache.list ? friendsCache.list.slice().sort((a, b) => (b.state > 0) - (a.state > 0) || a.name.localeCompare(b.name)) : [];
      if (!fl.length) box.innerHTML = `<small>${esc((friendsCache && friendsCache.error) || tr('party.noFriend'))}</small>`;
      else {
        box.innerHTML = fl.map((f) => `<button type="button" class="pl-friend ${chosen.has(f.id) ? 'on' : ''}" data-fid="${esc(f.id)}"><img src="${esc(f.avatar)}" alt=""><span>${esc(f.name)}</span>${f.state ? '<i class="on"></i>' : ''}</button>`).join('');
        box.onclick = (e) => {
          const b = e.target.closest('[data-fid]');
          if (!b) return;
          const f = fl.find((x) => x.id === b.dataset.fid);
          if (chosen.has(f.id)) chosen.delete(f.id); else chosen.set(f.id, { id: f.id, name: f.name, avatar: f.avatar });
          b.classList.toggle('on', chosen.has(f.id));
          findCommon();
        };
      }
      let seq = 0;
      const findCommon = async () => {
        const ids = [...chosen.keys()].filter((k) => /^\d{17}$/.test(k));
        if (!ids.length) { common.innerHTML = ''; return; }
        const n = ++seq;
        common.innerHTML = `<span class="pl-k">${tr('party.common')}</span><div class="skeleton" style="height:40px"></div>`;
        const r = await api.partyCommon(ids);
        if (n !== seq) return;
        if (!r || r.error) { common.innerHTML = ''; return; }
        const priv = r.privateIds.length ? `<small>${tr('party.private', { n: r.privateIds.length })}</small>` : '';
        common.innerHTML = `<span class="pl-k">${tr('party.common')}${r.checked > 1 ? ` ${tr('party.withAll', { n: r.games.filter((x) => x.n === r.checked).length })}` : ''}</span>
          ${r.games.length ? `<div class="pl-chips">${r.games.slice(0, 16).map((x) => { const g = byId(x.key); return g ? `<button type="button" class="tag-toggle ${x.n === r.checked ? 'all' : ''}" data-pick="${esc(g.name)}" title="${tr('party.haveIt', { n: x.n, total: r.checked })}">${esc(g.name)}${x.multi ? ' · multi' : ''}</button>` : ''; }).join('')}</div>` : `<small>${tr('party.noCommon')}</small>`}${priv}`;
      };
      common.onclick = (e) => { const b = e.target.closest('[data-pick]'); if (b) form.elements.game.value = b.dataset.pick; };
      findCommon();
    }
    form.onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const name = String(f.get('game') || '').trim();
      const g = games().find((x) => x.name.toLowerCase() === name.toLowerCase());
      const [y, mo, d] = String(f.get('date')).split('-').map(Number);
      const [h, mi] = String(f.get('time')).split(':').map(Number);
      const time = new Date(y, mo - 1, d, h, mi).getTime();
      const friends = hasKey ? [...chosen.values()] : String(f.get('names') || '').split(',').map((x) => x.trim()).filter(Boolean).map((n) => ({ name: n }));
      const saved = await api.partySave({ id: ev && ev.id, key: g ? g.key : '', name: g ? g.name : name, time, friends, note: String(f.get('note') || ''), remind: Number(f.get('remind')) });
      dlg.close();
      refreshParties();
      if (state.route.view !== 'party') go({ view: 'party' });
      // Annuler une modification remet la soirée d'avant ; annuler une création la supprime
      toastUndo(tr(ev ? 'party.edited' : 'party.planned', { name: saved.name, when: midSentence(whenText(saved.time)) }), () => { (ev ? api.partySave(ev) : api.partyRemove(saved.id)).then(refreshParties); });
    };
  });
}

// ---------- Actions et clics ----------
const _doAction7 = doAction;
// eslint-disable-next-line no-global-assign
doAction = async function (act, id, el) {
  if (act === 'party-plan') return openPlanner(id);
  return _doAction7(act, id, el);
};
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-party-copy],[data-party-edit],[data-party-del]');
  if (!t) return;
  e.stopPropagation();
  const list = partyList() || [];
  const ev = list.find((x) => x.id === (t.dataset.partyCopy || t.dataset.partyEdit || t.dataset.partyDel));
  if (!ev) return;
  if (t.dataset.partyCopy) return copyInvite(ev);
  if (t.dataset.partyEdit) return openPlanner(ev.key, ev.id);
  await api.partyRemove(ev.id);
  refreshParties();
  toastUndo(tr('party.removed', { name: ev.name }), () => api.partySave({ ...ev, id: undefined }).then(refreshParties));
}, true);

// La prochaine soirée s'affiche sur l'accueil (dans les 48 h)
const _render7 = render;
// eslint-disable-next-line no-global-assign
render = function (opts) {
  _render7(opts);
  if (state.route.view !== 'home') return;
  const list = partyList();
  if (!Array.isArray(list)) return;
  const next = list.find((e) => e.time > Date.now() - 3 * 3600000 && e.time < Date.now() + 48 * 3600000);
  const hero = document.getElementById('home-hero');
  if (!next || !hero || document.getElementById('home-party')) return;
  hero.insertAdjacentHTML('afterend', `<section class="stack" id="home-party"><div class="section-head"><h2 class="section">${tr('party.nextOne')}</h2><button type="button" class="link-btn" data-nav="party">${tr('party.all')}</button></div>${partyCard(next, false)}</section>`);
};

// Panneau sur la fiche des jeux multijoueur
const _gamePanels7 = gamePanels;
// eslint-disable-next-line no-global-assign
gamePanels = function (g) {
  const html = _gamePanels7(g);
  if (!isMulti(g)) return html;
  const next = (partyList() || []).filter && (partyList() || []).find((e) => e.key === g.key && e.time > Date.now() - 3 * 3600000);
  return `<section class="panel"><h2>${tr('party.one')}</h2>${next ? `<p class="small">${esc(whenText(next.time))} · ${esc(countdown(next.time))}</p><div class="actions"><button type="button" class="btn btn-ghost" data-party-copy="${esc(next.id)}">${tr('party.copy')}</button><button type="button" class="btn btn-ghost" data-nav="party">${tr('party.see')}</button></div>` : `<p class="small">${tr('party.planHint', { name: esc(g.name) })}</p><button type="button" class="btn btn-ghost" data-act="party-plan" data-id="${esc(g.key)}">${ICONS.party}${tr('party.plan')}</button>`}</section>` + html;
};
