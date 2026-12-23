// Outils communs aux tests : dossier temporaire, faux réseau, module electron simulé
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

// Les modules de src/ demandent electron, absent hors de l'app : version minimale, sans chiffrement
const load = Module._load;
Module._load = function (name, ...rest) {
  if (name === 'electron') return { BrowserWindow: class {}, safeStorage: { isAsyncEncryptionAvailable: async () => false, isEncryptionAvailable: () => false } };
  return load.call(this, name, ...rest);
};

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clre-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Réponse HTTP simulée ; body peut être un objet (JSON) ou un Buffer
const reply = (body, status = 200, headers = {}) => ({
  ok: status < 400,
  status,
  headers: new Headers(headers),
  json: async () => (Buffer.isBuffer(body) ? JSON.parse(body) : body),
  text: async () => String(body),
  arrayBuffer: async () => { const b = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); },
});

// Remplace fetch pendant un test : aucun test ne sort sur Internet
function mockFetch(t, handler) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => { calls.push({ url: String(url), opts }); return handler(String(url), opts); });
  return calls;
}

module.exports = { tmp, reply, mockFetch };
