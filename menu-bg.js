/* Fondo animado del menú: cielo suave con bandadas volando lentamente. */
(function () {
  'use strict';
  const S = BirdSprites, cv = document.getElementById('bg'), ctx = cv.getContext('2d');
  const BIRD = S.getAtlas('#0b0b0c', '');
  let w = 0, h = 0, dpr = 1, running = true, last = 0, time = 0;
  const clouds = BirdTerrain.prototype.makeClouds.call({ world: { W: 3000 } }, 11);

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = window.innerWidth; h = window.innerHeight;
    cv.width = w * dpr; cv.height = h * dpr; ctx._dpr = dpr;
  }
  window.addEventListener('resize', resize); resize();

  function mkFlock(n, scale, alpha, speed) {
    const f = { x: Math.random() * w, y: Math.random() * h, ang: Math.random() * 6.28, n, scale, alpha, speed, path: [], turn: 0, tt: 0, ph: Math.random() * 9 };
    for (let i = 0; i < 400; i++) { f.path.push([f.x - Math.cos(f.ang) * (400 - i) * 3, f.y - Math.sin(f.ang) * (400 - i) * 3]); }
    return f;
  }
  const flocks = [mkFlock(26, 1.5, 1, 62), mkFlock(16, 1.15, 0.95, 54), mkFlock(34, 0.8, 0.7, 46), mkFlock(12, 0.62, 0.5, 38), mkFlock(20, 0.5, 0.42, 34), mkFlock(7, 1.9, 1, 70)];

  function step(f, dt) {
    f.tt -= dt;
    if (f.tt <= 0) { f.turn = (Math.random() - 0.5) * 0.5; f.tt = 2 + Math.random() * 4; }
    const m = 160;
    if (f.x < -m || f.x > w + m || f.y < -m || f.y > h + m) {
      const a = Math.atan2(h / 2 - f.y, w / 2 - f.x); let d = a - f.ang;
      while (d > Math.PI) d -= 6.283; while (d < -Math.PI) d += 6.283;
      f.turn = Math.max(-0.7, Math.min(0.7, d * 1.2));
    }
    f.ang += f.turn * dt;
    f.x += Math.cos(f.ang) * f.speed * dt; f.y += Math.sin(f.ang) * f.speed * dt;
    f.path.push([f.x, f.y]);
    const need = f.n * 34 * f.scale / (f.speed * dt) + 40;
    if (f.path.length > need * 1.5) f.path.splice(0, f.path.length - Math.ceil(need));
  }

  function drawFlock(f) {
    const K = Math.max(0.5, Math.min(1, Math.min(w, h) / 760));
    const sp = 34 * f.scale; let acc = 0, need = 0, cx = f.x, cy = f.y, idx = 0;
    const pts = [[f.x, f.y, f.ang]];
    for (let k = f.path.length - 2; k >= 0 && pts.length < f.n; k--) {
      const p = f.path[k]; let dx = p[0] - cx, dy = p[1] - cy, d = Math.hypot(dx, dy);
      while (acc + d >= sp && pts.length < f.n) {
        const t = (sp - acc) / d; cx += dx * t; cy += dy * t; pts.push([cx, cy, 0]);
        dx = p[0] - cx; dy = p[1] - cy; d = Math.hypot(dx, dy); acc = 0; if (d < 1e-6) break;
      }
      acc += d; cx = p[0]; cy = p[1];
    }
    ctx.globalAlpha = f.alpha;
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i], q = i ? pts[i - 1] : null;
      const ang = q ? Math.atan2(q[1] - p[1], q[0] - p[0]) : f.ang;
      const sc = f.scale * K * (i ? 0.9 - 0.3 * (i / f.n) : 1.3);
      const fr = Math.floor(((time * 1.9 + i * 0.1 + f.ph) % 1) * S.FR);
      const ox = Math.sin(time * 0.8 + i * 1.7) * 2, oy = Math.cos(time * 0.7 + i * 1.3) * 2;
      S.drawBird(ctx, BIRD, (i * 7) % 3, fr, p[0] + ox, p[1] + oy, ang, sc);
    }
    ctx.globalAlpha = 1;
  }

  function frame(ts) {
    requestAnimationFrame(frame);
    if (!running) return;
    const dt = Math.min(0.1, (ts - last) / 1000); last = ts; time += dt;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#f1f3ee'); g.addColorStop(1, '#dde3df');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const { sprites, list } = clouds, Wd = 4200;
    ctx.globalAlpha = 0.5;
    for (const c of list) {
      const sp = sprites[c.v], x = ((c.x * 1.1 + time * c.sp * 0.7) % Wd) - 500, y = (c.y * 0.35) % (h + 200) - 100;
      const k = c.k * 1.3, cw = sp.w * k, ch = sp.h * k;
      ctx.drawImage(sp.c, x - cw / 2, y - ch / 2, cw, ch);
    }
    ctx.globalAlpha = 1;
    for (const f of flocks) { step(f, dt); drawFlock(f); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    v.addColorStop(0, 'rgba(233,236,230,0)'); v.addColorStop(1, 'rgba(210,216,210,.5)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);
  }
  requestAnimationFrame(frame);
  window.BirdMenuBg = { pause() { running = false; cv.classList.add('hidden'); }, resume() { running = true; cv.classList.remove('hidden'); } };
})();
