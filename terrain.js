/* Terreno procedural por chunks (cacheados) + nubes con paralaje. */
(function () {
  'use strict';
  const BW = window.BirdWorld, TAU = Math.PI * 2, CS = 512;

  function rgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function mix(a, b, t) { return `rgb(${(a[0] + (b[0] - a[0]) * t) | 0},${(a[1] + (b[1] - a[1]) * t) | 0},${(a[2] + (b[2] - a[2]) * t) | 0})`; }
  function rgba(c, a) { return `rgba(${c[0]},${c[1]},${c[2]},${a})`; }
  function lighten(c, t) { return `rgb(${Math.min(255, c[0] + 255 * t) | 0},${Math.min(255, c[1] + 255 * t) | 0},${Math.min(255, c[2] + 255 * t) | 0})`; }

  let grain = null;
  function grainPattern(g) {
    if (!grain) {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const x = c.getContext('2d'), d = x.createImageData(128, 128);
      for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
      x.putImageData(d, 0, 0); grain = c;
    }
    return g.createPattern(grain, 'repeat');
  }

  class Terrain {
    constructor(world, quality) {
      this.world = world;
      this.pal = BW.BIOMES[world.biome] || BW.BIOMES.cielo;
      const P = this.pal;
      this.c = {
        base: rgb(P.base), meadow: P.meadow.map(rgb), water: P.water.map(rgb), shore: rgb(P.shore),
        forest: P.forest.map(rgb), rock: P.rock.map(rgb), md: rgb(P.mount.dark), ml: rgb(P.mount.light), ms: rgb(P.mount.snow)
      };
      this.setQuality(quality || 'alta');
      this.cache = new Map();
      this.index = new Map();
      const add = (arr, kind, r) => {
        for (const f of arr) {
          const rr = f.r * (r || 1.3);
          const x0 = Math.floor((f.x - rr) / CS), x1 = Math.floor((f.x + rr) / CS), y0 = Math.floor((f.y - rr) / CS), y1 = Math.floor((f.y + rr) / CS);
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const k = x + ',' + y; let e = this.index.get(k);
            if (!e) this.index.set(k, e = { meadows: [], zones: [], lakes: [], forests: [], mountains: [], rocks: [] });
            e[kind].push(f);
          }
        }
      };
      add(world.meadows, 'meadows', 1); add(world.zones, 'zones', 1.1); add(world.lakes, 'lakes', 1.4);
      add(world.forests, 'forests', 1.25); add(world.mountains, 'mountains', 1.5); add(world.rocks, 'rocks', 1.5);
      this.clouds = this.makeClouds(world.seed);
    }
    setQuality(q) { this.scale = q === 'alta' ? 1.4 : q === 'media' ? 1.1 : 0.8; this.cache && this.cache.clear(); }

    chunk(cx, cy) {
      const key = cx + ',' + cy;
      let c = this.cache.get(key);
      if (c) { this.cache.delete(key); this.cache.set(key, c); return c; }
      c = this.render(cx, cy);
      this.cache.set(key, c);
      if (this.cache.size > 44) this.cache.delete(this.cache.keys().next().value);
      return c;
    }

    render(cx, cy) {
      const S = this.scale, W = this.world, c = this.c, P = this.pal;
      const cv = document.createElement('canvas'); cv.width = cv.height = Math.ceil(CS * S);
      const g = cv.getContext('2d');
      g.scale(S, S); g.translate(-cx * CS, -cy * CS);
      g.fillStyle = P.base; g.fillRect(cx * CS - 2, cy * CS - 2, CS + 4, CS + 4);
      const e = this.index.get(cx + ',' + cy) || { meadows: [], zones: [], lakes: [], forests: [], mountains: [], rocks: [] };
      for (const m of e.meadows) {
        const col = c.meadow[m.c], gr = g.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r);
        gr.addColorStop(0, rgba(col, 0.8)); gr.addColorStop(1, rgba(col, 0));
        g.fillStyle = gr; g.fillRect(m.x - m.r, m.y - m.r, m.r * 2, m.r * 2);
      }
      // hierba y flores (semilla por chunk)
      const R = BW.rng(W.seed * 31 + cx * 7919 + cy * 104729);
      g.strokeStyle = P.tuft; g.lineWidth = 1; g.lineCap = 'round';
      g.beginPath();
      for (let i = 0; i < 110; i++) {
        const x = cx * CS + R() * CS, y = cy * CS + R() * CS;
        g.moveTo(x, y); g.lineTo(x - 1.5, y - 4 - R() * 3); g.moveTo(x, y); g.lineTo(x + 1.5, y - 3 - R() * 3);
      }
      g.stroke();
      for (let i = 0; i < 12; i++) {
        g.fillStyle = P.flowers[(R() * 3) | 0];
        g.beginPath(); g.arc(cx * CS + R() * CS, cy * CS + R() * CS, 1.1 + R() * 0.8, 0, TAU); g.fill();
      }
      // zonas de alimentación
      for (const z of e.zones) {
        const gr = g.createRadialGradient(z.x, z.y, z.r * 0.2, z.x, z.y, z.r);
        gr.addColorStop(0, 'rgba(255,255,236,.5)'); gr.addColorStop(1, 'rgba(255,255,236,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(z.x, z.y, z.r, 0, TAU); g.fill();
        g.save(); g.setLineDash([3, 11]); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; g.lineCap = 'round';
        g.beginPath(); g.arc(z.x, z.y, z.r * 0.9, 0, TAU); g.stroke(); g.restore();
        const zr = BW.rng((z.x * 13 + z.y * 7) | 0);
        for (let i = 0; i < 46; i++) {
          const a = zr() * TAU, d = Math.sqrt(zr()) * z.r * 0.92;
          g.fillStyle = P.flowers[(zr() * 3) | 0];
          g.beginPath(); g.arc(z.x + Math.cos(a) * d, z.y + Math.sin(a) * d, 1.4 + zr() * 1.4, 0, TAU); g.fill();
        }
      }
      for (const L of e.lakes) this.lake(g, L);
      // sombras + copas
      const trees = [];
      for (const F of e.forests) for (const t of F.trees) trees.push(t);
      for (const L of e.lakes) if (L.island) for (const t of L.island.trees) trees.push(t);
      const x0 = cx * CS - 30, x1 = cx * CS + CS + 30, y0 = cy * CS - 30, y1 = cy * CS + CS + 30;
      const vis = trees.filter((t) => t.x > x0 && t.x < x1 && t.y > y0 && t.y < y1).sort((a, b) => a.y - b.y);
      g.fillStyle = 'rgba(38,58,44,.26)';
      for (const t of vis) { g.beginPath(); g.arc(t.x + t.r * 0.35, t.y + t.r * 0.5, t.r, 0, TAU); g.fill(); }
      for (const t of vis) {
        const col = c.forest[t.c];
        g.fillStyle = mix(col, [30, 55, 38], 0.12); g.beginPath(); g.arc(t.x, t.y, t.r, 0, TAU); g.fill();
        g.fillStyle = rgba(col, 1); g.beginPath(); g.arc(t.x - t.r * 0.12, t.y - t.r * 0.14, t.r * 0.82, 0, TAU); g.fill();
        g.fillStyle = lighten(col, 0.1); g.beginPath(); g.arc(t.x - t.r * 0.3, t.y - t.r * 0.32, t.r * 0.5, 0, TAU); g.fill();
        g.fillStyle = lighten(col, 0.18); g.beginPath(); g.arc(t.x - t.r * 0.42, t.y - t.r * 0.44, t.r * 0.2, 0, TAU); g.fill();
      }
      for (const m of e.mountains) this.mountain(g, m);
      for (const r of e.rocks) this.rock(g, r);
      g.globalAlpha = 0.05; g.fillStyle = grainPattern(g);
      g.fillRect(cx * CS, cy * CS, CS, CS);
      return cv;
    }

    lake(g, L) {
      const c = this.c;
      BW.blobPath(g, L.x, L.y, L.r, L.pts, 1.07); g.fillStyle = rgba(c.shore, 1); g.fill();
      BW.blobPath(g, L.x, L.y, L.r, L.pts, 1);
      const gr = g.createRadialGradient(L.x - L.r * 0.2, L.y - L.r * 0.2, L.r * 0.1, L.x, L.y, L.r);
      gr.addColorStop(0, rgba(c.water[1], 1)); gr.addColorStop(1, rgba(c.water[0], 1));
      g.fillStyle = gr; g.fill();
      g.save(); g.clip();
      g.strokeStyle = 'rgba(40,85,95,.2)'; g.lineWidth = L.r * 0.1; BW.blobPath(g, L.x, L.y, L.r, L.pts, 1); g.stroke();
      const R = BW.rng(L.seed);
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.4; g.lineCap = 'round';
      for (let i = 0; i < 9; i++) {
        const a = R() * TAU, d = R() * L.r * 0.7, x = L.x + Math.cos(a) * d, y = L.y + Math.sin(a) * d, w = 10 + R() * 26;
        g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x, y - 4, x + w, y); g.stroke();
      }
      g.restore();
      const I = L.island;
      if (I) {
        BW.blobPath(g, I.x + 3, I.y + 4, I.r, I.pts, 1.1); g.fillStyle = 'rgba(30,60,70,.2)'; g.fill();
        BW.blobPath(g, I.x, I.y, I.r, I.pts, 1.1); g.fillStyle = rgba(c.shore, 1); g.fill();
        BW.blobPath(g, I.x, I.y, I.r, I.pts, 0.92); g.fillStyle = rgba(c.meadow[1], 1); g.fill();
      }
    }

    mountain(g, m) {
      const c = this.c, n = m.pts.length, LIGHT = -3 * Math.PI / 4;
      const pt = (k, f, arr) => {
        const a = (k % n) / n * TAU + m.rot, r = m.r * (arr ? arr[k % n] : m.pts[k % n]) * f;
        return [m.x + Math.cos(a) * r, m.y + Math.sin(a) * r];
      };
      g.fillStyle = 'rgba(45,45,35,.17)'; g.beginPath();
      for (let k = 0; k < n; k++) { const p = pt(k, 1); k ? g.lineTo(p[0] + m.r * 0.1, p[1] + m.r * 0.13) : g.moveTo(p[0] + m.r * 0.1, p[1] + m.r * 0.13); }
      g.closePath(); g.fill();
      const peak = [m.x - m.r * 0.05, m.y - m.r * 0.05];
      g.lineJoin = 'round'; g.lineWidth = 0.8; g.strokeStyle = 'rgba(70,64,52,.22)';
      for (let k = 0; k < n; k++) {
        const th = ((k + 0.5) / n) * TAU + m.rot, sh = Math.max(0, Math.min(1, 0.5 + 0.5 * Math.cos(th - LIGHT) + m.nz[k]));
        const a = pt(k, 1), b = pt(k + 1, 1), d = pt(k, 1, m.inner), e = pt(k + 1, 1, m.inner);
        g.fillStyle = mix(c.md, c.ml, sh);
        g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(e[0], e[1]); g.lineTo(d[0], d[1]); g.closePath(); g.fill(); g.stroke();
        const snowy = [(c.md[0] + (c.ml[0] - c.md[0]) * sh) | 0, (c.md[1] + (c.ml[1] - c.md[1]) * sh) | 0, (c.md[2] + (c.ml[2] - c.md[2]) * sh) | 0];
        g.fillStyle = mix(snowy, c.ms, 0.62);
        g.beginPath(); g.moveTo(d[0], d[1]); g.lineTo(e[0], e[1]); g.lineTo(peak[0], peak[1]); g.closePath(); g.fill(); g.stroke();
      }
    }

    rock(g, r) {
      const c = this.c, n = r.pts.length;
      const poly = (ox, oy, k) => {
        g.beginPath();
        for (let i = 0; i < n; i++) { const a = (i / n) * TAU, rr = r.r * r.pts[i] * k; i ? g.lineTo(r.x + ox + Math.cos(a) * rr, r.y + oy + Math.sin(a) * rr) : g.moveTo(r.x + ox + Math.cos(a) * rr, r.y + oy + Math.sin(a) * rr); }
        g.closePath();
      };
      poly(r.r * 0.22, r.r * 0.3, 1); g.fillStyle = 'rgba(0,0,0,.17)'; g.fill();
      poly(0, 0, 1); g.fillStyle = rgba(c.rock[0], 1); g.fill();
      poly(-r.r * 0.12, -r.r * 0.14, 0.66); g.fillStyle = rgba(c.rock[1], 1); g.fill();
    }

    /* ---------- nubes ---------- */
    makeClouds(seed) {
      const R = BW.rng(seed + 99), sprites = [], W = this.world.W;
      for (let v = 0; v < 6; v++) {
        const w = 420, cv = document.createElement('canvas'), sh = document.createElement('canvas');
        cv.width = sh.width = w; cv.height = sh.height = w * 0.6;
        const g = cv.getContext('2d'), gs = sh.getContext('2d');
        const n = 7 + ((R() * 5) | 0);
        for (let i = 0; i < n; i++) {
          const x = w * 0.2 + R() * w * 0.6, y = w * 0.3 + (R() - 0.5) * w * 0.14, r = 40 + R() * 70;
          for (const [ctx, col] of [[g, '255,255,255'], [gs, '30,40,40']]) {
            const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
            gr.addColorStop(0, `rgba(${col},.9)`); gr.addColorStop(0.55, `rgba(${col},.45)`); gr.addColorStop(1, `rgba(${col},0)`);
            ctx.fillStyle = gr; ctx.fillRect(x - r, y - r, r * 2, r * 2);
          }
        }
        sprites.push({ c: cv, s: sh, w, h: w * 0.6 });
      }
      const list = [];
      for (let i = 0; i < 46; i++) list.push({ v: (R() * 6) | 0, x: R() * (W * 1.3), y: -400 + R() * (W * 1.3), k: 0.9 + R() * 1.4, sp: 6 + R() * 10 });
      return { sprites, list };
    }

    /* ---------- dibujo ---------- */
    draw(ctx, cam, cw, ch, z, budget) {
      const W = this.world;
      ctx.setTransform(ctx._dpr, 0, 0, ctx._dpr, 0, 0);
      ctx.fillStyle = this.pal.out; ctx.fillRect(0, 0, cw, ch);
      const wx0 = cam.x - cw / 2 / z, wx1 = cam.x + cw / 2 / z, wy0 = cam.y - ch / 2 / z, wy1 = cam.y + ch / 2 / z;
      const cx0 = Math.max(0, Math.floor(wx0 / CS)), cx1 = Math.min(Math.floor(W.W / CS), Math.floor(wx1 / CS));
      const cy0 = Math.max(0, Math.floor(wy0 / CS)), cy1 = Math.min(Math.floor(W.H / CS), Math.floor(wy1 / CS));
      let made = 0;
      ctx.imageSmoothingEnabled = true;
      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const key = cx + ',' + cy;
          let c = this.cache.get(key);
          const sx = (cx * CS - cam.x) * z + cw / 2, sy = (cy * CS - cam.y) * z + ch / 2, s = CS * z + 1;
          if (!c) {
            if (made >= (budget || 3)) { ctx.fillStyle = this.pal.base; ctx.fillRect(sx, sy, s, s); continue; }
            c = this.chunk(cx, cy); made++;
          } else { this.cache.delete(key); this.cache.set(key, c); }
          ctx.drawImage(c, sx, sy, s, s);
        }
      }
    }

    drawCloudShadows(ctx, cam, cw, ch, z, t) {
      const { sprites, list } = this.clouds, Wd = this.world.W * 1.3 + 900;
      ctx.globalAlpha = 0.1;
      for (const c of list) {
        const sp = sprites[c.v], wx = ((c.x + t * c.sp) % Wd) - 450 + 90, wy = c.y + 130;
        const w = sp.w * c.k * z, h = sp.h * c.k * z, sx = (wx - cam.x) * z + cw / 2 - w / 2, sy = (wy - cam.y) * z + ch / 2 - h / 2;
        if (sx > cw || sy > ch || sx + w < 0 || sy + h < 0) continue;
        ctx.drawImage(sp.s, sx, sy, w, h);
      }
      ctx.globalAlpha = 1;
    }

    drawClouds(ctx, cam, cw, ch, z, t, avoid) {
      const { sprites, list } = this.clouds, Wd = this.world.W * 1.3 + 900, par = 1.22;
      for (const c of list) {
        const sp = sprites[c.v], wx = ((c.x + t * c.sp) % Wd) - 450, wy = c.y;
        const k = c.k * 1.15, w = sp.w * k * z, h = sp.h * k * z;
        const sx = (wx - cam.x * par) * z + cw / 2 - w / 2, sy = (wy - cam.y * par) * z + ch / 2 - h / 2;
        if (sx > cw || sy > ch || sx + w < 0 || sy + h < 0) continue;
        // se desvanece cuando pasa sobre el jugador para no tapar el juego
        let a = 0.34;
        if (avoid) {
          const dx = sx + w / 2 - avoid[0], dy = sy + h / 2 - avoid[1], d = Math.sqrt(dx * dx + dy * dy), R = Math.max(w, h) * 0.55;
          if (d < R) a *= 0.25 + 0.75 * (d / R);
        }
        ctx.globalAlpha = a;
        ctx.drawImage(sp.c, sx, sy, w, h);
      }
      ctx.globalAlpha = 1;
    }

    drawBorder(ctx, cam, cw, ch, z) {
      const W = this.world, B = 260;
      const x0 = (0 - cam.x) * z + cw / 2, x1 = (W.W - cam.x) * z + cw / 2, y0 = (0 - cam.y) * z + ch / 2, y1 = (W.H - cam.y) * z + ch / 2;
      ctx.fillStyle = this.pal.out;
      ctx.globalAlpha = 1;
      if (x0 > 0) ctx.fillRect(0, 0, x0, ch);
      if (x1 < cw) ctx.fillRect(x1, 0, cw - x1, ch);
      if (y0 > 0) ctx.fillRect(0, 0, cw, y0);
      if (y1 < ch) ctx.fillRect(0, y1, cw, ch - y1);
      const edge = (gx0, gy0, gx1, gy1, rx, ry, rw, rh) => {
        const gr = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
        gr.addColorStop(0, 'rgba(40,40,42,.55)'); gr.addColorStop(1, 'rgba(40,40,42,0)');
        ctx.fillStyle = gr; ctx.fillRect(rx, ry, rw, rh);
      };
      const bw = B * z;
      if (x0 > -bw) edge(x0, 0, x0 + bw, 0, x0, 0, bw, ch);
      if (x1 < cw + bw) edge(x1, 0, x1 - bw, 0, x1 - bw, 0, bw, ch);
      if (y0 > -bw) edge(0, y0, 0, y0 + bw, 0, y0, cw, bw);
      if (y1 < ch + bw) edge(0, y1, 0, y1 - bw, 0, y1 - bw, cw, bw);
      ctx.save(); ctx.setLineDash([14, 10]); ctx.strokeStyle = 'rgba(30,30,32,.7)'; ctx.lineWidth = 3;
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.restore();
    }
  }

  window.BirdTerrain = Terrain;
})();
