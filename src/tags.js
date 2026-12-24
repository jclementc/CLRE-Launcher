// Tags du magasin Steam (Roguelike, Coop, Monde ouvert…) : noms et tags par jeu.
// Les noms français sont toujours chargés : le launcher reconnaît les genres grâce à eux (names).
// Dans une autre langue, une deuxième liste donne les noms à afficher (shown).
// Jeux Steam : lus dans appinfo.vdf. Autres jeux reliés à une fiche Steam : demandés une fois au magasin.
const fs = require('fs');
const { writeAtomic } = require('./fsutil');

class Tags {
  constructor(namesFile, cacheFile) {
    this.namesFile = namesFile;
    this.cacheFile = cacheFile;
    this.lists = {}; // langue -> { t, map }
    this.names = this.read('fr');
    try { this.cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { this.cache = {}; }
  }
  // tag-names.json (français), tag-names-en.json (anglais)
  fileOf(lang) { return lang === 'fr' ? this.namesFile : this.namesFile.replace(/\.json$/, `-${lang}.json`); }
  read(lang) {
    if (!this.lists[lang]) {
      try { this.lists[lang] = JSON.parse(fs.readFileSync(this.fileOf(lang), 'utf8')); } catch { this.lists[lang] = { t: 0, map: {} }; }
    }
    return this.lists[lang];
  }
  // Noms à afficher ; en attendant la liste de cette langue, les noms français
  shown(lang) { const m = this.read(lang).map; return Object.keys(m).length ? m : this.names.map; }
  // Renvoie true si des noms ont changé. On compare les listes, pas leur taille : il y a autant de tags en français qu'en anglais.
  async loadNames(lang = 'fr') {
    const keys = this.names.map, shown = this.shown(lang);
    for (const l of new Set(['fr', lang])) await this.loadList(l);
    this.names = this.read('fr');
    return this.names.map !== keys || this.shown(lang) !== shown;
  }
  async loadList(lang) {
    const have = this.read(lang);
    if (have.t > Date.now() / 1000 - 30 * 86400 && Object.keys(have.map).length) return;
    try {
      const r = await fetch(`https://store.steampowered.com/tagdata/populartags/${lang === 'fr' ? 'french' : 'english'}`);
      if (!r.ok) return;
      const list = await r.json();
      this.lists[lang] = { t: Date.now() / 1000, map: Object.fromEntries(list.map((x) => [x.tagid, x.name])) };
      writeAtomic(this.fileOf(lang), JSON.stringify(this.lists[lang]));
    } catch { /* hors ligne */ }
  }
  // Applique les tags connus ; renvoie les jeux à compléter
  apply(games) {
    const todo = [];
    for (const g of games) {
      if (g.tags && g.tags.length) continue;
      const id = g.store === 'steam' ? g.appid : g.steamAppId;
      if (!id) continue;
      if (this.cache[id]) g.tags = this.cache[id];
      else todo.push(Number(id));
    }
    return [...new Set(todo)];
  }
  // Récupère les tags manquants, 40 jeux par requête. Renvoie true si quelque chose a changé.
  async fetchMissing(appids) {
    let changed = false;
    for (let i = 0; i < appids.length; i += 40) {
      const ids = appids.slice(i, i + 40);
      const input = { ids: ids.map((appid) => ({ appid })), context: { language: 'french', country_code: 'FR' }, data_request: { include_tag_count: 12 } };
      try {
        const r = await fetch(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
        if (!r.ok) continue;
        for (const it of ((await r.json()).response || {}).store_items || []) {
          if (!it.appid) continue;
          this.cache[it.appid] = it.tagids || [];
          changed = true;
        }
        for (const id of ids) if (!this.cache[id]) { this.cache[id] = []; changed = true; } // pas de fiche : on ne redemande pas
      } catch { /* hors ligne */ }
    }
    if (changed) try { writeAtomic(this.cacheFile, JSON.stringify(this.cache)); } catch {}
    return changed;
  }
}

module.exports = { Tags };
