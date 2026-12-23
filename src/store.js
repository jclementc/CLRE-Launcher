// Fiche magasin enrichie (description, trailers, captures, tags, configuration requise)
// et caractéristiques du PC pour comparer avec la configuration demandée.
const os = require('os');
const { tr, steamLang, onChange } = require('./i18n');
const fs = require('fs');
const { execFile } = require('child_process');
const { PS_UTF8 } = require('./reg');

const cache = new Map();
onChange(() => cache.clear()); // descriptions redemandées dans la nouvelle langue

const decode = (s) => String(s || '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const text = (html) => decode(String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' '))
  .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');

// "<li><strong>Processeur :</strong> Intel Core i3</li>" → [{ label, value }]
function parseRequirements(html) {
  if (!html || typeof html !== 'string') return [];
  const rows = [];
  for (const li of html.split(/<li>/i).slice(1)) {
    const m = li.match(/<strong>([^<]+?)\s*:?\s*<\/strong>\s*([\s\S]*?)(<\/li>|$)/i);
    if (m) rows.push({ label: decode(m[1]).replace(/\s*\*?\s*:?\s*$/, '').trim(), value: text(m[2]).replace(/\n/g, ' ') });
    else { const t = text(li); if (t) rows.push({ label: '', value: t }); }
  }
  return rows;
}

async function storeDetails(appid) {
  const hit = cache.get(appid);
  if (hit && hit.t > Date.now() - 6 * 3600e3) return hit.v;
  const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appid}&l=${steamLang()}&cc=FR`);
  if (!r.ok) throw new Error(tr('err.storePage', { status: r.status }));
  const j = ((await r.json()) || {})[appid];
  if (!j || !j.success) throw new Error(tr('err.noStorePage'));
  const d = j.data;
  const v = {
    short: decode(d.short_description || ''),
    about: text(d.about_the_game || d.detailed_description || '').slice(0, 2400),
    movies: (d.movies || []).slice(0, 4).map((m) => ({ name: m.name, thumb: m.thumbnail, hls: m.hls_h264 || '', mp4: (m.mp4 && (m.mp4.max || m.mp4['480'])) || '' })).filter((m) => m.hls || m.mp4),
    screenshots: (d.screenshots || []).slice(0, 12).map((s) => ({ thumb: s.path_thumbnail, full: s.path_full })),
    genres: (d.genres || []).map((g) => g.description),
    categories: (d.categories || []).map((c) => c.description),
    release: d.release_date ? d.release_date.date : '',
    website: d.website || '',
    metacritic: d.metacritic ? d.metacritic.score : null,
    languages: text(d.supported_languages || '').split('\n')[0].slice(0, 200),
    min: parseRequirements(d.pc_requirements && d.pc_requirements.minimum),
    rec: parseRequirements(d.pc_requirements && d.pc_requirements.recommended),
  };
  cache.set(appid, { t: Date.now(), v });
  return v;
}

// ---------- Caractéristiques du PC ----------
let specs = null;
function pcSpecs() {
  if (specs) return Promise.resolve(specs);
  return new Promise((resolve) => {
    const ps = PS_UTF8 + 'Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name + "|" + $_.AdapterRAM }; "OS|" + (Get-CimInstance Win32_OperatingSystem).Caption';
    execFile('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 15000 }, (err, out) => {
      const lines = String(out || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const gpus = lines.filter((l) => !l.startsWith('OS|')).map((l) => l.split('|')[0]).filter((n) => n && !/basic display|remote|virtual/i.test(n));
      const osLine = lines.find((l) => l.startsWith('OS|'));
      const cpus = os.cpus();
      specs = {
        cpu: cpus[0] ? cpus[0].model.replace(/\s+/g, ' ').trim() : '',
        threads: cpus.length,
        ramGb: Math.round(os.totalmem() / 1024 ** 3),
        gpus,
        os: osLine ? osLine.slice(3).replace('Microsoft ', '') : `Windows ${os.release()}`,
      };
      resolve(specs);
    });
  });
}

// "8 GB de mémoire" / "16 Go" / "512 MB" → Go
function sizeGb(s) {
  const m = String(s || '').replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(TB|To|GB|Go|MB|Mo)/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return /T/i.test(m[2]) ? n * 1024 : /M/i.test(m[2]) ? n / 1024 : n;
}

function freeGb(dir) {
  try { const s = fs.statfsSync(dir); return (s.bavail * s.bsize) / 1024 ** 3; } catch { return null; }
}

module.exports = { storeDetails, pcSpecs, sizeGb, freeGb };
