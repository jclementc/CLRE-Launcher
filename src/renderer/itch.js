// ---------- Réglages : page itch.io ----------
// Compte itch.io par clé API : tous les jeux possédés apparaissent dans la bibliothèque, pas seulement ceux installés.
PREF_CATS.splice(PREF_CATS.findIndex((c) => c.id === 'data'), 0, {
  id: 'itch', title: 'itch.io', color: '#fa5c5c',
  icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5 5.5 5h13L20 9.5"/><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M5 12v7h14v-7"/><path d="M10 19v-3.5h4V19"/></svg>`,
  legends: ['Compte itch.io'],
  intro: 'Retrouve dans ta bibliothèque tous tes jeux itch.io : achetés, réclamés ou reçus dans un bundle.',
});

const _settingsSystemItch = settingsSystem;
// eslint-disable-next-line no-global-assign
settingsSystem = function (prefs) {
  return _settingsSystemItch(prefs) + `
  <fieldset class="field set"><legend>Compte itch.io</legend>
    <div class="pick"><span class="path" id="itch-account">…</span><button type="button" class="btn btn-ghost" id="itch-logout" hidden>Se déconnecter</button></div>
    <div class="pick" id="itch-connect-row"><input id="itch-key" type="password" autocomplete="off" spellcheck="false" placeholder="Colle ta clé API itch.io"><button type="button" class="btn btn-ghost" id="itch-connect">Connecter</button></div>
    <small id="itch-status">Crée une clé sur <a href="https://itch.io/user/settings/api-keys" target="_blank" rel="noreferrer">itch.io › Réglages › Clés API</a>. Le launcher s’en sert seulement pour lire ta liste de jeux, et la garde chiffrée sur ce PC. Les jeux s’installent avec l’app itch, ou depuis leur page si tu ne l’as pas</small>
  </fieldset>`;
};

new MutationObserver(() => {
  const dlg = $('#settings');
  if (!dlg.open || !$('#itch-connect', dlg) || dlg.dataset.itchWired === '1') return;
  dlg.dataset.itchWired = '1';
  dlg.addEventListener('close', () => { delete dlg.dataset.itchWired; }, { once: true });
  const paint = (st) => {
    $('#itch-account', dlg).textContent = st.connected ? `Connecté${st.username ? ` · ${st.username}` : ''}` : 'Pas connecté';
    // Pas d'attribut `hidden` : les règles .btn et .prefs-form .row (display: flex, !important) l'emporteraient
    $('#itch-logout', dlg).style.display = st.connected ? '' : 'none';
    const row = $('#itch-connect-row', dlg);
    (row.closest('.row') || row).classList.toggle('row-off', st.connected); // la ligne entière, libellé et aide compris
  };
  api.itchStatus().then(paint);
  const connect = async () => {
    const input = $('#itch-key', dlg), btn = $('#itch-connect', dlg);
    if (!input.value.trim()) return input.focus();
    btn.disabled = true; btn.textContent = 'Vérification…';
    try {
      const st = await api.itchConnect(input.value);
      input.value = '';
      paint(st);
      toast(`Compte itch.io connecté${st.username ? ` · ${st.username}` : ''} · tes jeux arrivent`);
    } catch (err) { toast(cleanErr(err)); } finally { btn.disabled = false; btn.textContent = 'Connecter'; }
  };
  $('#itch-connect', dlg).onclick = connect;
  // Entrée dans le champ : connecter, sans envoyer le formulaire des réglages
  $('#itch-key', dlg).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); connect(); } };
  $('#itch-logout', dlg).onclick = async () => { paint(await api.itchLogout()); toast('Compte itch.io déconnecté'); sync(true); };
}).observe($('#settings'), { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
ROW_TITLES.push([(el) => el.querySelector('#itch-account'), 'Compte'], [(el) => el.id === 'itch-connect-row', 'Clé API']);
