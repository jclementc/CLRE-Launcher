// Installer les jeux GOG sans GOG Galaxy : confirmation, connexion au compte, suivi dans Téléchargements,
// et page « GOG » dans les réglages.
/* global state, api, esc, toast, modal, fmtSize, byId, fallbackBg, emptyBox, VIEWS, PREF_CATS, ROW_TITLES, cleanErr, sync, downloadsShelf, $ */

// ---------- Installer ----------
async function gogConnect() {
  try {
    const s = await api.gogLogin();
    toast(`${tr('gog.connected')}${s.username ? ` · ${s.username}` : ''}`);
    sync(true);
    return true;
  } catch (e) { toast(cleanErr(e)); return false; }
}

// Connexion dans le navigateur (Google, Facebook… y marchent) : on colle ensuite l'adresse de la page finale
function gogConnectBrowser() {
  api.gogLoginBrowser();
  return new Promise((resolve) => {
    let busy = false;
    modal(`<h2>${tr('gog.browserTitle')}</h2>
      <p class="sub">${tr('gog.browserHelp')}</p>
      <label class="field">${tr('gog.pageUrl')}<input name="url" required placeholder="https://embed.gog.com/on_login_success?origin=client&code=…" autocomplete="off" autofocus></label>
      <small class="sub" id="gog-code-err"></small>
      <div class="m-actions"><button type="button" class="btn btn-ghost" id="gog-reopen">${tr('epic.reopen')}</button><button type="button" class="btn btn-ghost" data-close>${tr('common.cancel')}</button><button type="submit" class="btn btn-light">${tr('epic.validate')}</button></div>`,
    (dlg, form) => {
      dlg.addEventListener('close', () => { if (!busy) resolve(false); }, { once: true });
      $('#gog-reopen', dlg).onclick = () => api.gogLoginBrowser();
      form.onsubmit = async (e) => {
        e.preventDefault();
        const err = $('#gog-code-err', dlg);
        err.textContent = tr('epic.connecting');
        try {
          const s = await api.gogLoginCode(new FormData(form).get('url'));
          busy = true;
          dlg.close();
          toast(`${tr('gog.connected')}${s.username ? ` · ${s.username}` : ''}`);
          sync(true);
          resolve(true);
        } catch (x) { err.textContent = cleanErr(x); }
      };
    });
  });
}

async function gogInstall(g) {
  let st = await api.gogStatus();
  if (!st.connected) {
    const ok = await new Promise((resolve) => {
      let picked = false;
      modal(`<h2>${tr('gog.needAccount')}</h2>
        <p class="sub">${tr('gog.needHelp', { name: esc(g.name) })}</p>
        <small>${tr('gog.otherLogin')}</small>
        <div class="m-actions"><button type="button" class="btn btn-ghost" data-close>${tr('common.cancel')}</button><button type="button" class="btn btn-ghost" id="gog-browser">${tr('epic.inBrowser')}</button><button type="submit" class="btn btn-light">${tr('epic.signIn')}</button></div>`,
      (dlg, form) => {
        dlg.addEventListener('close', () => { if (!picked) resolve(false); }, { once: true });
        $('#gog-browser', dlg).onclick = () => { picked = true; dlg.close(); gogConnectBrowser().then(resolve); };
        form.onsubmit = (e) => { e.preventDefault(); picked = true; dlg.close(); gogConnect().then(resolve); };
      });
    });
    if (!ok) return;
    st = await api.gogStatus();
  }
  const sep = st.dir.endsWith('\\') ? '' : '\\';
  const target = () => `${st.dir}${sep}${g.name.replace(/[<>:"/\\|?*]/g, '').trim()}`;
  modal(`<h2>${tr('home.installName', { name: esc(g.name) })}</h2>
    <p class="sub">${tr('gog.installHelp')}</p>
    <div class="pick"><span class="path" id="gog-target">${esc(target())}</span><button type="button" class="btn btn-ghost" id="gog-dir">${tr('set.change')}</button></div>
    <small>${tr('gog.uacHelp')}</small>
    <div class="m-actions"><button type="button" class="btn btn-ghost" data-close>${tr('common.cancel')}</button><button type="submit" class="btn btn-light">${tr('common.install')}</button></div>`,
  (dlg, form) => {
    $('#gog-dir', dlg).onclick = async () => { const d = await api.gogPickDir(); if (d) { st.dir = d; $('#gog-target', dlg).textContent = target(); } };
    form.onsubmit = async (e) => {
      e.preventDefault();
      dlg.close();
      toast(tr('gog.preparing', { name: g.name }));
      const r = await api.install(g.key);
      if (r && r.needLogin) { toast(r.error || tr('gog.needAccount')); return; }
      if (r && r.error) { toast(r.error); return; }
      toast(tr('epic.queued', { name: g.name }));
    };
  });
}

function gogUninstall(g) {
  modal(`<h2>${tr('epic.uninstallAsk', { name: esc(g.name) })}</h2>
    <p class="sub">${tr('gog.uninstallHelp', { dir: esc(g.installDir || tr('epic.yourDisk')) })}</p>
    <div class="m-actions"><button type="button" class="btn btn-ghost" data-close>${tr('common.cancel')}</button><button type="submit" class="btn btn-light">${tr('common.uninstall')}</button></div>`,
  (dlg, form) => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      dlg.close();
      toast(tr('epic.uninstalling', { name: g.name }));
      const r = await api.uninstall(g.key);
      if (r && r.error) { toast(r.error); return; }
      toast(tr('epic.uninstalled', { name: g.name }));
      sync(true);
    };
  });
}

// « Mettre à jour » sur un jeu GOG ou Epic géré par le launcher : la mise à jour part dans Téléchargements
async function storeUpdate(g) {
  toast(tr('gog.preparingUpdate', { name: g.name }));
  const r = await api.play(g.key);
  if (r && r.error) { toast(r.error); return; }
  if (!r) { toast(tr('toast.launching', { name: g.name })); return; } // compte déconnecté : on lance la version installée
  toast(tr('gog.updateQueued', { name: g.name }));
}

const _doActionGog = doAction;
// eslint-disable-next-line no-global-assign
doAction = async function (act, id, el) {
  const g = id ? byId(id) : null;
  if (g && g.store === 'gog') {
    if (act === 'install') return gogInstall(g);
    if (act === 'uninstall') return gogUninstall(g);
    if (act === 'play' && g.needsUpdate) return storeUpdate(g);
  }
  if (act === 'gog-pause') return api.gogPause(id);
  if (act === 'gog-resume') return api.gogResume(id);
  if (act === 'gog-cancel') return api.gogCancel(id);
  return _doActionGog(act, id, el);
};

// ---------- Réglages : page GOG ----------
PREF_CATS.splice(PREF_CATS.findIndex((c) => c.id === 'data'), 0, {
  id: 'gog', title: 'GOG', color: '#a35dd8',
  icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="10.8" r="2.8"/><path d="M14.8 10.8v3.4a2.8 2.8 0 0 1-5 1.7"/></svg>`,
  sets: ['gog', 'gog-installs'],
  intro: tr('gog.intro'),
});

const _settingsSystemGog = settingsSystem;
// eslint-disable-next-line no-global-assign
settingsSystem = function (prefs) {
  const s = prefs.settings || {};
  return _settingsSystemGog(prefs) + `
  <fieldset class="field set" data-set="gog"><legend>${tr('gog.account')}</legend>
    <div class="pick"><span class="path" id="gog-account">…</span><button type="button" class="btn btn-ghost" id="gog-login">${tr('epic.signIn')}</button></div>
    <div class="pick gog-nav"><button type="button" class="btn btn-ghost" id="gog-login-browser">${tr('epic.openBrowser')}</button></div>
    <small>${tr('gog.loginNote')}</small>
  </fieldset>
  <fieldset class="field set" data-set="gog-installs"><legend>${tr('gog.installs')}</legend>
    <div class="pick"><span class="path" id="gog-dir-path">${esc(s.gogDir || '')}</span><button type="button" class="btn btn-ghost" id="gog-pick-dir">${tr('set.change')}</button></div>
    <small>${tr('gog.folderHelp')}</small>
  </fieldset>`;
};

new MutationObserver(() => {
  const dlg = $('#settings');
  if (!dlg.open || !$('#gog-login', dlg) || dlg.dataset.gogWired === '1') return;
  dlg.dataset.gogWired = '1';
  dlg.addEventListener('close', () => { delete dlg.dataset.gogWired; }, { once: true });
  const paint = (st) => {
    const acc = $('#gog-account', dlg), btn = $('#gog-login', dlg);
    if (!acc || !btn) return;
    acc.textContent = st.connected ? `${tr('epic.connectedAs')}${st.username ? ` · ${st.username}` : ''}` : tr('epic.notConnected');
    btn.textContent = st.connected ? tr('epic.signOut') : tr('epic.signIn');
    btn.dataset.connected = st.connected ? '1' : '';
    const nav = $('#gog-login-browser', dlg);
    if (nav) (nav.closest('.row') || nav).hidden = st.connected;
  };
  // La connexion par navigateur remplace la fenêtre de réglages par la fenêtre « colle l'adresse »
  $('#gog-login-browser', dlg).onclick = () => { dlg.close(); gogConnectBrowser(); };
  api.gogStatus().then(paint);
  $('#gog-login', dlg).onclick = async (e) => {
    if (e.currentTarget.dataset.connected) { paint(await api.gogLogout()); toast(tr('gog.signedOut')); sync(true); return; }
    if (await gogConnect()) paint(await api.gogStatus());
  };
  $('#gog-pick-dir', dlg).onclick = async () => { const d = await api.gogPickDir(); if (d) $('#gog-dir-path', dlg).textContent = d; };
}).observe($('#settings'), { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
ROW_TITLES.push([(el) => el.querySelector('#gog-account'), tr('epic.accountRow')], [(el) => el.querySelector('#gog-login-browser'), tr('gog.rowGoogle')], [(el) => el.querySelector('#gog-dir-path'), tr('epic.rowDir')]);
