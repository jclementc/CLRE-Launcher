const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tmp } = require('./helpers');
const { Saves } = require('../src/saves');

const MANIFEST = `A:
  steam: {id: 100}
  files:
    "<root>/userdata/<storeUserId>/100/remote": {tags: [save]}
    "<winDocuments>/Jeu/<storeUserId>/*.sav": {tags: [save]}
B:
  steam: {id: 300}
  files:
    "<base>/s": {tags: [save]}
`;
const A = { key: '100', name: 'A', store: 'steam', appid: 100, library: 'E:\\SteamLibrary', installDir: 'E:\\SteamLibrary\\x' };
const B = { key: '300', name: 'B', store: 'steam', appid: 300 };

function setup(t) {
  const dir = tmp(t);
  const put = (...p) => { const d = path.join(dir, ...p); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'a.sav'), 'x'); };
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'data', 'ludusavi-manifest.yaml'), MANIFEST);
  put('Steam', 'userdata', '42', '100', 'remote'); // compte actif
  put('Steam', 'userdata', '43', '100', 'remote'); // autre compte du PC
  put('Docs', 'Jeu', '76561198000000042');
  put('Docs', 'Jeu', 'Logs');
  const saves = new Saves({ dataDir: path.join(dir, 'data'), documents: path.join(dir, 'Docs'), getBackupDir: () => path.join(dir, 'copies'), getSteamPath: () => path.join(dir, 'Steam') });
  return { dir, saves };
}

test('retrouve les sauvegardes du compte actif, même si le jeu est sur un autre disque', async (t) => {
  const { dir, saves } = setup(t);
  const r = await saves.find(A, [A], '42');
  assert.deepEqual(r.paths.map((x) => path.relative(dir, x.path)).sort(), [path.join('Docs', 'Jeu', '76561198000000042', 'a.sav'), path.join('Steam', 'userdata', '42', '100', 'remote')]);
});

test('l’index suit la bibliothèque', async (t) => {
  const { saves } = setup(t);
  const [a, b] = await Promise.all([saves.buildIndex([A]), saves.buildIndex([B])]);
  assert.deepEqual([Object.keys(a), Object.keys(b)], [['100'], ['300']]);
});

test('un jeu renommé garde ses sauvegardes et ses copies', async (t) => {
  const { saves } = setup(t);
  const renamed = { ...A, name: 'Mon jeu', originalName: 'A' };
  await saves.backup(A, [A], '42');
  assert.equal((await saves.find(renamed, [renamed], '42')).paths.length, 2);
  assert.equal(saves.list(renamed).length, 1);
});

test('copie puis restauration', async (t) => {
  const { dir, saves } = setup(t);
  assert.equal((await saves.backup(A, [A], '42')).files, 2);
  const [copy] = saves.list(A);
  const file = path.join(dir, 'Steam', 'userdata', '42', '100', 'remote', 'a.sav');
  fs.writeFileSync(file, 'abîmé');
  saves.restore(A, copy.id);
  assert.equal(fs.readFileSync(file, 'utf8'), 'x');
});

test('une copie ratée ne laisse rien derrière elle', async (t) => {
  const { dir, saves } = setup(t);
  saves.find = async () => ({ known: true, total: 1, paths: [{ path: path.join(dir, 'absent'), size: 1 }] });
  await assert.rejects(saves.backup({ key: 'z', name: 'Z' }, [], '42'));
  assert.deepEqual(fs.readdirSync(path.join(dir, 'copies', 'Z')), []);
});
