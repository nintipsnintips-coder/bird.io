/* Cliente de juego: red, interpolación, cámara, render y HUD. */
(function () {
  'use strict';
  const BW = BirdWorld, SK = BirdSkins, S = BirdSprites, A = BirdAudio, R = BW.RULES, TAU = Math.PI * 2;
  const $ = (id) => document.getElementById(id);
  const cv = $('game'), ctx = cv.getContext('2d');
  const touch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
  if (touch) document.body.classList.add('touch');

  /* ---------- Ajustes ---------- */
  const settings = Object.assign({ minimap: true, names: true, shadows: true, quality: touch ? 'media' : 'alta' }, safeJSON(localStorage.getItem('bird.set')));
  function safeJSON(s) { try { return JSON.parse(s) || {}; } catch (e) { return {}; } }
  function saveSettings() { try { localStorage.setItem('bird.set', JSON.stringify(settings)); } catch (e) {} }

  /* ---------- Estado ---------- */
  const G = {
    state: 'menu', sock: null, profile: null, me: 0, room: 0, W: 6400, H: 6400, terrain: null, biomeKey: '',
    players: new Map(), meta: new Map(), food: new Map(), renderT: 0, latestT: 0, haveSnap: false,
    cam: { x: 3200, y: 3200 }, zoom: 1, tz: 1, mouse: { x: 0, y: 0, has: false }, boost: false, ang: 0,
    hudme: null, lb: [], mm: [], mmTop: 0, fx: [], settings, lastDead: null, wasPlaying: false,
    stats: { online: 0, playing: 0, rooms: [] }
  };
  window.BirdGame = G;
  let cw = 0, ch = 0, dpr = 1, time = 0, last = 0, lastIn = 0, lastAng = 0, lastBoost = false, lastView = 0, flapT = 0;
  let combo = 0, comboT = 0, popAcc = 0, popT = 0;

  function token() {
    let t = null; try { t = localStorage.getItem('bird.token'); } catch (e) {}
    if (!t || !/^[a-f0-9]{32}$/.test(t)) {
      t = Array.from(crypto.getRandomValues(new Uint8Array(16))).map((b) => b.toString(16).padStart(2, '0')).join('');
      try { localStorage.setItem('bird.token', t); } catch (e) {}
    }
    return t;
  }

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cw = window.innerWidth; ch = window.innerHeight;
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); ctx._dpr = dpr;
  }
  window.addEventListener('resize', resize); resize();

  /* ---------- Red ---------- */
  const sock = G.sock = io({ transports: ['websocket', 'polling'] });
  let everConnected = false;
  sock.on('connect', () => {
    sock.emit('hello', { token: token(), name: ($('name-input').value || '') });
    if (everConnected && G.wasPlaying && G.state === 'playing') {
      sock.emit('play', { resume: true, name: G.name, skin: G.skin, view: viewHalf(), room: G.room });
    }
    everConnected = true;
    $('conn').classList.add('hidden');
  });
  sock.on('disconnect', () => { if (G.state === 'playing') { G.wasPlaying = true; $('conn').classList.remove('hidden'); } });
  sock.on('profile', (p) => { G.profile = p; if (G.onProfile) G.onProfile(p); });
  sock.on('stats', (s) => { G.stats = s; if (G.onStats) G.onStats(s); });
  sock.on('bought', (r) => { if (G.onBought) G.onBought(r); });
  sock.on('kicked', () => { G.state = 'menu'; showMenu(); $('kicked').classList.remove('hidden'); });
  sock.on('joined', (j) => {
    const fresh = !G.keepState || j.room !== G.room;
    if (fresh) { G.players.clear(); G.meta.clear(); G.food.clear(); G.haveSnap = false; G.fx.length = 0; }
    G.me = j.id; G.room = j.room; G.W = j.W; G.H = j.H; G.roomName = j.roomName;
    const key = j.biome + ':' + j.seed;
    if (G.biomeKey !== key) { G.terrain = new BirdTerrain(BW.generate(j.seed, j.biome, j.W, j.H), settings.quality); G.biomeKey = key; }
    if (!j.resumed) { G.cam.x = j.x; G.cam.y = j.y; G.ang = 0; }
    G.state = 'playing'; G.wasPlaying = true; G.keepState = false; G.lastDead = null;
    $('conn').classList.add('hidden'); $('dead').classList.add('hidden');
    $('hud').classList.remove('hidden');
    lastView = 0; lastIn = 0;
  });

  sock.on('snap', onSnap);
  sock.on('dead', (d) => {
    if (G.state !== 'playing') return;
    G.state = 'dead'; G.wasPlaying = false; G.lastDead = d; G.boost = false;
    A.die(); A.setBoost(false);
    const me = G.players.get(G.me);
    if (me && me.rx) scatter(me);
    G.hudme = null;
    setTimeout(() => { if (G.state === 'dead' && G.onDead) G.onDead(d); }, 750);
  });

  function onSnap(m) {
    const t = m.t;
    if (!G.haveSnap) { G.renderT = t - 110; G.haveSnap = true; }
    G.latestT = t;
    if (m.meta) for (const x of m.meta) G.meta.set(x[0], { name: x[1], skin: x[2] });
    const ab = m.p instanceof ArrayBuffer ? m.p : (m.p.buffer ? m.p.buffer.slice(m.p.byteOffset, m.p.byteOffset + m.p.byteLength) : new ArrayBuffer(0));
    const a = new Int16Array(ab);
    for (let o = 0; o < a.length;) {
      const id = a[o], n = a[o + 1], fl = a[o + 2], ang = a[o + 3] / 1000; o += 4;
      const xy = new Float32Array(n * 2);
      for (let j = 0; j < n * 2; j++) xy[j] = a[o + j] / 4;
      o += n * 2;
      let p = G.players.get(id);
      if (!p) { p = { id, states: [], n: 0, rx: null, ry: null, rang: null, pop: [], lastN: n, born: time }; G.players.set(id, p); }
      p.states.push({ t, n, xy, ang, fl });
      if (p.states.length > 8) p.states.shift();
      p.lastT = t;
      if (n > p.lastN) { for (let i = p.lastN; i < n; i++) p.pop[i] = time; }
      p.lastN = n;
    }
    if (m.fa) for (const f of m.fa) G.food.set(f[0], { id: f[0], x: f[1], y: f[2], t: f[3], v: f[4], ci: f[5] });
    if (m.fr) for (const id of m.fr) G.food.delete(id);
    if (m.lb) { G.lb = m.lb; renderLB(); }
    if (m.mm) G.mm = m.mm;
    if (m.me) { G.hudme = m.me; updateHud(); } else if (G.state === 'playing') G.hudme = null;
    if (m.ev) for (const e of m.ev) onEvent(e);
  }

  function onEvent(e) {
    if (e[0] === 0) {
      if (time - comboT < 0.7) combo++; else combo = 0;
      comboT = time; A.pickup(e[1], combo);
      popAcc += e[2];
    } else if (e[0] === 1) {
      A.grow(); const me = G.players.get(G.me);
      if (me && me.rx) G.fx.push({ k: 'ring', x: me.rx[0], y: me.ry[0], t0: time });
      toast('¡Tu bandada creció! ' + e[1]);
    } else if (e[0] === 2) { A.kill(); toast('Eliminaste a ' + e[1].toUpperCase()); }
    else if (e[0] === 3) {
      if (e[1] === G.me) return;
      const p = G.players.get(e[1]); if (p && p.rx) scatter(p);
      G.players.delete(e[1]);
    }
  }

  /* ---------- Efectos ---------- */
  function scatter(p) {
    const meta = G.meta.get(p.id) || { skin: 0 }, skin = SK.byIndex(meta.skin);
    const n = p.n;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = 40 + Math.random() * 120;
      G.fx.push({ k: 'bird', x: p.rx[i], y: p.ry[i], vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, ang: p.rang[i], spin: (Math.random() - 0.5) * 8, t0: time, skin, i, sc: R.scale(n) });
    }
  }
  function toast(msg) {
    const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg;
    const c = $('toasts'); c.appendChild(d); while (c.children.length > 3) c.removeChild(c.firstChild);
    setTimeout(() => d.remove(), 2700);
  }

  /* ---------- Interpolación ---------- */
  function pose(p, rt) {
    const st = p.states;
    let a = st[0], b = st[0];
    for (let i = st.length - 1; i >= 0; i--) { if (st[i].t <= rt) { a = st[i]; b = st[i + 1] || st[i]; break; } }
    const al = a === b ? 0 : Math.max(0, Math.min(1, (rt - a.t) / (b.t - a.t)));
    const n = b.n;
    if (!p.rx || p.rx.length < n) { p.rx = new Float32Array(R.MAX_BIRDS); p.ry = new Float32Array(R.MAX_BIRDS); p.rang = new Float32Array(R.MAX_BIRDS); }
    p.n = n; p.fl = b.fl;
    for (let i = 0; i < n; i++) {
      const bx = b.xy[i * 2], by = b.xy[i * 2 + 1];
      const ax = i < a.n ? a.xy[i * 2] : bx, ay = i < a.n ? a.xy[i * 2 + 1] : by;
      p.rx[i] = ax + (bx - ax) * al; p.ry[i] = ay + (by - ay) * al;
    }
    let d = b.ang - a.ang; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
    p.rang[0] = a.ang + d * al;
    for (let i = 1; i < n; i++) p.rang[i] = Math.atan2(p.ry[i - 1] - p.ry[i], p.rx[i - 1] - p.rx[i]);
  }

  /* ---------- Entrada ---------- */
  window.addEventListener('pointermove', (e) => { G.mouse.x = e.clientX; G.mouse.y = e.clientY; G.mouse.has = true; });
  cv.addEventListener('pointerdown', (e) => { G.mouse.x = e.clientX; G.mouse.y = e.clientY; G.mouse.has = true; if (e.pointerType === 'mouse' && e.button === 0) G.boost = true; });
  window.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') G.boost = false; });
  window.addEventListener('contextmenu', (e) => { if (G.state === 'playing') e.preventDefault(); });
  window.addEventListener('keydown', (e) => { if (e.code === 'Space' && G.state === 'playing') { G.boost = true; e.preventDefault(); } });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') G.boost = false; });
  window.addEventListener('blur', () => { G.boost = false; });
  const bb = $('boost-btn');
  const setB = (v) => { G.boost = v; bb.classList.toggle('on', v); };
  bb.addEventListener('pointerdown', (e) => { e.preventDefault(); setB(true); });
  bb.addEventListener('pointerup', () => setB(false)); bb.addEventListener('pointercancel', () => setB(false)); bb.addEventListener('pointerleave', () => setB(false));
  $('boost-panel').addEventListener('pointerdown', () => { if (touch) setB(true); });
  $('boost-panel').addEventListener('pointerup', () => { if (touch) setB(false); });

  function viewHalf() { return [Math.round(cw / 2 / G.tz + 40), Math.round(ch / 2 / G.tz + 40)]; }

  function sendInput(now) {
    if (G.state !== 'playing' || !G.mouse.has) return;
    const dx = G.mouse.x - cw / 2, dy = G.mouse.y - ch / 2;
    if (dx * dx + dy * dy > 400) G.ang = Math.atan2(dy, dx);
    const changed = Math.abs(G.ang - lastAng) > 0.015 || G.boost !== lastBoost;
    if (now - lastIn >= 33 && (changed || now - lastIn > 300)) {
      sock.volatile.emit('in', [Math.round(G.ang * 1000), G.boost ? 1 : 0]);
      lastIn = now; lastAng = G.ang; lastBoost = G.boost;
    }
    if (now - lastView > 800) { sock.emit('view', viewHalf()); lastView = now; }
  }

  /* ---------- API pública ---------- */
  G.play = function (name, skin, roomPref) {
    if (!sock.connected) return false;
    G.name = name; G.skin = skin;
    G.keepState = G.state === 'dead';
    G.freshJoin = G.state !== 'dead';
    $('dead').classList.add('hidden');
    sock.emit('play', { name, skin, view: viewHalf(), room: roomPref | 0 });
    return true;
  };
  G.leave = function () {
    sock.emit('leave');
    G.state = 'menu'; G.wasPlaying = false; G.players.clear(); G.food.clear(); G.meta.clear(); G.fx.length = 0; G.haveSnap = false;
    showMenu();
  };
  function showMenu() {
    $('hud').classList.add('hidden'); cv.classList.add('hidden'); $('dead').classList.add('hidden');
    $('menu').classList.remove('hidden'); BirdMenuBg.resume();
    if (G.onMenu) G.onMenu();
  }
  G.start = function () {
    $('menu').classList.add('hidden'); BirdMenuBg.pause(); cv.classList.remove('hidden');
    resize(); G.state = 'joining';
  };
  G.applyQuality = function () { if (G.terrain) G.terrain.setQuality(settings.quality); };
  G.saveSettings = saveSettings;

  /* ---------- HUD ---------- */
  const el = { size: $('st-size'), score: $('st-score'), rank: $('st-rank'), bar: $('boost-bar'), players: $('pill-players'), rec: $('pill-record'), lb: $('lb-list'), mmw: $('minimap-wrap') };
  const cache = {};
  function setText(k, e, v) { if (cache[k] !== v) { cache[k] = v; e.textContent = v; } }
  const nf = new Intl.NumberFormat('es-AR');
  function updateHud() {
    const m = G.hudme; if (!m) return;
    setText('size', el.size, 'Tamaño: ' + m[1]);
    setText('score', el.score, 'Puntos: ' + nf.format(m[0]));
    setText('rank', el.rank, 'Puesto ' + m[3] + '/' + m[4]);
    setText('pl', el.players, 'Jugadores: ' + m[4]);
    const best = Math.max(G.profile ? G.profile.bestScore : 0, m[0]);
    setText('rec', el.rec, 'Tu récord: ' + nf.format(best));
    el.bar.style.width = m[2] + '%';
    el.bar.className = m[8] ? 'empty' : m[2] < 25 ? 'low' : '';
    A.setBoost(!!m[5]);
  }
  function renderLB() {
    const rows = G.lb; let html = '', inTop = false;
    rows.forEach((r, i) => {
      const me = r[0] === G.me; if (me) inTop = true;
      html += `<li class="${me ? 'me' : ''}"><span class="n">${i + 1}.</span><span class="nm">${esc(r[1])}</span><span class="sc">${nf.format(r[2])}</span></li>`;
    });
    if (!inTop && G.hudme && G.state === 'playing') html += `<li class="me sep"><span class="n">${G.hudme[3]}.</span><span class="nm">${esc(G.name || '')}</span><span class="sc">${nf.format(G.hudme[0])}</span></li>`;
    el.lb.innerHTML = html;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  const mmc = $('minimap'), mg = mmc.getContext('2d');
  function drawMinimap(me) {
    el.mmw.style.display = settings.minimap ? '' : 'none';
    if (!settings.minimap) return;
    const S_ = mmc.width; mg.clearRect(0, 0, S_, S_);
    const k = S_ / G.W;
    mg.fillStyle = 'rgba(0,0,0,.08)';
    if (G.terrain) {
      mg.fillStyle = 'rgba(120,160,170,.45)';
      for (const L of G.terrain.world.lakes) { mg.beginPath(); mg.arc(L.x * k, L.y * k, L.r * k, 0, TAU); mg.fill(); }
      mg.fillStyle = 'rgba(110,100,85,.4)';
      for (const M of G.terrain.world.mountains) { mg.beginPath(); mg.arc(M.x * k, M.y * k, M.r * k * 0.8, 0, TAU); mg.fill(); }
    }
    const a = G.mm;
    for (let i = 0; i < a.length; i += 2) {
      mg.fillStyle = '#111'; mg.beginPath(); mg.arc(a[i] * 16 * k, a[i + 1] * 16 * k, i === 0 ? 4 : 2.6, 0, TAU); mg.fill();
      if (i === 0) { mg.strokeStyle = '#111'; mg.lineWidth = 1.5; mg.beginPath(); mg.arc(a[i] * 16 * k, a[i + 1] * 16 * k, 7, 0, TAU); mg.stroke(); }
    }
    if (me) {
      mg.save(); mg.translate(me.rx[0] * k, me.ry[0] * k); mg.rotate(me.rang[0] + Math.PI / 2);
      mg.fillStyle = '#c0392b'; mg.strokeStyle = '#fff'; mg.lineWidth = 1.5;
      mg.beginPath(); mg.moveTo(0, -9); mg.lineTo(6, 7); mg.lineTo(0, 3); mg.lineTo(-6, 7); mg.closePath(); mg.fill(); mg.stroke(); mg.restore();
    }
  }

  /* ---------- Render ---------- */
  const food = (f, me) => {
    const k = G.zoom;
    let x = f.x, y = f.y;
    if (me) {
      const dx = me.rx[0] - x, dy = me.ry[0] - y, d2 = dx * dx + dy * dy;
      if (d2 < 4900) { const d = Math.sqrt(d2), pull = (1 - d / 70) * 0.55; x += dx * pull; y += dy * pull; }
    }
    const sx = (x - G.cam.x) * k + cw / 2, sy = (y - G.cam.y) * k + ch / 2;
    if (sx < -30 || sy < -30 || sx > cw + 30 || sy > ch + 30) return;
    let sprite, rot, sc = 1;
    const sw = Math.sin(time * 1.7 + f.id);
    if (f.t === 1) { sprite = S.foodFrame(1, '', Math.floor(time * 5 + f.id) % 6); rot = f.id * 1.3; }
    else if (f.t === 2) { sprite = S.foodFrame(2, '', Math.floor(time * 9 + f.id) % 2); rot = f.id * 1.1 + sw * 0.2; }
    else if (f.t === 3) { sprite = S.foodFrame(3, '', 0); rot = sw * 0.2; sc = 1 + Math.sin(time * 2 + f.id) * 0.04; }
    else if (f.t === 4) { sprite = S.foodFrame(4, '', 0); rot = f.id + sw * 0.3; sc = 1 + Math.sin(time * 4 + f.id) * 0.1; }
    else if (f.t === 5) { const c = SK.byIndex(f.ci).colors[0]; sprite = S.foodFrame(5, c, 0); rot = f.id * 0.9 + sw * 0.3; sc = 0.7 + Math.min(1.3, f.v / 260); }
    else { sprite = S.foodFrame(0, '', 0); rot = f.id * 0.7 + sw * 0.3; }
    const q = k * sc * 0.5 * (G.foodScale || 1), c = Math.cos(rot) * q, s = Math.sin(rot) * q;
    ctx.setTransform(c * dpr, s * dpr, -s * dpr, c * dpr, sx * dpr, sy * dpr);
    ctx.drawImage(sprite, -40, -40, 80, 80);
  };

  const FR = S.FR;
  function drawFlock(p, isMe, pass) {
    const meta = G.meta.get(p.id) || { name: '', skin: 0 }, skin = SK.byIndex(meta.skin);
    const n = p.n, sc = R.scale(n), z = G.zoom, boosting = p.fl & 1;
    const cols = skin.colors, band = skin.band || 3;
    const ghost = p.fl & 2;
    const hz = boosting ? 5.4 : 3.3;
    const alpha = ghost ? 0.45 + 0.3 * Math.sin(time * 16) : 1;
    ctx.globalAlpha = pass === 'shadow' ? 0.12 * alpha : alpha;
    const shadowAtlas = pass === 'shadow' ? S.getAtlas('#000', '') : null;
    for (let i = n - 1; i >= 0; i--) {
      const sx = (p.rx[i] - G.cam.x) * z + cw / 2, sy = (p.ry[i] - G.cam.y) * z + ch / 2;
      if (sx < -60 || sy < -60 || sx > cw + 60 || sy > ch + 60) continue;
      let size = i === 0 ? 1.4 * sc : sc * (0.98 - 0.34 * (i / n));
      if (p.pop[i]) { const a = (time - p.pop[i]) / 0.5; if (a < 1) { const e = 1 + 2.2 * Math.pow(a - 1, 3) + 1.2 * Math.pow(a - 1, 2); size *= Math.max(0.01, a < 0 ? 0 : e); } else p.pop[i] = 0; }
      const ph = (time * hz + i * 0.085 + ((p.id * 7 + i * 13) % 17) * 0.043) % 1;
      const fr = Math.floor(ph * FR);
      const lat = Math.sin(time * 1.1 + i * 1.9 + p.id) * 1.9 * sc, wob = Math.sin(time * 1.3 + i * 2.3 + p.id) * 0.07;
      const a = p.rang[i];
      const ox = -Math.sin(a) * lat, oy = Math.cos(a) * lat;
      const color = cols.length > 1 ? cols[Math.floor(i / band) % cols.length] : cols[0];
      const atlas = pass === 'shadow' ? shadowAtlas : S.getAtlas(color, skin.outline);
      const off = pass === 'shadow' ? 5 * z : 0;
      S.drawBird(ctx, atlas, (i * 7 + p.id) % 3, fr, sx + ox * z + off, sy + oy * z + off * 1.5, a + wob, size * z);
    }
    ctx.globalAlpha = 1;
  }

  function drawLabel(p, isMe, top) {
    const meta = G.meta.get(p.id); if (!meta) return;
    const z = G.zoom, sc = R.scale(p.n);
    const sx = (p.rx[0] - G.cam.x) * z + cw / 2, sy = (p.ry[0] - G.cam.y) * z + ch / 2;
    if (sx < -80 || sy < -80 || sx > cw + 80 || sy > ch + 80) return;
    const fs = Math.max(13, Math.min(19, 15 * Math.sqrt(z) * 1.1));
    const y = sy - (22 * 1.4 * sc * z * 0.5 + 20 * sc * z) - 6;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `700 ${fs}px "Barlow Condensed","Arial Narrow",sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const name = meta.name.toUpperCase();
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineJoin = 'round';
    ctx.strokeText(name, sx, y - 9); ctx.fillStyle = '#101011'; ctx.fillText(name, sx, y - 9);
    ctx.beginPath(); ctx.moveTo(sx - 5, y - 3); ctx.lineTo(sx + 5, y - 3); ctx.lineTo(sx, y + 4); ctx.closePath(); ctx.fill();
    if (top) {
      const w = ctx.measureText(name).width, cx = sx - w / 2 - 13, cy = y - 9 - fs * 0.55;
      ctx.beginPath(); ctx.moveTo(cx - 6, cy + 5); ctx.lineTo(cx - 7, cy - 4); ctx.lineTo(cx - 3, cy); ctx.lineTo(cx, cy - 6); ctx.lineTo(cx + 3, cy); ctx.lineTo(cx + 7, cy - 4); ctx.lineTo(cx + 6, cy + 5); ctx.closePath(); ctx.fillStyle = '#b8891c'; ctx.fill();
    }
  }

  function drawFx() {
    const z = G.zoom;
    for (let i = G.fx.length - 1; i >= 0; i--) {
      const f = G.fx[i], t = time - f.t0;
      if (f.k === 'ring') {
        if (t > 0.7) { G.fx.splice(i, 1); continue; }
        const sx = (f.x - G.cam.x) * z + cw / 2, sy = (f.y - G.cam.y) * z + ch / 2, r = (20 + t * 130) * z;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.strokeStyle = `rgba(20,20,20,${0.5 * (1 - t / 0.7)})`; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, TAU); ctx.stroke();
      } else if (f.k === 'text') {
        if (t > 0.9) { G.fx.splice(i, 1); continue; }
        const sx = (f.x - G.cam.x) * z + cw / 2, sy = (f.y - G.cam.y) * z + ch / 2 - 46 * z - t * 34;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalAlpha = Math.min(1, (0.9 - t) * 2.2);
        ctx.font = '700 20px "Barlow Condensed","Arial Narrow",sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.strokeText(f.text, sx, sy); ctx.fillStyle = '#101011'; ctx.fillText(f.text, sx, sy);
        ctx.globalAlpha = 1;
      } else if (f.k === 'bird') {
        if (t > 1.3) { G.fx.splice(i, 1); continue; }
        const x = f.x + f.vx * t, y = f.y + f.vy * t, sx = (x - G.cam.x) * z + cw / 2, sy = (y - G.cam.y) * z + ch / 2;
        ctx.globalAlpha = Math.max(0, 1 - t / 1.3);
        const col = f.skin.colors[Math.floor(f.i / (f.skin.band || 3)) % f.skin.colors.length];
        S.drawBird(ctx, S.getAtlas(col, f.skin.outline), 0, Math.floor(time * 16 + f.i) % FR, sx, sy, f.ang + f.spin * t, f.sc * (1 - f.i / 300) * z);
        ctx.globalAlpha = 1;
      }
    }
  }

  let fpsAcc = 0, fpsN = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (ts - last) / 1000); last = ts;
    if (G.state === 'menu' || G.state === 'joining' && !G.haveSnap) { if (G.state === 'joining') { /* esperando 'joined' */ } return; }
    time += dt;
    // auto-calidad
    fpsAcc += dt; fpsN++;
    if (fpsAcc > 4) { const fps = fpsN / fpsAcc; if (fps < 26 && settings.quality !== 'baja' && !G.autoDown) { G.autoDown = true; settings.quality = settings.quality === 'alta' ? 'media' : 'baja'; G.applyQuality(); } fpsAcc = 0; fpsN = 0; }
    // reloj de render
    if (G.haveSnap) {
      G.renderT += dt * 1000;
      const target = G.latestT - 100, diff = target - G.renderT;
      if (Math.abs(diff) > 600) G.renderT = target; else G.renderT += diff * 0.06;
    }
    for (const [id, p] of G.players) {
      if (G.latestT - p.lastT > 700) { G.players.delete(id); continue; }
      pose(p, G.renderT);
    }
    const me = G.players.get(G.me);
    const meOk = me && me.rx && G.state === 'playing';
    // cámara
    const n = meOk ? me.n : (G.lastN || 1); if (meOk) G.lastN = n;
    const base = touch ? 760 : 900;
    G.tz = Math.max(0.42, Math.sqrt(cw * ch) / (base * (1 + 0.006 * Math.min(n, 110))));
    G.zoom += (G.tz - G.zoom) * (1 - Math.exp(-dt * 3));
    if (meOk) {
      const lx = me.rx[0] + Math.cos(me.rang[0]) * 28, ly = me.ry[0] + Math.sin(me.rang[0]) * 28;
      const k = 1 - Math.exp(-dt * 10);
      G.cam.x += (lx - G.cam.x) * k; G.cam.y += (ly - G.cam.y) * k;
      sendInput(performance.now());
      flapT -= dt; if (flapT <= 0) { A.flap(Math.min(2, 0.8 + n * 0.02)); flapT = 0.3; }
    }
    if (time - popT > 0.4 && popAcc > 0 && meOk) { G.fx.push({ k: 'text', t0: time, text: '+' + nf.format(popAcc), x: me.rx[0], y: me.ry[0] }); popAcc = 0; popT = time; }
    // ---- dibujo ----
    const T = G.terrain;
    if (!T) return;
    const cam = G.cam, z = G.zoom;
    T.draw(ctx, cam, cw, ch, z, 3);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (settings.quality !== 'baja') T.drawCloudShadows(ctx, cam, cw, ch, z, time);
    for (const f of G.food.values()) food(f, meOk ? me : null);
    const list = Array.from(G.players.values()).filter((p) => p.rx && p.n).sort((a, b) => (a === me) - (b === me));
    if (settings.shadows && settings.quality !== 'baja') for (const p of list) drawFlock(p, p === me, 'shadow');
    for (const p of list) drawFlock(p, p === me, 'body');
    drawFx();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (settings.names) { const topId = G.lb.length ? G.lb[0][0] : -1; for (const p of list) drawLabel(p, p === me, p.id === topId); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (settings.quality !== 'baja') {
      const avoid = meOk ? [(me.rx[0] - cam.x) * z + cw / 2, (me.ry[0] - cam.y) * z + ch / 2] : null;
      T.drawClouds(ctx, cam, cw, ch, z, time, avoid);
    }
    T.drawBorder(ctx, cam, cw, ch, z);
    if (G.state === 'playing') drawMinimap(meOk ? me : null);
  }
  requestAnimationFrame(frame);

  /* ---------- exportar utilidades para la UI ---------- */
  G.nf = nf; G.esc = esc; G.toast = toast; G.touch = touch;
})();
