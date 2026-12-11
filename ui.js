/* Menú, skins, clasificación, ajustes y pantalla de resultados. */
(function () {
  'use strict';
  const G = BirdGame, SK = BirdSkins, A = BirdAudio, S = BirdSprites;
  const $ = (id) => document.getElementById(id);
  const nf = G.nf, esc = G.esc;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  let skinId = store.get('bird.skin', 'negro');
  if (!SK.byId[skinId]) skinId = 'negro';
  const nameIn = $('name-input');
  nameIn.value = store.get('bird.name', '');

  /* ---------- Logo animado ---------- */
  (function () {
    const c = $('logo-bird'), g = c.getContext('2d'), at = S.getAtlas('#0c0c0d', '');
    g._dpr = 1;
    let t = 0;
    (function loop() {
      requestAnimationFrame(loop);
      if ($('menu').classList.contains('hidden')) return;
      t += 0.016; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 120, 120);
      const fr = Math.floor(((t * 1.6) % 1) * S.FR);
      S.drawBird(g, at, 0, fr, 60, 60 + Math.sin(t * 2) * 2, -0.65, 2.6);
    })();
  })();

  /* ---------- Skins ---------- */
  function owned() { return (G.profile && G.profile.skins) || ['negro']; }
  function chipBg(s) {
    if (s.colors.length === 1) return s.colors[0];
    return 'linear-gradient(135deg,' + s.colors.slice(0, 4).join(',') + ')';
  }
  function renderSkins() {
    const box = $('skins'); box.innerHTML = '';
    const own = owned();
    SK.LIST.forEach((s) => {
      const b = document.createElement('button');
      b.className = 'chip' + (s.id === skinId ? ' sel' : '') + (own.includes(s.id) ? '' : ' locked');
      b.style.setProperty('--c', chipBg(s)); b.title = s.name; b.setAttribute('aria-label', s.name);
      b.onclick = () => { A.init(); A.click(); skinId = s.id; if (own.includes(s.id)) store.set('bird.skin', s.id); renderSkins(); };
      box.appendChild(b);
    });
    const s = SK.byId[skinId], isOwn = own.includes(skinId);
    $('skin-name').textContent = s.name + (s.special ? ' · especial' : '');
    const buy = $('skin-buy');
    if (isOwn) buy.classList.add('hidden');
    else {
      buy.classList.remove('hidden');
      const coins = G.profile ? G.profile.coins : 0;
      buy.innerHTML = '<i class="coin"></i>' + s.price + ' · DESBLOQUEAR';
      buy.classList.toggle('no', coins < s.price);
    }
  }
  $('skin-buy').onclick = () => {
    A.init();
    const s = SK.byId[skinId];
    if (!G.profile || G.profile.coins < s.price) { G.toast && flash($('coins')); return; }
    G.sock.emit('buy', { skin: skinId });
  };
  function flash(e) { e.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 260 }); }
  G.onBought = (r) => { if (r.ok) { A.unlock(); store.set('bird.skin', r.skin); } };

  G.onProfile = (p) => {
    $('coins-n').textContent = nf.format(p.coins);
    const best = Math.max(p.bestScore || 0, +store.get('bird.best', 0));
    $('menu-record').textContent = nf.format(best);
    renderSkins();
  };
  G.onStats = (s) => {
    $('online').textContent = nf.format(s.online) + ' en línea';
    const sel = $('server-select'), cur = sel.value;
    const html = '<option value="0">Automática</option>' + s.rooms.map((r) => `<option value="${r.id}">${esc(r.name)} (${r.players}/${r.max})</option>`).join('');
    if (sel.dataset.h !== html) { sel.innerHTML = html; sel.dataset.h = html; sel.value = cur; }
  };
  G.onMenu = () => { if (A.ctx) A.startMusic(); else A.musicOn = true; };

  /* ---------- Jugar ---------- */
  function cleanName() { return nameIn.value.replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 14); }
  function play() {
    A.init(); A.stopMusic(); A.click();
    const name = cleanName(); store.set('bird.name', name);
    const own = owned(); const skin = own.includes(skinId) ? skinId : 'negro';
    if (!G.sock.connected) { G.toast && alert('Sin conexión con el servidor. Reintentando…'); return; }
    G.start();
    G.play(name, skin, +$('server-select').value);
  }
  $('play-btn').onclick = play;
  nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') play(); });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && G.state === 'dead' && !$('again-btn').disabled) again();
  });

  /* ---------- Resultados ---------- */
  function mmss(s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  G.onDead = (d) => {
    $('dead-score').textContent = nf.format(d.score);
    $('d-birds').textContent = d.birds; $('d-kills').textContent = d.kills; $('d-time').textContent = mmss(d.dur);
    $('d-rank').textContent = '#' + d.rank; $('d-coins').textContent = '+' + d.coins;
    $('dead-best').classList.toggle('hidden', !d.newBest);
    $('dead-kicker').textContent = d.by ? 'TE ELIMINÓ ' + d.by.toUpperCase() : d.reason === 'border' ? 'TE ALEJASTE DEMASIADO' : d.reason === 'self' ? 'CHOCASTE CON TU BANDADA' : 'TU BANDADA SE DISPERSÓ';
    store.set('bird.best', Math.max(+store.get('bird.best', 0), d.bestScore));
    $('menu-record').textContent = nf.format(Math.max(d.bestScore, 0));
    $('coins-n').textContent = nf.format(d.totalCoins);
    const btn = $('again-btn'); btn.disabled = true; setTimeout(() => (btn.disabled = false), 450);
    $('dead').classList.remove('hidden');
  };
  function again() {
    A.click();
    const own = owned(); const skin = own.includes(skinId) ? skinId : 'negro';
    G.play(cleanName(), skin, 0);
  }
  $('again-btn').onclick = again;
  $('menu-btn').onclick = () => { A.click(); G.leave(); };
  $('kicked-btn').onclick = () => { $('kicked').classList.add('hidden'); };

  /* ---------- Modales ---------- */
  function openModal(id) { A.init(); A.click(); $(id).classList.remove('hidden'); }
  document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => b.closest('.modal').classList.add('hidden')));
  document.querySelectorAll('.modal').forEach((m) => m.addEventListener('pointerdown', (e) => { if (e.target === m) m.classList.add('hidden'); }));

  let period = 'day', metric = 'score';
  function loadRank() {
    const ol = $('rank-list'); ol.innerHTML = '<div class="empty">Cargando…</div>'; $('rank-you').textContent = '';
    const done = (r) => {
      if (!r.rows.length) { ol.innerHTML = '<div class="empty">Todavía no hay resultados. ¡Sé el primero!</div>'; return; }
      ol.innerHTML = r.rows.map((x, i) => `<li class="${x.you ? 'me' : ''}"><span class="n">${i + 1}</span><span class="nm">${esc(x.name)}</span><span class="v">${nf.format(x.value)}</span></li>`).join('');
      if (r.you) $('rank-you').textContent = 'TU PUESTO: #' + r.you.rank + ' · ' + nf.format(r.you.value) + (metric === 'birds' ? ' pájaros' : ' puntos');
    };
    if (G.sock.connected) G.sock.emit('lb', { period, metric }, done);
    else fetch('/api/leaderboard?period=' + period + '&metric=' + metric).then((r) => r.json()).then(done).catch(() => (ol.innerHTML = '<div class="empty">Sin conexión</div>'));
  }
  $('btn-rank').onclick = () => { openModal('modal-rank'); loadRank(); };
  function tabs(id, set) {
    $(id).querySelectorAll('button').forEach((b) => (b.onclick = () => {
      $(id).querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); set(b.dataset.v); A.click(); loadRank();
    }));
  }
  tabs('rank-period', (v) => (period = v)); tabs('rank-metric', (v) => (metric = v));

  /* ---------- Ajustes ---------- */
  $('btn-settings').onclick = () => openModal('modal-settings');
  const st = G.settings;
  [['vol-master', 'master'], ['vol-music', 'music'], ['vol-sfx', 'sfx']].forEach(([id, k]) => {
    const i = $(id); i.value = A.vol[k];
    i.oninput = () => { A.init(); A.setVolume(k, +i.value); if (k === 'sfx') A.click(); };
  });
  [['set-minimap', 'minimap'], ['set-names', 'names'], ['set-shadows', 'shadows']].forEach(([id, k]) => {
    const i = $(id); i.checked = !!st[k]; i.onchange = () => { st[k] = i.checked; G.saveSettings(); };
  });
  const q = $('set-quality'); q.value = st.quality;
  q.onchange = () => { st.quality = q.value; G.autoDown = true; G.applyQuality(); G.saveSettings(); };

  /* ---------- Audio: se activa con el primer gesto ---------- */
  const unlock = () => { A.init(); if (G.state === 'menu') A.startMusic(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
  A.musicOn = true;

  // vista previa animada de la skin
  (function () {
    const c = $('preview'), g = c.getContext('2d'); g._dpr = 1; let t = 0;
    (function loop() {
      requestAnimationFrame(loop);
      if ($('menu').classList.contains('hidden')) return;
      t += 0.016; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
      const s = SK.byId[skinId], n = 9;
      for (let i = n - 1; i >= 0; i--) {
        const u = i / n, x = 330 - i * 38, y = 75 + Math.sin(t * 1.4 - i * 0.55) * 22;
        const dy = Math.cos(t * 1.4 - i * 0.55) * 22 * 1.4;
        const col = s.colors.length > 1 ? s.colors[Math.floor(i / (s.band || 3)) % s.colors.length] : s.colors[0];
        const fr = Math.floor(((t * 2.2 + i * 0.09) % 1) * S.FR);
        S.drawBird(g, S.getAtlas(col, s.outline), (i * 7) % 3, fr, x, y, Math.PI + Math.atan2(dy, 38) * 0.8, (i ? 1.15 - u * 0.35 : 1.6));
      }
    })();
  })();

  renderSkins();
  $('menu-record').textContent = nf.format(+store.get('bird.best', 0));
})();
