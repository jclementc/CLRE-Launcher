'use strict';
/* Deuxième vague : fiche jeu enrichie, collections et filtres perso, récap, sauvegardes de jeux,
   mods Workshop, options de lancement, raccourcis, personnalisation, notifications, Discord,
   mises à jour et export des données. Chargé après features.js. */

Object.assign(ICONS, {
  save: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/></svg>',
  recap: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/></svg>',
  folderPlus: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/><path d="M12 10v6M9 13h6"/></svg>',
  eyeOff: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.9 4.2A10 10 0 0 1 12 4c7 0 10 8 10 8a17 17 0 0 1-2.2 3.4M6.6 6.6A17 17 0 0 0 2 12s3 8 10 8a9.7 9.7 0 0 0 5.4-1.6"/><path d="M14.1 14.1a3 3 0 1 1-4.2-4.2M2 2l20 20"/></svg>',
  link: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
  sliders: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>',
  ok: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
});
Object.assign(state.cache, { store: {}, specs: {}, mods: {}, saves: {} });
state.recap = { mode: 'month', offset: 0 };
// L'accent vient du thème (variable --accent) ; les anciens choix enregistrés sont ignorés.
const steamish = (g) => g.store === 'steam' || !!g.steamAppId;

// ---------- Personnalisation ----------
function applyLook() {
  const l = state.local;
  document.documentElement.style.removeProperty('--accent');
  document.body.classList.remove('cover-s', 'cover-m', 'cover-l');
  document.body.classList.add(`cover-${l.coverSize || 'm'}`);
}
const _render = render;
// eslint-disable-next-line no-global-assign
render = function (opts) { applyLook(); _render(opts); };

// ---------- Fenêtre modale générique ----------
function modal(html, onReady) {
  const dlg = $('#settings');
  dlg.innerHTML = `<form class="m-body" method="dialog">${html}</form>`;
  dlg.showModal();
  dlg.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => dlg.close(); });
  if (onReady) onReady(dlg, $('form', dlg));
  return dlg;
}
function askName(title, placeholder, done) {
  modal(`<h2>${esc(title)}</h2><label class="field">${tr('add.name')}<input name="name" required maxlength="40" placeholder="${esc(placeholder)}" autofocus></label>
    <div class="m-actions"><button type="button" class="btn btn-ghost" data-close>${tr('common.cancel')}</button><button type="submit" class="btn btn-light">${tr('coll.create')}</button></div>`,
  (dlg, form) => { form.onsubmit = (e) => { e.preventDefault(); const v = new FormData(form).get('name').trim(); if (v) { dlg.close(); done(v); } }; });
}

// ---------- Collections perso ----------
const myCollections = () => state.local.collections || [];
function saveCollections(list) { state.local.collections = list; saveLocal(); }
function createCollection(withKey) {
  askName(tr('coll.new'), tr('coll.example'), (name) => {
    const c = { id: Date.now().toString(36), name, keys: withKey ? [withKey] : [] };
    saveCollections([...myCollections(), c]);
    toast(tr('coll.created', { name }));
    render({ quiet: true });
  });
}
function toggleInCollection(id, key) {
  saveCollections(myCollections().map((c) => (c.id !== id ? c : { ...c, keys: c.keys.includes(key) ? c.keys.filter((k) => k !== key) : [...c.keys, key] })));
  render({ quiet: true });
}

function specialList(r, list, title, sub) {
  if (r.view === 'mycoll') {
    const c = myCollections().find((x) => x.id === r.id);
    return { list: c ? list.filter((g) => c.keys.includes(g.key)) : [], title: c ? c.name : tr('list.collection'), sub: tr('coll.mine') };
  }
  const hidden = state.local.hidden || [];
  return { list: state.lib.games.filter((g) => hidden.includes(g.key)), title: tr('hidden.title'), sub: tr('hidden.sub') };
}

// ---------- Filtres ----------
const FILTERS = {
  store: [tr('filter.platform'), () => [['', tr('filter.allF')], ...Object.entries(STORE_NAME).filter(([id]) => games().some((g) => g.store === id))]],
  installed: [tr('filter.state'), () => [['', tr('filter.allM')], ['yes', tr('nav.installed')], ['no', tr('filter.notInstalled')]]],
  status: [tr('filter.status'), () => [['', tr('filter.allM')], ...Object.entries(STATUSES), ['none', tr('filter.noStatus')]]],
  mood: [tr('game.mood'), () => [['', tr('filter.allF')], ...Object.entries(MOODS)]],
  controller: [tr('game.controller'), () => [['', tr('filter.anyController')], ['full', tr('game.ctrlFull')], ['any', tr('filter.atLeastPartial')]]],
  tag: [tr('filter.tag'), () => [['', tr('filter.allM')], ...tagCounts().map(([id, n]) => [String(id), `${tagName(id)} (${n})`])]],
};
// Tags Steam présents dans la bibliothèque, du plus courant au plus rare
const tagName = (id) => ((state.lib && state.lib.tagNames) || {})[id] || '';
// Nom français du tag, toujours le même : sert à reconnaître les genres quelle que soit la langue
const tagKey = (id) => ((state.lib && state.lib.tagKeys) || {})[id] || tagName(id);
function tagCounts() {
  const c = new Map();
  for (const g of games()) for (const t of g.tags || []) if (tagName(t)) c.set(t, (c.get(t) || 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1] || tagName(a[0]).localeCompare(tagName(b[0]), getLang()));
}
const filters = () => state.local.filters || {};
function applyFilters(list) {
  const f = filters();
  return list.filter((g) =>
    (!f.store || g.store === f.store) &&
    (!f.installed || (f.installed === 'yes' ? g.installed : !g.installed)) &&
    (!f.status || (f.status === 'none' ? !statusOf(g) : statusOf(g) === f.status)) &&
    (!f.mood || g.moods.includes(f.mood)) &&
    (!f.controller || (f.controller === 'full' ? g.controller === 'full' : !!g.controller)) &&
    (!f.tag || (g.tags || []).includes(Number(f.tag))));
}
// Barre de filtres : Plateforme et État restent visibles ; les autres sont dans le panneau « Filtres »,
// (les filtres actifs apparaissent en puces, ajoutées par features5.js).
const FILTERS_MAIN = ['store', 'installed'];
function filterBar() {
  const f = filters();
  const sel = (k) => {
    const [label, opts] = FILTERS[k];
    const options = opts().map(([v, l]) => `<option value="${v}" ${String(f[k] || '') === v ? 'selected' : ''}>${v ? l : tr('filter.option', { label, value: l })}</option>`).join('');
    return `<label class="filter ${f[k] ? 'on' : ''}"><span class="sr-only">${label}</span><select data-filter="${k}">${options}</select></label>`;
  };
  const more = Object.keys(FILTERS).filter((k) => !FILTERS_MAIN.includes(k));
  const moreOn = more.filter((k) => f[k]);
  const active = Object.values(f).some(Boolean);
  return `<div class="filter-bar" role="group" aria-label="${tr('filter.title')}">
    ${FILTERS_MAIN.map(sel).join('')}
    <details class="filter-more"${state.filtersOpen ? ' open' : ''}><summary class="filter-more-btn ${moreOn.length ? 'on' : ''}">${tr('filter.title')}${moreOn.length ? ` <b>${moreOn.length}</b>` : ''}</summary><div class="filter-panel">${more.map(sel).join('')}</div></details>
    ${active ? `<button type="button" class="link-btn" data-act="reset-filters">${tr('filter.clear')}</button>` : ''}
  </div>`;
}
// Le panneau reste ouvert pendant qu'on choisit, et se ferme en cliquant ailleurs
document.addEventListener('toggle', (e) => { if (e.target.classList && e.target.classList.contains('filter-more')) state.filtersOpen = e.target.open; }, true);
document.addEventListener('click', (e) => { const d = document.querySelector('.filter-more[open]'); if (d && !d.contains(e.target)) { d.open = false; state.filtersOpen = false; } });

// ---------- Barre latérale ----------
const _sidebarExtras = sidebarExtras;
// eslint-disable-next-line no-global-assign
sidebarExtras = function (all) {
  const r = state.route;
  const item = (view, icon, label) => `<button type="button" class="nav-item ${r.view === view ? 'active' : ''}" data-nav="${view}" title="${label}">${icon}<span class="label">${label}</span></button>`;
  return _sidebarExtras(all) + item('recap', ICONS.recap, tr('nav.recap')) + item('saves', ICONS.save, tr('nav.saves'));
};
const _sidebarProgress = sidebarProgress;
// eslint-disable-next-line no-global-assign
sidebarProgress = function (all) {
  const r = state.route;
  const cols = myCollections();
  const hidden = (state.local.hidden || []).length;
  return _sidebarProgress(all) + `<div class="nav-gap"></div><p class="nav-title nav-title-row">${tr('coll.mineAll')}<button type="button" class="mini-btn" data-act="new-collection" aria-label="${tr('coll.new')}" title="${tr('coll.new')}">${ICONS.plus}</button></p>` +
    (cols.length ? cols.map((c) => `<button type="button" class="nav-item small ${r.view === 'mycoll' && r.id === c.id ? 'active' : ''}" data-nav="mycoll" data-id="${esc(c.id)}"><span class="dot"></span><span class="label">${esc(c.name)}</span><span class="count">${c.keys.length || ''}</span></button>`).join('') : `<p class="nav-hint">${tr('coll.hint')}</p>`) +
    (hidden ? `<button type="button" class="nav-item small ${r.view === 'hidden' ? 'active' : ''}" data-nav="hidden"><span class="dot"></span><span class="label">${tr('hidden.title')}</span><span class="count">${hidden}</span></button>` : '');
};

// ---------- Fiche jeu enrichie ----------
const CHECKS = [
  [/m[ée]moire vive|^m[ée]moire$|^memory$|\bram\b/i, (s, v) => { const need = sizeGbTxt(v); return need == null ? null : [s.ramGb >= need, tr('size.gb', { n: s.ramGb })]; }],
  [/espace disque|stockage|disk space|hard (?:disk|drive)|storage/i, (s, v) => { const need = sizeGbTxt(v); return need == null || s.freeGb == null ? null : [s.freeGb >= need, tr('req.freeGb', { size: Math.round(s.freeGb) })]; }],
  [/processeur|processor/i, (s) => [null, s.cpu]],
  [/graphiques|carte graphique|^graphics$|video card/i, (s) => [null, s.gpus.join(', ')]],
  [/syst[eè]me|^os\b/i, (s) => [null, s.os]],
];
function sizeGbTxt(v) {
  const m = String(v || '').replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(TB|To|GB|Go|MB|Mo)/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return /T/i.test(m[2]) ? n * 1024 : /M/i.test(m[2]) ? n / 1024 : n;
}
function requirementsTable(d, s) {
  const labels = [...new Set([...d.min, ...d.rec].map((r) => r.label).filter(Boolean))];
  if (!labels.length) return '';
  const val = (rows, l) => (rows.find((r) => r.label === l) || {}).value || '—';
  return `<section class="panel req">
    <div class="section-head"><h2>${tr('req.title')}</h2>${s && s !== 'loading' ? `<span class="m">${tr('req.yourPcIs', { cpu: esc(s.cpu.replace(/\(R\)|\(TM\)|CPU|Processor/g, '').replace(/\s+/g, ' ').trim()), ram: s.ramGb, gpu: esc(s.gpus[0] || '') })}</span>` : ''}</div>
    <div class="req-grid ${d.rec.length ? '' : 'no-rec'}">
      <span class="h"></span><span class="h">${tr('req.min')}</span>${d.rec.length ? `<span class="h">${tr('req.rec')}</span>` : ''}<span class="h">${tr('req.yourPc')}</span>
      ${labels.map((l) => {
        const check = s && s !== 'loading' ? (CHECKS.find(([re]) => re.test(l)) || [, () => null])[1](s, val(d.rec.length ? d.rec : d.min, l) === '—' ? val(d.min, l) : val(d.min, l)) : null;
        const mine = check ? `${check[0] === true ? `<span class="okk">${ICONS.ok}</span>` : check[0] === false ? `<span class="ko">${tr('req.ko')}</span> ` : ''}${esc(check[1] || '')}` : '<span class="m">—</span>';
        return `<span class="k">${esc(l)}</span><span>${esc(val(d.min, l))}</span>${d.rec.length ? `<span>${esc(val(d.rec, l))}</span>` : ''}<span class="mine">${mine}</span>`;
      }).join('')}
    </div></section>`;
}
function richOverview(g) {
  if (!steamish(g)) return '';
  const d = load('store', g.key, () => api.storeDetails(g.key));
  if (d === 'loading') return loading();
  if (!d || d.error) return '';
  const s = load('specs', g.key, () => api.pcSpecs(g.key));
  const movie = d.movies[0];
  const tags = [...new Set([...d.genres, ...d.categories.filter((c) => /co-?op|multi|contrôleur|controller|joueur|player/i.test(c))])].slice(0, 8);
  return `<section class="about">
      ${movie ? `<div class="trailer"><video controls preload="none" poster="${esc(movie.thumb)}" data-hls="${esc(movie.hls)}" data-mp4="${esc(movie.mp4)}" aria-label="${esc(movie.name)}"></video></div>` : ''}
      <div class="about-text">
        <p class="lead">${esc(d.short)}</p>
        ${tags.length ? `<div class="mood-tags">${tags.map((t) => `<span class="mood-tag">${esc(t)}</span>`).join('')}</div>` : ''}
        ${d.about ? `<details class="more"><summary>${tr('about.readMore')}</summary><div class="about-body">${d.about.split('\n').map((p) => `<p>${esc(p)}</p>`).join('')}</div></details>` : ''}
        <div class="meta-row">${d.release ? `<span>${tr('about.release', { date: esc(d.release) })}</span>` : ''}${d.metacritic ? `<span>Metacritic ${d.metacritic}</span>` : ''}${d.website ? `<span><button type="button" class="link-btn" data-url="${esc(d.website)}">${tr('about.website')}</button></span>` : ''}</div>
      </div>
    </section>
    ${d.screenshots.length ? `<section class="stack"><h2 class="section">${tr('about.officialShots')}</h2><div class="gallery">${d.screenshots.map((x, i) => `<button type="button" class="shot" data-gallery="${i}" data-id="${g.key}"><img src="${esc(x.thumb)}" alt="${tr('about.shotN', { n: i + 1 })}" loading="lazy"></button>`).join('')}</div></section>` : ''}
    ${requirementsTable(d, s)}`;
}

function gamePanels(g) {
  const cols = myCollections();
  const o = load('launch', g.key, () => api.getLaunchOpts(g.key));
  const custom = Object.keys(g.artCustom || {}).length > 0;
  const hasOpts = o && o !== 'loading' && (o.args || (o.open || []).length || (o.close || []).length);
  return `<section class="panel">
      <h2>${tr('coll.mineAll')}</h2>
      ${cols.length ? `<div class="mood-tags">${cols.map((c) => `<button type="button" class="tag-toggle ${c.keys.includes(g.key) ? 'on' : ''}" data-coll-toggle="${esc(c.id)}" data-id="${g.key}">${c.keys.includes(g.key) ? ICONS.ok : ''}${esc(c.name)}</button>`).join('')}</div>` : ''}
      <button type="button" class="btn btn-ghost" data-act="new-collection-with" data-id="${g.key}">${ICONS.plus}${tr('coll.new')}</button>
    </section>
    <section class="panel">
      <h2>${tr('launch.title')}</h2>
      ${hasOpts ? `<p class="small">${[o.args ? `${tr('launch.args')} <code>${esc(o.args)}</code>` : '', (o.open || []).length ? tr('launch.opens', { list: o.open.map((x) => esc(x.split(/[\\/]/).pop())).join(', ') }) : '', (o.close || []).length ? tr('launch.closes', { list: o.close.map(esc).join(', ') }) : ''].filter(Boolean).join('<br>')}</p>` : ''}
      <div class="btn-col">
        <button type="button" class="btn btn-ghost" data-act="launch-opts" data-id="${g.key}">${ICONS.sliders}${tr('launch.options')}</button>
        <button type="button" class="btn btn-ghost" data-act="shortcut" data-id="${g.key}">${ICONS.link}${tr('launch.shortcut')}</button>
        <button type="button" class="btn btn-ghost" data-act="rename" data-id="${g.key}">${ICONS.sliders}${g.renamed ? tr('rename.edit') : tr('rename.title')}</button>
        <button type="button" class="btn btn-ghost" data-act="assets" data-id="${g.key}">${ICONS.image}${custom ? tr('art.customized') : tr('art.customize')}</button>
        <button type="button" class="btn btn-ghost" data-act="hide" data-id="${g.key}">${ICONS.eyeOff}${(state.local.hidden || []).includes(g.key) ? tr('hidden.unhide') : tr('hidden.hide')}</button>
      </div>
    </section>`;
}

// ---------- Renommer un jeu ----------
// Seul le nom affiché change : collections, temps de jeu, sauvegardes et lancement gardent la clé d'origine.
function openRename(key) {
  const g = byId(key);
  const orig = g.originalName || g.name;
  modal(`<h2>${tr('rename.title')}</h2><p>${tr('rename.original', { name: esc(orig) })}</p>
    <label class="field">${tr('rename.label')}<input name="name" value="${esc(g.name)}" maxlength="100" autofocus></label>
    <div class="m-actions">${g.renamed ? `<button type="button" class="btn btn-ghost" data-reset-name>${tr('rename.originalBtn')}</button>` : ''}<button type="button" class="btn btn-ghost" data-close>${tr('common.cancel')}</button><button type="submit" class="btn btn-light">${tr('common.save')}</button></div>`,
  (dlg, form) => {
    const save = async (name, msg) => { try { await api.setName(key, name); dlg.close(); toast(msg); await sync(true); } catch (err) { toast(cleanErr(err)); } };
    form.onsubmit = (e) => { e.preventDefault(); save(new FormData(form).get('name'), tr('rename.done')); };
    const r = $('[data-reset-name]', dlg);
    if (r) r.onclick = () => save('', tr('rename.restored'));
  });
}

// ---------- Choix d'un visuel sur SteamGridDB ----------
// Grille de propositions (les plus populaires d'abord) ; un clic enregistre l'image comme un fichier local.
async function openSgdbPicker(key, type, page = 0, prev = []) {
  const g = byId(key);
  const label = { cover: tr('art.cover'), header: tr('art.header'), hero: tr('art.hero'), logo: tr('art.logo') }[type];
  const back = () => openAssets(key);
  const shell = (body, game) => modal(`<h2>${esc(label)} · SteamGridDB</h2><p>${esc(g ? g.name : key)}${game ? ` ${tr('art.foundAs', { name: esc(game.name) })} <button type="button" class="link-btn" data-sg-wrong>${tr('art.wrongGame')}</button>` : ''}</p>${body}
    <div class="m-actions"><button type="button" class="btn btn-ghost" data-sg-back>${tr('common.back')}</button></div>`);
  let dlg = shell(`<p class="small">${tr('art.loading')}</p>`);
  $('[data-sg-back]', dlg).onclick = back;
  const loading = $('form', dlg);
  let res;
  try { res = await api.sgdbOptions(key, type, page); } catch (err) { if (!dlg.open || $('form', dlg) !== loading) return; dlg = shell(`<p class="small">${esc(cleanErr(err))}</p>`); $('[data-sg-back]', dlg).onclick = back; return; }
  if (!dlg.open || $('form', dlg) !== loading) return; // l'utilisateur a cliqué sur « Retour » (ou fermé) pendant le chargement
  const items = [...prev, ...res.items];
  dlg = shell(items.length
    ? `<div class="sg-grid t-${type}">${items.map((x, i) => `<button type="button" class="sg-item" data-sg="${i}" title="${esc(`${x.width}×${x.height}${x.author ? ' · ' + x.author : ''}`)}"><img src="${esc(x.thumb)}" alt="" loading="lazy"><span>${x.width}×${x.height}</span></button>`).join('')}</div>${res.more ? `<button type="button" class="btn btn-ghost" data-sg-more>${tr('art.more')}</button>` : ''}`
    : `<p class="small">${tr('art.none')}</p>`, res.game);
  $('[data-sg-back]', dlg).onclick = back;
  const more = $('[data-sg-more]', dlg);
  if (more) more.onclick = () => openSgdbPicker(key, type, page + 1, items);
  $('[data-sg-wrong]', dlg).onclick = () => openSgdbGamePicker(key, type);
  dlg.querySelectorAll('[data-sg]').forEach((b) => {
    b.onclick = async () => {
      dlg.querySelectorAll('[data-sg]').forEach((x) => { x.disabled = true; });
      b.classList.add('busy');
      try { await api.sgdbApply(key, type, items[+b.dataset.sg].url); toast(tr('art.updated')); await sync(true); openAssets(key); } catch (err) { toast(cleanErr(err)); openSgdbPicker(key, type, page, prev); }
    };
  });
}
// Choisir à la main le jeu SteamGridDB quand la recherche automatique se trompe
function openSgdbGamePicker(key, type) {
  const g = byId(key);
  const dlg = modal(`<h2>${tr('art.whichGame')}</h2>
    <label class="field">${tr('art.search')}<input name="q" value="${esc(g.originalName || g.name)}" autofocus></label>
    <div class="pick-list" id="sg-games"></div>
    <div class="m-actions"><button type="button" class="btn btn-ghost" data-sg-back>${tr('common.back')}</button><button type="submit" class="btn btn-light">${tr('art.search')}</button></div>`);
  const list = $('#sg-games', dlg);
  const go = async () => {
    list.textContent = tr('art.searching');
    try {
      const r = await api.sgdbSearch($('[name=q]', dlg).value);
      list.innerHTML = r.length ? r.map((x) => `<div class="pick"><span class="path">${esc(x.name)}${x.year ? ` (${x.year})` : ''}</span><button type="button" class="btn btn-ghost" data-sg-game="${x.id}" data-name="${esc(x.name)}">${tr('art.pick')}</button></div>`).join('') : tr('art.noResult');
    } catch (err) { list.textContent = cleanErr(err); }
  };
  $('form', dlg).onsubmit = (e) => { e.preventDefault(); go(); };
  $('[data-sg-back]', dlg).onclick = () => openSgdbPicker(key, type);
  list.onclick = async (e) => { const b = e.target.closest('[data-sg-game]'); if (b) { await api.sgdbSetGame(key, +b.dataset.sgGame, b.dataset.name); openSgdbPicker(key, type); } };
  go();
}

// ---------- Visuels personnalisés (jaquette, bannière, arrière-plan, logo) ----------
// Chaque ligne = un type de visuel. SteamGridDB s'ajoute à côté de « Choisir… » via api.sgdbApply
// (le main n'accepte que les images steamgriddb.com, pas d'URL arbitraire).
async function openAssets(key) {
  const [info, prefs] = await Promise.all([api.assetsGet(key), api.getPrefs()]);
  const g = byId(key);
  const sg = !!prefs.hasSgdbKey;
  const sgBtn = (attrs, label) => `<button type="button" class="btn btn-ghost" ${attrs} ${sg ? '' : 'disabled title="' + tr('art.needKey') + '"'}>${label}</button>`;
  const row = ([type, t]) => {
    const url = info.art[type];
    const custom = !!info.custom[type];
    return `<div class="asset-row" data-type="${type}">
      <div class="asset-thumb t-${type}">${url ? `<img src="${esc(url)}" alt="">` : `<span>${tr('art.empty')}</span>`}</div>
      <div class="asset-info"><b>${esc(t.label)}</b><small>${esc(t.hint)}</small>
        <div class="asset-btns"><button type="button" class="btn btn-ghost" data-asset-pick="${type}">${tr('common.choose')}</button>${sgBtn(`data-asset-sgdb="${type}"`, 'SteamGridDB')}${custom ? `<button type="button" class="btn btn-ghost" data-asset-reset="${type}">${tr('art.reset')}</button>` : ''}</div>
      </div></div>`;
  };
  const dlg = modal(`<h2>${tr('art.title')}</h2><p>${esc(g ? g.name : key)}</p>
    <div class="asset-auto">${sgBtn('data-asset-auto', tr('art.fill'))}<small>${sg ? tr('art.fillHint') : tr('art.fillNeedKey')}</small></div>
    <div class="asset-list">${Object.entries(info.types).map(row).join('')}</div>
    <div class="m-actions">${Object.keys(info.custom).length ? `<button type="button" class="btn btn-ghost" data-asset-reset-all>${tr('art.resetAll')}</button>` : ''}<button type="button" class="btn btn-light" data-close>${tr('common.close')}</button></div>`);
  const refresh = async (msg) => { if (msg) toast(msg); await sync(true); if (dlg.open) { dlg.close(); await openAssets(key); } };
  $('form', dlg).onclick = async (e) => { // sur le formulaire (recréé à chaque modal), pas sur le dialogue partagé #settings
    const pick = e.target.closest('[data-asset-pick]');
    const reset = e.target.closest('[data-asset-reset]');
    try {
      const sgdb = e.target.closest('[data-asset-sgdb]');
      if (sgdb) return openSgdbPicker(key, sgdb.dataset.assetSgdb);
      if (e.target.closest('[data-asset-auto]')) {
        const btn = e.target.closest('[data-asset-auto]');
        btn.disabled = true; btn.textContent = tr('art.searchingSgdb');
        const r = await api.sgdbAuto(key);
        const lab = (l) => l.map((t) => info.types[t].label.toLowerCase()).join(', ');
        return refresh(r.done.length ? `${tr('art.filled', { list: lab(r.done) })}${r.missed.length ? ` ${tr('art.filledMissed', { list: lab(r.missed) })}` : ''}` : r.skipped.length === Object.keys(info.types).length ? tr('art.allCustom') : tr('art.nothing'));
      }
      if (pick) { if (await api.assetsPick(key, pick.dataset.assetPick)) await refresh(tr('art.updated')); }
      else if (reset) { await api.assetsReset(key, reset.dataset.assetReset); await refresh(tr('art.restored')); }
      else if (e.target.closest('[data-asset-reset-all]')) { await api.assetsReset(key); await refresh(tr('art.restoredAll')); }
    } catch (err) { toast(cleanErr(err)); if (dlg.open) openAssets(key); }
  };
}

function openLaunchOpts(key) {
  const g = byId(key);
  api.getLaunchOpts(key).then((o) => {
    const open = [...(o.open || [])];
    const argsOk = ['steam', 'gog', 'custom'].includes(g.store);
    modal(`<h2>${tr('launch.optionsTitle')}</h2><p>${esc(g.name)}</p>
      <label class="field">${tr('launch.argsLabel')}${argsOk ? '' : tr('launch.argsUnsupported')}<input name="args" value="${esc(o.args || '')}" placeholder="-windowed -novid" ${argsOk ? '' : 'disabled'}></label>
      <div class="field">${tr('launch.openBefore')}<div id="open-list" class="pick-list"></div><button type="button" class="btn btn-ghost" id="add-open">${ICONS.plus}${tr('launch.addApp')}</button></div>
      <label class="field">${tr('launch.closeBefore')}<input name="close" value="${esc((o.close || []).join(', '))}" placeholder="chrome.exe, OneDrive.exe"><small>${tr('launch.closeHelp')}</small></label>
      <div class="m-actions"><button type="button" class="btn btn-ghost" data-close>${tr('common.cancel')}</button><button type="submit" class="btn btn-light">${tr('common.save')}</button></div>`,
    (dlg, form) => {
      const draw = () => { $('#open-list', dlg).innerHTML = open.map((p, i) => `<div class="pick"><span class="path">${esc(p)}</span><button type="button" class="btn btn-ghost" data-rm="${i}">${tr('progress.remove')}</button></div>`).join(''); };
      draw();
      $('#open-list', dlg).onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { open.splice(+b.dataset.rm, 1); draw(); } };
      $('#add-open', dlg).onclick = async () => { const p = await api.pickExe(); if (p) { open.push(p); draw(); } };
      form.onsubmit = async (e) => {
        e.preventDefault();
        const f = new FormData(form);
        await api.setLaunchOpts(key, { args: f.get('args') || '', open, close: String(f.get('close') || '').split(',').map((s) => s.trim()).filter(Boolean) });
        delete state.cache.launch[key];
        dlg.close();
        toast(tr('launch.saved'));
        render({ quiet: true });
      };
    });
  });
}
state.cache.launch = {};

// ---------- Visionneuse de captures ----------
function openGallery(key, index) {
  const d = state.cache.store[key];
  if (!d || !d.screenshots) return;
  let i = index;
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', tr('viewer.title'));
  const draw = () => { box.innerHTML = `<img src="${esc(d.screenshots[i].full)}" alt="${tr('about.shotN', { n: i + 1 })}"><button type="button" class="lb-prev" aria-label="${tr('viewer.prev')}">‹</button><button type="button" class="lb-next" aria-label="${tr('viewer.next')}">›</button><span class="lb-count">${i + 1} / ${d.screenshots.length}</span>`; };
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey, true); };
  const step = (n) => { i = (i + n + d.screenshots.length) % d.screenshots.length; draw(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); };
  box.onclick = (e) => { if (e.target.closest('.lb-prev')) step(-1); else if (e.target.closest('.lb-next')) step(1); else close(); };
  document.addEventListener('keydown', onKey, true);
  draw();
  document.body.appendChild(box);
}

// ---------- Trailers (HLS) ----------
// Lecteurs HLS des bandes-annonces lancées : détruits dès que la vidéo quitte la page
// (changement de fiche, redessin), sinon le téléchargement et le tampon continuaient en fond.
const trailerPlayers = new Map(); // <video> -> Hls
new MutationObserver(() => {
  for (const [v, h] of trailerPlayers) if (!v.isConnected) { h.destroy(); trailerPlayers.delete(v); }
  document.querySelectorAll('video[data-hls]:not([data-ready])').forEach((v) => {
    v.dataset.ready = '1';
    v.addEventListener('play', () => {
      if (v.dataset.loaded) return;
      v.dataset.loaded = '1';
      if (v.dataset.hls && window.Hls && Hls.isSupported()) {
        const h = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 30 });
        h.loadSource(v.dataset.hls);
        h.attachMedia(v);
        h.on(Hls.Events.MANIFEST_PARSED, () => v.play().catch(() => {}));
        trailerPlayers.set(v, h);
      } else if (v.dataset.mp4) { v.src = v.dataset.mp4; v.play().catch(() => {}); }
    }, { once: false });
  });
}).observe(document.getElementById('view'), { childList: true, subtree: true });

// ---------- Onglets en plus : sauvegardes et mods ----------
const _gameTabs = gameTabs;
// eslint-disable-next-line no-global-assign
gameTabs = function (g) {
  let html = _gameTabs(g);
  const tab = state.route.tab || 'overview';
  const extra = [['saves', tr('nav.saves')], ...(g.store === 'steam' ? [['mods', tr('nav.mods')]] : [])];
  return html.replace('</nav>', extra.map(([id, l]) => `<button type="button" class="${tab === id ? 'on' : ''}" data-tab="${id}">${l}</button>`).join('') + '</nav>');
};
const _gameTabContent = gameTabContent;
// eslint-disable-next-line no-global-assign
gameTabContent = function (g) {
  const tab = state.route.tab;
  if (tab === 'mods') {
    const m = load('mods', g.key, () => api.workshop(g.key));
    if (m === 'loading') return loading();
    if (!m.length) return emptyBox(tr('mods.none'), tr('mods.noneHint'), `<button type="button" class="btn btn-ghost" data-steam="steam://url/SteamWorkshopPage/${g.appid}">${tr('mods.openWorkshop')}</button>`);
    const total = m.reduce((s, x) => s + x.size, 0);
    return `<section class="stack"><div class="section-head"><h2 class="section">${tr('mods.count', { n: m.length, size: fmtSize(total) })}</h2><button type="button" class="link-btn" data-steam="steam://url/SteamWorkshopPage/${g.appid}">${tr('mods.openWorkshop')}</button></div>
      <div class="list">${m.map((x) => `<div class="mod-row">${x.preview ? `<img src="${esc(x.preview)}" alt="" loading="lazy">` : '<span class="mod-ph"></span>'}<div class="info"><span class="t">${esc(x.title)}</span><span class="s">${tr('mods.updated', { when: esc(fmtRel(x.updated).toLowerCase()) })}</span></div><span class="m">${fmtSize(x.size)}</span><button type="button" class="btn btn-ghost" data-mod="${x.id}">${tr('mods.page')}</button></div>`).join('')}</div></section>`;
  }
  if (tab === 'saves') {
    const s = load('saves', g.key, () => api.savesFind(g.key));
    if (s === 'loading') return `<section class="panel"><h2>${tr('saves.searching')}</h2><p class="small">${tr('saves.firstTime')}</p></section>`;
    if (s.error) return emptyBox(tr('saves.unavailable'), s.error);
    if (!s.known) return emptyBox(tr('saves.unknown'), tr('saves.unknownHint'));
    return `<section class="panel">
        <div class="section-head"><h2>${tr('saves.onPc')}</h2><span class="m">${s.paths.length ? fmtSize(s.total) : ''}</span></div>
        ${s.cloud ? `<p class="small">${tr('saves.cloud')}</p>` : ''}
        ${s.paths.length ? s.paths.map((p, i) => `${i ? '<div class="sep"></div>' : ''}<div class="kv"><span title="${esc(p.path)}">${esc(p.path)}</span><span>${fmtSize(p.size)}</span></div>`).join('') : `<p class="small">${tr('saves.notFound')}</p>`}
        ${s.registry ? `<p class="small">${tr('saves.registry')}</p>` : ''}
        <div class="actions"><button type="button" class="btn btn-light" data-act="backup" data-id="${g.key}" ${s.paths.length ? '' : 'disabled'}>${ICONS.save}${tr('saves.now')}</button><button type="button" class="btn btn-ghost" data-act="open-backups" data-id="${g.key}">${tr('saves.openFolder')}</button></div>
      </section>
      <section class="panel"><h2>${tr('saves.copies', { n: s.backups.length })}</h2>
        ${s.backups.length ? s.backups.map((b, i) => `${i ? '<div class="sep"></div>' : ''}<div class="kv backup-row"><span>${fmtDayTime(b.time * 1000)} · ${tr(b.reason === 'fin de partie' ? 'saves.auto' : 'saves.manual')}</span><span>${fmtSize(b.size)} <button type="button" class="btn btn-ghost" data-act="restore" data-id="${g.key}" data-snap="${esc(b.id)}">${tr('saves.restore')}</button></span></div>`).join('') : `<p class="small">${tr('saves.noCopy')}</p>`}
      </section>`;
  }
  return _gameTabContent(g);
};

// ---------- Vue Sauvegardes ----------
VIEWS.saves = () => {
  const o = load('savesAll', null, () => api.savesOverview());
  const head = `<div class="toolbar"><div class="stack-6"><h1>${tr('nav.saves')}</h1><span class="sub">${tr('saves.sub')}</span></div><button type="button" class="btn btn-ghost" data-act="open-backups">${tr('saves.openFolder')}</button></div>`;
  if (o === 'loading') return head + `<section class="panel"><h2>${tr('saves.preparing')}</h2><p class="small">${tr('saves.firstTimeIndex')}</p></section>`;
  if (o.error) return head + emptyBox(tr('saves.unavailable'), o.error);
  if (!o.length) return head + emptyBox(tr('saves.noGame'), tr('saves.noGameHint'));
  const done = o.filter((x) => x.count).length;
  return head + `<p class="section-sub">${tr('saves.count', { n: o.length, done })}</p>
    <div class="list">${o.map((x) => { const g = byId(x.key); return `<div class="row-item save-row" data-open="${esc(x.key)}" tabindex="0">
      <img src="${esc(g ? g.art.header : '')}" alt="" loading="lazy"><span class="t"><span>${esc(x.name)}</span></span>
      <span class="m">${x.cloud ? tr('saves.platformCloud') : tr('saves.localOnly')}</span>
      <span class="m">${x.count ? tr('saves.nCopies', { n: x.count, when: esc(midSentence(fmtRel(x.last))) }) : tr('saves.neverCopied')}</span>
      <span><button type="button" class="btn btn-ghost" data-act="backup" data-id="${esc(x.key)}">${tr('saves.backup')}</button></span></div>`; }).join('')}</div>`;
};

// ---------- Récap ----------
function recapRange() {
  const r = state.recap;
  const d = new Date();
  if (r.mode === 'year') {
    const y = d.getFullYear() + r.offset;
    return { from: new Date(y, 0, 1), to: new Date(y + 1, 0, 1), label: String(y), file: `recap-${y}` };
  }
  const m = new Date(d.getFullYear(), d.getMonth() + r.offset, 1);
  const label = fmtDay(m, { month: 'long', year: 'numeric' });
  return { from: m, to: new Date(m.getFullYear(), m.getMonth() + 1, 1), label: capital(label), file: `recap-${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}` };
}
VIEWS.recap = () => {
  const sessions = load('sessions', null, () => api.sessions());
  const r = state.recap;
  const range = recapRange();
  const from = range.from.getTime() / 1000, to = range.to.getTime() / 1000;
  const head = `<div class="toolbar"><div class="stack-6"><h1>${tr('nav.recap')}</h1><span class="sub">${tr('recap.sub')}</span></div>
    <div class="actions"><div class="seg-chips"><button type="button" class="${r.mode === 'month' ? 'on' : ''}" data-recap-mode="month">${tr('recap.month')}</button><button type="button" class="${r.mode === 'year' ? 'on' : ''}" data-recap-mode="year">${tr('recap.year')}</button></div>
    <div class="seg-chips"><button type="button" data-recap-step="-1" aria-label="${tr('recap.prev')}">‹</button><button type="button" data-recap-step="1" aria-label="${tr('recap.next')}" ${r.offset >= 0 ? 'disabled' : ''}>›</button></div></div></div>`;
  if (sessions === 'loading') return head + loading();
  const list = (Array.isArray(sessions) ? sessions : []).filter((s) => s.end > from && s.start < to);
  if (!list.length) return head + emptyBox(tr('recap.nothingIn', { period: midSentence(range.label) }), tr('recap.nothingHint'));
  const dur = (s) => Math.min(s.end, to) - Math.max(s.start, from);
  const total = list.reduce((a, s) => a + dur(s), 0);
  const byGame = {};
  for (const s of list) byGame[s.key] = (byGame[s.key] || 0) + dur(s);
  const top = Object.entries(byGame).sort((a, b) => b[1] - a[1]);
  const topGame = byId(top[0][0]) || { name: top[0][0], art: {} };
  const days = new Set(list.map((s) => new Date(s.start * 1000).toDateString()));
  // Plus longue série de jours consécutifs
  const sorted = [...days].map((d) => new Date(d).getTime()).sort((a, b) => a - b);
  let best = 1, cur = 1;
  for (let i = 1; i < sorted.length; i++) { cur = Math.round((sorted[i] - sorted[i - 1]) / 864e5) === 1 ? cur + 1 : 1; best = Math.max(best, cur); }
  const wd = [0, 0, 0, 0, 0, 0, 0];
  const hours = [0, 0, 0, 0];
  for (const s of list) { const t = new Date(s.start * 1000); wd[t.getDay()] += dur(s); hours[Math.floor(t.getHours() / 6)] += dur(s); }
  const wdName = weekday(wd.indexOf(Math.max(...wd)));
  const slot = tr('recap.slots')[hours.indexOf(Math.max(...hours))];
  // Barres : par jour (mois) ou par mois (année)
  const buckets = r.mode === 'year' ? 12 : Math.round((to - from) / 86400);
  const vals = Array(buckets).fill(0);
  for (const s of list) {
    const t = new Date(Math.max(s.start, from) * 1000);
    const i = r.mode === 'year' ? t.getMonth() : t.getDate() - 1;
    if (i >= 0 && i < buckets) vals[i] += dur(s);
  }
  const max = Math.max(...vals, 1);
  const peak = vals.indexOf(Math.max(...vals));
  return head + `<div class="recap-wrap"><article class="recap-card" id="recap-card">
      <header><span class="recap-brand"><svg width="20" height="20" viewBox="0 0 256 256" aria-hidden="true"><rect x="8" y="8" width="240" height="240" rx="56" fill="#e9a23b"/><rect x="74" y="58" width="108" height="144" rx="16" fill="#111113" opacity="0.4" transform="rotate(-14 128 130)"/><rect x="74" y="58" width="108" height="144" rx="16" fill="#111113" transform="rotate(3 128 130)"/><path d="M114 108 L150 130 L114 152 Z" fill="#f5f5f7" stroke="#f5f5f7" stroke-width="12" stroke-linejoin="round" transform="rotate(3 128 130)"/></svg>CLRE-Launcher</span><span>${esc(range.label)}</span></header>
      <div class="recap-hero">
        <div class="recap-total"><span class="k">${tr('list.playtime')}</span><span class="v">${fmtDur(total)}</span><span class="s">${tr('common.nSessions', { n: list.length })} · ${tr('common.nGames', { n: top.length })} · ${tr('recap.daysPlayed', { n: days.size })}</span></div>
        <div class="recap-top">${topGame.art.cover ? `<img src="${esc(topGame.art.cover)}" alt="">` : ''}<div><span class="k">${tr('recap.mostPlayed')}</span><span class="t">${esc(topGame.name)}</span><span class="s">${tr('recap.ofYourTime', { time: fmtDur(top[0][1]), n: Math.round((top[0][1] / total) * 100) })}</span></div></div>
      </div>
      <div class="recap-bars" aria-hidden="true">${vals.map((v, i) => `<span class="${i === peak ? 'peak' : ''}" style="height:${v ? Math.max(4, (v / max) * 100) : 0}%"></span>`).join('')}</div>
      <div class="recap-facts">
        <div><span class="k">${tr('recap.longestStreak')}</span><span class="v">${tr('common.nDays', { n: best })}</span></div>
        <div><span class="k">${tr('recap.favDay')}</span><span class="v">${tr('recap.onDay', { day: wdName })}</span></div>
        <div><span class="k">${tr('recap.favMoment')}</span><span class="v">${capital(slot)}</span></div>
      </div>
      <ol class="recap-list">${top.slice(1, 5).map(([k, s]) => { const g = byId(k); return `<li><span>${esc(g ? g.name : k)}</span><span>${fmtDur(s)}</span></li>`; }).join('')}</ol>
    </article>
    <div class="actions"><button type="button" class="btn btn-light" data-act="export-recap" data-file="${range.file}">${tr('recap.saveImage')}</button></div></div>`;
};

// ---------- Réglages en plus ----------
const _settingsSystem = settingsSystem;
// eslint-disable-next-line no-global-assign
settingsSystem = function (prefs) {
  const s = prefs.settings || { notify: {} };
  const n = s.notify || {};
  const cb = (name, on, label) => `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}> ${label}</label>`;
  const l = state.local;
  const ch = s.crosshair || {};
  const cs = CrosshairDraw.normalize(ch.style);
  const chRange = (name, label, v, min, max, unit = ' px') => `<label class="field-row">${label} <span class="ch-range"><input type="range" name="${name}" min="${min}" max="${max}" step="1" value="${v}"><output>${v}${unit}</output></span></label>`;
  return _settingsSystem(prefs) + `
  <fieldset class="field set" data-set="look"><legend>${tr('set.look')}</legend>
    <div class="seg-chips" role="radiogroup" aria-label="${tr('set.coverSize')}">${[['s', tr('set.small')], ['m', tr('set.medium')], ['l', tr('set.large')]].map(([id, lab]) => `<label class="seg-radio"><input type="radio" name="coverSize" value="${id}" ${(l.coverSize || 'm') === id ? 'checked' : ''}><span>${lab}</span></label>`).join('')}</div>
  </fieldset>
  <fieldset class="field set" data-set="notif"><legend>${tr('set.winNotif')}</legend>
    ${cb('n_downloads', n.downloads, tr('set.nDownloads'))}
    ${cb('n_promos', n.promos, tr('set.nPromos'))}
    ${cb('n_storage', n.storage, tr('set.nStorage'))}
    ${cb('n_party', n.party !== false, tr('set.nParty'))}
    ${cb('n_friends', n.friends, tr('set.nFriends'))}
    ${cb('n_updates', n.updates, tr('set.nUpdates'))}
  </fieldset>
  <fieldset class="field set" data-set="ingame"><legend>${tr('set.inGame')}</legend>
    ${cb('ov_enabled', (s.overlay || {}).enabled !== false, tr('set.ovEnabled'))}
    <label class="field-row">${tr('set.pause')}
      <select name="ov_pause" class="select">${[[0, tr('common.never')], [60, tr('set.every1h')], [90, tr('set.every90')], [120, tr('set.every2h')], [180, tr('set.every3h')]].map(([v, lab]) => `<option value="${v}" ${Number((s.overlay || {}).pauseMin ?? 120) === v ? 'selected' : ''}>${lab}</option>`).join('')}</select>
    </label>
    <small>${tr('set.ovHelp')}</small>
  </fieldset>
  <fieldset class="field set" data-set="crosshair"><legend>${tr('set.crosshair')}</legend>
    ${cb('ch_enabled', ch.enabled !== false, tr('set.chEnabled'))}
    <div class="ch-preview"><canvas id="ch-canvas" width="240" height="120" aria-label="${tr('set.chPreview')}"></canvas></div>
    <div class="seg-chips" role="radiogroup" aria-label="${tr('set.chShape')}">${[['cross', tr('set.chCross')], ['t', 'T'], ['dot', tr('set.chDot')], ['circle', tr('set.chCircle')]].map(([id, lab]) => `<label class="seg-radio"><input type="radio" name="ch_shape" value="${id}" ${cs.shape === id ? 'checked' : ''}><span>${lab}</span></label>`).join('')}</div>
    <label class="field-row">${tr('set.color')} <input type="color" name="ch_color" value="${esc(cs.color)}" class="ch-color"></label>
    ${chRange('ch_size', tr('set.chLength'), cs.size, 1, 40)}
    ${chRange('ch_thickness', tr('set.chThickness'), cs.thickness, 1, 10)}
    ${chRange('ch_gap', tr('set.chGap'), cs.gap, 0, 30)}
    ${chRange('ch_outline', tr('set.chOutline'), cs.outline, 0, 3)}
    ${chRange('ch_opacity', tr('set.opacity'), Math.round(cs.opacity * 100), 10, 100, fmtPct(''))}
    ${cb('ch_dot', cs.dot, tr('set.chCenterDot'))}
    <div class="ch-games" id="ch-games"></div>
    <input type="hidden" name="ch_games" value="${esc(JSON.stringify(ch.games || {}))}">
    <small>${tr('set.chHelp')}</small>
  </fieldset>
  <fieldset class="field set" data-set="saves"><legend>${tr('set.gameSaves')}</legend>
    <div class="pick"><span class="path" id="backup-dir">${esc(s.backupDir || '')}</span><button type="button" class="btn btn-ghost" id="pick-backup">${tr('set.change')}</button></div>
    <input type="hidden" name="backupDir" value="${esc(s.backupDir || '')}">
    ${cb('autoBackup', s.autoBackup, tr('set.autoBackup'))}
    <small>${tr('set.backupHelp')}</small>
  </fieldset>
  <fieldset class="field set" data-set="discord"><legend>${tr('set.discord')}</legend>
    <label class="check"><input type="checkbox" name="discordEnabled" ${s.discordEnabled !== false ? 'checked' : ''}> ${tr('set.discordShow')}</label>
    <input name="discordId" value="${esc(s.discordId && s.discordId !== s.discordAppIdDefault ? s.discordId : '')}" placeholder="${tr('set.discordBuiltin')}" inputmode="numeric">
    <small>${tr('set.discordHelp')}</small>
  </fieldset>
  <fieldset class="field set" data-set="sgdb"><legend>SteamGridDB</legend>
    <div class="pick"><input name="sgdbKey" type="password" autocomplete="off" placeholder="${prefs.hasSgdbKey ? esc(prefs.sgdbKey) + tr('account.keySaved') : tr('set.pasteApiKey')}"><button type="button" class="btn btn-ghost" id="test-sgdb">${tr('set.test')}</button></div>
    <label class="check"><input type="checkbox" name="sgdbNsfw" ${s.sgdbNsfw ? 'checked' : ''}> ${tr('set.nsfw')}</label>
    ${prefs.hasSgdbKey ? `<div class="actions"><button type="button" class="btn btn-ghost" data-clear-key="sgdb">${tr('account.keyRemove')}</button></div>` : ''}
    <small id="sgdb-status">${tr('set.sgdbHelp')}</small>
  </fieldset>
  <fieldset class="field set" data-set="updates"><legend>${tr('set.updates')}</legend>
    <label class="check"><input type="checkbox" name="autoUpdate" ${s.autoUpdate !== false ? 'checked' : ''}> ${tr('set.autoUpdate')}</label>
    <div class="pick"><input name="updateRepo" value="${esc(s.updateRepo || '')}" placeholder="${tr('set.repoPlaceholder')}"><button type="button" class="btn btn-ghost" id="check-update">${tr('set.check')}</button></div>
    <small id="update-status">${tr('set.version')} <span id="app-version"></span>${tr('set.versionHelp')}</small>
  </fieldset>
  <fieldset class="field set" data-set="data"><legend>${tr('set.myData')}</legend>
    <div class="actions"><button type="button" class="btn btn-ghost" id="export-data">${tr('set.export')}</button><button type="button" class="btn btn-ghost" id="import-data">${tr('set.import')}</button></div>
    <small>${tr('set.dataHelp')}</small>
  </fieldset>`;
};
// Réglages du réticule lus dans le formulaire
function crosshairStyle(f) {
  return CrosshairDraw.normalize({ shape: f.get('ch_shape'), color: f.get('ch_color'), size: f.get('ch_size'), thickness: f.get('ch_thickness'), gap: f.get('ch_gap'), outline: f.get('ch_outline'), opacity: Number(f.get('ch_opacity')) / 100, dot: !!f.get('ch_dot') });
}
// Aperçu agrandi (pixels nets) et liste des jeux où le réticule s'affiche tout seul
function wireCrosshair(dlg) {
  const form = $('#settings-form', dlg);
  const cv = $('#ch-canvas', dlg);
  const hidden = $('[name=ch_games]', dlg);
  if (!form || !cv || !hidden) return;
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(240 * dpr); cv.height = Math.round(120 * dpr);
  const paint = () => {
    const st = crosshairStyle(new FormData(form));
    const k = Math.max(1, Math.min(4, Math.floor((50 * dpr) / CrosshairDraw.extent(st))));
    CrosshairDraw.draw(cv, st, k);
    dlg.querySelectorAll('.ch-range').forEach((r) => { const i = r.querySelector('input'); r.querySelector('output').textContent = i.value + (i.name === 'ch_opacity' ? fmtPct('') : ' px'); });
  };
  const list = () => {
    let g = {}; try { g = JSON.parse(hidden.value || '{}'); } catch { /* vide */ }
    const keys = Object.keys(g);
    $('#ch-games', dlg).innerHTML = keys.length
      ? keys.map((k) => { const x = byId(k); return `<span class="ch-game">${esc(x ? x.name : k)}<button type="button" data-ch-del="${esc(k)}" aria-label="${tr('set.chRemove', { name: esc(x ? x.name : k) })}">×</button></span>`; }).join('')
      : `<span class="ch-none">${tr('set.chNone')}</span>`;
  };
  $('#ch-games', dlg).onclick = (e) => {
    const b = e.target.closest('[data-ch-del]'); if (!b) return;
    let g = {}; try { g = JSON.parse(hidden.value || '{}'); } catch { /* vide */ }
    delete g[b.dataset.chDel];
    hidden.value = JSON.stringify(g);
    hidden.dispatchEvent(new Event('input', { bubbles: true }));
    list();
  };
  form.addEventListener('input', (e) => { if (e.target.name && e.target.name.startsWith('ch_')) paint(); });
  form.addEventListener('change', (e) => { if (e.target.name && e.target.name.startsWith('ch_')) paint(); });
  // Ctrl + Alt + X pendant que les réglages sont ouverts : la liste suit (un seul écouteur par fenêtre)
  dlg._chList = list;
  if (api.onCrosshairGames && !dlg._chOn) { dlg._chOn = true; api.onCrosshairGames((g) => { const h = $('[name=ch_games]', dlg); if (h && dlg.open) { h.value = JSON.stringify(g || {}); dlg._chList(); } }); }
  paint(); list();
}
function readExtraSettings(f) {
  state.local.coverSize = f.get('coverSize') || 'm';
  saveLocal();
  return {
    language: f.get('language') || 'auto',
    notify: { downloads: !!f.get('n_downloads'), promos: !!f.get('n_promos'), friends: !!f.get('n_friends'), updates: !!f.get('n_updates'), storage: !!f.get('n_storage'), party: !!f.get('n_party') },
    overlay: { enabled: !!f.get('ov_enabled'), pauseMin: Number(f.get('ov_pause') || 0) },
    crosshair: { enabled: !!f.get('ch_enabled'), style: crosshairStyle(f), games: (() => { try { return JSON.parse(f.get('ch_games') || '{}'); } catch { return {}; } })() },
    discordId: String(f.get('discordId') || '').replace(/\D/g, ''),
    discordEnabled: !!f.get('discordEnabled'),
    sgdbNsfw: !!f.get('sgdbNsfw'),
    updateRepo: String(f.get('updateRepo') || '').trim(),
    autoUpdate: !!f.get('autoUpdate'),
    backupDir: f.get('backupDir') || undefined,
    autoBackup: !!f.get('autoBackup'),
  };
}
// Branche les boutons de la fenêtre de réglages quand elle s'ouvre
new MutationObserver(() => {
  const dlg = $('#settings');
  if (!dlg.open || !$('#pick-backup', dlg) || dlg.dataset.wired === dlg.innerHTML.length + '') return;
  dlg.dataset.wired = dlg.innerHTML.length + '';
  api.appVersion().then((v) => { const el = $('#app-version', dlg); if (el) el.textContent = v; });
  wireCrosshair(dlg);
  $('#pick-backup', dlg).onclick = async () => { const p = await api.pickFolder(); if (p) { $('#backup-dir', dlg).textContent = p; $('[name=backupDir]', dlg).value = p; } };
  $('#export-data', dlg).onclick = async () => { const p = await api.exportData(); if (p) toast(tr('set.exported')); };
  $('#import-data', dlg).onclick = async () => {
    try { const r = await api.importData(); if (r) { toast(tr('set.imported', { n: r.sessions })); state.local = { ...state.local, ...(await api.getLocal()) }; delete state.cache.sessions; dlg.close(); sync(true); } } catch (e) { toast(cleanErr(e)); }
  };
  $('#test-sgdb', dlg).onclick = async () => {
    const st = $('#sgdb-status', dlg);
    const typed = $('[name=sgdbKey]', dlg).value.trim();
    st.textContent = tr('set.checking');
    try {
      await api.sgdbTest(typed); // teste la clé saisie avant de l'enregistrer : une clé refusée n'écrase pas la bonne
      if (typed) { await api.setPrefs({ sgdbKey: typed }); $('[name=sgdbKey]', dlg).value = ''; $('[name=sgdbKey]', dlg).placeholder = tr('set.maskedSaved'); }
      st.textContent = tr('set.sgdbOk');
    } catch (e) { st.textContent = cleanErr(e); }
  };
  $('#check-update', dlg).onclick = async () => {
    const st = $('#update-status', dlg);
    const repo = $('[name=updateRepo]', dlg).value.trim();
    await api.setPrefs({ settings: { updateRepo: repo } });
    st.textContent = tr('art.searching');
    const u = await api.checkUpdate();
    if (u.error) { st.textContent = u.error; return; }
    if (!u.available) { st.textContent = tr('upd.latest', { version: u.current }); return; }
    st.innerHTML = `${tr('upd.found', { version: esc(u.latest) })} <button type="button" class="link-btn" id="dl-update">${tr('upd.seeInstall')}</button>`;
    $('#dl-update', dlg).onclick = () => { dlg.close(); openLauncherUpdate(u); };
  };
}).observe($('#settings'), { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
// Nouvelle version du launcher : nouveautés, puis téléchargement et redémarrage
async function openLauncherUpdate(found) {
  const u = found || await api.foundUpdate();
  if (!u) return toast(tr('upd.upToDate'));
  // Notes de version : le Markdown de GitHub, sans sa mise en forme ni l'empreinte du fichier
  const notes = String(u.notes || '').split('\n').filter((l) => !/SHA-256/i.test(l)).map((l) => l.replace(/^#+\s*/, '').replace(/^\s*[-*]\s+/, '• ').replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')).join('\n').trim();
  modal(`<h2>CLRE-Launcher ${esc(String(u.latest).replace(/^v/i, ''))}</h2><p>${tr('upd.youHave', { version: esc(u.current) })}</p>
    ${notes ? `<div class="up-notes">${esc(notes)}</div>` : ''}
    <small id="up-state" role="status"></small>
    <div class="m-actions"><button type="button" class="btn btn-ghost" data-close>${tr('upd.later')}</button><button type="submit" class="btn btn-light" autofocus>${tr('common.update')}</button></div>`,
  (dlg, form) => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const st = $('#up-state', form);
      const btn = $('[type=submit]', form);
      btn.disabled = true;
      st.textContent = tr('upd.downloading');
      try {
        await api.downloadUpdate();
        // Fenêtre fermée ou remplacée pendant le téléchargement : on ne redémarre pas par surprise
        if (!dlg.open || !form.isConnected) return toast(tr('upd.ready'));
        st.textContent = tr('upd.restarting');
        setTimeout(() => api.installUpdate(), 800);
      } catch (err) { st.textContent = cleanErr(err); btn.disabled = false; }
    };
  });
}
const cleanErr = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// ---------- Actions et événements ----------
const _doAction = doAction;
// eslint-disable-next-line no-global-assign
doAction = async function (act, id, el) {
  const g = id ? byId(id) || (state.lib.games.find((x) => x.key === id)) : null;
  try {
    switch (act) {
      case 'new-collection': return createCollection();
      case 'new-collection-with': return createCollection(id);
      case 'reset-filters': state.local.filters = {}; saveLocal(); return render({ quiet: true });
      case 'launch-opts': return openLaunchOpts(id);
      case 'shortcut': { await api.createShortcut(id); return toast(tr('launch.shortcutDone', { name: g.name })); }
      case 'assets': return openAssets(id);
      case 'rename': return openRename(id);
      case 'hide': {
        const h = new Set(state.local.hidden || []);
        if (h.has(id)) { h.delete(id); toast(tr('hidden.shown', { name: g.name })); } else { h.add(id); toast(tr('hidden.done', { name: g.name })); }
        state.local.hidden = [...h]; saveLocal();
        return render({ quiet: true });
      }
      case 'backup': {
        toast(tr('saves.copying'));
        const r = await api.savesBackup(id);
        toast(tr('saves.copied', { size: fmtSize(r.size) }));
        delete state.cache.saves[id]; delete state.cache.savesAll;
        return render({ quiet: true });
      }
      case 'restore': {
        const snap = el.dataset.snap;
        modal(`<h2>${tr('saves.restoreAsk')}</h2><p>${tr('saves.restoreWarn', { name: esc(g.name) })}</p>
          <div class="m-actions"><button type="button" class="btn btn-ghost" data-close>${tr('common.cancel')}</button><button type="submit" class="btn btn-light">${tr('saves.restore')}</button></div>`,
        (dlg, form) => { form.onsubmit = async (e) => { e.preventDefault(); dlg.close(); try { const r = await api.savesRestore(id, snap); toast(tr('saves.restored', { n: r.restored })); } catch (err) { toast(cleanErr(err)); } }; });
        return;
      }
      case 'open-backups': return api.savesOpen(id);
      case 'export-recap': {
        const card = $('#recap-card').getBoundingClientRect();
        const p = await api.capture({ x: card.left, y: card.top, width: card.width, height: card.height }, el.dataset.file);
        if (p) toast(tr('recap.imageSaved'));
        return;
      }
      default: return _doAction(act, id, el);
    }
  } catch (e) { toast(cleanErr(e)); }
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-coll-toggle],[data-gallery],[data-mod],[data-recap-mode],[data-recap-step]');
  if (!t) return;
  e.stopPropagation();
  if (t.dataset.collToggle) return toggleInCollection(t.dataset.collToggle, t.dataset.id);
  if (t.dataset.gallery) return openGallery(t.dataset.id, +t.dataset.gallery);
  if (t.dataset.mod) return api.openMod(t.dataset.mod);
  if (t.dataset.recapMode) { state.recap = { mode: t.dataset.recapMode, offset: 0 }; return render({ quiet: true }); }
  if (t.dataset.recapStep) { state.recap.offset = Math.min(0, state.recap.offset + Number(t.dataset.recapStep)); render({ quiet: true }); }
}, true);
document.addEventListener('change', (e) => {
  if (!e.target.dataset.filter) return;
  state.local.filters = { ...filters(), [e.target.dataset.filter]: e.target.value };
  saveLocal();
  render({ quiet: true });
});
api.onNavigate((route) => go(route));
api.onSavesChanged((key) => { delete state.cache.saves[key]; delete state.cache.savesAll; if (state.route.tab === 'saves' || state.route.view === 'saves') render({ quiet: true }); });

// ---------- Succès, durée pour finir et note ----------
state.cache.hltb = {};
const fmtH = (sec) => fmtMin(Math.max(1, sec / 60));
const howLongOf = (g) => { const h = load('hltb', g.key, () => api.howlong(g.key)); return h === 'loading' ? 'loading' : h && !h.error ? h : null; };
function gameStats(g) {
  const hl = howLongOf(g);
  const d = steamish(g) ? state.cache.store[g.key] : null;
  const mc = d && d !== 'loading' && !d.error ? d.metacritic : null;
  const cell = (k, v, sub) => `<div><span class="k">${k}</span><span class="v">${v}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</div>`;
  const note = g.reviewPct ? [fmtPct(g.reviewPct), `${tr('stats.positive')}${mc ? ` · Metacritic ${mc}` : ''}`]
    : mc ? [`${mc}`, 'Metacritic']
    : hl && hl !== 'loading' && hl.score ? [`${hl.score} / 100`, tr('stats.hltbPlayers')]
    : [hl === 'loading' ? '…' : '—', ''];
  return `<div class="stats">
    ${cell(tr('list.playtime'), playtimeLabel(g))}
    ${cell(tr('list.lastSession'), fmtRel(g.lastPlayed))}
    ${g.ach ? cell(tr('tabs.achievements'), `${g.ach.done} / ${g.ach.total}`, tr('stats.unlocked', { n: Math.round((g.ach.done / g.ach.total) * 100) })) : ''}
    ${cell(tr('stats.toFinish'), hl === 'loading' ? '…' : hl && hl.main ? fmtH(hl.main) : '—', hl && hl !== 'loading' && hl.full ? tr('stats.fullTime', { time: fmtH(hl.full) }) : '')}
    ${cell(tr('stats.rating'), note[0], note[1])}
    ${cell(tr('list.sortSize'), g.installed ? fmtSize(g.sizeOnDisk) : tr('list.notInstalled'))}
  </div>`;
}
function howLongPanel(g) {
  const hl = howLongOf(g);
  if (!hl || hl === 'loading' || !(hl.main || hl.plus || hl.full)) return '';
  const mine = (g.playtime || 0) * 60;
  const rows = [[tr('stats.main'), hl.main], [tr('stats.extra'), hl.plus], [tr('stats.full'), hl.full]].filter(([, v]) => v);
  const next = rows.find(([, v]) => v > mine);
  return `<section class="panel howlong">
    <div class="section-head"><h2>${tr('stats.length')}</h2><button type="button" class="link-btn" data-url="${esc(hl.url)}">HowLongToBeat</button></div>
    ${rows.map(([l, v]) => `<div class="hl-row"><span class="k">${l}</span><span class="m">${fmtH(v)}</span><span class="bar"><span style="width:${Math.min(100, (mine / v) * 100)}%"></span></span></div>`).join('')}
    <p class="small">${!mine ? tr('stats.notStarted') : next ? tr('stats.youAre', { time: fmtH(mine), left: fmtH(next[1] - mine), goal: next[0].toLowerCase() }) : tr('stats.pastAll', { time: fmtH(mine) })}</p>
  </section>`;
}

// ---------- Jeux gratuits Epic, en tête du Magasin ----------
state.cache.epicFree = undefined;
function epicFreeSection() {
  const f = load('epicFree', null, () => api.epicFree());
  if (!f || f === 'loading' || f.error || !f.length) return '';
  const days = (t) => { const d = Math.max(0, Math.ceil((t - Date.now() / 1000) / 86400)); return d <= 1 ? tr('epicFree.lastDay') : tr('epicFree.daysLeft', { n: d }); };
  const when = (x) => x.now ? tr('epicFree.freeNow', { left: days(x.end) }) : tr('epicFree.freeFrom', { date: fmtDay(x.start * 1000, { day: 'numeric', month: 'long' }) });
  return `<section class="stack"><div class="section-head"><h2 class="section">${tr('epicFree.title')}</h2><button type="button" class="link-btn" data-url="https://store.epicgames.com/${getLang() === 'fr' ? 'fr' : 'en-US'}/free-games">${tr('home.seeAll2')}</button></div>
    <div class="free-row">${f.map((x) => `<button type="button" class="free-card ${x.now ? '' : 'soon'}" data-url="${esc(x.url)}">
      <div class="cover"><img src="${esc(x.cover)}" alt="" loading="lazy">${x.owned ? `<span class="free-tag owned">${tr('epicFree.owned')}</span>` : x.now ? `<span class="free-tag">${tr('epicFree.free')}</span>` : ''}</div>
      <span class="t">${esc(x.name)}</span><span class="s">${esc(when(x))}${x.price && x.now ? ` · <s>${esc(x.price)}</s>` : ''}</span>
    </button>`).join('')}</div></section>`;
}
{
  const baseWishlist = VIEWS.wishlist;
  VIEWS.wishlist = () => {
    const html = baseWishlist();
    const free = epicFreeSection();
    if (!free) return html;
    // Juste après l'en-tête de la page
    const end = html.indexOf('</button></div>');
    const i = end < 0 ? 0 : end + '</button></div>'.length;
    return html.slice(0, i) + free + html.slice(i);
  };
}
