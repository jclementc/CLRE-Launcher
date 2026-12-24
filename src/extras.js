// Données en plus de la bibliothèque : sessions, téléchargements, captures, actus, succès, amis,
// liste de souhaits et disques. Tout est lu en local ou via les API Steam publiques ;
// succès et amis demandent la clé Web API.
const { tr, steamLang, onChange } = require('./i18n');
const fs = require('fs');
const path = require('path');
const { readJsonSafe, writeJsonAtomic } = require('./fsutil');
const { readVdf, get, libraryFolders } = require('./steam');

const now = () => Math.floor(Date.now() / 1000);

// Trou entre deux relevés (en secondes) au-delà duquel on considère que le PC était en veille
const SLEEP_GAP = 120;

// ---------- Sessions de jeu ----------
class Sessions {
  constructor(file) {
    this.file = file;
    this.list = readJsonSafe(file, []);
    if (!Array.isArray(this.list)) this.list = [];
    this.open = new Map(); // key -> session en cours
  }
  save() { this.savedAt = Date.now(); try { writeJsonAtomic(this.file, this.list); } catch { /* disque plein ? */ } }
  // Appelé à chaque relevé avec les clés des jeux qui tournent.
  tick(runningKeys, names) {
    const t = now();
    let changed = false; // une session commence ou se termine : on enregistre tout de suite
    for (const key of runningKeys) {
      let s = this.open.get(key);
      // Le PC sort de veille avec le jeu ouvert : la partie s'arrête au dernier relevé, une autre commence
      if (s && t - s.end > SLEEP_GAP) { this.open.delete(key); s = null; }
      if (!s) { s = { key, name: names[key] || key, start: t, end: t }; this.list.push(s); this.open.set(key, s); changed = true; }
      s.end = t;
    }
    for (const [key, s] of this.open) {
      if (runningKeys.includes(key)) continue;
      if (t - s.end <= SLEEP_GAP) s.end = t;
      this.open.delete(key);
      changed = true;
    }
    // On ne garde pas les sessions de moins d'une minute (lancements ratés)
    this.list = this.list.filter((s) => this.open.has(s.key) && s === this.open.get(s.key) || s.end - s.start >= 60);
    // Pendant une partie, seule l'heure de fin avance : une écriture par minute suffit.
    if (changed || (this.open.size && Date.now() - (this.savedAt || 0) >= 60000)) this.save();
  }
  totals() {
    const out = {};
    for (const s of this.list) {
      const o = out[s.key] || (out[s.key] = { seconds: 0, last: 0 });
      o.seconds += s.end - s.start;
      o.last = Math.max(o.last, s.end);
    }
    return out;
  }
}

// ---------- Téléchargements Steam ----------
// StateFlags de Steam (appmanifest_*.acf)
const SF = {
  FULLY_INSTALLED: 4, UPDATE_REQUIRED: 2, UPDATE_RUNNING: 256, UPDATE_PAUSED: 512, UPDATE_STARTED: 1024,
  VALIDATING: 131072, ADDING_FILES: 262144, PREALLOCATING: 524288, DOWNLOADING: 1048576, STAGING: 2097152, COMMITTING: 4194304,
};
const SF_DOWNLOADING = SF.UPDATE_RUNNING | SF.DOWNLOADING | SF.PREALLOCATING | SF.ADDING_FILES | SF.VALIDATING;
const SF_INSTALLING = SF.STAGING | SF.COMMITTING;

// On relit un manifeste seulement s'il a changé (date de modification) : le relevé tourne toutes les 3 s.
const acfCache = new Map(); // fichier -> { mtime, st }
let foldersCache = { mtime: 0, list: [] };

function steamFolders(steamPath) {
  const f = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
  let m = 0;
  try { m = fs.statSync(f).mtimeMs; } catch { /* absent */ }
  if (m !== foldersCache.mtime || !foldersCache.list.length) foldersCache = { mtime: m, list: libraryFolders(steamPath) };
  return foldersCache.list;
}

// Téléchargements Steam, avec leur étape :
// downloading / installing (Steam décompresse et copie) / paused / queued (dans la file de Steam) /
// scheduled (mise à jour prévue par Steam, rien n'a commencé : on l'affiche à part).
function steamDownloads(steamPath) {
  if (!steamPath) return [];
  const out = [];
  const seen = new Set();
  for (const folder of steamFolders(steamPath)) {
    const dir = path.join(folder, 'steamapps');
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => /^appmanifest_\d+\.acf$/.test(f)); } catch { continue; }
    for (const f of files) {
      const file = path.join(dir, f);
      seen.add(file);
      let mtime = 0;
      try { mtime = fs.statSync(file).mtimeMs; } catch { continue; }
      let c = acfCache.get(file);
      if (!c || c.mtime !== mtime) { c = { mtime, st: get(readVdf(file), 'AppState') }; acfCache.set(file, c); }
      const st = c.st;
      if (!st) continue;
      const toDl = Number(st.BytesToDownload || 0), dl = Number(st.BytesDownloaded || 0);
      const toSt = Number(st.BytesToStage || 0), stg = Number(st.BytesStaged || 0);
      const flags = Number(st.StateFlags || 0);
      const pending = (toDl > dl) || (toSt > stg) || (flags & SF.UPDATE_REQUIRED) !== 0;
      if (!pending) continue;
      const total = toDl + toSt;
      const phase = flags & SF_INSTALLING ? 'installing'
        : flags & SF_DOWNLOADING ? 'downloading'
        : flags & SF.UPDATE_PAUSED ? 'paused'
        : (flags & SF.UPDATE_STARTED) || dl > 0 ? 'queued'
        : 'scheduled';
      out.push({
        key: String(st.appid), name: st.name, store: 'steam', phase,
        kind: flags & SF.FULLY_INSTALLED ? 'update' : 'install',
        progress: total ? (dl + stg) / total : 0,
        bytes: dl + stg, total,
        remaining: Math.max(0, total - dl - stg),
        active: phase === 'downloading' || phase === 'installing',
      });
    }
  }
  for (const k of acfCache.keys()) if (!seen.has(k)) acfCache.delete(k);
  return out;
}

// Le jeu est-il installé en entier ? (manifeste présent et marqué FULLY_INSTALLED)
function steamInstalled(steamPath, appid) {
  if (!steamPath) return false;
  return steamFolders(steamPath).some((folder) => {
    try {
      const st = get(readVdf(path.join(folder, 'steamapps', `appmanifest_${Number(appid)}.acf`)), 'AppState');
      return !!st && (Number(st.StateFlags || 0) & SF.FULLY_INSTALLED) !== 0;
    } catch { return false; }
  });
}

// ---------- Captures Steam ----------
function steamScreenshots(steamPath, accountId, appid) {
  const dir = path.join(steamPath, 'userdata', String(accountId), '760', 'remote', String(appid), 'screenshots');
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /\.(jpe?g|png)$/i.test(f)); } catch { return []; }
  const url = (p) => 'steamart://local/' + encodeURIComponent(p);
  return files.map((f) => {
    const full = path.join(dir, f);
    const thumb = path.join(dir, 'thumbnails', f);
    let t = 0;
    try { t = Math.floor(fs.statSync(full).mtimeMs / 1000); } catch { /* rien */ }
    return { url: url(full), thumb: fs.existsSync(thumb) ? url(thumb) : url(full), file: full, time: t };
  }).sort((a, b) => b.time - a.time);
}

function screenshotApps(steamPath, accountId) {
  const dir = path.join(steamPath, 'userdata', String(accountId), '760', 'remote');
  try { return fs.readdirSync(dir).filter((d) => /^\d+$/.test(d)); } catch { return []; }
}

// ---------- Actus ----------
const cache = new Map();
onChange(() => cache.clear());
async function cached(key, ttlSec, fn) {
  const hit = cache.get(key);
  if (hit && hit.t > now() - ttlSec) return hit.v;
  const v = await fn();
  // Une erreur n'est retenue que 30 s : la panne passée, on n'attend pas toute la durée du cache
  cache.set(key, { t: v && v.error ? now() - ttlSec + Math.min(30, ttlSec) : now(), v });
  return v;
}

function cleanText(s) {
  return String(s || '')
    .replace(/\[img\][\s\S]*?\[\/img\]/gi, '')
    .replace(/\{STEAM_CLAN_IMAGE\}\S*/g, '')
    .replace(/\[\/?[^\]]+\]/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function news(appid, count = 5) {
  return cached(`news:${appid}:${count}`, 1800, async () => {
    const r = await fetch(`https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${appid}&count=${count}&maxlength=600&format=json`);
    if (!r.ok) throw new Error(tr('err.news', { status: r.status }));
    const items = ((await r.json()).appnews || {}).newsitems || [];
    // On écarte les relais de presse dans des alphabets que l'interface n'affiche pas (cyrillique, asiatique)
    const foreign = /[Ѐ-ӿ぀-ヿ一-鿿가-힯]/;
    return items
      .filter((n) => !foreign.test(n.title) && !foreign.test(n.contents || ''))
      .map((n) => ({ title: n.title, url: n.url, date: n.date, feed: n.feedlabel, text: cleanText(n.contents).slice(0, 320), official: n.feed_type === 1 }));
  });
}

// ---------- Succès (clé requise) ----------
async function achievements(apiKey, steamId, appid) {
  if (!apiKey) return { error: 'nokey' };
  return cached(`ach:${steamId}:${appid}`, 300, async () => {
    const base = 'https://api.steampowered.com';
    const [pr, sr, gr] = await Promise.all([
      fetch(`${base}/ISteamUserStats/GetPlayerAchievements/v1/?key=${encodeURIComponent(apiKey)}&steamid=${steamId}&appid=${appid}&l=${steamLang()}`),
      fetch(`${base}/ISteamUserStats/GetSchemaForGame/v2/?key=${encodeURIComponent(apiKey)}&appid=${appid}&l=${steamLang()}`),
      fetch(`${base}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=${appid}`),
    ]);
    const player = pr.ok ? (await pr.json()).playerstats : null;
    if (!player || player.success === false) {
      return { error: player && player.error ? player.error : tr('err.ach', { status: pr.status }) };
    }
    const schema = sr.ok ? ((((await sr.json()).game || {}).availableGameStats || {}).achievements || []) : [];
    const global = gr.ok ? ((((await gr.json()).achievementpercentages || {}).achievements) || []) : [];
    const pct = Object.fromEntries(global.map((a) => [a.name, Number(a.percent)]));
    const sch = Object.fromEntries(schema.map((a) => [a.name, a]));
    const list = (player.achievements || []).map((a) => {
      const s = sch[a.apiname] || {};
      return {
        id: a.apiname, name: a.name || s.displayName || a.apiname, description: a.description || s.description || '',
        achieved: a.achieved === 1, unlocked: a.unlocktime || 0, hidden: s.hidden === 1,
        icon: a.achieved === 1 ? s.icon : s.icongray, global: pct[a.apiname] ?? null,
      };
    });
    return { list, done: list.filter((a) => a.achieved).length, total: list.length };
  });
}

// ---------- Amis (clé requise) ----------
async function friends(apiKey, steamId) {
  if (!apiKey) return { error: 'nokey' };
  return cached(`friends:${steamId}`, 60, async () => {
    const base = 'https://api.steampowered.com/ISteamUser';
    const fr = await fetch(`${base}/GetFriendList/v1/?key=${encodeURIComponent(apiKey)}&steamid=${steamId}&relationship=friend`);
    if (fr.status === 401) return { error: tr('err.friendsPrivate') };
    if (!fr.ok) return { error: tr('err.friends', { status: fr.status }) };
    const ids = (((await fr.json()).friendslist || {}).friends || []).map((f) => f.steamid);
    const out = [];
    for (let i = 0; i < ids.length; i += 100) {
      const r = await fetch(`${base}/GetPlayerSummaries/v2/?key=${encodeURIComponent(apiKey)}&steamids=${ids.slice(i, i + 100).join(',')}`);
      if (!r.ok) continue;
      for (const p of ((await r.json()).response || {}).players || []) {
        out.push({ id: p.steamid, name: p.personaname, avatar: p.avatarmedium, state: p.personastate || 0, gameId: p.gameid ? String(p.gameid) : '', game: p.gameextrainfo || '', lastOff: p.lastlogoff || 0, url: p.profileurl });
      }
    }
    return { list: out };
  });
}

// ---------- Liste de souhaits + promos (sans clé) ----------
async function wishlist(steamId) {
  return cached(`wishlist:${steamId}`, 900, async () => {
    const r = await fetch(`https://api.steampowered.com/IWishlistService/GetWishlist/v1/?steamid=${steamId}`);
    if (!r.ok) return { error: tr('err.wishlist', { status: r.status }) };
    const items = ((await r.json()).response || {}).items || [];
    if (!items.length) return { list: [] };
    const out = [];
    for (let i = 0; i < items.length; i += 100) {
      const input = { ids: items.slice(i, i + 100).map((w) => ({ appid: w.appid })), context: { language: steamLang(), country_code: 'FR' }, data_request: { include_assets: true } };
      const r2 = await fetch(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
      if (!r2.ok) continue;
      for (const it of ((await r2.json()).response || {}).store_items || []) {
        if (!it.name) continue;
        const a = it.assets || {};
        const fmt = a.asset_url_format || `steam/apps/${it.appid}/\${FILENAME}`;
        const p = it.best_purchase_option || {};
        const w = items.find((x) => x.appid === it.appid) || {};
        out.push({
          appid: it.appid, name: it.name, added: w.date_added || 0,
          header: a.header ? 'https://shared.akamai.steamstatic.com/store_item_assets/' + fmt.replace('${FILENAME}', a.header) : '',
          price: p.formatted_final_price || (it.is_free ? tr('shop.freePrice') : ''),
          original: p.formatted_original_price || '',
          discount: Number(p.discount_pct || 0),
          comingSoon: !!it.is_coming_soon || (!p.formatted_final_price && !it.is_free),
        });
      }
    }
    return { list: out.sort((a, b) => b.discount - a.discount || b.added - a.added) };
  });
}

// ---------- Disques ----------
function disks(games) {
  const roots = new Map();
  for (const g of games) {
    if (!g.installed || !g.installDir) continue;
    const root = path.parse(g.installDir).root.toUpperCase();
    if (!roots.has(root)) roots.set(root, { root, games: 0, used: 0 });
    const d = roots.get(root);
    d.games++;
    d.used += g.sizeOnDisk || 0;
  }
  return [...roots.values()].map((d) => {
    try {
      const s = fs.statfsSync(d.root);
      return { ...d, total: s.blocks * s.bsize, free: s.bavail * s.bsize };
    } catch { return { ...d, total: 0, free: 0 }; }
  }).sort((a, b) => a.root.localeCompare(b.root));
}

module.exports = { SLEEP_GAP, Sessions, steamDownloads, steamInstalled, steamScreenshots, screenshotApps, news, achievements, friends, wishlist, disks };
