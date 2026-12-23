const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tmp, reply, mockFetch } = require('./helpers');
const { Assets } = require('../src/assets');
const { SteamGridDb, isSgdbImage } = require('../src/sgdb');

function setup(t, prefs = {}) {
  const dir = path.join(tmp(t), 'covers');
  const box = { prefs };
  return { dir, box, assets: new Assets({ dir, readPrefs: () => structuredClone(box.prefs), writePrefs: (p) => { box.prefs = structuredClone(p); } }) };
}
const png = (b, headers = {}) => reply(b, 200, { 'content-type': 'image/png', ...headers });

test('un visuel téléchargé s’applique, se remplace et se rétablit', async (t) => {
  const { dir, assets } = setup(t);
  mockFetch(t, () => png(Buffer.from('img')));
  await assets.setFromUrl('g', 'hero', 'https://cdn2.steamgriddb.com/a.png');
  await assets.setFromUrl('g', 'cover', 'https://cdn2.steamgriddb.com/b.png');
  const game = { key: 'g', art: { cover: 'origine', logo: 'l' } };
  assets.apply([game]);
  assert.match(game.art.hero, /^steamart:/);
  assert.equal(game.art.logo, 'l');
  assert.deepEqual(game.artCustom, { cover: true, hero: true });
  assert.equal(fs.readdirSync(dir).length, 2);
  assets.reset('g');
  assert.deepEqual(assets.get('g'), {});
  assert.equal(fs.readdirSync(dir).length, 0);
});

test('les jaquettes choisies avant la v3 sont conservées', async (t) => {
  const { box, assets } = setup(t, { coverOverrides: { old: 'steamart://local/x' } });
  mockFetch(t, () => png(Buffer.from('img')));
  await assets.setFromUrl('g', 'logo', 'https://cdn2.steamgriddb.com/a.png');
  assert.equal(assets.get('old').cover, 'steamart://local/x');
  assert.equal(box.prefs.coverOverrides, undefined);
});

test('refuse ce qui n’est pas une image, ou trop lourd', async (t) => {
  const { assets } = setup(t);
  let answer = reply(Buffer.from('<html>'), 200, { 'content-type': 'text/html' });
  mockFetch(t, () => answer);
  await assert.rejects(assets.setFromUrl('g', 'cover', 'https://cdn2.steamgriddb.com/a'), /pas une image/);
  answer = png(Buffer.from('x'), { 'content-length': String(30 * 1024 * 1024) });
  await assert.rejects(assets.setFromUrl('g', 'cover', 'https://cdn2.steamgriddb.com/a'), /trop lourde/);
  await assert.rejects(assets.setFromUrl('g', 'cover', 'http://cdn2.steamgriddb.com/a'), /https/);
});

test('SteamGridDB : n’accepte que ses propres images', () => {
  assert.ok(isSgdbImage('https://cdn2.steamgriddb.com/grid/a.png'));
  for (const u of ['http://cdn2.steamgriddb.com/a.png', 'https://steamgriddb.com.evil.test/a.png', 'https://evilsteamgriddb.com/a.png', 'nul']) assert.ok(!isSgdbImage(u), u);
});

test('SteamGridDB : cherche par AppID, puis par nom d’origine', async (t) => {
  const calls = mockFetch(t, (url) => {
    if (url.includes('/games/steam/')) return reply({ success: true, data: { id: 1, name: 'Un' } });
    if (url.includes('/search/')) return reply({ success: true, data: [{ id: 2, name: 'Deux' }] });
    return reply({ success: true, data: [{ id: 9, url: 'https://cdn2.steamgriddb.com/a.png', thumb: 'https://ailleurs.test/t.png', width: 920, height: 430 }, { id: 10, url: 'https://ailleurs.test/b.png' }] });
  });
  const db = new SteamGridDb({ getKey: () => 'cle', cacheFile: path.join(tmp(t), 'ids.json') });
  const r = await db.options({ key: '7', store: 'steam', appid: 7, name: 'x' }, 'header');
  assert.equal(r.game.id, 1);
  assert.deepEqual(r.items.map((x) => [x.id, x.thumb]), [[9, 'https://cdn2.steamgriddb.com/a.png']]);
  assert.equal((await db.resolve({ key: 'gog:1', store: 'gog', name: 'Renommé', originalName: 'Vrai nom' })).id, 2);
  assert.ok(calls.at(-1).url.includes(encodeURIComponent('Vrai nom')));
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer cle');
});
