// Statut Discord : des phrases différentes selon le jeu (genre, progression, temps de jeu) qui tournent
// pendant la partie, et ce que tu fais dans le launcher quand tu n'es pas en jeu.
const { tr, fmtMin } = require('./i18n');

const STORE = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', ubisoft: 'Ubisoft Connect', ea: 'EA app', xbox: 'Xbox', battlenet: 'Battle.net', riot: 'Riot', amazon: 'Amazon Games', itch: 'itch.io', custom: 'PC' };

// Phrases par genre, choisies d'après les tags Steam du jeu (noms en français)
// Les genres les plus précis passent en premier (un roguelike est souvent aussi « action »).
const GENRES = [
  [/roguelike|roguelite|rogue-like/i, 'presence.roguelike'],
  [/battle royale/i, 'presence.royale'],
  [/soulslike|souls-like|difficile|impitoyable/i, 'presence.souls'],
  [/horreur|psychologique/i, 'presence.horror'],
  [/fps|tir|shooter/i, 'presence.shooter'],
  [/grande stratégie|4x/i, 'presence.grand'],
  [/stratégie|tactique|\bstr\b/i, 'presence.strategy'],
  [/city builder|ville/i, 'presence.city'],
  [/automatisation|usine/i, 'presence.factory'],
  [/course|conduite|automobile/i, 'presence.racing'],
  [/gestion|construction|colonie/i, 'presence.management'],
  [/bac à sable|modable/i, 'presence.sandbox'],
  [/survie|fabrication/i, 'presence.survival'],
  [/^vr$|réalité virtuelle/i, 'presence.vr'],
  [/humour|mèmes|comédie/i, 'presence.humor'],
  [/sport|football|basket/i, 'presence.sport'],
  [/jeu de cartes|deckbuilding|cartes/i, 'presence.cards'],
  [/rpg|jeu de rôle/i, 'presence.rpg'],
  [/metroidvania/i, 'presence.metroidvania'],
  [/monde ouvert|exploration|aventure/i, 'presence.openWorld'],
  [/histoire|narratif|riche en histoire/i, 'presence.story'],
  [/casse-tête|puzzle|réflexion/i, 'presence.puzzle'],
  [/coop|multijoueur|jcj|en ligne|massivement/i, 'presence.multi'],
  [/détente|casual|relaxant|mignon|agréable/i, 'presence.relax'],
  [/ferme|agricole|agriculture/i, 'presence.farm'],
  [/plateforme/i, 'presence.platformer'],
  [/rythme|musique/i, 'presence.rhythm'],
  [/combat|beat ’em up|hack and slash|action/i, 'presence.action'],
  [/vaisseaux|espace|science-fiction/i, 'presence.space'],
  [/simulation/i, 'presence.simulation'],
];

// « ce matin », « ce midi », « cet après-midi », « ce soir » ou « cette nuit » selon l'heure
function momentWord(d = new Date()) {
  const h = d.getHours();
  return tr(h >= 5 && h < 11 ? 'moment.morningWhen' : h >= 11 && h < 14 ? 'moment.noonWhen' : h >= 14 && h < 18 ? 'moment.afternoonWhen' : h >= 18 && h < 23 ? 'moment.eveningWhen' : 'moment.nightWhen');
}

// Phrases selon l'heure de la partie
const HOUR_LINES = [
  [[5, 11], 'presence.hMorning'],
  [[11, 14], 'presence.hNoon'],
  [[14, 18], 'presence.hAfternoon'],
  [[18, 23], 'presence.hEvening'],
  [[23, 29], 'presence.hNight'],
];
// Mélange stable : chaque partie a son propre ordre de phrases, qui ne change pas en cours de route.
function shuffled(list, seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; const j = h % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

// Image accessible par Discord : les visuels Steam sont stockés en local, on prend leur adresse web
function webArt(g) {
  const appid = g.store === 'steam' ? g.appid : g.steamAppId;
  if (appid) return `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/header.jpg`;
  return ['header', 'cover', 'hero'].map((k) => g.art[k]).find((u) => /^https:/.test(u || '')) || '';
}
// Logo de l'app : « logo » = image envoyée dans le portail développeur Discord (Rich Presence → Art Assets)
const LOGO = { small_image: 'logo', small_text: 'CLRE-Launcher' };
const pick = (arr, i) => arr[((i % arr.length) + arr.length) % arr.length];

class Presence {
  constructor(discord, ctx) {
    this.discord = discord;
    this.ctx = ctx; // { settings, games, lib, local, howLong }
    this.mode = 'idle';
    this.i = 0;
    this.gameKey = null;
    this.gameStart = 0;
    this.browse = null;
    this.browseStart = Date.now();
    this.hiddenTimer = null;
    this.visible = true;
    this.last = '';
    this.timer = setInterval(() => { this.i++; this.push(); }, 40000);
  }
  enabled() { const st = this.ctx.settings(); return st.discordEnabled !== false && !!st.discordAppId; }

  // ---------- En jeu ----------
  gameLines(g) {
    const lines = [];
    const names = (this.ctx.lib() && this.ctx.lib().tagKeys) || {};
    const seed = `${g.key}|${this.gameStart}`;
    // Les tags Steam sont classés par votes : on lit les 8 premiers dans l'ordre, pour que le genre
    // principal du jeu passe avant un tag secondaire (« Simulation » sur un jeu de course, par exemple).
    // Jusqu'à deux genres, quatre phrases chacun, piochées différemment à chaque partie.
    const picked = [];
    for (const t of (g.tags || []).slice(0, 8)) {
      const name = names[t] || '';
      const genre = name && GENRES.find(([re]) => re.test(name));
      if (genre && !picked.includes(genre)) picked.push(genre);
      if (picked.length >= 2) break;
    }
    for (const [re, key] of picked) lines.push(...shuffled(tr(key), seed + re.source).slice(0, 4));

    // Progression
    const ach = g.ach && g.ach.total ? g.ach : null;
    if (ach) {
      const pct = Math.floor((ach.done / ach.total) * 100);
      lines.push(tr('presence.achPct', { done: ach.done, total: ach.total, pct }));
      if (ach.done === ach.total) lines.push(tr('presence.allAch'));
      else if (pct >= 80) lines.push(tr('presence.achLeft', { n: ach.total - ach.done }));
      else if (ach.done === 0) lines.push(tr('presence.firstAch'));
    }
    const h = (g.playtime || 0) / 60;
    if (h >= 500) lines.push(tr('presence.passion', { time: fmtMin(g.playtime) }));
    else if (h >= 100) lines.push(tr('presence.regular', { time: fmtMin(g.playtime) }));
    else if (h >= 1) lines.push(tr('presence.played', { time: fmtMin(g.playtime) }));
    else lines.push(tr('presence.discover'), tr('presence.firstSteps'));
    if ((g.playtime2wks || 0) >= 600) lines.push(tr('presence.hooked'));
    const status = ((this.ctx.local() || {}).status || {})[g.key];
    if (status === 'done') lines.push(tr('presence.replay'));
    if (status === 'playing') lines.push(tr('presence.ongoing'));
    if (status === 'todo') lines.push(tr('presence.finally'));
    const hl = this.ctx.howLong && this.ctx.howLong(g.key);
    if (hl && hl.main) {
      const left = Math.round(hl.main / 60) - (g.playtime || 0);
      lines.push(left > 0 ? tr('presence.storyLeft', { time: fmtMin(left) }) : tr('presence.pastStory'));
    }

    // Durée de la partie en cours et heure
    const sessionMin = this.gameStart ? (Date.now() - this.gameStart) / 60000 : 0;
    if (sessionMin >= 180) lines.push(tr('presence.marathon'));
    else if (sessionMin >= 90) lines.push(tr('presence.settled'));
    else if (sessionMin < 10) lines.push(tr('presence.justStarted'));
    let hour = new Date().getHours();
    if (hour < 5) hour += 24;
    const hourLines = HOUR_LINES.find(([[a, b]]) => hour >= a && hour < b);
    if (hourLines) lines.push(shuffled(tr(hourLines[1]), seed)[0]);

    if (!lines.length) lines.push(tr('presence.on', { store: STORE[g.store] || 'PC' }));
    return shuffled(lines, seed);
  }
  setGame(key) {
    if (key === this.gameKey) return;
    this.gameKey = key;
    this.gameStart = key ? Date.now() : 0;
    this.i = 0;
    this.push(true);
  }

  // ---------- Dans le launcher ----------
  setBrowse(ctx) { this.browse = ctx; this.push(); }
  setVisible(v) {
    clearTimeout(this.hiddenTimer);
    if (v) { if (!this.visible) this.browseStart = Date.now(); this.visible = true; this.push(); return; }
    // Fenêtre cachée : on garde le statut une minute, puis on l'efface (sauf en jeu)
    this.hiddenTimer = setTimeout(() => { this.visible = false; this.push(); }, 60000);
  }
  browseActivity() {
    const b = this.browse || { view: 'home' };
    const lib = this.ctx.lib();
    const all = this.ctx.games();
    const n = all.length;
    const inst = all.filter((g) => g.installed).length;
    const g = b.id ? all.find((x) => x.key === String(b.id)) : null;
    const big = (x) => { const u = x && webArt(x); return u ? { large_image: u, large_text: x.name, ...LOGO } : undefined; };
    const i = this.i;
    const favs = all.filter((x) => x.favorite).length;
    const V = {
      home: [tr('presence.choosing'), pick([tr('presence.hesitating'), tr('presence.ready', { n: inst }), tr('presence.goodNow', { when: momentWord() })], i)],
      all: [tr('presence.browsing'), tr('presence.allPlatforms', { n })],
      installed: [tr('presence.installedGames'), tr('presence.ready', { n: inst })],
      favorites: [tr('presence.favorites'), favs ? tr('presence.nFavorites', { n: favs }) : tr('presence.favGames')],
      history: [tr('presence.lastPlayed'), tr('presence.history')],
      search: [tr('presence.searching'), b.extra ? tr('common.quoted', { text: b.extra }) : tr('presence.inLibrary')],
      journal: [tr('presence.journal'), tr('presence.memories')],
      recap: [tr('presence.recap'), b.extra || tr('presence.recapTime')],
      showcase: [tr('presence.showcase'), b.extra || tr('presence.rarest')],
      tags: [tr('presence.byGenre'), b.extra || tr('presence.steamTags')],
      storage: [tr('presence.tidying'), tr('presence.freeing')],
      saves: [tr('presence.saves'), tr('presence.nothingLost')],
      screenshots: [tr('presence.shots'), tr('presence.bestMoments')],
      downloads: [tr('presence.downloads'), b.extra || tr('presence.soonReady')],
      friends: [tr('presence.whoOnline'), tr('presence.friendsList')],
      shop: [tr('presence.windowShopping'), pick([tr('presence.onStore'), tr('presence.deals'), tr('presence.nextGame')], i)],
      wishlist: [tr('presence.wishlist'), b.extra || tr('presence.waitingDeals')],
      status: [tr('presence.progress'), b.extra || tr('presence.progressSub')],
      mycoll: [tr('presence.sorting'), b.extra ? tr('presence.collection', { name: b.extra }) : tr('presence.collections')],
      collection: [tr('presence.sorting'), b.extra ? tr('presence.collection', { name: b.extra }) : tr('presence.steamCollections')],
      store: [tr('presence.browsing'), b.extra ? tr('presence.gamesOf', { store: b.extra }) : tr('common.nGames', { n })],
    };
    if (b.couch) return { details: tr('presence.couch'), state: tr('presence.gamepad'), assets: undefined };
    if (b.view === 'game' && g) {
      const lines = [tr('presence.played', { time: fmtMin(g.playtime || 0) }), g.installed ? tr('presence.hesitateLaunch') : tr('presence.thinkInstall')];
      if (g.ach && g.ach.total) lines.push(tr('presence.achCount', { done: g.ach.done, total: g.ach.total }));
      return { details: tr('presence.viewing', { name: g.name }).slice(0, 120), state: pick(lines, i), assets: big(g) };
    }
    if (b.view === 'shopapp') return { details: tr('presence.viewingStore', { name: b.extra || tr('presence.aGame') }).slice(0, 120), state: b.price ? `${b.price}${b.discount ? ` · −${tr('size.pct', { n: b.discount })}` : ''}` : tr('presence.steamStore'), assets: b.image ? { large_image: b.image, large_text: b.extra || tr('presence.store'), ...LOGO } : undefined };
    const [details, state] = V[b.view] || V.home;
    return { details, state: state || tr('presence.inLauncher'), assets: undefined };
  }

  // ---------- Envoi ----------
  push(force) {
    if (!this.enabled()) { this.discord.set(null); return; }
    this.discord.connect(this.ctx.settings().discordAppId);
    let act = null;
    const g = this.gameKey ? this.ctx.games().find((x) => x.key === this.gameKey) : null;
    if (g) {
      const lines = this.gameLines(g);
      act = {
        details: g.name.slice(0, 120),
        state: pick(lines, this.i).slice(0, 120),
        timestamps: { start: this.gameStart },
        assets: webArt(g) ? { large_image: webArt(g), large_text: `${g.name} · ${STORE[g.store] || 'PC'}`, ...LOGO } : { large_image: 'logo', large_text: 'CLRE-Launcher' },
      };
      const appid = g.store === 'steam' ? g.appid : g.steamAppId;
      if (appid) act.buttons = [{ label: tr('presence.seeOnSteam'), url: `https://store.steampowered.com/app/${appid}` }];
    } else if (this.visible && this.ctx.settings().discordBrowse !== false) {
      const b = this.browseActivity();
      act = { details: b.details, state: b.state, timestamps: { start: this.browseStart }, assets: b.assets || { large_image: 'logo', large_text: 'CLRE-Launcher' } };
    }
    const sig = JSON.stringify(act);
    if (!force && sig === this.last) return;
    this.last = sig;
    // Discord limite à environ 5 mises à jour par 20 s : on regroupe les changements rapides
    clearTimeout(this.sendTimer);
    this.sendTimer = setTimeout(() => {
      this.discord.set(act);
      // Journal de test (dev) : PRESENCE_LOG=<fichier>
      if (process.env.PRESENCE_LOG) try { require('fs').appendFileSync(process.env.PRESENCE_LOG, `${new Date().toISOString()} ready=${this.discord.ready} ${sig}
`); } catch { /* rien */ }
    }, force ? 0 : 1500);
  }
  stop() { clearInterval(this.timer); this.discord.set(null); }
}

module.exports = { Presence };
