// Compte itch.io : liste tous les jeux possédés (achetés, réclamés, bundles), pas seulement ceux installés.
// Doc : https://itch.io/docs/api/serverside
//
// L'utilisateur colle une clé API personnelle (itch.io › Réglages › Clés API). Ces clés ont accès à tout
// le compte ; le launcher ne s'en sert qu'en lecture (profil et jeux possédés). La clé est chiffrée par
// Windows (safeStorage), comme le jeton GOG, et ne passe jamais côté interface.
//
// L'installation se fait par l'app itch (itch://games/<id>) ; sans l'app, la page du jeu s'ouvre.
const fs = require('fs');
const path = require('path');
const { safeStorage } = require('electron');
const { writeAtomic, removeAtomic } = require('./fsutil');

const API = 'https://api.itch.io';
const OWNED_TTL = 10 * 60e3;
const PER_PAGE = 100;
const MAX_PAGES = 100; // 10 000 clés : de quoi couvrir les plus gros bundles

class ItchAccount {
  constructor({ dataDir, cacheFile }) {
    this.authFile = path.join(dataDir, 'itch-auth.bin');
    this.cacheFile = cacheFile; // dernière liste connue, pour démarrer hors ligne
    this.auth = null; // { key, username }
    this.owned = null;
    this.ownedAt = 0;
    this.loading = null;
    this.saving = Promise.resolve();
    this.ready = this.readAuth().then((a) => { this.auth = a; });
  }

  async readAuth() {
    try {
      const buf = await fs.promises.readFile(this.authFile);
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return JSON.parse(buf.toString('utf8'));
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(buf);
      const a = JSON.parse(result);
      if (shouldReEncrypt) this.writeAuth(a);
      return a;
    } catch { return null; }
  }

  writeAuth(a) {
    this.auth = a;
    this.saving = this.saving.then(async () => {
      if (!a) { removeAtomic(this.authFile); return; }
      const txt = JSON.stringify(a);
      writeAtomic(this.authFile, (await safeStorage.isAsyncEncryptionAvailable()) ? await safeStorage.encryptStringAsync(txt) : Buffer.from(txt));
    }).catch((e) => console.warn('itch.io : clé non enregistrée :', e.message));
    return this.saving;
  }

  async status() {
    await this.ready;
    return { connected: !!this.auth, username: (this.auth && this.auth.username) || '' };
  }

  async api(route, key = this.auth && this.auth.key) {
    if (!key) throw Object.assign(new Error('Connecte ton compte itch.io dans les réglages'), { code: 'nologin' });
    let r;
    try {
      r = await fetch(API + route, { headers: { Authorization: `Bearer ${key}`, 'User-Agent': 'CLRE-Launcher' }, signal: AbortSignal.timeout(20000) });
    } catch { throw new Error('itch.io est injoignable (hors ligne ?)'); }
    const j = await r.json().catch(() => null);
    // Un 403 sans réponse JSON vient d'un pare-feu ou d'un proxy, pas de la clé : on ne la jette pas pour ça
    if (r.status === 401 || (r.status === 403 && j && j.errors) || (j && Array.isArray(j.errors) && j.errors.some((e) => /invalid key|unauthorized/i.test(e)))) {
      throw Object.assign(new Error('Clé API itch.io refusée : vérifie-la ou crée-en une nouvelle'), { code: 'badkey' });
    }
    if (r.status === 429) throw new Error('Trop de requêtes vers itch.io, réessaie dans un instant');
    if (!r.ok || !j || (Array.isArray(j.errors) && j.errors.length)) throw new Error((j && j.errors && j.errors[0]) || `itch.io a répondu ${r.status}`);
    return j;
  }

  // Vérifie la clé avec le profil, puis l'enregistre
  async connect(key) {
    key = String(key || '').trim();
    if (!/^[\w-]{20,200}$/.test(key)) throw new Error('Ça ne ressemble pas à une clé API itch.io');
    const j = await this.api('/profile', key);
    const u = (j && j.user) || {};
    await this.writeAuth({ key, username: u.display_name || u.username || '' });
    this.loading = null; // une mise à jour en cours concernait l'ancien compte
    this.owned = null; // autre compte possible : on oublie l'ancienne liste
    this.ownedAt = 0;
    removeAtomic(this.cacheFile);
    return this.status();
  }

  async logout() {
    await this.writeAuth(null);
    this.loading = null;
    this.owned = null;
    removeAtomic(this.cacheFile);
    return this.status();
  }

  // Jeux possédés, un par jeu (plusieurs clés possibles pour un même jeu : achat + bundle).
  // Un gros compte, c'est des dizaines de pages : la synchro n'attend pas. Elle reçoit la dernière liste
  // connue (mémoire, sinon disque) et la mise à jour se fait en fond ; onChange est appelé si la liste a
  // changé. On n'attend que la toute première fois, quand aucune liste n'existe encore.
  async ownedGames(onChange) {
    await this.ready;
    if (!this.auth) return [];
    if (!this.owned) { try { this.owned = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')); } catch { /* pas encore de liste */ } }
    if (this.owned && Date.now() - this.ownedAt < OWNED_TTL) return this.owned;
    const refresh = this.refresh(onChange);
    if (!this.owned) await refresh;
    return this.owned || [];
  }

  refresh(onChange) {
    if (this.loading) return this.loading;
    const before = JSON.stringify(this.owned || null);
    const key = this.auth.key;
    const stale = () => !this.auth || this.auth.key !== key; // compte changé entre-temps
    const run = this.fetchOwned(key)
      .then((list) => {
        if (stale()) return;
        this.owned = list;
        this.ownedAt = Date.now();
        const txt = JSON.stringify(list);
        if (txt === before) return;
        try { writeAtomic(this.cacheFile, txt); } catch { /* cache facultatif */ }
        if (before !== 'null' && onChange) onChange();
      })
      .catch((e) => {
        if (stale()) return;
        if (e.code === 'badkey') { this.writeAuth(null); this.owned = null; if (onChange) onChange(); } // clé révoquée : on la retire
        else this.ownedAt = Date.now() - OWNED_TTL + 60e3; // hors ligne : on réessaie dans une minute, pas à chaque synchro
        console.warn('itch.io : jeux possédés indisponibles :', e.message);
      })
      .finally(() => { if (this.loading === run) this.loading = null; });
    this.loading = run;
    return run;
  }

  async fetchOwned(key) {
    const byId = new Map();
    // La doc prévient qu'une page peut être incomplète sans être la dernière : on s'arrête sur une page vide.
    for (let page = 1; page <= MAX_PAGES; page++) {
      const j = await this.api(`/profile/owned-keys?page=${page}&per_page=${PER_PAGE}`, key);
      const keys = Array.isArray(j.owned_keys) ? j.owned_keys : [];
      if (!keys.length) break;
      for (const k of keys) {
        const g = k && k.game;
        if (!g || !g.id || byId.has(String(g.id)) || !isPlayable(g)) continue;
        byId.set(String(g.id), {
          id: String(g.id),
          title: String(g.title || '').trim() || `Jeu itch.io ${g.id}`,
          url: /^https:\/\/[\w-]+\.itch\.io\//i.test(g.url || '') ? g.url : '',
          cover: /^https:\/\/[\w.-]+\.itch\.zone\//i.test(g.cover_url || '') ? g.cover_url : '',
          developer: (g.user && (g.user.display_name || g.user.username)) || '',
          browser: g.type === 'html',
        });
      }
    }
    return [...byId.values()];
  }
}

// Seulement les jeux (pas les assets, BD, bandes-son…) jouables sur Windows ou dans le navigateur.
// Un jeu sans aucune plateforme indiquée est gardé : beaucoup de petits jeux ne remplissent pas ces champs.
function isPlayable(g) {
  if (g.classification && g.classification !== 'game') return false;
  if (g.type === 'html') return true;
  const traits = Array.isArray(g.traits) ? g.traits : [];
  const platforms = traits.filter((t) => /^p_/.test(t));
  return !platforms.length || platforms.includes('p_windows');
}

// L'app itch est-elle installée ? (sinon itch:// ne mène nulle part)
function itchAppInstalled() {
  const local = process.env.LOCALAPPDATA || '';
  try { return fs.existsSync(path.join(local, 'itch', 'itch.exe')) || fs.readdirSync(path.join(local, 'itch')).some((d) => /^app-/.test(d)); } catch { return false; }
}

module.exports = { ItchAccount, isPlayable, itchAppInstalled };
