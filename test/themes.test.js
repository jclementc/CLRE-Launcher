// Thèmes intégrés : pas de variable qui écrase un réglage interne du launcher, et un mode clair/sombre juste.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const read = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');

// Variables déclarées par une feuille de style : [nom, valeur, sélecteur]
function declared(css) {
  const out = [];
  const stack = [];
  let buf = '';
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (ch === '{') { stack.push(buf.trim()); buf = ''; } else if (ch === '}' || ch === ';') {
      const m = buf.match(/^\s*(--[\w-]+)\s*:\s*([\s\S]*)$/);
      if (m) out.push([m[1], m[2].trim(), stack.filter((s) => !s.startsWith('@')).join(' ')]);
      buf = '';
      if (ch === '}') stack.pop();
    } else buf += ch;
  }
  return out;
}
const isRoot = (sel) => sel.split(',').every((s) => /^(:root|html)(\[[^\]]*\]|\.[\w-]+|:not\([^)]*\))*$/.test(s.trim()));

const themes = fs.readdirSync(path.join(SRC, 'themes'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(SRC, 'themes', d.name, 'theme.json')))
  .map(({ name }) => {
    const css = path.join(SRC, 'themes', name, 'theme.css');
    return { id: name, json: JSON.parse(read('themes', name, 'theme.json')), vars: fs.existsSync(css) ? declared(fs.readFileSync(css, 'utf8')) : [] };
  });

// Variables internes : le launcher les pose sur un élément précis, jamais sur :root (exemple : --edge, la marge de la page)
function internals() {
  const at = new Map();
  for (const f of fs.readdirSync(path.join(SRC, 'renderer')).filter((n) => n.endsWith('.css'))) {
    for (const [name, , sel] of declared(read('renderer', f))) at.set(name, [...(at.get(name) || []), sel]);
  }
  return new Set([...at].filter(([, sels]) => !sels.some(isRoot)).map(([name]) => name));
}

test('les thèmes sont bien trouvés, et la lecture du CSS reconnaît les variables internes', () => {
  assert.ok(themes.length >= 19);
  assert.ok(internals().has('--edge'));
  assert.ok(!internals().has('--text'));
  assert.deepEqual(declared('@media (x) { :root { --a: 1px; } } /* --b: 2 */ .c { --d: red }'), [['--a', '1px', ':root'], ['--d', 'red', '.c']]);
});

test('aucun thème ne reprend le nom d’une variable interne du launcher', () => {
  const reserved = internals();
  for (const t of themes) {
    const names = [...t.vars.map(([name]) => name), ...Object.values(t.json.schemes || {}).flatMap((s) => Object.keys(s))];
    assert.deepEqual([...new Set(names)].filter((n) => reserved.has(n)), [], `${t.id} : renommer ces variables (préfixe du thème)`);
  }
});

// Luminance d'un fond « 12 34 56 » ou « #0c2238 », en suivant les var() ; null s'il n'est pas calculable
function luminance(value, vars, depth = 0) {
  if (!value || depth > 8) return null;
  const ref = value.match(/^(?:rgb\()?var\((--[\w-]+)\)\)?$/);
  if (ref) return luminance(vars[ref[1]], vars, depth + 1);
  const hex = value.match(/^#([\da-f]{6})$/i);
  const rgb = hex ? hex[1].match(/../g).map((h) => parseInt(h, 16)) : (value.match(/^(\d+) (\d+) (\d+)$/) || []).slice(1).map(Number);
  if (rgb.length !== 3) return null;
  const [r, g, b] = rgb.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('chaque jeu de couleurs annonce le bon mode, clair ou sombre', () => {
  let checked = 0;
  for (const { id, json, vars } of themes) {
    const schemes = json.schemes || {};
    for (const [name, mode] of Object.entries(json.schemeColorSchemes || {})) {
      assert.ok(name in schemes, `${id} : « ${name} » n’est pas un jeu de couleurs`);
      assert.ok(['dark', 'light'].includes(mode), `${id} / ${name} : ${mode}`);
    }
    const base = Object.fromEntries(vars.filter(([, , sel]) => sel === ':root').map(([n, v]) => [n, v]));
    const first = schemes.default || Object.values(schemes)[0] || {};
    for (const [name, own] of Object.entries(schemes)) {
      const all = { ...base, ...first, ...own };
      const l = luminance(all['--bg-rgb'], all);
      if (l === null) continue;
      checked += 1;
      const mode = (json.schemeColorSchemes || {})[name] || json.colorScheme || 'dark';
      assert.equal(l > 0.3 ? 'light' : 'dark', mode, `${id} / ${name} : fond de luminance ${l.toFixed(2)}, à déclarer dans schemeColorSchemes`);
    }
  }
  assert.ok(checked > 40, `${checked} jeux de couleurs vérifiés`);
});
