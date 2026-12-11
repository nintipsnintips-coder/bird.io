'use strict';
const cfg = require('./config');
const BW = require('../public/js/world.js');
const SK = require('../public/js/skins.js');
const db = require('./db');
const R = BW.RULES;

const MASK = 2047;
const CELL = 96, GN = Math.ceil(cfg.WORLD / CELL) + 2;
const FCELL = 128, FN = Math.ceil(cfg.WORLD / FCELL) + 2;
const MAXSEG = 40 * R.MAX_BIRDS + 64;
let PID = 1, FID = 1;

function angDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

class Room {
  constructor(id, biome, seed) {
    this.id = id;
    this.biome = biome;
    this.seed = seed;
    this.W = cfg.WORLD; this.H = cfg.WORLD;
    this.name = BW.BIOMES[biome].name + ' #' + id;
    this.world = BW.generate(seed, biome, this.W, this.H);
    this.players = new Map();
    this.clients = new Map();
    this.tick = 0;
    this.emptySince = Date.now();
    // comida
    this.foods = new Map();
    this.fgrid = Array.from({ length: FN * FN }, () => []);
    this.baseFood = 0;
    this.drops = new Set();
    // rejilla de colisiones
    this.gHead = new Int32Array(GN * GN);
    this.gNext = new Int32Array(MAXSEG);
    this.sOwn = new Array(MAXSEG);
    this.sIdx = new Int16Array(MAXSEG);
    this.sx = new Float32Array(MAXSEG);
    this.sy = new Float32Array(MAXSEG);
    this.deathFx = [];
    this.sorted = [];
    this.rankMap = new Map();
    this.lb = [];
    this.lbVer = 0;
    this.mm = [];
    this.mmVer = 0;
    this.buf = new Int16Array(40 * (4 + 2 * R.MAX_BIRDS) + 256);
    while (this.baseFood < cfg.FOOD_TARGET) this.addBaseFood();
  }

  get count() { return this.players.size; }

  /* ---------- comida ---------- */
  fcell(x, y) { return clamp((y / FCELL) | 0, 0, FN - 1) * FN + clamp((x / FCELL) | 0, 0, FN - 1); }
  addFood(f) {
    f.id = FID++;
    const cell = this.fgrid[this.fcell(f.x, f.y)];
    f.cell = cell; f.gi = cell.length; cell.push(f);
    this.foods.set(f.id, f);
    if (f.t === 5) this.drops.add(f); else this.baseFood++;
  }
  removeFood(f) {
    const cell = f.cell, last = cell[cell.length - 1];
    cell[f.gi] = last; last.gi = f.gi; cell.pop();
    this.foods.delete(f.id);
    if (f.t === 5) this.drops.delete(f); else this.baseFood--;
  }
  addBaseFood() {
    const inZone = Math.random() < 0.5 && this.world.zones.length;
    let x, y;
    for (let i = 0; i < 8; i++) {
      if (inZone) {
        const z = this.world.zones[(Math.random() * this.world.zones.length) | 0];
        const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * z.r;
        x = z.x + Math.cos(a) * d; y = z.y + Math.sin(a) * d;
      } else { x = 120 + Math.random() * (this.W - 240); y = 120 + Math.random() * (this.H - 240); }
      if (!BW.inLake(this.world, x, y)) break;
    }
    const w = R.FOOD.slice(0, 5).map((f) => f.w[inZone ? 1 : 0]);
    let s = w.reduce((a, b) => a + b, 0) * Math.random(), t = 0;
    for (; t < 4; t++) { s -= w[t]; if (s <= 0) break; }
    this.addFood({ x, y, t, v: R.FOOD[t].value, ci: 0, exp: 0 });
  }

  /* ---------- clientes ---------- */
  addClient(sock, profile) {
    const c = {
      sock, uid: sock.data.uid, profile, player: null, cx: this.W / 2, cy: this.H / 2, vw: 900, vh: 560,
      knownP: new Set(), knownF: new Map(), lbSeen: -1, mmSeen: -1, idleAt: Date.now(), room: this
    };
    this.clients.set(sock.id, c);
    return c;
  }
  removeClient(c) {
    if (c.player) this.killPlayer(c.player, null, 'leave');
    this.clients.delete(c.sock.id);
    if (!this.clients.size) this.emptySince = Date.now();
  }

  /* ---------- jugadores ---------- */
  spawn(c, name, skinId, view) {
    const skin = SK.get(skinId);
    let best = null, bd = -1;
    for (let i = 0; i < 12; i++) {
      const x = 600 + Math.random() * (this.W - 1200), y = 600 + Math.random() * (this.H - 1200);
      if (BW.inLake(this.world, x, y) && i < 11) continue;
      let md = 1e9;
      for (const p of this.players.values()) {
        const dx = p.x - x, dy = p.y - y, d = dx * dx + dy * dy;
        if (d < md) md = d;
      }
      if (md > bd) { bd = md; best = [x, y]; }
    }
    const ang = Math.atan2(this.H / 2 - best[1], this.W / 2 - best[0]) + (Math.random() - 0.5);
    const p = {
      id: PID = (PID % 30000) + 1, client: c, uid: c.uid, name, skin: skin.id, skinIdx: skin.index,
      x: best[0], y: best[1], angle: ang, tAngle: ang, wantBoost: false, boosting: false, exhausted: false,
      energy: 100, regenAt: 0, score: 0, birds: 1, maxBirds: 1, kills: 0, born: Date.now(),
      prot: Date.now() + cfg.SPAWN_PROTECTION, pathX: new Float32Array(MASK + 1), pathY: new Float32Array(MASK + 1),
      pi: 0, pc: 0, segX: new Float32Array(R.MAX_BIRDS), segY: new Float32Array(R.MAX_BIRDS),
      bb: [0, 0, 0, 0], events: [], disc: null, dead: null
    };
    while (this.players.has(p.id)) p.id = (p.id % 30000) + 1;
    const step = cfg.BASE_SPEED / cfg.TICK;
    p.pc = 640;
    for (let j = 0; j < 640; j++) {
      const d = (639 - j) * step;
      p.pathX[j] = p.x - Math.cos(ang) * d; p.pathY[j] = p.y - Math.sin(ang) * d;
    }
    p.pi = 639;
    this.computeSegs(p);
    c.player = p;
    c.cx = p.x; c.cy = p.y;
    if (view) this.setView(c, view[0], view[1]);
    this.players.set(p.id, p);
    return p;
  }

  setView(c, hw, hh) {
    if (!(hw > 0 && hh > 0)) return;
    c.vw = clamp(hw, 300, 1700); c.vh = clamp(hh, 300, 1100);
  }

  input(c, ang, boost) {
    const p = c.player;
    if (!p) return;
    if (typeof ang === 'number' && isFinite(ang)) p.tAngle = ang;
    p.wantBoost = !!boost;
  }

  computeSegs(p) {
    const n = p.birds, sp = R.spacing(n);
    const sx = p.segX, sy = p.segY;
    sx[0] = p.x; sy[0] = p.y;
    let count = 1, cx = p.x, cy = p.y, acc = 0;
    for (let k = 1; k < p.pc && count < n; k++) {
      const j = (p.pi - k) & MASK;
      const nx = p.pathX[j], ny = p.pathY[j];
      let dx = nx - cx, dy = ny - cy, d = Math.sqrt(dx * dx + dy * dy);
      if (d < 1e-6) continue;
      while (acc + d >= sp && count < n) {
        const t = (sp - acc) / d;
        cx += dx * t; cy += dy * t;
        sx[count] = cx; sy[count] = cy; count++;
        dx = nx - cx; dy = ny - cy; d = Math.sqrt(dx * dx + dy * dy); acc = 0;
        if (d < 1e-6) break;
      }
      acc += d; cx = nx; cy = ny;
    }
    for (; count < n; count++) { sx[count] = cx; sy[count] = cy; }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < n; i++) {
      if (sx[i] < x0) x0 = sx[i]; if (sx[i] > x1) x1 = sx[i];
      if (sy[i] < y0) y0 = sy[i]; if (sy[i] > y1) y1 = sy[i];
    }
    p.bb[0] = x0 - 30; p.bb[1] = y0 - 30; p.bb[2] = x1 + 30; p.bb[3] = y1 + 30;
  }

  movePlayer(p, dt, now) {
    if (p.disc && now - p.disc > cfg.DISCONNECT_GRACE) { p.dead = { by: null, reason: 'timeout' }; return; }
    const turn = cfg.TURN_RATE / (1 + p.birds * 0.006);
    const m = turn * dt, d = angDiff(p.angle, p.tAngle);
    p.angle += clamp(d, -m, m);
    if (p.energy <= 0.01) p.exhausted = true;
    else if (p.exhausted && p.energy >= cfg.ENERGY_MIN_TO_BOOST) p.exhausted = false;
    p.boosting = p.wantBoost && !p.exhausted && p.energy > 0.01;
    if (p.boosting) { p.energy = Math.max(0, p.energy - cfg.ENERGY_DRAIN * dt); p.regenAt = now + 700; }
    else if (now >= p.regenAt) p.energy = Math.min(100, p.energy + cfg.ENERGY_REGEN * dt);
    const sp = p.boosting ? cfg.BOOST_SPEED : cfg.BASE_SPEED;
    p.x += Math.cos(p.angle) * sp * dt; p.y += Math.sin(p.angle) * sp * dt;
    p.pi = (p.pi + 1) & MASK; p.pathX[p.pi] = p.x; p.pathY[p.pi] = p.y;
    if (p.pc < MASK) p.pc++;
    if (p.x < 24 || p.x > this.W - 24 || p.y < 24 || p.y > this.H - 24) p.dead = { by: null, reason: 'border' };
    this.computeSegs(p);
  }

  /* ---------- colisiones ---------- */
  collisions(now) {
    this.gHead.fill(-1);
    let k = 0;
    for (const p of this.players.values()) {
      if (p.dead || p.prot > now) continue;
      for (let i = 0; i < p.birds && k < MAXSEG; i++, k++) {
        const x = p.segX[i], y = p.segY[i];
        const cell = clamp((y / CELL) | 0, 0, GN - 1) * GN + clamp((x / CELL) | 0, 0, GN - 1);
        this.sx[k] = x; this.sy[k] = y; this.sOwn[k] = p; this.sIdx[k] = i;
        this.gNext[k] = this.gHead[cell]; this.gHead[cell] = k;
      }
    }
    for (const A of this.players.values()) {
      if (A.dead || A.prot > now) continue;
      const hx = A.x, hy = A.y, hr = R.headR(A.birds);
      const cx = (hx / CELL) | 0, cy = (hy / CELL) | 0;
      let hit = null;
      for (let gy = Math.max(0, cy - 1); gy <= Math.min(GN - 1, cy + 1) && !hit; gy++) {
        for (let gx = Math.max(0, cx - 1); gx <= Math.min(GN - 1, cx + 1) && !hit; gx++) {
          for (let s = this.gHead[gy * GN + gx]; s !== -1; s = this.gNext[s]) {
            const B = this.sOwn[s], i = this.sIdx[s];
            if (B.dead) continue;
            if (B === A && i < 4) continue;
            const rb = i === 0 ? R.headR(B.birds) : R.bodyR(B.birds);
            const dx = this.sx[s] - hx, dy = this.sy[s] - hy, rr = hr + rb;
            if (dx * dx + dy * dy >= rr * rr) continue;
            if (i === 0 && B !== A && A.score > B.score) continue; // choque frontal: pierde el menor
            hit = B; break;
          }
        }
      }
      if (hit) A.dead = { by: hit === A ? null : hit, reason: hit === A ? 'self' : 'hit' };
    }
  }

  eatPhase() {
    for (const p of this.players.values()) {
      if (p.dead) continue;
      const r = 20 * BW.RULES.scale(p.birds) + 6, r2 = r * r;
      const x0 = clamp(((p.x - r) / FCELL) | 0, 0, FN - 1), x1 = clamp(((p.x + r) / FCELL) | 0, 0, FN - 1);
      const y0 = clamp(((p.y - r) / FCELL) | 0, 0, FN - 1), y1 = clamp(((p.y + r) / FCELL) | 0, 0, FN - 1);
      let gained = 0;
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          const cell = this.fgrid[gy * FN + gx];
          for (let i = cell.length - 1; i >= 0; i--) {
            const f = cell[i];
            const dx = f.x - p.x, dy = f.y - p.y;
            if (dx * dx + dy * dy > r2) continue;
            gained += f.v;
            if (p.events.length < 10) p.events.push([0, f.t, f.v]);
            this.removeFood(f);
          }
        }
      }
      if (gained) {
        p.score += gained;
        const nb = Math.min(R.MAX_BIRDS, 1 + R.followersFor(p.score));
        if (nb > p.birds) { p.birds = nb; if (nb > p.maxBirds) p.maxBirds = nb; p.events.push([1, nb]); }
      }
    }
  }

  /* ---------- muerte ---------- */
  killPlayer(p, killer, reason) {
    if (!this.players.has(p.id)) return;
    this.players.delete(p.id);
    const c = p.client;
    // botin
    const n = p.birds, step = Math.max(1, Math.ceil(n / 90));
    const total = p.score > 40 ? Math.floor(p.score * cfg.DROP_RATIO) : 0;
    if (total > 0) {
      const pieces = Math.ceil(n / step), per = Math.max(10, Math.floor(total / pieces));
      for (let i = 0; i < n; i += step) {
        this.addFood({
          x: clamp(p.segX[i] + (Math.random() - 0.5) * 26, 30, this.W - 30),
          y: clamp(p.segY[i] + (Math.random() - 0.5) * 26, 30, this.H - 30),
          t: 5, v: per, ci: p.skinIdx, exp: Date.now() + cfg.DROP_LIFETIME
        });
      }
    }
    this.deathFx.push([p.id, p.x, p.y]);
    if (killer) {
      killer.kills++;
      killer.events.push([2, p.name, p.score]);
    }
    const dur = Math.round((Date.now() - p.born) / 1000);
    let res = { gained: 0, total: c.profile ? c.profile.coins : 0, bestScore: 0, bestBirds: 1, newBest: false };
    try { res = db.saveRun(p.uid, p.name, { score: p.score, birds: p.maxBirds, kills: p.kills, dur }); } catch (e) { console.error('db', e.message); }
    if (c.profile) { c.profile.coins = res.total; c.profile.bestScore = res.bestScore; c.profile.bestBirds = res.bestBirds; }
    const sorted = this.sorted;
    const total_ = sorted.length || 1;
    let rank = this.rankMap.get(p.id) || total_;
    const payload = {
      score: p.score, birds: p.maxBirds, kills: p.kills, dur, coins: res.gained, totalCoins: res.total,
      newBest: res.newBest, bestScore: res.bestScore, bestBirds: res.bestBirds, rank, total: total_,
      by: killer ? killer.name : null, reason
    };
    c.player = null; c.cx = p.x; c.cy = p.y; c.idleAt = Date.now();
    c.lastDead = payload;
    if (c.sock && p.disc === null) c.sock.emit('dead', payload);
    else if (c.onDeadOffline) c.onDeadOffline(payload);
  }

  /* ---------- bucle ---------- */
  step() {
    const now = Date.now(), dt = 1 / cfg.TICK;
    this.tick++;
    for (const p of this.players.values()) this.movePlayer(p, dt, now);
    this.collisions(now);
    const dying = [];
    for (const p of this.players.values()) if (p.dead) dying.push(p);
    for (const p of dying) this.killPlayer(p, p.dead.by && !p.dead.by.dead ? p.dead.by : p.dead.by, p.dead.reason);
    this.eatPhase();
    let n = 0;
    while (this.baseFood < cfg.FOOD_TARGET && n++ < 40) this.addBaseFood();
    if (this.tick % 15 === 0) { this.updateBoard(); this.expireDrops(now); }
    if (this.tick % cfg.SNAP_DIV === 0) for (const c of this.clients.values()) this.snapshot(c, now);
    for (const p of this.players.values()) p.events.length = 0;
    this.deathFx.length = 0;
  }

  expireDrops(now) {
    for (const f of this.drops) if (f.exp < now) this.removeFood(f);
  }

  updateBoard() {
    const arr = Array.from(this.players.values()).sort((a, b) => b.score - a.score);
    this.sorted = arr;
    this.rankMap.clear();
    arr.forEach((p, i) => this.rankMap.set(p.id, i + 1));
    this.lb = arr.slice(0, 10).map((p) => [p.id, p.name, p.score]);
    const mm = [];
    for (const p of arr) mm.push(Math.round(p.x / 16), Math.round(p.y / 16));
    this.mm = mm;
    this.lbVer++;
  }

  snapshot(c, now) {
    const p = c.player;
    if (!c.sock || !c.sock.connected) return;
    const cx = p ? p.x : c.cx, cy = p ? p.y : c.cy;
    const hw = c.vw + 150, hh = c.vh + 150;
    const x0 = cx - hw, x1 = cx + hw, y0 = cy - hh, y1 = cy + hh;
    const buf = this.buf; let o = 0; const meta = [];
    for (const q of this.players.values()) {
      if (q !== p && (q.bb[2] < x0 || q.bb[0] > x1 || q.bb[3] < y0 || q.bb[1] > y1)) continue;
      const n = q.birds;
      buf[o++] = q.id; buf[o++] = n;
      buf[o++] = (q.boosting ? 1 : 0) | (q.prot > now ? 2 : 0) | (q.exhausted ? 4 : 0);
      buf[o++] = Math.round(q.angle * 1000);
      for (let i = 0; i < n; i++) { buf[o++] = Math.round(q.segX[i] * 4); buf[o++] = Math.round(q.segY[i] * 4); }
      if (!c.knownP.has(q.id)) { c.knownP.add(q.id); meta.push([q.id, q.name, q.skinIdx]); }
    }
    // comida (diferencias)
    const vis = new Set(), fa = [], fr = [];
    const gx0 = clamp((x0 / FCELL) | 0, 0, FN - 1), gx1 = clamp((x1 / FCELL) | 0, 0, FN - 1);
    const gy0 = clamp((y0 / FCELL) | 0, 0, FN - 1), gy1 = clamp((y1 / FCELL) | 0, 0, FN - 1);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const cell = this.fgrid[gy * FN + gx];
        for (let i = 0; i < cell.length; i++) {
          const f = cell[i];
          if (f.x < x0 || f.x > x1 || f.y < y0 || f.y > y1) continue;
          vis.add(f.id);
          if (!c.knownF.has(f.id)) { c.knownF.set(f.id, 1); fa.push([f.id, Math.round(f.x), Math.round(f.y), f.t, f.v, f.ci]); }
        }
      }
    }
    for (const id of c.knownF.keys()) if (!vis.has(id)) { fr.push(id); c.knownF.delete(id); }

    const snap = { t: now, p: Buffer.from(new Uint8Array(buf.buffer, 0, o * 2)) };
    if (p) {
      snap.me = [p.score, p.birds, Math.round(p.energy), this.rankMap.get(p.id) || this.players.size, this.players.size,
        p.boosting ? 1 : 0, Math.max(0, p.prot - now), p.kills, p.exhausted ? 1 : 0];
      if (p.events.length) snap.ev = p.events.slice();
    } else {
      snap.me = null;
    }
    if (meta.length) snap.meta = meta;
    if (fa.length) snap.fa = fa;
    if (fr.length) snap.fr = fr;
    if (this.deathFx.length) {
      const evs = snap.ev || (snap.ev = []);
      for (const d of this.deathFx) if (d[1] > x0 && d[1] < x1 && d[2] > y0 && d[2] < y1) evs.push([3, d[0], Math.round(d[1]), Math.round(d[2])]);
    }
    if (c.lbSeen !== this.lbVer) {
      c.lbSeen = this.lbVer;
      snap.lb = this.lb;
      snap.mm = this.mm;
    }
    c.sock.volatile.emit('snap', snap);
  }
}

module.exports = Room;
