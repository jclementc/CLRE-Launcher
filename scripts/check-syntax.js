// Vérifie que tous les fichiers JavaScript se lisent sans erreur de syntaxe, sans les exécuter
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let bad = 0;
let n = 0;
for (const dir of ['src', 'src/i18n', 'src/renderer', 'scripts', 'test']) {
  for (const f of fs.readdirSync(path.join(__dirname, '..', dir)).filter((x) => x.endsWith('.js'))) {
    n++;
    const code = fs.readFileSync(path.join(__dirname, '..', dir, f), 'utf8');
    // Renderer : script de page ; ailleurs : module CommonJS (corps de fonction)
    try { new vm.Script(dir === 'src/renderer' ? code : `(function (exports, require, module, __filename, __dirname) {${code}\n})`, { filename: `${dir}/${f}` }); } catch (e) { bad++; console.error(e.stack.split('\n').slice(0, 5).join('\n')); }
  }
}
console.log(`${n} fichiers vérifiés, ${bad} en erreur`);
process.exitCode = bad ? 1 : 0;
