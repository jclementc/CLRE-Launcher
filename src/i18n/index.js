// Langues de l'interface : tr('clé', { variables }) renvoie le texte dans la langue choisie.
// Les textes sont dans fr.js et en.js (mêmes clés dans les deux, vérifié par test/i18n.test.js).
// Un pluriel s'écrit { one: '{n} jeu', other: '{n} jeux' } et se choisit avec la variable n.
//
// Le même fichier sert au processus principal (require) et aux pages (balise <script>, après fr.js et en.js).
// Ajouter une langue : copier en.js, traduire, puis l'ajouter à DICTS, LANGS et DEFAULT_LOCALE et aux pages HTML.
(function (root) {
  const node = typeof module === 'object' && module.exports;
  const DICTS = node ? { fr: require('./fr').fr, en: require('./en').en } : { fr: root.I18N.fr, en: root.I18N.en };
  const LANGS = { fr: 'Français', en: 'English' }; // nom de chaque langue dans sa propre langue
  // Dates et nombres quand Windows n'est pas réglé dans la langue choisie
  const DEFAULT_LOCALE = { fr: 'fr-FR', en: 'en-GB' };
  const listeners = [];
  let lang = 'fr';
  let locale = DEFAULT_LOCALE.fr;
  let plural = new Intl.PluralRules(lang);

  // choice : 'auto', 'fr' ou 'en'. system : langues de Windows, la préférée d'abord (['fr-FR', 'en-US']).
  // region : format régional de Windows, qui décide des dates et des nombres s'il est dans la même langue.
  // Windows dans une autre langue que celles du launcher : anglais.
  function resolve(choice, system = [], region = '') {
    const base = (l) => String(l || '').toLowerCase().split(/[-_]/)[0];
    const own = (l) => Object.hasOwn(DICTS, l);
    const l = own(choice) ? choice : own(base(system[0])) ? base(system[0]) : 'en';
    return { lang: l, locale: [region, ...system].find((s) => base(s) === l) || DEFAULT_LOCALE[l] };
  }
  function setLanguage(v) {
    const changed = v.lang !== lang;
    lang = v.lang;
    try { locale = Intl.getCanonicalLocales(v.locale)[0]; } catch { locale = DEFAULT_LOCALE[lang]; }
    plural = new Intl.PluralRules(lang);
    if (changed) for (const fn of listeners) fn(lang);
  }
  function tr(key, vars) {
    let s = DICTS[lang][key];
    if (s === undefined) s = DICTS.fr[key];
    if (s === undefined) return key;
    if (Array.isArray(s)) return s; // liste de phrases au choix
    if (typeof s === 'object') s = s[plural.select(Number(vars && vars.n) || 0)] || s.other;
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : k === 'n' && typeof vars.n === 'number' ? vars.n.toLocaleString(locale) : String(vars[k])));
  }
  // Nombre avec d décimales, dans le format de la langue (1,5 ou 1.5)
  const fmtNum = (x, d = 0) => Number(x).toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d });

  // Durée en minutes : « 45 min », « 2h05 », « 130h »
  function fmtMin(min) {
    const m = Math.round(min);
    if (m < 60) return tr('time.min', { n: m });
    const h = Math.floor(m / 60), r = m % 60;
    return h >= 100 || !r ? tr('time.h', { h: Math.round(m / 60) }) : tr('time.hm', { h, m: String(r).padStart(2, '0') });
  }

  const out = {
    tr, fmtNum, fmtMin, resolve, setLanguage, LANGS, DICTS,
    getLang: () => lang,
    getLocale: () => locale,
    // Langue demandée au magasin Steam et à ses API
    steamLang: () => (lang === 'fr' ? 'french' : 'english'),
    onChange: (fn) => { listeners.push(fn); },
  };
  if (node) module.exports = out;
  else {
    Object.assign(root, { tr, fmtNum, fmtMin, getLang: out.getLang, getLocale: out.getLocale, LANGS });
    // Langue demandée au processus principal (preload.js), avant le premier affichage
    if (root.launcher && root.launcher.language) setLanguage(root.launcher.language());
    document.documentElement.lang = lang;
  }
}(typeof window === 'undefined' ? globalThis : window));
