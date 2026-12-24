// CLRE-Launcher : le magasin Steam dans le style de l'app (vitrine, recherche, fiche, achat dans Steam).
/* global state, api, VIEWS, ICONS, esc, render, go, load, loading, emptyBox, byId, games, toast, fmtH, tagName, tagCounts,
   requirementsTable, epicFreeSection, applyTint, S3, doAction */

state.shop = { tab: 'home', q: '', tag: '', sort: 'relevance', count: 40 };
Object.assign(state.cache, { shop: {}, shopItem: {}, shopHl: {} });

const SHOP_TABS = [['home', tr('shop.featured')], ['specials', tr('shop.deals')], ['top', tr('shop.top')], ['fresh', tr('shop.fresh')], ['soon', tr('shop.soon')], ['free', tr('shop.free')], ['wish', tr('wish.title')]];
// Jeux possédés (Steam, ou reliés à une fiche Steam), recalculés quand la bibliothèque change
let ownedSet = new Set();
let ownedFrom = null;
function owned() {
  if (state.lib && state.lib.games !== ownedFrom) {
    ownedFrom = state.lib.games;
    ownedSet = new Set(state.lib.games.map((g) => Number(g.store === 'steam' ? g.appid : g.steamAppId)).filter(Boolean));
  }
  return ownedSet;
}
const refreshOwned = () => {};
const ownedKey = (appid) => (state.lib ? state.lib.games.find((g) => (g.store === 'steam' ? Number(g.appid) : Number(g.steamAppId)) === Number(appid)) : null);

function priceTag(x) {
  if (x.comingSoon) return `<span class="price-tag soon">${tr('shop.soonBadge')}</span>`;
  if (!x.price) return '';
  return `<span class="price-tag">${x.discount ? `<b>−${fmtPct(x.discount)}</b>` : ''}<span>${esc(x.price)}</span></span>`;
}
function shopCard(x) {
  const img = x.cover || x.capsule || x.header;
  const wide = !x.cover;
  const own = owned().has(Number(x.appid));
  const sub = x.comingSoon ? (x.releaseText || tr('shop.comingSoon')) : x.reviewPct ? tr('shop.positive', { n: x.reviewPct }) : x.release ? fmtDay(x.release * 1000, { month: 'short', year: 'numeric' }) : '';
  return `<button type="button" class="card shop-card" data-shop="${x.appid}" title="${esc(x.name)}">
    <div class="cover ${wide ? 'wide' : ''}">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<span class="fallback">${esc(x.name)}</span>`}
      ${own ? `<span class="free-tag owned">${tr('epicFree.owned')}</span>` : ''}${priceTag(x)}</div>
    <span class="t">${esc(x.name)}</span><span class="s">${esc(sub)}</span></button>`;
}
const shopRow = (title, list, more) => (list && list.length ? `<section class="stack"><div class="section-head"><h2 class="section">${title}</h2>${more ? `<button type="button" class="link-btn" data-shop-tab="${more}">${tr('home.seeAll2')}</button>` : ''}</div>
  <div class="shop-row">${list.slice(0, 12).map(shopCard).join('')}</div></section>` : '');

function shopHead(active = state.shop.tab) {
  const s = state.shop;
  const tags = tagCounts().slice(0, 60);
  return `<div class="toolbar shop-toolbar"><div class="stack-6"><h1>${tr('shop.title')}</h1><span class="sub">${tr('shop.sub')}</span></div>
</div>
    <div class="shop-tabs"><div class="seg-chips" role="tablist">${SHOP_TABS.map(([id, l]) => `<button type="button" role="tab" class="${active === id ? 'on' : ''}" aria-selected="${active === id}" data-shop-tab="${id}">${l}</button>`).join('')}</div>
    <label class="filter ${s.tag ? 'on' : ''}"><select data-shop-tag>${[['', tr('shop.tagAll')], ...tags.map(([id]) => [String(id), tagName(id)])].map(([v, l]) => `<option value="${v}" ${s.tag === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label></div>`;
}

// ---------- Une : grande bannière qui tourne ----------
function shopHero(list) {
  const items = list.filter((x) => x.hero).slice(0, 6);
  if (!items.length) return '';
  return `<section class="spotlight-frame shop-hero" id="shop-hero">${items.map((x, i) => `<div class="spotlight shop-slide ${i === 0 ? 'on' : ''}" data-i="${i}">
      <img class="bg" src="${esc(x.hero)}" alt=""><div class="shade"></div>
      <div class="body">
        <span class="kicker">${x.discount ? `<span class="lamp"></span>${tr('shop.dealPct', { n: x.discount })}` : tr('shop.topBadge')}</span>
        <h1>${esc(x.name)}</h1>
        ${x.short ? `<p>${esc(x.short)}</p>` : ''}
        <div class="meta-row">${x.reviewLabel ? `<span>${tr('shop.reviews', { label: esc(x.reviewLabel) })}</span>` : ''}${x.developer ? `<span>${esc(x.developer)}</span>` : ''}</div>
        <div class="actions"><button type="button" class="btn btn-primary btn-big" data-shop="${x.appid}">${tr('shop.seeGame')}</button>
          ${x.price ? `<span class="hero-price">${x.discount ? `<s>${esc(x.original)}</s>` : ''}<b>${esc(x.price)}</b></span>` : ''}</div>
      </div></div>`).join('')}
    <div class="shop-dots">${items.map((_, i) => `<button type="button" class="${i === 0 ? 'on' : ''}" data-shop-dot="${i}" aria-label="${tr('shop.bannerN', { n: i + 1 })}"></button>`).join('')}</div></section>`;
}
let heroTimer = null;
function heroGo(n) {
  const h = document.getElementById('shop-hero');
  if (!h) return;
  const slides = h.querySelectorAll('.shop-slide');
  const i = ((n % slides.length) + slides.length) % slides.length;
  slides.forEach((s, k) => s.classList.toggle('on', k === i));
  h.querySelectorAll('[data-shop-dot]').forEach((d, k) => d.classList.toggle('on', k === i));
  h.dataset.i = i;
}

VIEWS.shop = () => {
  const s = state.shop;
  if (s.tab === 'wish') s.tab = 'home'; // la liste de souhaits est une vue à part (ancien état)
  const head = shopHead();
  // Recherche, tag, promos, gratuits : grille
  if (s.q || s.tag || ['specials', 'free'].includes(s.tab)) {
    const opts = { term: s.q, tags: s.tag ? [Number(s.tag)] : [], specials: s.tab === 'specials', free: s.tab === 'free', sort: s.q ? 'relevance' : 'reviews', count: s.count };
    const key = JSON.stringify(opts);
    const r = load('shop', key, () => api.storeSearch(opts));
    if (r === 'loading') return head + (typeof skelGrid === 'function' ? skelGrid() : loading());
    if (r.error) return head + emptyBox(tr('shop.unavailable'), r.error);
    if (!r.items.length) return head + emptyBox(tr('art.noResult'), tr('shop.noResultHint'));
    const title = s.q ? tr('common.quoted', { text: esc(s.q) }) : s.tag ? esc(tagName(s.tag)) : s.tab === 'free' ? tr('shop.free') : tr('shop.deals');
    return head + `<section class="stack"><div class="section-head"><h2 class="section">${title}</h2><span class="m">${tr('common.nGames', { n: r.total })}</span></div>
      <div class="grid">${r.items.map(shopCard).join('')}</div>
      ${r.items.length < r.total && s.count < 200 ? `<button type="button" class="btn btn-ghost" data-act="shop-more">${tr('journal.more')}</button>` : ''}</section>`;
  }
  const f = load('shop', 'featured', () => api.storeFeatured());
  if (f === 'loading') return head + (typeof skelGrid === 'function' ? skelGrid() : loading());
  if (f.error) return head + emptyBox(tr('shop.steamUnavailable'), f.error);
  if (['top', 'fresh', 'soon'].includes(s.tab)) {
    const list = f[s.tab] || [];
    return head + `<div class="grid">${list.map(shopCard).join('')}</div>`;
  }
  const y = load('shop', 'foryou', () => api.storeForYou());
  const forYou = y && y !== 'loading' && !y.error ? y : null;
  const hero = shopHero([...f.specials, ...f.top]);
  return (hero ? hero + head.replace('<div class="toolbar shop-toolbar">', '<div class="toolbar shop-toolbar after-hero">') : head)
    + (typeof epicFreeSection === 'function' ? epicFreeSection() : '')
    + (forYou && forYou.items.length ? shopRow(`${tr('nav.forYou')}${forYou.tags.length ? ` <small class="why">${tr('shop.byTags', { tags: forYou.tags.map((t) => esc(tagName(t))).filter(Boolean).join(', ') })}</small>` : ''}`, forYou.items) : y === 'loading' ? `<section class="stack"><h2 class="section">${tr('nav.forYou')}</h2>${typeof skelGrid === 'function' ? skelGrid(8, true) : ''}</section>` : '')
    + shopRow(tr('shop.dealsNow'), f.specials, 'specials')
    + shopRow(tr('shop.top'), f.top, 'top')
    + shopRow(tr('shop.fresh'), f.fresh, 'fresh')
    + shopRow(tr('shop.soon'), f.soon, 'soon');
};

// ---------- Fiche d'un jeu du magasin ----------
VIEWS.shopapp = () => {
  const id = Number(state.route.id);
  const x = load('shopItem', id, () => api.storeItem(id));
  const d = load('store', 'shop:' + id, () => api.storeAppDetails(id));
  if (x === 'loading') return loading();
  if (!x || x.error) return emptyBox(tr('game.notFound'), (x && x.error) || tr('shop.goneHint'));
  const s = load('specs', 'shop', () => api.pcSpecs(''));
  const hl = load('shopHl', id, () => api.storeHowLong(id, x.name));
  const mine = ownedKey(id);
  const det = d && d !== 'loading' && !d.error ? d : null;
  const movie = det && det.movies && det.movies[0];
  const end = x.discountEnd ? fmtDay(x.discountEnd * 1000, { day: 'numeric', month: 'long' }) : '';
  const tags = (x.tags || []).filter((t) => tagName(t));
  const cell = (k, v, sub) => `<div><span class="k">${k}</span><span class="v">${v}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</div>`;
  const hlv = hl && hl !== 'loading' && !hl.error ? hl : null;
  const buy = mine
    ? `<button type="button" class="btn btn-primary btn-big" data-open="${esc(mine.key)}">${ICONS.play}${tr('shop.inLibrary')}</button>`
    : x.comingSoon ? `<button type="button" class="btn btn-primary btn-big" data-act="shop-open" data-id="${id}">${ICONS.heart}${tr('shop.follow')}</button>`
    : `<button type="button" class="btn btn-primary btn-big" data-act="shop-open" data-id="${id}">${x.free ? tr('shop.playFree') : tr('shop.buyFor', { price: esc(x.price) })}</button>`;
  return `<section class="game-hero shop-app-hero" id="shop-app-hero" data-shop-hero="${id}" style="background:var(--card)">
      ${x.hero || x.header ? `<img class="bg" src="${esc(x.hero || x.header)}" alt="">` : ''}<div class="shade"></div>
      <div class="inner">
        <div class="title">
          <button type="button" class="back" data-act="back">${ICONS.back}${tr('shop.title')}</button>
          <span class="kicker">${x.discount ? `<span class="lamp"></span>−${fmtPct(x.discount)}${end ? ` ${tr('shop.until', { date: end })}` : ''}` : x.developer ? esc(x.developer) : 'Steam'}</span>
          ${x.logo ? `<img class="logo" src="${esc(x.logo)}" alt="${esc(x.name)}">` : `<h1>${esc(x.name)}</h1>`}
        </div>
        <div class="actions">
          ${x.discount && !mine ? `<span class="hero-price"><s>${esc(x.original)}</s><b>${esc(x.price)}</b></span>` : ''}
          ${buy}
          ${!mine && !x.free ? `<button type="button" class="btn btn-glass btn-sq btn-big" data-act="shop-open" data-id="${id}" aria-label="${tr('shop.wishAdd')}" title="${tr('shop.wishBtn')}">${ICONS.heart}</button>` : ''}
          <button type="button" class="btn btn-glass btn-sq btn-big" data-act="shop-web" data-id="${id}" aria-label="${tr('shop.openWeb')}" title="${tr('shop.webPage')}">${ICONS.ext}</button>
        </div>
      </div>
    </section>
    <div class="stats">
      ${cell(tr('shop.price'), x.comingSoon ? tr('shop.soonBadge') : esc(x.price || '—'), x.discount ? tr('shop.insteadOf', { price: esc(x.original) }) : '')}
      ${cell(tr('list.rating'), x.reviewPct ? fmtPct(x.reviewPct) : '—', x.reviewLabel ? tr('shop.reviewLine', { label: esc(x.reviewLabel), n: x.reviewCount }) : '')}
      ${cell(tr('stats.toFinish'), hl === 'loading' ? '…' : hlv && hlv.main ? fmtH(hlv.main) : '—', hlv && hlv.full ? tr('stats.fullTime', { time: fmtH(hlv.full) }) : '')}
      ${cell(tr('game.release'), x.comingSoon ? esc(x.releaseText || tr('shop.comingSoon')) : x.release ? fmtDay(x.release * 1000, { day: 'numeric', month: 'short', year: 'numeric' }) : '—', det && det.metacritic ? `Metacritic ${det.metacritic}` : '')}
      ${cell(tr('shop.studio'), esc(x.developer || '—'), '')}
    </div>
    <div class="cols"><div class="col-main">
      ${d === 'loading' ? loading() : det ? `<section class="about">
        ${movie ? `<div class="trailer"><video controls preload="none" poster="${esc(movie.thumb)}" data-hls="${esc(movie.hls)}" data-mp4="${esc(movie.mp4)}" aria-label="${esc(movie.name)}"></video></div>` : ''}
        <div class="about-text"><p class="lead">${esc(det.short || x.short)}</p>
          ${det.about ? `<details class="more"><summary>${tr('about.readMore')}</summary><div class="about-body">${det.about.split('\n').map((p) => `<p>${esc(p)}</p>`).join('')}</div></details>` : ''}</div>
      </section>
      ${det.screenshots && det.screenshots.length ? `<section class="stack"><h2 class="section">${tr('nav.screenshots')}</h2><div class="gallery">${det.screenshots.map((sh, i) => `<button type="button" class="shot" data-gallery="${i}" data-id="shop:${id}"><img src="${esc(sh.thumb)}" alt="${tr('about.shotN', { n: i + 1 })}" loading="lazy"></button>`).join('')}</div></section>` : ''}
      ${typeof requirementsTable === 'function' ? requirementsTable(det, s) : ''}` : ''}
    </div><aside class="col-side">
      ${tags.length ? `<section class="panel"><h2>${tr('tags.title')}</h2><div class="mood-tags">${tags.map((t) => `<button type="button" class="tag-toggle" data-shop-tagbtn="${t}">${esc(tagName(t))}</button>`).join('')}</div></section>` : ''}
      ${hlv && (hlv.main || hlv.full) ? `<section class="panel howlong"><div class="section-head"><h2>${tr('stats.length')}</h2><button type="button" class="link-btn" data-url="${esc(hlv.url)}">HowLongToBeat</button></div>
        ${[[tr('stats.main'), hlv.main], [tr('stats.extra'), hlv.plus], [tr('stats.full'), hlv.full]].filter(([, v]) => v).map(([l, v]) => `<div class="hl-row"><span class="k">${l}</span><span class="m">${fmtH(v)}</span></div>`).join('')}</section>` : ''}
      <section class="panel"><h2>${tr('shop.buy')}</h2><p class="small">${tr('shop.buyHint')}</p></section>
    </aside></div>`;
};

// Bannière vivante sur la fiche magasin
function shopTrailer() {
  const hero = document.getElementById('shop-app-hero');
  if (!hero || state.settings3NoLive || (state.prefs && state.prefs.settings && state.prefs.settings.liveBanners === false)) return;
  const id = hero.dataset.shopHero;
  const d = state.cache.store['shop:' + id];
  if (!d || d === 'loading' || d.error || !d.movies || !d.movies.length) return;
  const key = 'shop:' + id;
  let v = S3.videos.get(key);
  if (!v) {
    v = document.createElement('video');
    v.className = 'bg-video'; v.muted = true; v.loop = true; v.playsInline = true;
    v.addEventListener('playing', () => v.classList.add('on'));
    S3.videos.set(key, v);
    trimVideos();
  }
  const img = hero.querySelector('img.bg');
  if (img && v.parentNode !== hero) img.after(v);
  if (v._loaded) { if (v.paused) v.play().catch(() => {}); return; }
  if (v._t) return;
  v._t = setTimeout(() => {
    v._t = null; v._loaded = true;
    const m = d.movies[0];
    if (m.hls && window.Hls && Hls.isSupported()) { const h = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 20 }); h.loadSource(m.hls); h.attachMedia(v); v._hls = h; h.on(Hls.Events.MANIFEST_PARSED, () => v.play().catch(() => {})); } else if (m.mp4) { v.src = m.mp4; v.play().catch(() => {}); }
    v.playbackRate = 0.9;
  }, 2000);
}

// ---------- Rendu, navigation, actions ----------
const _render4 = render;
// eslint-disable-next-line no-global-assign
render = function (opts) {
  _render4(opts);
  const v = state.route.view;
  clearInterval(heroTimer);
  if (document.getElementById('shop-app-hero')) document.querySelector('.topbar').classList.add('over-hero');
  const sh = document.getElementById('shop-hero');
  if (sh) {
    // Comme l'accueil : la bannière passe sous la barre du haut
    const bar = document.querySelector('.topbar');
    bar.classList.add('over-hero');
    sh.style.marginTop = `-${bar.offsetHeight + 4}px`;
  }
  if (v === 'shop' && sh) {
    heroTimer = setInterval(() => { const h = document.getElementById('shop-hero'); if (!h) return clearInterval(heroTimer); if (!h.matches(':hover')) heroGo(Number(h.dataset.i || 0) + 1); }, 8000);
  }
  if (v === 'shopapp') {
    const x = state.cache.shopItem[Number(state.route.id)];
    if (x && x !== 'loading' && !x.error) applyTint({ key: 'shop:' + x.appid, art: { cover: x.cover || x.header } });
    shopTrailer();
  }
  document.querySelectorAll('.segmented [data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === 'shop' ? ['shop', 'shopapp', 'wishlist'].includes(v) : b.dataset.nav === 'friends' ? v === 'friends' : !['shop', 'shopapp', 'wishlist', 'friends'].includes(v)));
};
const _doAction4 = doAction;
// eslint-disable-next-line no-global-assign
doAction = async function (act, id, el) {
  if (act === 'shop-open') { await api.storeOpen(id, 'steam'); return toast(tr('shop.opened')); }
  if (act === 'shop-web') return api.storeOpen(id, 'web');
  if (act === 'shop-more') { state.shop.count += 40; return render({ quiet: true }); }
  return _doAction4(act, id, el);
};
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-shop],[data-shop-tab],[data-shop-dot],[data-shop-tagbtn]');
  if (!t) return;
  e.stopPropagation();
  if (t.dataset.shop) return go({ view: 'shopapp', id: t.dataset.shop });
  if (t.dataset.shopDot) { heroGo(Number(t.dataset.shopDot)); return undefined; }
  if (t.dataset.shopTagbtn) { state.shop = { ...state.shop, tab: 'home', q: '', tag: t.dataset.shopTagbtn, count: 40 }; return go({ view: 'shop' }); }
  if (t.dataset.shopTab === 'wish') return go({ view: 'wishlist' });
  state.shop = { ...state.shop, tab: t.dataset.shopTab, q: '', tag: '', count: 40 };
  if (state.route.view !== 'shop') return go({ view: 'shop' });
  return render({ quiet: true });
}, true);
document.addEventListener('change', (e) => {
  if (!e.target.matches('[data-shop-tag]')) return;
  state.shop = { ...state.shop, tag: e.target.value, q: '', tab: e.target.value ? state.shop.tab : 'home', count: 40 };
  render({ quiet: true });
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.target.id !== 'shop-q') return;
  state.shop = { ...state.shop, q: e.target.value.trim(), tag: '', count: 40 };
  render({ quiet: true });
});
api.onLibraryChanged && api.onLibraryChanged(() => refreshOwned());

// La liste de souhaits garde l'en-tête du magasin
const _wishView = VIEWS.wishlist;
VIEWS.wishlist = () => { return shopHead('wish') + _wishView().replace(/^<div class="toolbar">[\s\S]*?<\/button><\/div>/, ''); };

// ---------- Barre latérale épurée : l'essentiel en haut, le reste en sections repliables ----------
const NAV_DEFAULT_CLOSED = { progress: true, tools: true, browse: true, steamcoll: true }; // fermées par défaut : la barre tient sur un écran
// eslint-disable-next-line no-global-assign
renderSidebar = function () {
  const all = games();
  const r = state.route;
  const closed = { ...NAV_DEFAULT_CLOSED, ...(state.local.navClosed || {}) };
  const item = (view, icon, label, count, id) => `<button type="button" class="nav-item ${r.view === view && (id == null || r.id === id) ? 'active' : ''}" data-nav="${view}"${id != null ? ` data-id="${esc(id)}"` : ''} title="${esc(label)}">${icon}<span class="label">${esc(label)}</span>${count ? `<span class="count">${count}</span>` : ''}</button>`;
  const small = (view, id, label, n, ico) => `<button type="button" class="nav-item small ${r.view === view && r.id === id ? 'active' : ''}" data-nav="${view}" data-id="${esc(id)}" title="${esc(label)}">${ico || '<span class="dot"></span>'}<span class="label">${esc(label)}</span><span class="count">${n || ''}</span></button>`;
  // Une section s'ouvre d'elle-même si la page affichée en fait partie
  const section = (id, title, views, body, extra = '') => {
    if (!body) return '';
    const isOpen = !closed[id] || views.includes(r.view);
    return `<div class="nav-sec ${isOpen ? 'open' : ''}"><div class="nav-sec-head"><button type="button" class="nav-sec-toggle" data-nav-sec="${id}" aria-expanded="${isOpen}">${esc(title)}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>${extra}</div><div class="nav-sec-body">${body}</div></div>`;
  };
  $('#nav-main').innerHTML =
    item('home', ICONS.star, tr('nav.forYou')) +
    item('all', ICONS.grid, tr('nav.allGames'), all.length) +
    item('installed', ICONS.drive, tr('nav.installed'), all.filter((g) => g.installed).length) +
    item('favorites', ICONS.heart, tr('nav.favorites'), all.filter(isFav).length) +
    (state.downloads.length ? item('downloads', ICONS.download, tr('nav.downloads'), dlCount() || '') : '');

  const counts = Object.fromEntries(Object.keys(STATUSES).map((s) => [s, all.filter((g) => statusOf(g) === s).length]));
  const cols = myCollections();
  const hidden = (state.local.hidden || []).length;
  const stores = Object.keys(STORE_NAME).map((id) => [id, all.filter((g) => g.store === id).length]).filter(([, n]) => n);
  const steamCols = (state.lib && state.lib.collections) || [];
  $('#nav-collections').innerHTML = [
    section('activity', tr('activity.title'), ['history', 'journal', 'recap', 'showcase', 'party'],
      item('history', ICONS.history, tr('nav.history')) + item('journal', ICONS.journal, tr('journal.title')) + item('recap', ICONS.recap, tr('nav.recap')) + item('showcase', ICONS.trophy, tr('showcase.title')) + item('party', ICONS.party || ICONS.history, tr('nav.parties'))),
    section('progress', tr('nav.progress'), ['status'],
      Object.entries(STATUSES).map(([id, label]) => `<button type="button" class="nav-item small ${r.view === 'status' && r.id === id ? 'active' : ''}" data-nav="status" data-id="${id}"><span class="dot status-${id}"></span><span class="label">${label}</span><span class="count">${counts[id] || ''}</span></button>`).join('')),
    section('mine', tr('coll.mineAll'), ['mycoll', 'hidden'],
      (cols.length ? cols.map((c) => small('mycoll', c.id, c.name, c.keys.length)).join('') : `<p class="nav-hint">${tr('coll.hint')}</p>`) + (hidden ? small('hidden', null, tr('hidden.title'), hidden).replace(' data-id="null"', '') : ''),
      `<button type="button" class="mini-btn" data-act="new-collection" aria-label="${tr('coll.new')}" title="${tr('coll.new')}">${ICONS.plus}</button>`),
    section('browse', tr('nav.browse'), ['tags', 'store'],
      item('tags', ICONS.tag, tr('tags.title')) + (stores.length > 1 ? stores.map(([id, n]) => small('store', id, STORE_NAME[id], n, platIcon(id, 16))).join('') : '')),
    section('tools', tr('nav.tools'), ['screenshots', 'storage', 'saves'],
      item('screenshots', ICONS.image, tr('nav.screenshots')) + item('storage', ICONS.disk, tr('nav.storage')) + item('saves', ICONS.save, tr('nav.saves'))),
    steamCols.length ? section('steamcoll', tr('nav.steamCollections'), ['collection'], steamCols.map((c) => small('collection', c.id, c.name, c.apps.length)).join('')) : '',
  ].join('');

  const twoWeeks = all.reduce((s, g) => s + (g.playtime2wks || 0), 0);
  const last = [...all].sort(byRecent)[0];
  const weekGames = all.filter((g) => g.lastPlayed >= now() - 7 * DAY).length;
  $('#week-card').innerHTML = `
    <span class="k">${twoWeeks ? tr('nav.playtime2w') : tr('nav.played7d')}</span>
    <span class="v">${twoWeeks ? fmtPlaytime(twoWeeks) : weekGames}</span>
    <span class="sub">${last && last.lastPlayed ? tr('nav.lastPlayed', { name: esc(last.name) }) : tr('nav.noRecent')}</span>`;
};
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-nav-sec]');
  if (!t) return;
  e.stopPropagation();
  const id = t.dataset.navSec;
  const sec = t.closest('.nav-sec');
  const open = !sec.classList.contains('open');
  sec.classList.toggle('open', open);
  t.setAttribute('aria-expanded', String(open));
  state.local.navClosed = { ...(state.local.navClosed || {}), [id]: !open };
  saveLocal();
}, true);
