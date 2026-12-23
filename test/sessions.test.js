const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tmp } = require('./helpers');
const { Sessions, steamInstalled } = require('../src/extras');
const { Parties } = require('../src/party');

function play(t, file) {
  let now = Date.UTC(2026, 0, 10, 20);
  t.mock.method(Date, 'now', () => now);
  const s = new Sessions(file);
  // relevé toutes les 5 s, comme dans l'app
  return { s, run: (sec) => { for (let i = 0; i <= sec / 5; i++) { s.tick(['1'], {}); now += 5000; } }, sleep: (h) => { now += h * 3600e3; }, stop: () => s.tick([], {}) };
}

test('la mise en veille du PC ne compte pas comme du temps de jeu', (t) => {
  const p = play(t, path.join(tmp(t), 's.json'));
  p.run(600); p.sleep(8); p.run(300); p.stop();
  assert.equal(p.s.list.length, 2);
  const { seconds } = p.s.totals()['1'];
  assert.ok(seconds >= 900 && seconds <= 915, `${seconds} s comptées`);
});

test('un jeu fermé pendant la veille garde sa vraie durée', (t) => {
  const p = play(t, path.join(tmp(t), 's.json'));
  p.run(600); p.sleep(8); p.stop();
  assert.equal(p.s.totals()['1'].seconds, 600);
});

test('le rappel de soirée part une seule fois et reste dans les notifications', () => {
  let prefs = { parties: [{ id: 'x', key: '1', name: 'Test', time: Date.now() + 3e5, remind: 15, friends: [] }] };
  const read = () => structuredClone(prefs);
  const write = (p) => { prefs = structuredClone(p); };
  const p = new Parties(read, write, (x) => { const q = read(); q.inbox = [x, ...(q.inbox || [])]; write(q); });
  clearInterval(p.timer);
  p.tick(); p.tick();
  assert.equal(prefs.inbox.length, 1);
  assert.ok(prefs.parties[0].notified.before);
});

test('un téléchargement Steam annulé n’est pas « installé »', (t) => {
  const steam = tmp(t);
  const apps = path.join(steam, 'steamapps');
  fs.mkdirSync(apps);
  fs.writeFileSync(path.join(apps, 'libraryfolders.vdf'), `"libraryfolders"\n{\n"0"\n{\n"path" "${steam.replace(/\\/g, '\\\\')}"\n}\n}`);
  fs.writeFileSync(path.join(apps, 'appmanifest_9.acf'), '"AppState"\n{\n"appid" "9"\n"StateFlags" "4"\n}');
  fs.writeFileSync(path.join(apps, 'appmanifest_8.acf'), '"AppState"\n{\n"appid" "8"\n"StateFlags" "1026"\n}');
  assert.ok(steamInstalled(steam, '9'));
  assert.ok(!steamInstalled(steam, '8'));
  assert.ok(!steamInstalled(steam, '7'));
});
