// ---------- Réglages : page itch.io ----------
// Compte itch.io par clé API : tous les jeux possédés apparaissent dans la bibliothèque, pas seulement ceux installés.
PREF_CATS.splice(PREF_CATS.findIndex((c) => c.id === 'data'), 0, {
  id: 'itch', title: 'itch.io', color: '#fa5c5c',
  icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5 5.5 5h13L20 9.5"/><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M5 12v7h14v-7"/><path d="M10 19v-3.5h4V19"/></svg>`,
  sets: ['itch'],
  intro: tr('itch.intro'),
});

const _settingsSystemItch = settingsSystem;
// eslint-disable-next-line no-global-assign
settingsSystem = function (prefs) {
  return _settingsSystemItch(prefs) + `
  <fieldset class="field set" data-set="itch"><legend>${tr('itch.account')}</legend>
    <div class="pick"><span class="path" id="itch-account">…</span><button type="button" class="btn btn-ghost" id="itch-logout" hidden>${tr('epic.signOut')}</button></div>
    <div class="pick" id="itch-connect-row"><input id="itch-key" type="password" autocomplete="off" spellcheck="false" placeholder="${tr('itch.paste')}"><button type="button" class="btn btn-ghost" id="itch-connect">${tr('itch.connect')}</button></div>
    <small id="itch-status">${tr('itch.create')} <a href="https://itch.io/user/settings/api-keys" target="_blank" rel="noreferrer">${tr('itch.keysPage')}</a>${tr('itch.help')}</small>
  </fieldset>`;
};

new MutationObserver(() => {
  const dlg = $('#settings');
  if (!dlg.open || !$('#itch-connect', dlg) || dlg.dataset.itchWired === '1') return;
  dlg.dataset.itchWired = '1';
  dlg.addEventListener('close', () => { delete dlg.dataset.itchWired; }, { once: true });
  const paint = (st) => {
    $('#itch-account', dlg).textContent = st.connected ? `${tr('epic.connectedAs')}${st.username ? ` · ${st.username}` : ''}` : tr('epic.notConnected');
    // Pas d'attribut `hidden` : les règles .btn et .prefs-form .row (display: flex, !important) l'emporteraient
    $('#itch-logout', dlg).style.display = st.connected ? '' : 'none';
    const row = $('#itch-connect-row', dlg);
    (row.closest('.row') || row).classList.toggle('row-off', st.connected); // la ligne entière, libellé et aide compris
  };
  api.itchStatus().then(paint);
  const connect = async () => {
    const input = $('#itch-key', dlg), btn = $('#itch-connect', dlg);
    if (!input.value.trim()) return input.focus();
    btn.disabled = true; btn.textContent = tr('set.checking');
    try {
      const st = await api.itchConnect(input.value);
      input.value = '';
      paint(st);
      toast(tr('itch.connected', { name: st.username ? ` · ${st.username}` : '' }));
    } catch (err) { toast(cleanErr(err)); } finally { btn.disabled = false; btn.textContent = tr('itch.connect'); }
  };
  $('#itch-connect', dlg).onclick = connect;
  // Entrée dans le champ : connecter, sans envoyer le formulaire des réglages
  $('#itch-key', dlg).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); connect(); } };
  $('#itch-logout', dlg).onclick = async () => { paint(await api.itchLogout()); toast(tr('itch.signedOut')); sync(true); };
}).observe($('#settings'), { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
ROW_TITLES.push([(el) => el.querySelector('#itch-account'), tr('epic.accountRow')], [(el) => el.id === 'itch-connect-row', tr('itch.key')]);
