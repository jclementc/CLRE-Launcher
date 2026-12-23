const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tmp, reply, mockFetch } = require('./helpers');
const { Gog } = require('../src/gog');
const { ItchAccount } = require('../src/itch');
const { Rarity } = require('../src/journal');
const { commonGames } = require('../src/party');

test('GOG : une limite de requêtes ne déconnecte pas, un jeton refusé si', async (t) => {
  const dir = tmp(t);
  fs.writeFileSync(path.join(dir, 'gog-auth.bin'), JSON.stringify({ access: 'a', refresh: 'r', expires: 0 }));
  fs.writeFileSync(path.join(dir, 'gog-owned.json'), '[{"id":"1","title":"X"}]');
  let status = 429;
  const calls = mockFetch(t, () => reply({}, status));
  const gog = new Gog({ dataDir: dir, getDir: () => dir });
  await gog.ready;
  const both = await Promise.allSettled([gog.token(), gog.token()]);
  assert.ok(both.every((x) => x.status === 'rejected'));
  assert.equal(calls.length, 1, 'un seul renouvellement à la fois');
  assert.ok(gog.auth);
  assert.equal((await gog.ownedGames()).length, 1, 'la dernière liste connue reste affichée');
  status = 400;
  await assert.rejects(gog.token());
  assert.equal(gog.auth, null);
  await gog.saving;
  assert.ok(!fs.existsSync(path.join(dir, 'gog-auth.bin')));
});

test('itch.io : seule une clé refusée est effacée, sans laisser de copie', async (t) => {
  const dir = tmp(t);
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'warn', () => {});
  const itch = new ItchAccount({ dataDir: dir, cacheFile: path.join(dir, 'o.json') });
  await itch.ready;
  await itch.writeAuth({ key: 'k1' });
  await itch.writeAuth({ key: 'k1', username: 'u' });
  let answer = () => ({ ...reply({}, 403), json: async () => { throw new Error('page HTML'); } });
  mockFetch(t, () => answer());
  await itch.ownedGames();
  assert.ok(itch.auth);
  itch.ownedAt = 0;
  answer = () => reply({ errors: ['invalid key'] }, 403);
  await itch.ownedGames();
  assert.equal(itch.auth, null);
  await itch.saving;
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('hors ligne, la rareté des succès n’est pas retenue comme vide', async (t) => {
  mockFetch(t, () => { throw new Error('hors ligne'); });
  const r = new Rarity(path.join(tmp(t), 'r.json'));
  r.db = { 5: { t: 1, p: { a: 3 } } };
  assert.deepEqual(await r.percents(['10', '5']), { 10: {}, 5: { a: 3 } });
  assert.ok(!r.db[10]);
});

test('jeux en commun : une panne de Steam n’est pas un profil privé', async (t) => {
  let answer = reply({}, 503);
  mockFetch(t, () => answer);
  assert.ok((await commonGames('k', ['1'], [], {})).error);
  answer = reply({ response: { games: [{ appid: 7 }] } });
  assert.equal((await commonGames('k', ['1'], [{ store: 'steam', appid: 7, key: '7' }], {})).games.length, 1);
});
