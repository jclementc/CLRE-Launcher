const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { tmp, reply, mockFetch } = require('./helpers');
const { checkUpdate, downloadUpdate } = require('../src/system');

const REPO = 'jclementc/CLRE-Launcher';
const EXE = Buffer.from('exe');
const SHA = crypto.createHash('sha256').update(EXE).digest('hex');
const url = `https://github.com/${REPO}/releases/download/v3.0.0/CLRE-Launcher.exe`;
const release = (asset) => ({ tag_name: 'v3.0.0', body: 'Notes', assets: [{ name: 'CLRE-Launcher.exe', size: EXE.length, browser_download_url: url, ...asset }] });

test('propose une version plus récente, pas la même', async (t) => {
  mockFetch(t, () => reply(release({ digest: `sha256:${SHA}` })));
  const u = await checkUpdate(REPO, '2.0.0');
  assert.ok(u.available);
  assert.deepEqual(u.asset, { repo: REPO, url, size: EXE.length, sha256: SHA });
  assert.ok(!(await checkUpdate(REPO, '3.0.0')).available);
  assert.ok(!(await checkUpdate(REPO, '3.1.0')).available);
});

test('refuse une version sans empreinte SHA-256', async (t) => {
  mockFetch(t, () => reply(release()));
  const u = await checkUpdate(REPO, '2.0.0');
  assert.ok(!u.available && u.error);
});

test('n’enregistre que le fichier attendu', async (t) => {
  mockFetch(t, () => reply(EXE));
  const exe = path.join(tmp(t), 'CLRE-Launcher.exe');
  const asset = { repo: REPO, url, size: EXE.length, sha256: SHA };
  assert.deepEqual(fs.readFileSync(await downloadUpdate(asset, exe)), EXE);
  await assert.rejects(downloadUpdate({ ...asset, sha256: '0'.repeat(64) }, exe), /empreinte/);
  await assert.rejects(downloadUpdate({ ...asset, url: 'https://ailleurs.test/a.exe' }, exe), /inattendue/);
});
