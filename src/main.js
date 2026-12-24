const { app, BrowserWindow, ipcMain, shell, protocol, net, Tray, Menu, nativeImage, globalShortcut, dialog, Notification, nativeTheme, session } = require('electron');
const { tr, fmtMin, getLang, ...i18n } = require('./i18n');
const { Overlay } = require('./overlay');
const { Crosshair } = require('./crosshair');
const { Perf } = require('./perf');
const journal = require('./journal');
const { readJsonSafe, writeJsonAtomic } = require('./fsutil');
const { Tags } = require('./tags');
const storefront = require('./storefront');
const { Presence } = require('./presence');
const { Parties, commonGames } = require('./party');
// Application Discord de CLRE-Launcher, intégrée : le statut et le logo marchent chez tout le monde sans rien régler
const DISCORD_APP_ID = '1568079866841137202';
const path = require('path');
const fs = require('fs');
const { execFile, spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { loadLibrary, regDwordAsync } = require('./steam');
const { loadEpic, epicUri, makeGame: makeEpicGame, EPIC_DATA } = require('./epic');
const { EpicDl } = require('./epicdl');
const { loadPlatforms, applyArt, resolveArt, base } = require('./platforms');
const { Gog } = require('./gog');
const { ItchAccount, itchAppInstalled } = require('./itch');
const { loadMorePlatforms } = require('./platforms2');
const extras = require('./extras');
const gameinfo = require('./gameinfo');
const store = require('./store');
const { workshopMods } = require('./workshop');
const { Saves } = require('./saves');
const sys = require('./system');
const { Themes } = require('./themes');
const { Assets, ASSET_TYPES } = require('./assets');
const { SteamGridDb, isSgdbImage, KINDS: SGDB_KINDS } = require('./sgdb');

// Le nom d'app a changé (Launcher → CLRE-Launcher) : on garde l'ancien dossier de données
// pour conserver la clé API, les favoris et le temps de jeu déjà mesuré.
app.setName('CLRE-Launcher');
app.setPath('userData', path.join(app.getPath('appData'), 'launcher'));
// Captures de dev (LAUNCHER_SNAP_DATA) : dossier de données à part, pour tourner à côté du launcher installé sans toucher à ses données
if (process.env.LAUNCHER_SNAP_DATA && !app.isPackaged) app.setPath('userData', process.env.LAUNCHER_SNAP_DATA);

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

protocol.registerSchemesAsPrivileged([
  { scheme: 'steamart', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  // corsEnabled : Chromium charge les masques CSS (mask: url(…)) et les polices en mode CORS.
  // Sans ça, depuis Electron 45, la page (file://) n'a plus le droit de les lire et le masque disparaît.
  { scheme: 'clre-theme', privileges: { standard: true, secure: true, corsEnabled: true } },
]);

// ---------- Durcissement ----------
// Autorisations Chromium : tout est refusé, sauf ce dont la fenêtre principale se sert vraiment
// (export vidéo de la story, plein écran des bandes-annonces, copie d'une invitation).
// Les fenêtres de connexion GOG / Epic (pages web) n'obtiennent rien : ni micro, ni caméra, ni position.
const ALLOWED_PERMISSIONS = new Set(['display-capture', 'fullscreen', 'clipboard-sanitized-write']);
const isMainContents = (wc) => !!(wc && win && !win.isDestroyed() && wc === win.webContents);
function hardenSession(s) {
  s.setPermissionRequestHandler((wc, permission, cb) => cb(isMainContents(wc) && ALLOWED_PERMISSIONS.has(permission)));
  s.setPermissionCheckHandler((wc, permission) => isMainContents(wc) && ALLOWED_PERMISSIONS.has(permission));
}
app.on('session-created', hardenSession);
// Aucune page du launcher n'utilise <webview>
app.on('web-contents-created', (_e, wc) => wc.on('will-attach-webview', (e) => e.preventDefault()));

// Fichier local sur un disque (C:\…) : jamais un partage réseau (\\serveur\…), qui enverrait
// les identifiants Windows à un serveur choisi par quelqu'un d'autre.
const isLocalFile = (f) => typeof f === 'string' && /^[a-z]:[\\/]/i.test(f) && !f.includes('\0');
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const LAUNCH_EXT = new Set(['.exe', '.lnk', '.url', '.bat', '.cmd']);
const hasExt = (f, set) => set.has(path.extname(String(f)).toLowerCase());
// Programme choisi par l'utilisateur (jeu ajouté à la main, appli à ouvrir avant un jeu) : chemin complet d'un fichier qui se lance
const isProgram = (f) => typeof f === 'string' && path.isAbsolute(f) && !f.includes('\0') && hasExt(f, LAUNCH_EXT);
// Nom de fichier proposé dans une boîte « Enregistrer » : sans séparateur ni caractère interdit
const safeFileName = (s, fallback) => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 80).trim() || fallback;
// Options de lancement d'un jeu : mêmes règles à l'enregistrement et à l'import d'un fichier de données
const PROC_RE = /^[\w .()-]+\.exe$/i;
function cleanLaunchOpts(o) {
  o = o && typeof o === 'object' ? o : {};
  return {
    args: String(o.args || '').slice(0, 500),
    open: (Array.isArray(o.open) ? o.open : []).filter(isProgram).slice(0, 5),
    close: (Array.isArray(o.close) ? o.close : []).filter((x) => typeof x === 'string' && PROC_RE.test(x)).slice(0, 10),
  };
}

const dataFile = (name) => path.join(app.getPath('userData'), name);

// Boîte « Ouvrir » qui repart du dernier dossier utilisé pour ce type de choix (jeu, jaquette, thème…).
// Depuis Electron 43, sans defaultPath elle s'ouvrirait toujours sur Téléchargements.
async function pickPath(kind, opts) {
  const p = readPrefs();
  const dirs = p.dialogDirs && typeof p.dialogDirs === 'object' ? p.dialogDirs : {};
  const last = typeof dirs[kind] === 'string' && fs.existsSync(dirs[kind]) ? dirs[kind] : undefined;
  const r = await dialog.showOpenDialog(win, { defaultPath: last, ...opts });
  if (!r.canceled && r.filePaths[0]) {
    const dir = opts.properties && opts.properties.includes('openDirectory') ? r.filePaths[0] : path.dirname(r.filePaths[0]);
    const q = readPrefs();
    q.dialogDirs = { ...(q.dialogDirs || {}), [kind]: dir };
    writePrefs(q);
  }
  return r;
}
function readJson(name, fallback = {}) { return readJsonSafe(dataFile(name), fallback); }
function writeJson(name, v) { writeJsonAtomic(dataFile(name), v, true); }
// prefs.json n'est écrit que par le launcher : on le garde en mémoire au lieu de le relire
// plusieurs fois par relevé. Chaque appel reçoit une copie, qu'il peut modifier sans risque.
let prefsCache = null;
const readPrefs = () => structuredClone(prefsCache || (prefsCache = readJson('prefs.json')));
const writePrefs = (p) => { writeJson('prefs.json', p); prefsCache = structuredClone(p); };
// Dépôt public du launcher : c'est là que « Vérifier » cherche les nouvelles versions, sauf choix contraire
const UPDATE_REPO = 'jclementc/CLRE-Launcher';
const system = () => ({ closeToTray: true, autostart: false, shortcut: true, ...(readPrefs().system || {}) });
// Réglages des fonctions en plus (notifications, Discord, sauvegardes, mises à jour)
const settings = () => {
  const s = readPrefs().settings || {};
  return {
    notify: { downloads: true, promos: true, friends: true, updates: true, storage: true, recaps: true, party: true, launcher: true, ...(s.notify || {}) },
    language: ['fr', 'en'].includes(s.language) ? s.language : 'auto', // auto = langue de Windows
    theme: 'dark', // le launcher n'a plus de mode clair
    overlay: { enabled: true, pauseMin: 120, ...(s.overlay || {}) },
    // Réticule : style commun, et les jeux où il s'affiche tout seul (clé du jeu -> true)
    crosshair: { enabled: true, style: {}, games: {}, ...(s.crosshair || {}) },
    presentMon: s.presentMon || '',
    liveBanners: s.liveBanners !== false,
    gameTint: s.gameTint !== false,
    discordId: s.discordId || '', // ID perso (facultatif) ; vide = celui intégré à l'app
    discordAppId: s.discordId || DISCORD_APP_ID,
    discordAppIdDefault: DISCORD_APP_ID,
    sgdbNsfw: s.sgdbNsfw === true, // SteamGridDB : inclure les images pour adultes (désactivé par défaut)
    discordEnabled: s.discordEnabled !== false,
    discordBrowse: s.discordBrowse !== false,
    updateRepo: s.updateRepo || UPDATE_REPO,
    autoUpdate: s.autoUpdate !== false, // chercher une nouvelle version du launcher au démarrage
    backupDir: s.backupDir || path.join(app.getPath('documents'), 'CLRE-Launcher', 'Sauvegardes'),
    gogDir: s.gogDir || path.join(process.env.SystemDrive || 'C:', '\\', 'GOG Games'),
    epicDir: s.epicDir || path.join(process.env.SystemDrive || 'C:', '\\', 'Epic Games'),
    autoBackup: s.autoBackup !== false,
    themeCatalog: s.themeCatalog === undefined ? null : s.themeCatalog, // null = catalogue par défaut
  };
};

// Langue de l'interface : celle des réglages, sinon celle de Windows. Renvoie true si elle change.
function applyLanguage() {
  const before = getLang();
  i18n.setLanguage(i18n.resolve(settings().language, app.getPreferredSystemLanguages(), app.getSystemLocale()));
  return getLang() !== before;
}

let win;
let tray;
let quitting = false;
let watchers = [];
let games = new Map(); // key -> jeu
let lib = null;
let running = [];
let sessions;
let saves;
let gog = null;
let epicDl = null;
let itch = null; // compte itch.io (itch.js)
let sgdb = null; // SteamGridDB (sgdb.js)
let assets = null; // visuels personnalisés (assets.js)
const discord = new sys.Discord();
const POLL_MS = 5000;

// ---------- Notifications Windows ----------
function notify(kind, title, body, route) {
  // Centre de notifications du launcher : on garde les 50 dernières, même si Windows ne les affiche pas
  try {
    const p = readPrefs();
    const item = { t: Date.now(), kind, title, body, route: route || null };
    p.inbox = [item, ...(p.inbox || [])].slice(0, 50);
    writePrefs(p);
    if (win) win.webContents.send('inbox', item);
  } catch { /* rien */ }
  if (!Notification.isSupported() || !settings().notify[kind]) return;
  const n = new Notification({ title, body, icon: path.join(__dirname, '..', 'assets', 'icon-256.png'), silent: false });
  n.on('click', () => { showWindow(); if (route && win) win.webContents.send('navigate', route); });
  n.show();
}

// ---------- Doublons entre plateformes ----------
// Un jeu Ubisoft, EA ou Battle.net acheté sur Steam (ou Epic) s'enregistre aussi chez son éditeur.
// On garde l'entrée Steam / Epic, qui sait lancer et mettre à jour le jeu, et on masque la copie.
const normDir = (d) => (d ? path.resolve(String(d)).replace(/[\\/]+$/, '').toLowerCase() : '');
function dedupeStores(all) {
  const primary = all.filter((g) => g.store === 'steam' || g.store === 'epic');
  const dirs = new Map();
  for (const g of primary) if (g.installDir) dirs.set(normDir(g.installDir), g);
  const names = new Map();
  for (const g of primary) if (g.name) names.set(normName(g.name), g);
  const steamCommon = /[\\/]steamapps[\\/]common[\\/]/i;
  return all.filter((g) => {
    if (g.store === 'steam' || g.store === 'epic' || g.store === 'custom' || g.store === 'gog') return true;
    const dir = normDir(g.installDir);
    let twin = dir && dirs.get(dir);
    // Installé dans un dossier Steam : forcément la version Steam, même si son nom diffère.
    if (!twin && dir && steamCommon.test(dir + path.sep)) twin = names.get(normName(g.name)) || { alsoOn: [] };
    // EA ne dit pas où le jeu est installé : on se fie au nom.
    if (!twin && g.store === 'ea') twin = names.get(normName(g.name));
    if (!twin) return true;
    if (twin.key) twin.alsoOn = [...new Set([...(twin.alsoOn || []), g.store])];
    return false;
  });
}

// ---------- Synchronisation de toutes les plateformes ----------
async function sync(fresh) {
  const prefs = readPrefs();
  let steamError = null;
  try {
    lib = await loadLibrary({ apiKey: prefs.apiKey, steamId: prefs.steamId, fresh, ownedFile: dataFile('steam-owned.json') });
  } catch (e) {
    steamError = e.message;
    lib = { steamPath: null, user: { name: '?', id64: null }, users: [], games: [], collections: [], watchPaths: [] };
  }
  const epicStats = readJson('epic-stats.json');
  const epic = loadEpic(epicStats);
  // Jeux Epic gérés sans le Epic Games Launcher (Legendary) : possédés et installés
  if (epicDl) {
    const byApp = new Map(epic.games.map((g) => [g.appName, g]));
    const owned = epicDl.ownedGames(() => win && win.webContents.send('library-changed'));
    const fromOwned = (o) => makeEpicGame({ id: o.catalogItemId, namespace: o.namespace, title: o.title, developer: o.developer, keyImages: o.keyImages }, null, o.appName, epicStats);
    for (const o of owned) {
      if (byApp.has(o.appName)) { byApp.get(o.appName).thirdParty = o.thirdParty; continue; }
      const g = fromOwned(o);
      g.thirdParty = o.thirdParty;
      byApp.set(o.appName, g);
      epic.games.push(g);
    }
    for (const [app, i] of Object.entries(epicDl.installedMap())) {
      let g = byApp.get(app);
      if (!g) { g = fromOwned({ appName: app, title: i.title || app }); byApp.set(app, g); epic.games.push(g); }
      Object.assign(g, {
        installed: true, viaLegendary: true, needsUpdate: epicDl.needsUpdate(app), installDir: i.install_path, library: path.dirname(i.install_path),
        sizeOnDisk: Number(i.install_size || 0) || g.sizeOnDisk,
        processNames: [...new Set([...g.processNames, ...(i.executable ? [path.basename(i.executable).toLowerCase()] : [])])],
      });
    }
    epicDl.checkUpdates(() => win && win.webContents.send('library-changed'));
  }
  let more = [];
  try { more = await loadMorePlatforms(); } catch { more = []; }
  const others = [...loadPlatforms(prefs.customGames || []), ...more];
  // Jeux GOG possédés mais pas installés (compte GOG connecté dans le launcher)
  if (gog) {
    const have = new Set(others.filter((g) => g.store === 'gog').map((g) => g.platformId));
    let owned = [];
    try { owned = await gog.ownedGames(); } catch (e) { console.warn('GOG : jeux possédés indisponibles :', e.message); }
    for (const o of owned || []) if (!have.has(o.id)) others.push(base('gog', o.id, o.title));
    // Mises à jour GOG : résultat connu tout de suite, vérification en fond (au plus toutes les 6 h par jeu)
    const gogInstalled = others.filter((g) => g.store === 'gog' && g.installed);
    for (const g of gogInstalled) g.needsUpdate = gog.updateFlag(g.platformId);
    gog.checkUpdates(gogInstalled).then((changed) => { if (changed && win) win.webContents.send('library-changed'); }).catch(() => {});
  }
  // Jeux itch.io possédés (compte itch.io connecté) : ceux qui ne sont pas installés s'ajoutent,
  // ceux qui le sont gagnent le studio et l'adresse de leur page
  if (itch) {
    const installed = new Map(others.filter((g) => g.store === 'itch').map((g) => [g.platformId, g]));
    let owned = [];
    try { owned = await itch.ownedGames(() => win && win.webContents.send('library-changed')); } catch (e) { console.warn('itch.io : jeux possédés indisponibles :', e.message); }
    for (const o of owned) {
      const have = installed.get(o.id);
      if (have) { if (!have.developer) have.developer = o.developer; have.itchUrl = o.url; continue; }
      others.push(base('itch', o.id, o.title, { installed: false, developer: o.developer, customCover: o.cover, itchUrl: o.url, browserGame: o.browser }));
    }
  }
  const artCache = readJson('art-cache.json');
  applyArt(others, artCache);

  // Temps de jeu hors Steam : ce que le launcher a mesuré lui-même
  const totals = sessions.totals();
  for (const g of [...epic.games, ...others]) {
    const t = totals[g.key];
    if (!t) continue;
    g.playtime += Math.round(t.seconds / 60);
    g.lastPlayed = Math.max(g.lastPlayed, t.last);
  }

  const all = dedupeStores([...lib.games, ...epic.games, ...others]);
  if (steamError && !all.length) throw new Error(steamError);
  // Jeux renommés : seul le nom affiché change. La clé (collections, temps de jeu, succès…) reste la même
  // et le nom d'origine (originalName) sert à tout ce qui retrouve le jeu par son nom (sauvegardes, recherches).
  const renames = prefs.nameOverrides || {};
  for (const g of all) if (typeof renames[g.key] === 'string' && renames[g.key]) { g.originalName = g.name; g.name = renames[g.key]; g.renamed = true; }
  // Visuels choisis à la main (jaquette, bannière, arrière-plan, logo)
  if (assets) assets.apply(all);
  // Mise à jour disponible pour un jeu marqué « En cours »
  const status = (prefs.local && prefs.local.status) || {};
  for (const g of all) {
    if (g.needsUpdate && status[g.key] === 'playing' && !notifiedUpdates.has(g.key)) {
      notifiedUpdates.add(g.key);
      notify('updates', tr('notif.update', { name: g.name }), g.store === 'steam' ? tr('notif.steamWill') : tr('notif.clickUpdate'), { view: 'game', id: g.key });
    }
  }
  // Succès lus en local : compteur par jeu Steam
  try {
    const sums = gameinfo.achievementSummaries(lib.steamPath, lib.user.accountId, lib.games.filter((g) => g.store === 'steam').map((g) => g.appid));
    for (const g of all) if (g.store === 'steam' && sums[g.appid]) g.ach = sums[g.appid];
  } catch {}
  lib.games = all.sort((a, b) => a.name.localeCompare(b.name, getLang(), { sensitivity: 'base' }));
  lib.platforms = ['steam', 'epic', 'gog', 'ubisoft', 'ea', 'xbox', 'battlenet', 'riot', 'amazon', 'itch', 'custom'].map((s) => ({ id: s, count: all.filter((g) => g.store === s).length }));
  lib.steamError = steamError;
  lib.running = running;
  lib.hasApiKey = !!prefs.apiKey;
  lib.canAutostart = app.isPackaged;
  games = new Map(all.map((g) => [g.key, g]));
  setTimeout(checkDisks, 8000);

  const paths = [...lib.watchPaths];
  if (epic.available) paths.push(path.join(EPIC_DATA, 'Manifests'));
  watch(paths);
  delete lib.watchPaths;
  updateTray();

  // Visuels manquants (GOG, Ubisoft, EA, jeux ajoutés) cherchés en arrière-plan
  // Tags du magasin Steam : noms + tags des jeux hors Steam reliés à une fiche
  tags = tags || new Tags(dataFile('tag-names.json'), dataFile('tags-cache.json'));
  const tagLang = getLang();
  lib.tagKeys = tags.names.map; // noms français : servent à reconnaître les genres
  lib.tagNames = tags.shown(tagLang);
  const missing = tags.apply(all);
  (async () => {
    const count = () => Object.keys(tags.names.map).length + Object.keys(tags.shown(tagLang)).length;
    const before = count();
    await tags.loadNames(tagLang);
    const more = missing.length ? await tags.fetchMissing(missing) : false;
    if ((more || count() !== before) && win) win.webContents.send('library-changed');
  })();
  resolveArt(others, artCache).then((changed) => {
    if (!changed) return;
    writeJson('art-cache.json', artCache);
    if (win) win.webContents.send('library-changed');
  });
  return lib;
}

// Pendant un téléchargement, Steam réécrit sans arrêt ses manifestes et le dossier « downloading » :
// ça ne doit pas relancer toute la synchro. On ne réagit qu'aux jeux ajoutés ou retirés (création ou
// suppression d'un manifeste) et aux changements de bibliothèques ; la fin d'un téléchargement est
// repérée par le relevé des téléchargements (pollDownloads).
const IGNORED_STEAMAPPS = /^(downloading|temp|shadercache|workshop|compatdata|sourcemods)([\\/]|$)/i;
function watch(paths) {
  watchers.forEach((w) => w.close());
  watchers = [];
  let timer;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => win && win.webContents.send('library-changed'), 1500); };
  for (const p of paths) {
    const steamapps = /[\\/]steamapps$/i.test(p);
    const userConfig = /[\\/]userdata[\\/]\d+[\\/]config$/i.test(p);
    try {
      const w = fs.watch(p, (ev, name) => {
        // Steam écrit sans arrêt dans userdata/<id>/config : seuls le temps de jeu (localconfig.vdf)
        // et les collections (cloudstorage) intéressent la bibliothèque.
        if (userConfig && !/^(localconfig\.vdf|cloudstorage)([\\/]|$)/i.test(String(name || ''))) return;
        if (steamapps) {
          const f = String(name || '');
          if (IGNORED_STEAMAPPS.test(f)) return;
          if (/^appmanifest_\d+\.acf$/i.test(f) && ev === 'change') return;
        }
        later();
      });
      // Disque débranché ou dossier supprimé : sans cet écouteur, l'erreur ferait tomber le launcher
      w.on('error', () => { try { w.close(); } catch { /* déjà fermé */ } });
      watchers.push(w);
    } catch { /* dossier absent */ }
  }
}

// ---------- Jeux en cours + sessions ----------
function listProcesses(filter) {
  return new Promise((resolve) => {
    const args = ['/fo', 'csv', '/nh', ...(filter ? ['/fi', `IMAGENAME eq ${filter}`] : [])];
    execFile('tasklist', args, { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      if (err) return resolve(new Set());
      resolve(new Set(out.split(/\r?\n/).map((l) => (l.match(/^"([^"]+)"/) || [])[1]).filter(Boolean).map((s) => s.toLowerCase())));
    });
  });
}
// Lequel de ces exécutables tourne ? Relevé toutes les 5 s : tasklist coûte ~100 ms de CPU à chaque
// fois, qprocess ~20 ms. Mais qprocess coupe les noms longs à 12 caractères (« fortniteclie... ») :
// il sert de premier tri, et tasklist, limité aux noms coupés qui correspondent, confirme le nom exact.
function qprocessNames() {
  return new Promise((resolve) => {
    execFile('qprocess', ['*'], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      if (err) return resolve(null);
      const names = out.split(/\r?\n/).map((l) => (l.match(/\s\d+\s+\d+\s+(\S.*?)\s*$/) || [])[1]).filter(Boolean).map((s) => s.toLowerCase());
      resolve(names.length ? names : null);
    });
  });
}
async function runningAmong(wanted) {
  const q = await qprocessNames();
  if (!q) return listProcesses(); // qprocess absent ou illisible : relevé complet comme avant
  const found = new Set();
  const prefixes = new Set();
  for (const n of q) {
    if (!n.endsWith('...')) { if (wanted.has(n)) found.add(n); continue; }
    const pre = n.slice(0, -3);
    for (const w of wanted) if (w.length > pre.length && w.startsWith(pre)) { prefixes.add(pre); break; }
  }
  for (const set of await Promise.all([...prefixes].map((pre) => listProcesses(pre + '*')))) for (const n of set) if (wanted.has(n)) found.add(n);
  return found;
}

// Un relevé à la fois : si tasklist est lent, le suivant attend au lieu de s'empiler.
let polling = false;
async function pollRunningSafe() {
  if (polling) return;
  polling = true;
  try { await pollRunning(); } catch (e) { console.warn('Relevé des jeux lancés :', e.message); } finally { polling = false; }
}

let lastPoll = 0;
async function pollRunning() {
  // Long trou entre deux relevés : le PC était en veille. Le temps passé en veille n'est pas du jeu, donc
  // le compteur de partie, le rappel de pause et la mesure des performances repartent de zéro.
  const slept = lastPoll && Date.now() - lastPoll > extras.SLEEP_GAP * 1000;
  lastPoll = Date.now();
  if (slept) {
    for (const k of Object.keys(runStart)) {
      delete runStart[k]; delete pauseShown[k];
      if (perf) perf.stop(k, (games.get(k) || {}).name || k);
    }
  }
  const now = [];
  const watched = [...games.values()].filter((g) => g.store !== 'steam' && g.installed && g.processNames && g.processNames.length);
  // Registre Steam et liste des processus lus en même temps, sans bloquer l'interface
  const [steamId, procs] = await Promise.all([regDwordAsync('RunningAppID'), watched.length ? runningAmong(new Set(watched.flatMap((g) => g.processNames))) : null]);
  if (steamId) now.push(String(steamId));
  if (procs) for (const g of watched) if (g.processNames.some((p) => procs.has(p))) now.push(g.key);
  const names = Object.fromEntries(now.map((k) => [k, (games.get(k) || {}).name || k]));
  sessions.tick(now, names);

  for (const k of now) if (!runStart[k]) { runStart[k] = Date.now(); pauseShown[k] = 0; if (perf) perf.start(k, (games.get(k) || {}).processNames || []); }
  for (const k of Object.keys(runStart)) if (!now.includes(k)) {
    delete runStart[k]; delete pauseShown[k];
    const done = perf && perf.stop(k, (games.get(k) || {}).name || k);
    if (done && win) win.webContents.send('perf-saved', k);
  }
  checkPause();
  const prev = running;
  running = now;
  if (prev.join('|') === now.join('|')) return;
  syncCrosshair();
  if (win) win.webContents.send('running-changed', now);
  const stopped = prev.filter((k) => !now.includes(k));
  // Une partie hors Steam vient de finir : on rafraîchit pour afficher le nouveau temps de jeu
  if (win && stopped.some((k) => k.includes(':'))) win.webContents.send('library-changed');

  // Statut Discord : le premier jeu en cours (phrases qui tournent), sinon la navigation dans le launcher
  if (presence) presence.setGame(now.find((k) => games.has(k)) || null);

  // Sauvegarde automatique des sauvegardes à la fin d'une partie
  if (settings().autoBackup) {
    for (const k of stopped) {
      const sg = games.get(k);
      if (!sg) continue;
      saves.backup(sg, [...games.values()], lib && lib.user.accountId, 'fin de partie')
        .then(() => win && win.webContents.send('saves-changed', k))
        .catch(() => { /* jeu absent de la base ou sans sauvegarde locale */ });
    }
  }
}

let lastDownloads = [];
let lastSig = '';
// Vitesse Steam : Steam n'écrit que les octets reçus, on la calcule d'un relevé à l'autre (moyenne lissée)
const steamRate = new Map(); // key -> { bytes, t, speed }
function withSteamSpeed(list) {
  const now = Date.now();
  for (const d of list) {
    const prev = steamRate.get(d.key);
    let speed = 0;
    if (prev && d.phase === 'downloading' && d.bytes >= prev.bytes && now > prev.t) {
      const inst = ((d.bytes - prev.bytes) * 1000) / (now - prev.t);
      speed = d.bytes === prev.bytes ? prev.speed * 0.6 : prev.speed ? prev.speed * 0.6 + inst * 0.4 : inst;
      if (speed < 1024) speed = 0;
    }
    // Les octets ne bougent pas entre deux écritures du manifeste : on garde l'ancien point de départ
    steamRate.set(d.key, prev && d.bytes === prev.bytes ? { ...prev, speed } : { bytes: d.bytes, t: now, speed });
    d.speed = d.phase === 'downloading' ? Math.round(speed) : 0;
  }
  for (const k of steamRate.keys()) if (!list.some((d) => d.key === k)) steamRate.delete(k);
  return list;
}
const allDownloads = () => [...(lib && lib.steamPath ? withSteamSpeed(extras.steamDownloads(lib.steamPath)) : []), ...(gog ? gog.list() : []), ...(epicDl ? epicDl.list() : [])];
let dlSkipped = 0;
function pollDownloads(force) {
  if (!win) return;
  // Fenêtre cachée ou réduite, et rien ne télécharge : un relevé sur quatre suffit (12 s au lieu de 3).
  // Chaque relevé relit le dossier de chaque bibliothèque Steam.
  const away = !win.isVisible() || win.isMinimized();
  if (force !== true && away && !lastDownloads.some((d) => d.active) && ++dlSkipped % 4) return;
  const list = allDownloads();
  const sig = JSON.stringify(list);
  if (sig === lastSig) return;
  // Un téléchargement Steam vraiment commencé qui disparaît de la liste : il est fini (GOG et Epic préviennent eux-mêmes)
  const gone = lastDownloads.filter((d) => d.store === 'steam' && d.phase !== 'scheduled' && !list.some((x) => x.key === d.key));
  // … sauf s'il a été annulé, ou si son disque a été débranché : on vérifie que le jeu est bien installé
  const finished = gone.filter((d) => lib && extras.steamInstalled(lib.steamPath, d.key));
  for (const d of finished) notify('downloads', tr('dl.ready', { name: d.name }), d.kind === 'update' ? tr('notif.updateDone') : tr('notif.downloadDone'), { view: 'game', id: d.key });
  if (gone.length) win.webContents.send('library-changed');
  lastDownloads = list;
  lastSig = sig;
  win.webContents.send('downloads', list);
}

// ---------- Veille en arrière-plan : promos de la liste de souhaits, amis ----------
const notifiedUpdates = new Set();
const normName = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
function ownsByName(name) { const n = normName(name); return [...games.values()].some((g) => normName(g.originalName || g.name) === n); }
async function checkEpicFree() {
  try {
    const list = (await gameinfo.epicFree()).filter((x) => x.now && !ownsByName(x.name));
    const p = readPrefs();
    const seen = new Set(p.seenEpicFree || []);
    const fresh = list.filter((x) => !seen.has(x.id));
    p.seenEpicFree = [...new Set([...seen, ...list.map((x) => x.id)])].slice(-60);
    writePrefs(p);
    if (fresh.length) notify('promos', fresh.length === 1 ? tr('notif.epicFree', { name: fresh[0].name }) : tr('notif.epicFreeN', { n: fresh.length }), fresh.length === 1 ? tr('notif.epicFreeHint') : fresh.map((x) => x.name).join(' · '), { view: 'wishlist' });
  } catch { /* hors ligne */ }
}
async function checkPromos() {
  checkEpicFree();
  if (!lib || !lib.user.id64) return;
  try {
    const w = await extras.wishlist(lib.user.id64);
    if (!w.list) return;
    const p = readPrefs();
    const seen = p.seenDiscounts || {};
    const fresh = w.list.filter((x) => x.discount > 0 && (seen[x.appid] || 0) < x.discount);
    p.seenDiscounts = Object.fromEntries(w.list.filter((x) => x.discount > 0).map((x) => [x.appid, x.discount]));
    writePrefs(p);
    if (fresh.length === 1) notify('promos', tr('notif.onSale', { name: fresh[0].name }), `−${tr('size.pct', { n: fresh[0].discount })} · ${fresh[0].price}`, { view: 'wishlist' });
    else if (fresh.length > 1) notify('promos', tr('notif.onSaleN', { n: fresh.length }), fresh.slice(0, 3).map((x) => `${x.name} −${tr('size.pct', { n: x.discount })}`).join(' · '), { view: 'wishlist' });
  } catch { /* hors ligne */ }
}
let friendGames = null;
async function checkFriends() {
  const key = readPrefs().apiKey;
  if (!key || !lib || !lib.user.id64) return;
  try {
    const f = await extras.friends(key, lib.user.id64);
    if (!f.list) return;
    const nowGames = Object.fromEntries(f.list.map((p) => [p.id, p.gameId]));
    if (friendGames) {
      for (const p of f.list) {
        if (!p.gameId || friendGames[p.id] === p.gameId) continue;
        const g = games.get(p.gameId);
        if (g) notify('friends', tr('notif.friendPlays', { friend: p.name, game: g.name }), tr('notif.youHaveIt'), { view: 'game', id: g.key });
      }
    }
    friendGames = nowGames;
  } catch { /* hors ligne */ }
}

// ---------- Actions ----------
// Options de lancement par jeu : arguments, applis à ouvrir avant, applis à fermer avant.
const launchOpts = (key) => (readPrefs().launchOpts || {})[key] || {};
function beforeLaunch(key) {
  const o = launchOpts(key);
  for (const proc of o.close || []) {
    if (PROC_RE.test(proc)) execFile('taskkill', ['/IM', proc], { windowsHide: true }, () => {});
  }
  for (const exe of o.open || []) {
    if (isProgram(exe) && fs.existsSync(exe)) startFile(exe, '', path.dirname(exe), () => {});
  }
  return o.args || '';
}

// Démarre un programme selon son type :
// - .exe : directement, avec ses arguments ;
// - .lnk / .url : comme un double-clic dans l'Explorateur (le raccourci porte ses propres arguments) ;
// - .bat / .cmd : via cmd.exe (Node refuse de les lancer directement depuis la version 20.12).
function startFile(file, argStr, cwd, onError) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.lnk' || ext === '.url') {
    shell.openPath(file).then((err) => { if (err) onError(err); });
    return;
  }
  const args = String(argStr || '').trim().match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  try {
    let child;
    if (ext === '.bat' || ext === '.cmd') {
      // Les caractères spéciaux de cmd.exe dans les arguments pourraient enchaîner d'autres commandes.
      if (/[&|<>^%]/.test(argStr || '') || /["%]/.test(file)) { onError(tr('err.badArgs')); return; }
      const line = `/d /s /c ""${file}"${args.length ? ' ' + args.join(' ') : ''}"`;
      child = spawn('cmd.exe', [line], { cwd, detached: true, stdio: 'ignore', windowsVerbatimArguments: true });
    } else {
      child = spawn(file, args.map((a) => a.replace(/^"|"$/g, '')), { cwd, detached: true, stdio: 'ignore' });
    }
    child.on('error', (e) => onError(e.message));
    child.unref();
  } catch (e) { onError(e.message); }
}

function launchExe(g, extra = '') {
  startFile(g.exe, `${g.args || g.launchParam || ''} ${extra}`, g.workingDir || path.dirname(g.exe),
    () => win && win.webContents.send('toast', tr('err.launch', { name: g.name })));
}

function action(key, kind) {
  const g = games.get(String(key));
  if (!g) return;
  const open = (uri) => shell.openExternal(uri);
  const search = (site) => open(site + encodeURIComponent(g.originalName || g.name));
  const extra = kind === 'play' ? beforeLaunch(g.key) : '';
  switch (g.store) {
    case 'epic':
      // Installés par le launcher (Legendary) : lancement et désinstallation sans le Epic Games Launcher
      if (g.viaLegendary && kind === 'play' && g.needsUpdate) return epicDl.enqueue(g.appName, g.name, { update: true }).catch((e) => ({ error: e.message }));
      if (g.viaLegendary && kind === 'play') return epicDl.launch(g.appName);
      if (g.viaLegendary && kind === 'uninstall') return epicDl.uninstall(g.appName).then(() => { if (win) win.webContents.send('library-changed'); return { ok: true }; }).catch((e) => ({ error: e.message }));
      if (kind === 'play') return open(epicUri(g, 'launch'));
      if (kind === 'install-egl') return open(epicUri(g, 'install'));
      if (kind === 'install' && epicDl) {
        if (!epicDl.user()) return { needLogin: true };
        return epicDl.enqueue(g.appName, g.name).catch((e) => ({ error: e.message, needLogin: e.code === 'nologin' }));
      }
      if (kind === 'install') return open(epicUri(g, 'install'));
      if (kind === 'store') return search('https://store.epicgames.com/browse?q=');
      return open('com.epicgames.launcher://store/library');
    case 'gog':
      // Mise à jour disponible : le bouton « Mettre à jour » réinstalle par-dessus avec le dernier installateur
      if (kind === 'play' && g.needsUpdate && gog && gog.auth) {
        return gog.enqueue(g.platformId, g.originalName || g.name, { installDir: g.installDir }).catch((e) => ({ error: e.message }));
      }
      if (kind === 'play' && g.exe) return launchExe(g, extra);
      if (kind === 'store') return search(`https://www.gog.com/${getLang()}/games?query=`);
      if (kind === 'uninstall' && gog) {
        return gog.uninstall(g.installDir, g.platformId).then(() => { if (win) win.webContents.send('library-changed'); return { ok: true }; }).catch((e) => ({ error: e.message }));
      }
      // Installation directe, sans GOG Galaxy, quand le compte GOG est connecté
      if (kind === 'install' && gog) {
        if (!gog.auth) return { needLogin: true };
        return gog.enqueue(g.platformId, g.originalName || g.name).catch((e) => ({ error: e.message, needLogin: e.code === 'nologin' }));
      }
      return open(`goggalaxy://openGameView/${g.platformId}`);
    case 'ubisoft':
      if (kind === 'store') return search(`https://store.ubisoft.com/${getLang() === 'fr' ? 'fr' : 'us'}/search?q=`);
      return open(`uplay://launch/${g.platformId}/0`);
    case 'ea':
      if (kind === 'store') return search(`https://www.ea.com/${getLang() === 'fr' ? 'fr-fr/' : ''}games/library?q=`);
      return open(`origin2://game/launch?offerIds=${encodeURIComponent(g.platformId)}`);
    case 'xbox':
      if (kind === 'store') return open(g.storeId ? `ms-windows-store://pdp/?productid=${g.storeId}` : `ms-windows-store://search/?query=${encodeURIComponent(g.originalName || g.name)}`);
      if (kind === 'play') return spawn('explorer.exe', ['shell:AppsFolder\\' + g.aumid], { detached: true, stdio: 'ignore' }).unref();
      return open('xbox://');
    case 'battlenet':
      if (kind === 'play' && g.bnetExe && g.bnetCode) return spawn(g.bnetExe, [`--exec=launch ${g.bnetCode}`], { detached: true, stdio: 'ignore' }).unref();
      if (kind === 'store') return search(`https://shop.battle.net/${getLang() === 'fr' ? 'fr-fr' : 'en-us'}/search?q=`);
      return open(g.bnetCode ? `battlenet://${g.bnetCode}` : 'battlenet://');
    case 'riot':
      if (g.riotClient && (kind === 'play' || kind === 'install')) return spawn(g.riotClient, [`--launch-product=${g.platformId}`, '--launch-patchline=live'], { detached: true, stdio: 'ignore' }).unref();
      return open(`https://www.riotgames.com/${getLang()}`);
    case 'amazon':
      if (kind === 'store') return search('https://gaming.amazon.com/search?q=');
      return open(kind === 'play' ? `amazon-games://play/${g.platformId}` : 'amazon-games://');
    case 'itch':
      if (kind === 'play' && g.exe) return launchExe(g, extra);
      if (kind === 'store') return g.itchUrl ? open(g.itchUrl) : search('https://itch.io/search?q=');
      // Pas installé : l'app itch l'installe ; sans elle, on ouvre la page du jeu (téléchargement ou jeu en ligne)
      if (!g.installed && !itchAppInstalled() && g.itchUrl) return open(g.itchUrl);
      return open(`itch://games/${g.platformId}`);
    case 'custom':
      if (kind === 'play') return launchExe(g, extra);
      return undefined;
    default: {
      const id = Number(g.appid);
      // Avec des arguments, Steam les transmet via steam://run/<id>//<args>/
      const play = extra ? `steam://run/${id}//${encodeURIComponent(extra)}/` : `steam://rungameid/${id}`;
      const uris = { play, install: `steam://install/${id}`, uninstall: `steam://uninstall/${id}`, store: `steam://store/${id}`, details: `steam://nav/games/details/${id}` };
      if (uris[kind]) open(uris[kind]);
    }
  }
}

// ---------- Fenêtre, barre des tâches, raccourci ----------
// Logo « Pile de jaquettes » : variantes dessinées pour 16 et 32 px (tray.png + tray@2x.png)
const ASSETS = path.join(__dirname, '..', 'assets');
function trayIcon() {
  const img = nativeImage.createFromPath(path.join(ASSETS, 'tray.png'));
  const hi = nativeImage.createFromPath(path.join(ASSETS, 'tray@2x.png'));
  if (!hi.isEmpty()) img.addRepresentation({ scaleFactor: 2, buffer: hi.toPNG() });
  return img;
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function updateTray() {
  if (!tray) return;
  const recent = [...games.values()].filter((g) => g.installed && g.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 5);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: tr('tray.open'), click: showWindow },
    { type: 'separator' },
    ...(recent.length ? [{ label: tr('tray.play'), enabled: false }, ...recent.map((g) => ({ label: g.name, click: () => action(g.key, 'play') })), { type: 'separator' }] : []),
    ...(themes && themes.active().id !== 'graphite' ? [{ label: tr('tray.resetTheme'), click: resetTheme }, { type: 'separator' }] : []),
    { label: tr('tray.quit'), click: () => { quitting = true; app.quit(); } },
  ]));
}

// ---------- Fenêtre : sombre par défaut ; un thème peut demander le clair et une matière Windows 11 ----------
// Windows 11 22H2+ : la matière n'apparaît que si la fenêtre est CRÉÉE avec (l'activer ensuite ne fait rien).
// On la crée donc toujours avec Mica ; les thèmes normaux gardent un fond plein par-dessus.
const MATERIAL_OK = process.platform === 'win32' && Number(String(process.getSystemVersion()).split('.')[2] || 0) >= 22621;
function applyTheme() {
  const t = themes ? themes.active() : { colorScheme: 'dark', windowMaterial: 'none' };
  const light = t.colorScheme === 'light';
  const material = t.windowMaterial || 'none';
  // La matière (Mica…) teinte selon le mode clair/sombre de l'application
  nativeTheme.themeSource = material !== 'none' && light ? 'light' : 'dark';
  if (win && !win.isDestroyed()) {
    // Mica ne se voit qu'à travers une fenêtre transparente ; sinon le fond sombre habituel le recouvre
    if (MATERIAL_OK && material !== 'none') { try { win.setBackgroundMaterial(material); } catch { /* matière refusée */ } }
    win.setBackgroundColor(material !== 'none' ? '#00000000' : '#111113');
    try { win.setTitleBarOverlay({ color: '#00000000', symbolColor: light ? '#1f1f1f' : '#a1a1a6', height: 36 }); } catch { /* fenêtre sans barre personnalisée */ }
  }
}

// ---------- Thèmes de la communauté ----------
// Sans échec : CLRE-Launcher.exe --safe-mode démarre avec le thème par défaut, sans toucher au choix enregistré.
let themes = null;
// Catalogue par défaut : index.json du dépôt public des thèmes (modifiable dans les réglages)
const THEME_CATALOG = 'https://raw.githubusercontent.com/jclementc/clre-themes/main/index.json';
function resetTheme() {
  if (!themes) return;
  themes.reset();
  themes.watch();
  applyTheme();
  if (win && !win.isDestroyed()) win.webContents.reload();
  updateTray();
}

// ---------- Infos en jeu ----------
const overlay = new Overlay();
const runStart = {};
let perf = null;
let presence = null;
let tags = null;
let rarity = null;
const pauseShown = {};
function overlayInfo(message) {
  const k = running.find((x) => games.has(x));
  const g = k ? games.get(k) : null;
  return { game: g ? g.name : '', start: g ? runStart[k] || Date.now() : Date.now(), message: message || '' };
}
function checkPause() {
  const st = settings().overlay;
  if (!st.enabled || !st.pauseMin) return;
  for (const k of running) {
    const mins = Math.floor((Date.now() - (runStart[k] || Date.now())) / 60000);
    const step = Math.floor(mins / st.pauseMin);
    if (step >= 1 && (pauseShown[k] || 0) < step) {
      pauseShown[k] = step;
      overlay.show(overlayInfo(tr('notif.pause', { time: fmtMin(mins) })), 12000);
    }
  }
}

// ---------- Réticule ----------
const crosshair = new Crosshair();
let crossManual = false; // affiché à la main hors d'un jeu reconnu
function syncCrosshair() {
  const c = settings().crosshair;
  const want = c.enabled && (crossManual || running.some((k) => c.games[k]));
  // Exécutables du jeu en cours (jeux hors Steam), pour centrer sur sa fenêtre
  const k = running.find((x) => c.games[x]) || running.find((x) => games.has(x));
  const names = (k && (games.get(k) || {}).processNames) || [];
  if (want) { if (crosshair.visible) crosshair.update(c.style); else crosshair.show(c.style, names); } else crosshair.hide();
}
// Ctrl + Alt + X : dans un jeu, allume ou éteint le réticule et retient le choix pour ce jeu ;
// hors jeu, l'affiche ou le cache simplement.
function toggleCrosshair() {
  const k = running.find((x) => games.has(x));
  if (!k) { crossManual = !crosshair.visible; syncCrosshair(); return; }
  const p = readPrefs();
  const c = settings().crosshair;
  const list = { ...c.games };
  const on = !crosshair.visible;
  if (on) list[k] = true; else delete list[k];
  crossManual = false;
  p.settings = { ...(p.settings || {}), crosshair: { ...((p.settings || {}).crosshair || {}), games: list } };
  writePrefs(p);
  syncCrosshair();
  if (win) win.webContents.send('crosshair-games', list);
}

// ---------- Récaps prêts (semaine, mois, année) ----------
function periodIds(d = new Date()) {
  const day = (d.getDay() + 6) % 7; // lundi = 0
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
  return { week: monday.toISOString().slice(0, 10), month: `${d.getFullYear()}-${d.getMonth() + 1}`, year: String(d.getFullYear()), monday };
}
function checkRecaps() {
  try {
    const p = readPrefs();
    const seen = p.recapSeen || {};
    const ids = periodIds();
    const d = new Date();
    const prev = {
      week: [ids.monday.getTime() / 1000 - 7 * 86400, ids.monday.getTime() / 1000],
      month: [new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime() / 1000, new Date(d.getFullYear(), d.getMonth(), 1).getTime() / 1000],
      year: [new Date(d.getFullYear() - 1, 0, 1).getTime() / 1000, new Date(d.getFullYear(), 0, 1).getTime() / 1000],
    };
    const label = { week: tr('story.ofWeek'), month: tr('story.ofMonth'), year: tr('story.ofYear') };
    let ready = null;
    for (const k of ['year', 'month', 'week']) {
      if (seen[k] === ids[k]) continue;
      const first = !seen[k];
      seen[k] = ids[k];
      if (first || ready) continue; // pas de notification au tout premier lancement
      const [from, to] = prev[k];
      const secs = sessions.list.filter((x) => x.end > from && x.start < to).reduce((a, x) => a + Math.min(x.end, to) - Math.max(x.start, from), 0);
      if (secs < 600) continue;
      const mins = Math.round(secs / 60);
      ready = [tr('notif.recapReady', { period: label[k] }), tr('notif.recapBody', { time: fmtMin(mins) }), { view: 'recap', story: k, offset: -1 }];
    }
    // Enregistré avant de prévenir : notify() écrit aussi dans prefs.json (boîte de notifications)
    p.recapSeen = seen;
    writePrefs(p);
    if (ready) notify('recaps', ...ready);
  } catch { /* rien */ }
}

// ---------- Disque presque plein ----------
function checkDisks() {
  try {
    const p = readPrefs();
    const last = p.diskAlerts || {};
    const alerts = [];
    const DAY = 86400000;
    for (const d of extras.disks([...games.values()])) {
      if (!d.total) continue;
      const low = d.free < 0.08 * d.total || d.free < 25e9;
      if (!low || (last[d.root] || 0) > Date.now() - DAY) continue;
      last[d.root] = Date.now();
      const old = [...games.values()].filter((g) => g.installed && g.sizeOnDisk && g.installDir && g.installDir.toUpperCase().startsWith(d.root) && (!g.lastPlayed || g.lastPlayed < Date.now() / 1000 - 180 * 86400));
      const gb = Math.round(old.reduce((s2, g) => s2 + g.sizeOnDisk, 0) / 1e9);
      alerts.push([tr('notif.diskLow', { disk: d.root.replace(/[\\/]+$/, '') }), `${tr('notif.diskFree', { size: Math.round(d.free / 1e9) })}${gb ? ` · ${tr('notif.diskOld', { gb, n: old.length })}` : ''}`, { view: 'storage' }]);
    }
    if (!alerts.length) return;
    p.diskAlerts = last;
    writePrefs(p); // avant notify(), qui écrit aussi dans prefs.json
    for (const a of alerts) notify('storage', ...a);
  } catch { /* rien */ }
}

function applySystem() {
  const s = system();
  globalShortcut.unregisterAll();
  if (s.shortcut) globalShortcut.register('Control+Alt+L', () => (win && win.isVisible() && win.isFocused() ? win.hide() : showWindow()));
  const st = settings();
  if (st.overlay.enabled) globalShortcut.register('Control+Alt+O', () => overlay.toggle(overlayInfo()));
  else overlay.hide();
  if (st.crosshair.enabled) globalShortcut.register('Control+Alt+X', toggleCrosshair);
  syncCrosshair();
  applyTheme();
  if (app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: !!s.autostart, path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--hidden'] });
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    show: !process.argv.includes('--hidden') && !playArg(process.argv),
    backgroundColor: (nativeTheme.themeSource = 'dark', '#111113'),
    ...(MATERIAL_OK ? { backgroundMaterial: 'mica' } : {}),
    icon: path.join(ASSETS, 'icon-256.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#a1a1a6', height: 36 },
    // sandbox : la page tourne dans le bac à sable de Chromium ; le preload n'a besoin que d'ipcRenderer
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Un fichier déposé à côté d'une zone prévue ne doit pas remplacer la page du launcher
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(pathToFileURL(path.join(__dirname, 'renderer')).href)) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  if (presence && !win.isVisible()) presence.visible = false; // lancé réduit dans la barre des tâches
  for (const ev of ['show', 'restore', 'focus']) win.on(ev, () => presence && presence.setVisible(true));
  for (const ev of ['hide', 'minimize']) win.on(ev, () => presence && presence.setVisible(false));
  win.on('close', (e) => {
    if (!quitting && system().closeToTray) { e.preventDefault(); win.hide(); }
  });
  // Fenêtre vraiment fermée (option « garder dans la barre des tâches » décochée) : on quitte.
  // Sans ça, l'app continuait sans fenêtre et le relevé des téléchargements plantait (« Object has been destroyed »).
  win.on('closed', () => { win = null; app.quit(); });
  setInterval(pollRunningSafe, POLL_MS);
  setInterval(pollDownloads, 3000);
}

// Raccourci Bureau : CLRE-Launcher.exe --play=<clé>
const playArg = (argv) => { const a = argv.find((x) => x.startsWith('--play=')); return a ? a.slice(7) : null; };
async function playFromArgs(argv) {
  const key = playArg(argv);
  if (!key) return false;
  if (!games.size) { try { await sync(); } catch { return false; } }
  action(key, 'play');
  const g = games.get(key);
  if (g && win) win.webContents.send('toast', tr('toast.launching', { name: g.name }));
  return true;
}
app.on('second-instance', async (_e, argv) => { if (!(await playFromArgs(argv))) showWindow(); });
app.on('before-quit', () => { quitting = true; });

app.whenReady().then(() => {
  applyLanguage();
  sessions = new extras.Sessions(dataFile('sessions.json'));
  perf = new Perf(dataFile('perf'), () => settings().presentMon);
  rarity = new journal.Rarity(dataFile('ach-global.json'));
  // Export vidéo du récap : la page filme sa propre fenêtre
  // On filme directement la page (capture d'onglet) : pas de capture d'écran de Windows, qui échouait
  // (« Error starting capture ») et qui aurait aussi filmé ce qui passe par-dessus la fenêtre.
  hardenSession(session.defaultSession);
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    // Seule la page du launcher peut se filmer elle-même
    if (win && !win.isDestroyed() && req.frame && req.frame === win.webContents.mainFrame) { cb({ video: req.frame }); return; }
    cb({});
  });
  setTimeout(checkRecaps, 20000);
  setInterval(checkRecaps, 6 * 3600 * 1000);
  saves = new Saves({ dataDir: app.getPath('userData'), documents: app.getPath('documents'), getBackupDir: () => settings().backupDir, getSteamPath: () => lib && lib.steamPath });
  const coversDir = dataFile('covers');
  itch = new ItchAccount({ dataDir: app.getPath('userData'), cacheFile: dataFile('itch-owned.json') });
  assets = new Assets({ dir: coversDir, readPrefs, writePrefs });
  sgdb = new SteamGridDb({ getKey: () => readPrefs().sgdbKey || '', getNsfw: () => settings().sgdbNsfw, cacheFile: dataFile('sgdb-games.json') });
  gog = new Gog({
    dataDir: app.getPath('userData'),
    getDir: () => settings().gogDir,
    onChange: () => pollDownloads(true),
    onDone: (j) => {
      notify('downloads', tr('notif.installed', { name: j.name }), tr('notif.canPlay'), { view: 'game', id: j.key });
      if (win) win.webContents.send('library-changed');
    },
  });
  epicDl = new EpicDl({
    dataDir: app.getPath('userData'),
    getDir: () => settings().epicDir,
    onChange: () => pollDownloads(true),
    onDone: (j) => {
      notify('downloads', tr('notif.installed', { name: j.name }), tr('notif.canPlay'), { view: 'game', id: j.key });
      if (win) win.webContents.send('library-changed');
    },
  });

  protocol.handle('steamart', (req) => {
    let file;
    try { file = path.normalize(decodeURIComponent(new URL(req.url).pathname.slice(1))); } catch { return new Response('', { status: 400 }); }
    // Uniquement des images, sur un disque local, dans les dossiers d'images de Steam ou les jaquettes du launcher
    const ok = isLocalFile(file) && hasExt(file, IMAGE_EXT)
      && (/[\\/]appcache[\\/]librarycache[\\/]/i.test(file) || /[\\/]760[\\/]remote[\\/]/.test(file) || file.toLowerCase().startsWith(coversDir.toLowerCase() + path.sep));
    if (!ok) return new Response('', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  themes = new Themes({
    builtinDir: path.join(__dirname, 'themes'),
    userDir: dataFile('themes'),
    getPrefs: () => readPrefs().appearance || {},
    setPrefs: (a) => { const p = readPrefs(); p.appearance = a; writePrefs(p); },
    safeMode: process.argv.includes('--safe-mode'),
    materialSupported: MATERIAL_OK,
    fetch: (url, opts) => net.fetch(url, opts),
    catalogUrl: () => { const c = (readPrefs().settings || {}).themeCatalog; return c === undefined || c === null ? THEME_CATALOG : c; },
  });
  // Rechargement à chaud : une modification du dossier du thème actif est appliquée tout de suite
  themes.watch((a) => { applyTheme(); if (win && !win.isDestroyed()) win.webContents.send('theme-changed', a); });
  protocol.handle('clre-theme', (req) => {
    const hit = themes.resolve(req.url);
    if (!hit) return new Response('', { status: 404 });
    // fs lit aussi dans app.asar (thèmes intégrés de l'exe)
    // Fichiers statiques du thème (CSS, images, polices) : lisibles par la page en CORS, sans cookie ni identifiant.
    return fs.promises.readFile(hit.file).then((b) => new Response(b, { headers: { 'content-type': hit.type, 'access-control-allow-origin': '*' } }), () => new Response('', { status: 404 }));
  });
  // Lecture synchrone au chargement de la page : le thème est en place avant le premier affichage.
  ipcMain.on('i18n:boot', (e) => { e.returnValue = { lang: getLang(), locale: i18n.getLocale() }; });
  ipcMain.on('themes:boot', (e) => { try { e.returnValue = themes.active(); } catch { e.returnValue = null; } });
  ipcMain.handle('themes:list', () => ({ themes: themes.list(), active: themes.active(), userDir: themes.userDir }));
  ipcMain.handle('themes:set', (_e, choice) => { const a = themes.set(choice); themes.watch(); applyTheme(); updateTray(); return a; });
  ipcMain.handle('themes:reset', () => { themes.reset(); themes.watch(); applyTheme(); updateTray(); return themes.active(); });
  // Import d'une archive : chemin déposé sur la fenêtre, ou choisi dans une boîte de dialogue
  ipcMain.handle('themes:import', async (_e, file) => {
    if (!file) {
      const res = await pickPath('theme', { title: tr('dialog.importTheme'), filters: [{ name: tr('dialog.themeZip'), extensions: ['zip'] }], properties: ['openFile'] });
      if (res.canceled || !res.filePaths[0]) return null;
      file = res.filePaths[0];
    }
    file = String(file);
    if (path.extname(file).toLowerCase() !== '.zip') throw new Error(tr('theme.needZip'));
    const st = await fs.promises.stat(file);
    if (!st.isFile() || st.size > 20 * 1024 * 1024) throw new Error(tr('err.zipTooBig'));
    return themes.installZip(await fs.promises.readFile(file), { sourceName: path.basename(file, '.zip') });
  });
  // Suppression : le dossier part à la corbeille (récupérable)
  ipcMain.handle('themes:remove', async (_e, id) => {
    const dir = themes.removeDir(String(id));
    await shell.trashItem(dir);
    themes.watch();
    applyTheme();
    updateTray();
    return themes.active();
  });
  ipcMain.handle('themes:catalog', (_e, force) => themes.catalog({ force: !!force }));
  ipcMain.handle('themes:install', async (_e, id) => { const m = await themes.installFromCatalog(String(id)); updateTray(); return m; });
  ipcMain.handle('themes:open-folder', () => shell.openPath(themes.userDir));

  const prefs = () => readPrefs();
  const steamAppId = (key) => { const g = games.get(String(key)); return g ? (g.store === 'steam' ? g.appid : g.steamAppId) : null; };

  // Une seule synchro à la fois : un appel pendant une synchro en cours reçoit le même résultat.
  let syncing = null;
  ipcMain.handle('library', (_e, fresh) => syncing || (syncing = sync(fresh === true).finally(() => { syncing = null; })));
  for (const kind of ['play', 'install', 'uninstall', 'store', 'details']) ipcMain.handle(kind, (_e, key) => action(key, kind));
  ipcMain.handle('open-store-home', () => shell.openExternal('steam://store'));
  ipcMain.handle('open-friends', () => shell.openExternal('steam://open/friends'));
  // Liens web (actus, Epic, HowLongToBeat, sites officiels) et liens steam://.
  // On n'ouvre que https et steam : jamais file:, ms-*, ou un autre protocole qui lancerait un programme.
  ipcMain.handle('open-url', (_e, url) => {
    let u;
    try { u = new URL(String(url)); } catch { return false; }
    if (u.protocol === 'steam:' || (u.protocol === 'https:' && !u.username && !u.password)) { shell.openExternal(u.href); return true; }
    return false;
  });
  ipcMain.handle('open-folder', (_e, key) => {
    const g = games.get(String(key));
    if (g && g.installDir && fs.existsSync(g.installDir)) shell.openPath(g.installDir);
  });
  ipcMain.handle('open-screenshot', (_e, file) => {
    // Une capture Steam, et rien d'autre : openPath lancerait un programme si on lui en donnait un
    if (!isLocalFile(file)) return;
    const f = path.normalize(file);
    if (hasExt(f, IMAGE_EXT) && /[\\/]760[\\/]remote[\\/]/.test(f) && fs.existsSync(f)) shell.openPath(f);
  });

  // Données en plus
  ipcMain.handle('downloads', () => allDownloads());
  // ---------- GOG sans Galaxy ----------
  ipcMain.handle('gog:status', () => gog.status());
  ipcMain.handle('gog:login', async () => { const s = await gog.login(win); if (win) win.webContents.send('library-changed'); return s; });
  ipcMain.handle('gog:login-browser', () => shell.openExternal(gog.authUrl()));
  ipcMain.handle('gog:login-code', async (_e, text) => { const s = await gog.loginWithPasted(text); if (win) win.webContents.send('library-changed'); return s; });
  ipcMain.handle('gog:logout', async () => { const s = await gog.logout(); if (win) win.webContents.send('library-changed'); return s; });
  for (const k of ['pause', 'resume', 'cancel']) ipcMain.handle(`gog:${k}`, (_e, key) => gog[k](String(key)));
  // ---------- Compte itch.io (clé API) ----------
  ipcMain.handle('itch:status', () => itch.status());
  ipcMain.handle('itch:connect', async (_e, key) => { const s = await itch.connect(key); if (win) win.webContents.send('library-changed'); return s; });
  ipcMain.handle('itch:logout', async () => { const s = await itch.logout(); if (win) win.webContents.send('library-changed'); return s; });
  // ---------- Epic sans le Epic Games Launcher ----------
  ipcMain.handle('epic:status', () => epicDl.status());
  ipcMain.handle('epic:login', async () => { const s = await epicDl.login(win); if (win) win.webContents.send('library-changed'); return s; });
  ipcMain.handle('epic:login-browser', () => shell.openExternal(epicDl.authUrl()));
  ipcMain.handle('epic:login-code', async (_e, text) => { await epicDl.ensureBin(); const s = await epicDl.loginWithPasted(text); if (win) win.webContents.send('library-changed'); return s; });
  ipcMain.handle('epic:logout', async () => { const s = await epicDl.logout(); if (win) win.webContents.send('library-changed'); return s; });
  ipcMain.handle('epic:install-egl', (_e, key) => action(key, 'install-egl'));
  for (const k of ['pause', 'resume', 'cancel']) ipcMain.handle(`epic:${k}`, (_e, key) => epicDl[k](String(key)));
  ipcMain.handle('epic:pick-dir', async () => {
    const r = await dialog.showOpenDialog(win, { title: tr('dialog.epicDir'), defaultPath: settings().epicDir, properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled) return null;
    const p = readPrefs();
    p.settings = { ...(p.settings || {}), epicDir: r.filePaths[0] };
    writePrefs(p);
    return r.filePaths[0];
  });
  ipcMain.handle('gog:pick-dir', async () => {
    const r = await dialog.showOpenDialog(win, { title: tr('dialog.gogDir'), defaultPath: settings().gogDir, properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled) return null;
    const p = readPrefs();
    p.settings = { ...(p.settings || {}), gogDir: r.filePaths[0] };
    writePrefs(p);
    return r.filePaths[0];
  });
  ipcMain.handle('sessions', () => sessions.list);
  ipcMain.handle('disks', () => extras.disks([...games.values()]));
  ipcMain.handle('screenshots', (_e, key) => {
    const id = steamAppId(key);
    return lib && lib.steamPath && id ? extras.steamScreenshots(lib.steamPath, lib.user.accountId, id) : [];
  });
  ipcMain.handle('screenshots-all', () => {
    if (!lib || !lib.steamPath) return [];
    return extras.screenshotApps(lib.steamPath, lib.user.accountId).map((appid) => {
      const g = games.get(appid);
      return { key: appid, name: g ? g.name : `App ${appid}`, shots: extras.steamScreenshots(lib.steamPath, lib.user.accountId, appid) };
    }).filter((x) => x.shots.length).sort((a, b) => b.shots[0].time - a.shots[0].time);
  });
  ipcMain.handle('news', async (_e, key) => {
    const id = steamAppId(key);
    if (!id) return { error: 'nosteam' };
    try { return { list: await extras.news(id, 6) }; } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('news-home', async () => {
    const recent = [...games.values()].filter((g) => g.store === 'steam' && g.installed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 10);
    const res = await Promise.allSettled(recent.map((g) => extras.news(g.appid, 3).then((l) => l.map((n) => ({ ...n, key: g.key, game: g.name })))));
    const cutoff = Date.now() / 1000 - 45 * 86400;
    const out = [];
    // Accueil : uniquement les annonces officielles des studios
    for (const r of res) if (r.status === 'fulfilled') { const n = r.value.find((x) => x.date > cutoff && x.official); if (n) out.push(n); }
    return out.sort((a, b) => b.date - a.date).slice(0, 6);
  });
  ipcMain.handle('achievements', async (_e, key) => {
    const id = steamAppId(key);
    const g = games.get(String(key));
    if (!id || !g || g.store !== 'steam') return { error: 'nosteam' };
    // D'abord le cache local de Steam (sans clé), sinon l'API Web si une clé est configurée
    const local = lib.steamPath && lib.user.accountId ? gameinfo.localAchievements(lib.steamPath, lib.user.accountId, id) : null;
    if (local && local.total) {
      const pct = (await gameinfo.globalPercents(id)) || {};
      for (const a of local.list) a.global = pct[a.id] ?? null;
      return local;
    }
    if (!prefs().apiKey) return local ? local : { error: 'nolocal' };
    try { return await extras.achievements(prefs().apiKey, lib.user.id64, id); } catch (e) { return { error: e.message }; }
  });
  let howLong = null;
  presence = new Presence(discord, {
    settings,
    games: () => [...games.values()],
    lib: () => lib,
    local: () => readPrefs().local || {},
    howLong: (key) => { const h = howLong && howLong.db[key]; return h && h.v; },
  });
  ipcMain.on('presence', (_e, ctx) => presence.setBrowse(ctx || {}));
  // Soirées jeu entre amis
  const parties = new Parties(readPrefs, writePrefs, (title, body, ev) => {
    notify('party', title, body, ev.key ? { view: 'game', id: ev.key } : { view: 'party' });
    if (win) win.webContents.send('parties-changed');
  });
  ipcMain.handle('inbox:get', () => readPrefs().inbox || []);
  ipcMain.handle('inbox:clear', () => { const p = readPrefs(); p.inbox = []; writePrefs(p); return true; });
  ipcMain.handle('party:list', () => parties.list());
  ipcMain.handle('party:save', (_e, ev) => parties.save(ev || {}));
  ipcMain.handle('party:remove', (_e, id) => parties.remove(id));
  ipcMain.handle('party:common', async (_e, ids) => {
    try { return await commonGames(readPrefs().apiKey, ids || [], [...games.values()], (lib && lib.tagKeys) || {}); } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('howlong', async (_e, key) => {
    const g = games.get(String(key));
    if (!g) return null;
    howLong = howLong || new gameinfo.HowLong(dataFile('hltb.json'));
    try { return await howLong.get(g.key, g.originalName || g.name); } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('friends', async () => {
    try { return await extras.friends(prefs().apiKey, lib && lib.user.id64); } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('epic-free', async () => {
    try { return (await gameinfo.epicFree()).map((x) => ({ ...x, owned: ownsByName(x.name) })); } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('wishlist', async () => {
    if (!lib || !lib.user.id64) return { error: tr('err.noSteamAccount') };
    try { return await extras.wishlist(lib.user.id64); } catch (e) { return { error: e.message }; }
  });

  // Jeux ajoutés à la main
  ipcMain.handle('pick-exe', async () => {
    const r = await pickPath('exe', { title: tr('dialog.pickGame'), properties: ['openFile'], filters: [{ name: tr('dialog.programs'), extensions: ['exe', 'lnk', 'bat', 'url'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('pick-image', async () => {
    const r = await pickPath('image', { title: tr('dialog.pickCover'), properties: ['openFile'], filters: [{ name: tr('dialog.images'), extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('custom:add', (_e, { name, exe, args, cover } = {}) => {
    if (typeof exe !== 'string' || !path.isAbsolute(exe) || !fs.existsSync(exe)) throw new Error(tr('err.noFile'));
    if (!isProgram(exe)) throw new Error(tr('err.badProgram'));
    args = String(args || '').slice(0, 500);
    const p = readPrefs();
    const id = Date.now().toString(36);
    let coverUrl = '';
    // La jaquette est copiée dans le dossier du launcher : uniquement une image
    if (isLocalFile(cover) && hasExt(cover, IMAGE_EXT) && fs.existsSync(cover)) {
      fs.mkdirSync(coversDir, { recursive: true });
      const dest = path.join(coversDir, id + path.extname(cover).toLowerCase());
      fs.copyFileSync(cover, dest);
      coverUrl = 'steamart://local/' + encodeURIComponent(dest);
    }
    p.customGames = [...(p.customGames || []), { id, name: String(name || path.basename(exe, path.extname(exe))).trim(), exe, args: args || '', cover: coverUrl }];
    writePrefs(p);
    return 'custom:' + id;
  });
  ipcMain.handle('custom:remove', (_e, key) => {
    const id = String(key).replace(/^custom:/, '');
    const p = readPrefs();
    p.customGames = (p.customGames || []).filter((c) => c.id !== id);
    writePrefs(p);
    return true;
  });

  // Réglages
  // ---------- Fiche enrichie, mods, sauvegardes ----------
  ipcMain.handle('store-details', async (_e, key) => {
    const id = steamAppId(key);
    if (!id) return { error: 'nosteam' };
    try { return await store.storeDetails(id); } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('pc-specs', async (_e, key) => {
    const s = await store.pcSpecs();
    const g = games.get(String(key));
    const dir = g && g.installDir ? g.installDir : (lib && lib.steamPath) || 'C:\\';
    return { ...s, freeGb: store.freeGb(path.parse(dir).root) };
  });
  ipcMain.handle('workshop', async (_e, key) => {
    const g = games.get(String(key));
    if (!g || g.store !== 'steam' || !lib.steamPath) return [];
    return workshopMods(lib.steamPath, g.appid);
  });
  ipcMain.handle('open-mod', (_e, id) => { if (/^\d+$/.test(String(id))) shell.openExternal(`https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`); });
  const all = () => [...games.values()];
  ipcMain.handle('saves:find', async (_e, key) => {
    const g = games.get(String(key));
    if (!g) return { known: false };
    try { return { ...(await saves.find(g, all(), lib.user.accountId)), backups: saves.list(g), dir: saves.gameDir(g) }; } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('saves:overview', async () => {
    try {
      const idx = await saves.buildIndex(all());
      return all().filter((g) => idx[g.key] && (g.installed || g.lastPlayed)).map((g) => {
        const b = saves.list(g);
        return { key: g.key, name: g.name, cloud: !!(idx[g.key].cloud && Object.values(idx[g.key].cloud).some(Boolean)), last: b[0] ? b[0].time : 0, count: b.length };
      }).sort((a, b) => b.last - a.last || a.name.localeCompare(b.name, getLang()));
    } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('saves:backup', async (_e, key) => {
    const g = games.get(String(key));
    return saves.backup(g, all(), lib.user.accountId, 'manuel');
  });
  ipcMain.handle('saves:restore', async (_e, key, id) => {
    const g = games.get(String(key));
    if (!/^[\d_-]+$/.test(String(id))) throw new Error(tr('err.badSnapshot'));
    if (running.includes(String(key))) throw new Error(tr('err.closeGame'));
    return saves.restore(g, id);
  });
  ipcMain.handle('saves:open', (_e, key) => {
    const g = games.get(String(key));
    const dir = g ? saves.gameDir(g) : settings().backupDir;
    fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
  });
  ipcMain.handle('pick-folder', async () => {
    const r = await pickPath('folder', { title: tr('dialog.pickFolder'), properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });

  // ---------- Raccourcis, options de lancement, jaquettes ----------
  ipcMain.handle('shortcut:create', (_e, key) => {
    const g = games.get(String(key));
    if (!g) throw new Error(tr('err.noGame'));
    return sys.createShortcut(app, shell, g);
  });
  ipcMain.handle('launch-opts:get', (_e, key) => launchOpts(String(key)));
  ipcMain.handle('launch-opts:set', (_e, key, o) => {
    key = String(key);
    if (!games.has(key)) throw new Error(tr('err.noGame'));
    const p = readPrefs();
    p.launchOpts = p.launchOpts || {};
    const clean = cleanLaunchOpts(o);
    if (!clean.args && !clean.open.length && !clean.close.length) delete p.launchOpts[key]; else p.launchOpts[key] = clean;
    writePrefs(p);
    return true;
  });
  // Visuels personnalisés. `type` : cover | header | hero | logo (voir assets.js)
  const gameKey = (key) => { key = String(key); if (!games.has(key)) throw new Error(tr('err.noGame')); return key; };
  // Renommer un jeu : nom vide (ou identique à l'original) = nom d'origine rétabli
  ipcMain.handle('name:set', (_e, key, name) => {
    const g = games.get(String(key));
    if (!g) throw new Error(tr('err.noGame'));
    const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    const p = readPrefs();
    p.nameOverrides = p.nameOverrides || {};
    if (!clean || clean === (g.originalName || g.name)) delete p.nameOverrides[g.key]; else p.nameOverrides[g.key] = clean;
    if (!Object.keys(p.nameOverrides).length) delete p.nameOverrides;
    writePrefs(p);
    return true;
  });
  // ---------- SteamGridDB : propositions de visuels, remplissage automatique ----------
  const sgdbGame = (key) => games.get(gameKey(key));
  // Teste la clé saisie (pas encore enregistrée) ou, à défaut, celle déjà enregistrée
  ipcMain.handle('sgdb:test', (_e, key) => sgdb.test(typeof key === 'string' ? key.trim() : ''));
  ipcMain.handle('sgdb:search', (_e, term) => sgdb.search(term));
  // Corrige le jeu SteamGridDB associé quand la détection se trompe
  ipcMain.handle('sgdb:set-game', (_e, key, id, name) => {
    if (!Number.isInteger(id)) throw new Error(tr('err.badGame'));
    sgdb.remember(gameKey(key), { id, name: String(name || '').slice(0, 200) });
    return true;
  });
  ipcMain.handle('sgdb:options', (_e, key, type, page) => sgdb.options(sgdbGame(key), type, Math.max(0, Number(page) || 0)));
  ipcMain.handle('sgdb:apply', async (_e, key, type, url) => {
    if (!isSgdbImage(url)) throw new Error(tr('err.badImageHost'));
    await assets.setFromUrl(gameKey(key), type, url);
    return true;
  });
  // L'option la plus populaire pour chaque visuel. Les visuels déjà personnalisés sont conservés.
  ipcMain.handle('sgdb:auto', async (_e, key) => {
    const g = sgdbGame(key);
    const have = (games.get(g.key).artCustom) || {};
    const done = [];
    const missed = [];
    const byPath = {}; // visuels qui partagent la même requête (même catégorie et mêmes filtres) : une seule requête
    for (const type of Object.keys(SGDB_KINDS)) {
      if (have[type]) continue;
      const p = JSON.stringify(SGDB_KINDS[type]); // pas seulement le chemin : la jaquette et la bannière viennent toutes deux de « grids »
      try {
        byPath[p] = byPath[p] || (await sgdb.options(g, type)).items;
        const top = byPath[p][0];
        if (!top) { missed.push(type); continue; }
        await assets.setFromUrl(g.key, type, top.url);
        done.push(type);
      } catch (e) {
        if (!done.length && !missed.length && !byPath[p]) throw e; // clé refusée, hors ligne, jeu introuvable : on le dit
        missed.push(type);
      }
    }
    return { done, missed, skipped: Object.keys(have) };
  });
  ipcMain.handle('assets:types', () => ASSET_TYPES);
  ipcMain.handle('assets:get', (_e, key) => {
    const g = games.get(String(key));
    return { types: ASSET_TYPES, art: g ? g.art : {}, custom: g ? g.artCustom || {} : {} };
  });
  ipcMain.handle('assets:pick', async (_e, key, type) => {
    key = gameKey(key);
    if (!Assets.isType(type)) throw new Error(tr('err.badArt'));
    const r = await pickPath('image', { title: tr('dialog.pickArt', { type: ASSET_TYPES[type].label.toLowerCase() }), properties: ['openFile'], filters: [{ name: tr('dialog.images'), extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }] });
    if (r.canceled) return false;
    assets.setFromPath(key, type, r.filePaths[0]);
    return true;
  });
  ipcMain.handle('assets:reset', (_e, key, type) => assets.reset(gameKey(key), type || undefined));

  // ---------- Récap : export de la carte en image ----------
  // ---------- Magasin Steam ----------
  const ownedAppids = () => [...games.values()].map((g) => Number(g.store === 'steam' ? g.appid : g.steamAppId)).filter(Boolean);
  const favTags = () => {
    const c = new Map();
    for (const g of games.values()) {
      const w = 1 + Math.min(20, (g.playtime || 0) / 120); // les jeux auxquels tu joues comptent plus
      (g.tags || []).slice(0, 6).forEach((t, i) => c.set(t, (c.get(t) || 0) + w * (6 - i)));
    }
    // On écarte les tags trop génériques
    const generic = new Set([492, 19, 21, 4182, 3859, 3871, 4166, 1774, 4191, 597, 113, 7368, 1664, 3839, 4305]);
    return [...c].filter(([t]) => !generic.has(t)).sort((a, b) => b[1] - a[1]).map(([t]) => t).slice(0, 6);
  };
  const wrap = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { return { error: e.message }; } };
  ipcMain.handle('store:featured', wrap(() => storefront.featured()));
  ipcMain.handle('store:search', wrap((_e, opts) => storefront.search(opts || {})));
  ipcMain.handle('store:foryou', wrap(async () => ({ tags: favTags().slice(0, 3), items: await storefront.forYou(favTags(), ownedAppids()) })));
  ipcMain.handle('store:item', wrap(async (_e, appid) => (await storefront.items([appid]))[0] || null));
  ipcMain.handle('store:details', wrap((_e, appid) => store.storeDetails(Number(appid))));
  ipcMain.handle('store:owned', () => ownedAppids());
  ipcMain.handle('store:howlong', wrap(async (_e, appid, name) => {
    howLong = howLong || new gameinfo.HowLong(dataFile('hltb.json'));
    return howLong.get(`steam-store:${appid}`, name);
  }));
  // Achat et liste de souhaits : dans l'appli Steam (le paiement ne passe jamais par le launcher)
  ipcMain.handle('store:open', (_e, appid, kind) => {
    const id = Number(appid);
    if (!id) return false;
    shell.openExternal(kind === 'web' ? `https://store.steampowered.com/app/${id}` : `steam://store/${id}`);
    return true;
  });
  ipcMain.handle('journal', (_e, key) => journal.buildJournal(lib, [...games.values()], sessions.list, key || null));
  ipcMain.handle('showcase', async () => { try { return await rarity.showcase(lib, [...games.values()]); } catch (e) { return { error: e.message }; } });
  ipcMain.handle('ach-period', (_e, from, to) => journal.unlockedAchievements(lib, [...games.values()]).filter((a) => a.t >= from && a.t < to));
  ipcMain.handle('ach-rarity', async (_e, items) => {
    const pct = await rarity.percents([...new Set(items.map((a) => a.appid))]);
    return items.map((a) => ({ ...a, global: (pct[a.appid] || {})[a.id] ?? null }));
  });
  ipcMain.handle('perf', (_e, key) => (perf ? perf.list(key) : []));
  ipcMain.handle('pick-presentmon', async () => {
    const r = await pickPath('presentmon', { title: tr('dialog.pickPresentMon'), properties: ['openFile'], filters: [{ name: 'PresentMon', extensions: ['exe'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  // Teinte dominante d'une image (jaquette) : réduite à 32×32, la teinte la plus présente parmi les pixels colorés
  const tintCache = new Map();
  ipcMain.handle('art-color', async (_e, url) => {
    if (!url || typeof url !== 'string') return null;
    if (tintCache.has(url)) return tintCache.get(url);
    try {
      // Une jaquette : image locale servie par steamart:// ou image d'un CDN en https. Jamais file:// ni http://
      const proto = new URL(url).protocol;
      if (proto !== 'https:' && proto !== 'steamart:') return null;
      const res = await net.fetch(url);
      if (!res.ok || Number(res.headers.get('content-length') || 0) > 20 * 1024 * 1024) return null;
      if (tintCache.size > 800) tintCache.clear();
      const img = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer())).resize({ width: 32, height: 32, quality: 'good' });
      const px = img.toBitmap(); // BGRA
      const bins = Array.from({ length: 24 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
      for (let i = 0; i < px.length; i += 4) {
        const b = px[i], g = px[i + 1], r = px[i + 2];
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const sat = max ? (max - min) / max : 0;
        if (max < 40 || sat < 0.25) continue;
        let h = 0;
        if (max === r) h = ((g - b) / (max - min)) % 6; else if (max === g) h = (b - r) / (max - min) + 2; else h = (r - g) / (max - min) + 4;
        const bin = bins[Math.floor(((h * 60 + 360) % 360) / 15)];
        const w = sat * (max / 255);
        bin.w += w; bin.r += r * w; bin.g += g * w; bin.b += b * w;
      }
      const best = bins.reduce((a, b) => (b.w > a.w ? b : a));
      const out = best.w > 1.5 ? [Math.round(best.r / best.w), Math.round(best.g / best.w), Math.round(best.b / best.w)] : null;
      tintCache.set(url, out);
      return out;
    } catch { return null; }
  });
  ipcMain.handle('save-video', async (_e, buf, name, ext) => {
    ext = ext === 'mp4' ? 'mp4' : 'webm';
    name = safeFileName(name, 'recap');
    // Captures de dev : enregistrement direct dans un dossier, sans boîte de dialogue
    if (process.env.LAUNCHER_SNAP_SAVE && !app.isPackaged) { const f = path.join(process.env.LAUNCHER_SNAP_SAVE, `${name || 'recap'}.${ext}`); fs.writeFileSync(f, Buffer.from(buf)); return f; }
    const res = await dialog.showSaveDialog(win, { title: tr('dialog.saveVideo'), defaultPath: path.join(app.getPath('videos'), `${name || 'recap'}.${ext}`), filters: [{ name: tr('dialog.video'), extensions: [ext] }] });
    if (res.canceled) return null;
    fs.writeFileSync(res.filePath, Buffer.from(buf));
    return res.filePath;
  });
  ipcMain.handle('capture', async (_e, rect, name) => {
    const r = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
    const img = await win.webContents.capturePage(r);
    const res = await dialog.showSaveDialog(win, { title: tr('dialog.saveRecap'), defaultPath: path.join(app.getPath('pictures'), `${safeFileName(name, 'recap')}.png`), filters: [{ name: tr('dialog.png'), extensions: ['png'] }] });
    if (res.canceled) return null;
    fs.writeFileSync(res.filePath, img.toPNG());
    return res.filePath;
  });

  // ---------- Export / import des données du launcher ----------
  ipcMain.handle('data:export', async () => {
    const res = await dialog.showSaveDialog(win, { title: tr('dialog.export'), defaultPath: path.join(app.getPath('documents'), `clre-launcher-${new Date().toISOString().slice(0, 10)}.json`), filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (res.canceled) return null;
    const p = readPrefs();
    const data = { app: 'CLRE-Launcher', version: 1, exportedAt: new Date().toISOString(), local: p.local || {}, customGames: p.customGames || [], launchOpts: p.launchOpts || {}, settings: p.settings || {}, sessions: sessions.list, epicStats: readJson('epic-stats.json') };
    fs.writeFileSync(res.filePath, JSON.stringify(data, null, 2));
    return res.filePath;
  });
  ipcMain.handle('data:import', async () => {
    const res = await pickPath('data', { title: tr('dialog.import'), properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (res.canceled) return null;
    if (fs.statSync(res.filePaths[0]).size > 50 * 1024 * 1024) throw new Error(tr('err.importTooBig'));
    const d = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
    if (!d || d.app !== 'CLRE-Launcher') throw new Error(tr('err.notOurs'));
    // Le fichier peut venir de quelqu'un d'autre : on ne reprend que des entrées bien formées, et les
    // programmes à lancer passent par les mêmes règles que ceux choisis dans le launcher.
    const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
    d.local = obj(d.local);
    d.customGames = (Array.isArray(d.customGames) ? d.customGames : [])
      .filter((c) => c && typeof c.id === 'string' && /^[\w-]{1,40}$/.test(c.id) && isLocalFile(c.exe) && isProgram(c.exe))
      .map((c) => ({ id: c.id, name: String(c.name || path.basename(c.exe, path.extname(c.exe))).slice(0, 200), exe: c.exe, args: String(c.args || '').slice(0, 500), cover: typeof c.cover === 'string' && c.cover.startsWith('steamart://local/') ? c.cover : '' }));
    d.launchOpts = Object.fromEntries(Object.entries(obj(d.launchOpts)).slice(0, 5000).map(([k, v]) => { const c = cleanLaunchOpts(v); return [k, { ...c, open: c.open.filter(isLocalFile) }]; }));
    d.sessions = (Array.isArray(d.sessions) ? d.sessions : [])
      .filter((s) => s && typeof s.key === 'string' && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end >= s.start)
      .map((s) => ({ key: s.key, name: String(s.name || s.key).slice(0, 200), start: s.start, end: s.end }));
    const p = readPrefs();
    const l = p.local || {};
    const il = d.local || {};
    p.local = {
      ...il, ...l,
      status: { ...(il.status || {}), ...(l.status || {}) },
      notes: { ...(il.notes || {}), ...(l.notes || {}) },
      favAdd: [...new Set([...(il.favAdd || []), ...(l.favAdd || [])])],
      hidden: [...new Set([...(il.hidden || []), ...(l.hidden || [])])],
      collections: [...(l.collections || []), ...(il.collections || []).filter((c) => !(l.collections || []).some((x) => x.id === c.id))],
    };
    p.customGames = [...(p.customGames || []), ...(d.customGames || []).filter((c) => !(p.customGames || []).some((x) => x.id === c.id))];
    p.launchOpts = { ...(d.launchOpts || {}), ...(p.launchOpts || {}) };
    writePrefs(p);
    const seen = new Set(sessions.list.map((s) => `${s.key}@${s.start}`));
    sessions.list.push(...(d.sessions || []).filter((s) => s && s.key && !seen.has(`${s.key}@${s.start}`)));
    sessions.list.sort((a, b) => a.start - b.start);
    sessions.save();
    return { sessions: (d.sessions || []).length, file: res.filePaths[0] };
  });

  // ---------- Mise à jour du launcher ----------
  let pendingUpdate = null;
  // L'adresse et l'empreinte du fichier restent ici : le renderer ne peut pas choisir ce qui est téléchargé.
  let checkedUpdate = null;
  let foundUpdate = null; // version proposée dans l'interface (sans l'adresse du fichier)
  const lookForUpdate = async () => {
    try {
      const u = await sys.checkUpdate(settings().updateRepo, app.getVersion());
      const { asset, ...pub } = u;
      if (!u.error) { checkedUpdate = u.available ? asset : null; foundUpdate = u.available ? pub : null; }
      if (win) win.webContents.send('launcher-update', foundUpdate);
      return pub;
    } catch (e) { return { error: e.message }; }
  };
  // Au démarrage, puis deux fois par jour (le launcher peut rester ouvert longtemps dans la barre des tâches).
  // Une seule notification par version ; le bouton « Mettre à jour » reste, lui, dans la barre du haut.
  const autoUpdateCheck = async () => {
    if (!settings().autoUpdate) return;
    const u = await lookForUpdate();
    const p = readPrefs();
    if (u.error || !u.available || p.seenUpdate === u.latest) return;
    p.seenUpdate = u.latest;
    writePrefs(p);
    notify('launcher', tr('notif.newVersion', { version: u.latest.replace(/^v/i, '') }), tr('notif.newVersionHint'), { view: 'launcher-update' });
  };
  setTimeout(autoUpdateCheck, 12000);
  setInterval(autoUpdateCheck, 12 * 3600 * 1000);
  ipcMain.handle('update:check', lookForUpdate);
  ipcMain.handle('update:found', () => foundUpdate);
  ipcMain.handle('update:download', async () => {
    if (!app.isPackaged) throw new Error(tr('err.exeOnly'));
    if (!checkedUpdate) throw new Error(tr('err.checkFirst'));
    const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    pendingUpdate = { tmp: await sys.downloadUpdate(checkedUpdate, exe), exe };
    return true;
  });
  ipcMain.handle('update:install', () => {
    if (!pendingUpdate) throw new Error(tr('err.noUpdate'));
    sys.installUpdate(pendingUpdate.tmp, pendingUpdate.exe);
    quitting = true;
    app.quit();
  });
  ipcMain.handle('app-version', () => app.getVersion());

  ipcMain.handle('prefs:get', () => {
    const p = readPrefs();
    return { steamId: p.steamId, apiKey: p.apiKey ? '••••' + p.apiKey.slice(-4) : '', hasApiKey: !!p.apiKey, sgdbKey: p.sgdbKey ? '••••' + p.sgdbKey.slice(-4) : '', hasSgdbKey: !!p.sgdbKey, system: system(), settings: settings(), canAutostart: app.isPackaged };
  });
  ipcMain.handle('prefs:set', (_e, patch) => {
    const p = readPrefs();
    for (const [k, v] of Object.entries(patch && typeof patch === 'object' ? patch : {})) {
      if ((k === 'system' || k === 'settings') && (!v || typeof v !== 'object' || Array.isArray(v))) continue;
      if ((k === 'apiKey' || k === 'steamId' || k === 'sgdbKey') && v !== null && typeof v !== 'string') continue;
      if (k === 'system') { p.system = { ...system(), ...v }; continue; }
      if (k === 'settings') { p.settings = { ...(p.settings || {}), ...v, notify: { ...((p.settings || {}).notify || {}), ...(v.notify || {}) }, overlay: { ...((p.settings || {}).overlay || {}), ...(v.overlay || {}) }, crosshair: { ...((p.settings || {}).crosshair || {}), ...(v.crosshair || {}) } }; continue; }
      if (!['apiKey', 'steamId', 'sgdbKey'].includes(k)) continue;
      if (v === null || v === '') delete p[k]; else p[k] = v;
    }
    writePrefs(p);
    // Nouvelle langue : menu de la barre des tâches refait et page rechargée
    const reload = applyLanguage();
    if (reload) { updateTray(); setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.reload(); }, 50); }
    applySystem();
    if (presence) presence.push(true);
    return { reload };
  });
  ipcMain.handle('local:get', () => readPrefs().local || {});
  ipcMain.handle('local:set', (_e, local) => { const p = readPrefs(); p.local = local; writePrefs(p); return true; });
  ipcMain.handle('fullscreen', (_e, on) => { if (win) win.setFullScreen(on === undefined ? !win.isFullScreen() : !!on); return win && win.isFullScreen(); });

  createWindow();
  tray = new Tray(trayIcon());
  tray.setToolTip('CLRE-Launcher');
  tray.on('click', showWindow);
  updateTray();
  applySystem();
  playFromArgs(process.argv);
  // Veille : promos toutes les 6 h, amis toutes les 3 min
  setTimeout(checkPromos, 60e3);
  setInterval(checkPromos, 6 * 3600e3);
  setInterval(checkFriends, 3 * 60e3);
  if (process.env.LAUNCHER_SNAP && !app.isPackaged) require('./dev-snap')(win, process.env.LAUNCHER_SNAP);
});

app.on('will-quit', () => { if (sessions && sessions.open.size) sessions.save(); globalShortcut.unregisterAll(); overlay.destroy(); crosshair.destroy(); if (perf) perf.stopAll(); });
app.on('window-all-closed', () => { if (quitting) app.quit(); });
