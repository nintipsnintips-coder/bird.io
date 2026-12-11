/* Mundo procedural compartido (cliente + servidor). Determinista por semilla. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BirdWorld = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TAU = Math.PI * 2;

  function rng(seed) {
    let a = seed | 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Reglas de juego compartidas */
  const RULES = {
    MAX_BIRDS: 150,
    scoreFor(k) { return 220 * k + 12 * k * k; },
    followersFor(score) {
      if (score <= 0) return 0;
      const k = Math.floor((-220 + Math.sqrt(48400 + 48 * score)) / 24);
      return Math.max(0, Math.min(RULES.MAX_BIRDS - 1, k));
    },
    scale(n) { return 1 + Math.min(n, 100) * 0.0065; },
    spacing(n) { return 30 * RULES.scale(n); },
    headR(n) { return 8 * RULES.scale(n); },
    bodyR(n) { return 9.5 * RULES.scale(n); },
    FOOD: [
      { id: 0, name: 'semilla', value: 20, w: [58, 38] },
      { id: 1, name: 'gusano', value: 50, w: [20, 24] },
      { id: 2, name: 'insecto', value: 80, w: [13, 18] },
      { id: 3, name: 'fruta', value: 150, w: [7, 15] },
      { id: 4, name: 'dorado', value: 600, w: [2, 5] },
      { id: 5, name: 'botin', value: 0, w: [0, 0] }
    ]
  };

  /* Biomas: datos puros, listos para ampliar con futuras actualizaciones */
  const BIOMES = {
    cielo: {
      name: 'Cielo y naturaleza',
      out: '#d3dad8', base: '#dde5cb',
      meadow: ['#e8eed4', '#d2dfbf', '#eeecd2', '#c9d9b8'],
      water: ['#a9c8cd', '#c9e0e1'], shore: '#e8e3c8',
      forest: ['#8fa97f', '#7f9b74', '#a3b98f'],
      rock: ['#a9a79d', '#c3c0b6'],
      mount: { dark: '#8a8678', light: '#dcd8ca', snow: '#f8f7f2' },
      flowers: ['#ffffff', '#f4e7a8', '#f1c6d1'], tuft: 'rgba(70,105,65,.28)'
    },
    otono: {
      name: 'Otoño dorado',
      out: '#dcd4c6', base: '#e7dcbf',
      meadow: ['#eee3c4', '#dfcf9f', '#e9d6b0', '#d6c597'],
      water: ['#a6c0c4', '#c6dbd9'], shore: '#e9dcb8',
      forest: ['#c68c4f', '#b56b3c', '#d3a65a'],
      rock: ['#a8a196', '#c4bdae'],
      mount: { dark: '#8d8070', light: '#dccfb9', snow: '#f6f1e6' },
      flowers: ['#f8f0d8', '#e8b66a', '#d98b5f'], tuft: 'rgba(120,90,50,.28)'
    }
  };

  function blob(R, n, wob) {
    const p1 = R() * TAU, p2 = R() * TAU, p3 = R() * TAU, out = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      out.push(1 + wob * (0.55 * Math.sin(a * 2 + p1) + 0.3 * Math.sin(a * 3 + p2) + 0.25 * Math.sin(a * 5 + p3)));
    }
    return out;
  }

  /* Traza un contorno orgánico suave */
  function blobPath(ctx, x, y, r, pts, k) {
    k = k || 1;
    const n = pts.length, P = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      P.push([x + Math.cos(a) * r * pts[i] * k, y + Math.sin(a) * r * pts[i] * k]);
    }
    ctx.beginPath();
    ctx.moveTo((P[0][0] + P[n - 1][0]) / 2, (P[0][1] + P[n - 1][1]) / 2);
    for (let i = 0; i < n; i++) {
      const c = P[i], d = P[(i + 1) % n];
      ctx.quadraticCurveTo(c[0], c[1], (c[0] + d[0]) / 2, (c[1] + d[1]) / 2);
    }
    ctx.closePath();
  }

  function generate(seed, biomeId, W, H) {
    const R = rng(seed);
    const rnd = (a, b) => a + (b - a) * R();
    const placed = [];
    const M = 320;
    function free(x, y, r, pad, types) {
      for (const p of placed) {
        if (types && types.indexOf(p.t) < 0) continue;
        const dx = p.x - x, dy = p.y - y, rr = p.r + r + pad;
        if (dx * dx + dy * dy < rr * rr) return false;
      }
      return true;
    }
    function place(t, rMin, rMax, pad, types, tries) {
      for (let i = 0; i < (tries || 90); i++) {
        const r = rnd(rMin, rMax);
        const x = rnd(M + r * 0.3, W - M - r * 0.3), y = rnd(M + r * 0.3, H - M - r * 0.3);
        if (free(x, y, r, pad, types)) { const o = { x, y, r, t }; placed.push(o); return o; }
      }
      return null;
    }
    const world = { W, H, seed, biome: BIOMES[biomeId] ? biomeId : 'cielo', lakes: [], mountains: [], forests: [], rocks: [], zones: [], meadows: [] };

    for (let i = 0; i < 15; i++) {
      const o = place('lake', 200, 480, 160); if (!o) continue;
      const L = { x: o.x, y: o.y, r: o.r, pts: blob(R, 26, 0.22), seed: (R() * 1e9) | 0, island: null };
      if (o.r > 290 && R() < 0.75) {
        const ir = o.r * rnd(0.26, 0.38), a = R() * TAU, d = o.r * rnd(0.05, 0.25);
        const isl = { x: o.x + Math.cos(a) * d, y: o.y + Math.sin(a) * d, r: ir, pts: blob(R, 18, 0.2), trees: [] };
        const nt = 4 + ((R() * 6) | 0);
        for (let t = 0; t < nt; t++) {
          const aa = R() * TAU, dd = Math.sqrt(R()) * ir * 0.62;
          isl.trees.push({ x: isl.x + Math.cos(aa) * dd, y: isl.y + Math.sin(aa) * dd, r: rnd(9, 15), c: (R() * 3) | 0 });
        }
        L.island = isl;
      }
      world.lakes.push(L);
    }
    for (let i = 0; i < 9; i++) {
      const o = place('mountain', 140, 300, 130); if (!o) continue;
      const mk = (x, y, r) => {
        const n = 10 + ((R() * 3) | 0);
        const m = { x, y, r, rot: R() * TAU, pts: [], inner: [], nz: [] };
        for (let k = 0; k < n; k++) { m.pts.push(rnd(0.78, 1.12)); m.inner.push(rnd(0.42, 0.62)); m.nz.push(rnd(-0.12, 0.12)); }
        return m;
      };
      world.mountains.push(mk(o.x, o.y, o.r));
      const extra = (R() * 3) | 0;
      for (let e = 0; e < extra; e++) {
        const a = R() * TAU, rr = o.r * rnd(0.55, 0.8);
        world.mountains.push(mk(o.x + Math.cos(a) * o.r * 0.95, o.y + Math.sin(a) * o.r * 0.95, rr));
      }
    }
    for (let i = 0; i < 28; i++) {
      const o = place('forest', 210, 520, 50, ['lake', 'mountain', 'forest']); if (!o) continue;
      const F = { x: o.x, y: o.y, r: o.r, trees: [] };
      const cnt = Math.floor(Math.PI * o.r * o.r / 5200 * rnd(0.6, 1));
      for (let t = 0; t < cnt; t++) {
        for (let tr = 0; tr < 8; tr++) {
          const a = R() * TAU, d = Math.pow(R(), 0.6) * o.r;
          const x = o.x + Math.cos(a) * d, y = o.y + Math.sin(a) * d;
          const edge = 1 - d / o.r;
          const rad = rnd(11, 22) * (0.65 + 0.35 * Math.min(1, edge * 3));
          let ok = true;
          for (let q = F.trees.length - 1; q >= 0 && q > F.trees.length - 40; q--) {
            const T = F.trees[q], dx = T.x - x, dy = T.y - y;
            if (dx * dx + dy * dy < 220) { ok = false; break; }
          }
          if (ok) { F.trees.push({ x, y, r: rad, c: (R() * 3) | 0 }); break; }
        }
      }
      world.forests.push(F);
    }
    for (let i = 0; i < 16; i++) {
      const o = place('zone', 260, 340, 200, ['lake', 'mountain', 'zone'], 100); if (!o) continue;
      world.zones.push({ x: o.x, y: o.y, r: o.r });
    }
    for (let i = 0; i < 280; i++) {
      let x, y; const m = R();
      if (m < 0.4 && world.mountains.length) {
        const q = world.mountains[(R() * world.mountains.length) | 0], a = R() * TAU, d = q.r * rnd(0.9, 1.5);
        x = q.x + Math.cos(a) * d; y = q.y + Math.sin(a) * d;
      } else if (m < 0.7 && world.lakes.length) {
        const q = world.lakes[(R() * world.lakes.length) | 0], a = R() * TAU, d = q.r * rnd(1.05, 1.3);
        x = q.x + Math.cos(a) * d; y = q.y + Math.sin(a) * d;
      } else { x = rnd(M, W - M); y = rnd(M, H - M); }
      if (!free(x, y, 10, 10, ['lake', 'mountain'])) continue;
      const rock = { x, y, r: rnd(7, 24), pts: [] };
      for (let k = 0; k < 7; k++) rock.pts.push(rnd(0.7, 1.12));
      world.rocks.push(rock);
    }
    for (let i = 0; i < 420; i++) world.meadows.push({ x: rnd(0, W), y: rnd(0, H), r: rnd(220, 640), c: (R() * 4) | 0 });
    return world;
  }

  /* Punto de aparición de comida valido (fuera de lagos) */
  function inLake(world, x, y) {
    for (const L of world.lakes) {
      const dx = x - L.x, dy = y - L.y;
      if (dx * dx + dy * dy < L.r * L.r * 0.7) return true;
    }
    return false;
  }

  return { TAU, rng, RULES, BIOMES, BIOME_ORDER: ['cielo', 'otono'], generate, blobPath, inLake };
});
