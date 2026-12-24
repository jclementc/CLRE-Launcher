// Installer les jeux Epic sans le Epic Games Launcher (via Legendary) : connexion, confirmation,
// désinstallation, et page « Epic Games » dans les réglages.
/* global state, api, esc, toast, modal, byId, PREF_CATS, ROW_TITLES, cleanErr, sync, $ */

const EPIC_TOOL_NOTE = tr('epic.toolNote');

async function epicConnect() {
  toast(tr('epic.opening'));
  try {
    const s = await api.epicLogin();
    toast(tr('epic.connected', { name: s.username ? ` · ${s.username}` : '' }));
    sync(true);
    return true;
  } catch (e) { toast(cleanErr(e)); return false; }
}

// Connexion dans le navigateur : la page Epic finit sur un texte JSON qu'on colle dans le launcher
function epicConnectBrowser() {
  api.epicLoginBrowser();
  return new Promise((resolve) => {
    let busy = false;
    modal(`<h2>${tr('epic.browserTitle')}</h2>
      <p class="sub">${tr('epic.browserHelp')}</p>
      <label class="field">${tr('epic.pageText')}<input name="code" required placeholder='{"redirectUrl":"…","authorizationCode":"…"}' autocomplete="off" autofocus></label>
      <small class="sub" id="epic-code-err"></small>
      <div class="m-actions"><button type="button" class="btn btn-ghost" id="epic-reopen">${tr('epic.reopen')}</button><button type="button" class="btn btn-ghost" data-close>${tr('common.cancel')}</button><button type="submit" class="btn btn-light">${tr('epic.validate')}</button></div>`,
    (dlg, form) => {
      dlg.addEventListener('close', () => { if (!busy) resolve(false); }, { once: true });
      $('#epic-reopen', dlg).onclick = () => api.epicLoginBrowser();
      form.onsubmit = async (e) => {
        e.preventDefault();
        const err = $('#epic-code-err', dlg);
        err.textContent = tr('epic.connecting');
        try {
          const s = await api.epicLoginCode(new FormData(form).get('code'));
          busy = true;
          dlg.close();
          toast(tr('epic.connected', { name: s.username ? ` · ${s.username}` : '' }));
          sync(true);
          resolve(true);
        } catch (x) { err.textContent = cleanErr(x); }
      };
    });
  });
}

async function epicInstall(g) {
  if (g.thirdParty) { toast(tr('epic.otherLauncher', { name: g.name })); return; }
  let st = await api.epicStatus();
  if (!st.connected) {
    const ok = await new Promise((resolve) => {
      let picked = false;
      modal(`<h2>${tr('epic.needAccount')}</h2>
        <p class="sub">${tr('epic.needHelp', { name: esc(g.name) })}</p>
        <small>${esc(EPIC_TOOL_NOTE)} ${tr('epic.otherLogin')}</small>
        <div class="m-actions"><button type="button" class="btn btn-ghost" id="epic-egl">${tr('epic.viaEgl')}</button><button type="button" class="btn btn-ghost" id="epic-browser">${tr('epic.inBrowser')}</button><button type="submit" class="btn btn-light">${tr('epic.signIn')}</button></div>`,
      (dlg, form) => {
        dlg.addEventListener('close', () => { if (!picked) resolve(false); }, { once: true });
        $('#epic-egl', dlg).onclick = () => { dlg.close(); api.epicInstallEgl(g.key); toast(tr('epic.askedEgl', { name: g.name })); };
        $('#epic-browser', dlg).onclick = () => { picked = true; dlg.close(); epicConnectBrowser().then(resolve); };
        form.onsubmit = (e) => { e.preventDefault(); picked = true; dlg.close(); epicConnect().then(resolve); };
      });
    });
    if (!ok) return;
    st = await api.epicStatus();
  }
  modal(`<h2>${tr('home.installName', { name: esc(g.name) })}</h2>
    <p class="sub">${tr('epic.installHelp')}</p>
    <div class="pick"><span class="path" id="epic-target">${esc(st.dir)}</span><button type="button" class="btn btn-ghost" id="epic-dir">${tr('set.change')}</button></div>
    <small>${tr('epic.folderHelp')}</small>
    <div class="m-actions"><button type="button" class="btn btn-ghost" data-close>${tr('common.cancel')}</button><button type="submit" class="btn btn-light">${tr('common.install')}</button></div>`,
  (dlg, form) => {
    $('#epic-dir', dlg).onclick = async () => { const d = await api.epicPickDir(); if (d) $('#epic-target', dlg).textContent = d; };
    form.onsubmit = async (e) => {
      e.preventDefault();
      dlg.close();
      const r = await api.install(g.key);
      if (r && r.error) { toast(r.error); return; }
      if (r && r.needLogin) { toast(tr('epic.needAccount')); return; }
      toast(tr('epic.queued', { name: g.name }));
    };
  });
}

function epicUninstall(g) {
  modal(`<h2>${tr('epic.uninstallAsk', { name: esc(g.name) })}</h2>
    <p class="sub">${tr('epic.uninstallHelp', { dir: esc(g.installDir || tr('epic.yourDisk')) })}</p>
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

const _doActionEpic = doAction;
// eslint-disable-next-line no-global-assign
doAction = async function (act, id, el) {
  const g = id ? byId(id) : null;
  if (g && g.store === 'epic') {
    if (act === 'install') return epicInstall(g);
    if (act === 'uninstall' && g.viaLegendary) return epicUninstall(g);
    if (act === 'play' && g.viaLegendary && g.needsUpdate) return storeUpdate(g);
  }
  if (act === 'epic-pause') return api.epicPause(id);
  if (act === 'epic-resume') return api.epicResume(id);
  if (act === 'epic-cancel') return api.epicCancel(id);
  return _doActionEpic(act, id, el);
};

// ---------- Réglages : page Epic Games ----------
PREF_CATS.splice(PREF_CATS.findIndex((c) => c.id === 'data'), 0, {
  id: 'epic', title: 'Epic Games', color: '#2a2a2d',
  icon: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14v14l-7 4-7-4Z"/><path d="M10 8H8v6h2M8 11h2M13 8v6M16 8h-1v6"/></svg>',
  sets: ['epic', 'epic-installs'],
  intro: tr('epic.intro'),
});

const _settingsSystemEpic = settingsSystem;
// eslint-disable-next-line no-global-assign
settingsSystem = function (prefs) {
  const s = prefs.settings || {};
  return _settingsSystemEpic(prefs) + `
  <fieldset class="field set" data-set="epic"><legend>${tr('epic.account')}</legend>
    <div class="pick"><span class="path" id="epic-account">…</span><button type="button" class="btn btn-ghost" id="epic-login">${tr('epic.signIn')}</button></div>
    <div class="pick"><button type="button" class="btn btn-ghost" id="epic-login-browser">${tr('epic.openBrowser')}</button></div>
    <small>${esc(EPIC_TOOL_NOTE)} ${tr('epic.loginNote')}</small>
  </fieldset>
  <fieldset class="field set" data-set="epic-installs"><legend>${tr('epic.installs')}</legend>
    <div class="pick"><span class="path" id="epic-dir-path">${esc(s.epicDir || '')}</span><button type="button" class="btn btn-ghost" id="epic-pick-dir">${tr('set.change')}</button></div>
    <small>${tr('epic.eglNote')}</small>
  </fieldset>`;
};

new MutationObserver(() => {
  const dlg = $('#settings');
  if (!dlg.open || !$('#epic-login', dlg) || dlg.dataset.epicWired === '1') return;
  dlg.dataset.epicWired = '1';
  dlg.addEventListener('close', () => { delete dlg.dataset.epicWired; }, { once: true });
  const paint = (st) => {
    const acc = $('#epic-account', dlg), btn = $('#epic-login', dlg);
    if (!acc || !btn) return;
    acc.textContent = st.connected ? `${tr('epic.connectedAs')}${st.username ? ` · ${st.username}` : ''}` : tr('epic.notConnected');
    btn.textContent = st.connected ? tr('epic.signOut') : tr('epic.signIn');
    btn.dataset.connected = st.connected ? '1' : '';
    const nav = $('#epic-login-browser', dlg);
    if (nav) (nav.closest('.row') || nav).hidden = st.connected;
  };
  $('#epic-login-browser', dlg).onclick = () => { dlg.close(); epicConnectBrowser(); };
  api.epicStatus().then(paint);
  $('#epic-login', dlg).onclick = async (e) => {
    const b = e.currentTarget;
    if (b.dataset.connected) { paint(await api.epicLogout()); toast(tr('epic.signedOut')); sync(true); return; }
    b.disabled = true;
    if (await epicConnect()) paint(await api.epicStatus());
    b.disabled = false;
  };
  $('#epic-pick-dir', dlg).onclick = async () => { const d = await api.epicPickDir(); if (d) $('#epic-dir-path', dlg).textContent = d; };
}).observe($('#settings'), { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
ROW_TITLES.push([(el) => el.querySelector('#epic-account'), tr('epic.accountRow')], [(el) => el.querySelector('#epic-login-browser'), tr('epic.rowGoogle')], [(el) => el.querySelector('#epic-dir-path'), tr('epic.rowDir')]);
