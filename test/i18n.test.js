// Les deux langues de l'interface doivent rester jumelles : mêmes clés, mêmes variables, mêmes formes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const i18n = require('../src/i18n');

const { fr, en } = i18n.DICTS;
const SRC = path.join(__dirname, '..', 'src');
const files = ['', 'renderer'].flatMap((d) => fs.readdirSync(path.join(SRC, d)).filter((f) => /\.(js|html)$/.test(f)).map((f) => path.join(SRC, d, f)));
const read = (f) => fs.readFileSync(f, 'utf8');
const code = files.map(read).join('\n');
// Un texte est une phrase, un pluriel { one, other } ou une liste de phrases
const kind = (v) => (Array.isArray(v) ? 'liste' : typeof v === 'object' ? 'pluriel' : 'texte');
const forms = (v) => (typeof v === 'string' ? [v] : Object.values(v));
const vars = (v) => [...new Set(forms(v).join(' ').match(/\{\w+\}/g) || [])].sort();
const french = () => i18n.setLanguage({ lang: 'fr', locale: 'fr-FR' });

test('les deux langues ont les mêmes clés', () => {
  assert.deepEqual(Object.keys(en).filter((k) => !(k in fr)), [], 'clés absentes du français');
  assert.deepEqual(Object.keys(fr).filter((k) => !(k in en)), [], 'clés absentes de l’anglais');
});

test('chaque texte garde ses variables d’une langue à l’autre', () => {
  for (const k of Object.keys(fr)) {
    for (const d of [fr, en]) assert.ok(forms(d[k]).length && forms(d[k]).every((s) => typeof s === 'string' && s), `${k} : texte vide`);
    assert.equal(kind(fr[k]) === 'liste', kind(en[k]) === 'liste', `${k} : liste dans une seule langue`);
    assert.deepEqual(vars(en[k]), vars(fr[k]), k);
    for (const d of [fr, en]) if (kind(d[k]) === 'pluriel') assert.deepEqual(Object.keys(d[k]), ['one', 'other'], k);
  }
});

test('toutes les clés demandées existent, et toutes les clés servent', () => {
  const asked = [...code.matchAll(/\btr\('([^']+)'/g), ...code.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(asked.length > 1000);
  assert.deepEqual([...new Set(asked)].filter((k) => !(k in fr)), [], 'clés inconnues');
  const all = code + read(path.join(SRC, 'i18n', 'index.js')); // les durées y sont mises en forme
  const quoted = new Set([...all.matchAll(/['"]([a-zA-Z]+\.[a-zA-Z0-9]+)['"]/g)].map((m) => m[1]));
  assert.deepEqual(Object.keys(fr).filter((k) => !quoted.has(k)), [], 'clés jamais utilisées');
});

test('la langue suit Windows, sauf choix contraire', () => {
  const r = (...a) => i18n.resolve(...a);
  assert.deepEqual(r('auto', ['fr-CA', 'en-US'], 'fr-CA'), { lang: 'fr', locale: 'fr-CA' });
  assert.deepEqual(r('auto', ['en-US'], 'en-US'), { lang: 'en', locale: 'en-US' });
  assert.deepEqual(r('auto', ['de-DE', 'fr-FR'], 'de-DE'), { lang: 'en', locale: 'en-GB' }); // autre langue : anglais
  assert.deepEqual(r('en', ['fr-FR'], 'fr-FR'), { lang: 'en', locale: 'en-GB' });
  assert.deepEqual(r('fr', ['en-US'], 'en-US'), { lang: 'fr', locale: 'fr-FR' });
  assert.equal(r('constructor', [], '').lang, 'en'); // valeur inattendue dans prefs.json
});

test('pluriels, nombres et durées', () => {
  try {
    french();
    assert.equal(i18n.tr('common.nGames', { n: 0 }), '0 jeu');
    assert.equal(i18n.tr('common.nGames', { n: 2 }), '2 jeux');
    assert.equal(i18n.fmtNum(1.5, 1), '1,5');
    assert.equal(i18n.fmtMin(125), '2h05');
    let told = '';
    i18n.onChange((l) => { told = l; });
    i18n.setLanguage({ lang: 'en', locale: 'en-US' });
    assert.equal(told, 'en');
    assert.equal(i18n.tr('common.nGames', { n: 0 }), '0 games');
    assert.equal(i18n.tr('common.nGames', { n: 1 }), '1 game');
    assert.equal(i18n.tr('common.nGames', { n: 1234 }), '1,234 games');
    assert.equal(i18n.fmtNum(1.5, 1), '1.5');
    assert.equal(i18n.fmtMin(125), '2h 05m');
    assert.equal(i18n.steamLang(), 'english');
  } finally { french(); }
});

test('les thèmes intégrés ont leurs textes en anglais', () => {
  const dir = path.join(SRC, 'themes');
  for (const id of fs.readdirSync(dir)) {
    const t = JSON.parse(fs.readFileSync(path.join(dir, id, 'theme.json'), 'utf8'));
    const e = (t.translations || {}).en || {};
    assert.ok(e.name && e.description && e.description.length <= 200, `${id} : nom ou description`);
    assert.deepEqual(Object.keys(e.options || {}).sort(), (t.options || []).map((o) => o.id).sort(), `${id} : options`);
    assert.deepEqual(Object.keys(e.schemes || {}), Object.keys(t.schemes || {}).filter((n) => n !== 'default'), `${id} : couleurs`);
  }
});

// Il y a autant de tags en français qu'en anglais : c'est le contenu qui doit déclencher l'affichage, pas le nombre.
test('tags : la première liste anglaise téléchargée est signalée, puis plus rien', async (t) => {
  const os = require('os');
  const { Tags } = require('../src/tags');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clre-tags-'));
  const realFetch = global.fetch;
  t.after(() => { global.fetch = realFetch; fs.rmSync(dir, { recursive: true, force: true }); });
  fs.writeFileSync(path.join(dir, 'tag-names.json'), JSON.stringify({ t: Date.now() / 1000, map: { 1: 'Bac à sable' } }));
  const tags = new Tags(path.join(dir, 'tag-names.json'), path.join(dir, 'tags-cache.json'));

  global.fetch = async () => { throw new Error('hors ligne'); };
  assert.equal(await tags.loadNames('en'), false);
  assert.equal(tags.shown('en')[1], 'Bac à sable'); // en attendant, les noms français

  global.fetch = async () => ({ ok: true, json: async () => [{ tagid: 1, name: 'Sandbox' }] });
  assert.equal(await tags.loadNames('en'), true);
  assert.equal(tags.shown('en')[1], 'Sandbox');
  assert.equal(tags.names.map[1], 'Bac à sable'); // sert toujours à reconnaître les genres
  assert.equal(await tags.loadNames('en'), false);
});
