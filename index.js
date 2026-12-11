'use strict';
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const compression = require('compression');
const { Server } = require('socket.io');
const cfg = require('./config');
const db = require('./db');
const Room = require('./Room');
const BW = require('../public/js/world.js');
const SK = require('../public/js/skins.js');

const app = express();
app.set('trust proxy', 1);
app.use(compression());
const server = http.createServer(app);
const io = new Server(server, {
  transports: ['websocket', 'polling'],
  pingInterval: 10000, pingTimeout: 8000,
  maxHttpBufferSize: 1e4,
  cors: process.env.ORIGIN ? { origin: process.env.ORIGIN.split(',') } : undefined
});

/* ---------- Salas ---------- */
const rooms = new Map();
let roomSeq = 0;
function createRoom() {
  const id = ++roomSeq;
  const biome = BW.BIOME_ORDER[(id - 1) % BW.BIOME_ORDER.length];
  const r = new Room(id, biome, id * 7919 + 12345);
  rooms.set(id, r);
  return r;
}
createRoom();
function pickRoom(pref) {
  if (pref && rooms.has(pref) && rooms.get(pref).count < cfg.MAX_PER_ROOM) return rooms.get(pref);
  let best = null;
  for (const r of rooms.values()) if (r.count < cfg.MAX_PER_ROOM && (!best || r.count > best.count)) best = r;
  return best || createRoom();
}
const byUid = new Map(); // uid -> client (en sala)

/* ---------- Bucle de simulacion ---------- */
const STEP = 1000 / cfg.TICK;
let last = Date.now(), acc = 0;
setInterval(() => {
  const now = Date.now();
  acc += now - last; last = now;
  let n = 0;
  while (acc >= STEP && n < 3) {
    for (const r of rooms.values()) { try { r.step(); } catch (e) { console.error('step', e); } }
    acc -= STEP; n++;
  }
  if (acc > STEP * 3) acc = 0;
}, 5);

setInterval(() => {
  const now = Date.now();
  for (const [id, r] of rooms) {
    for (const c of r.clients.values()) {
      if (!c.player && now - c.idleAt > 90000) { r.removeClient(c); if (byUid.get(c.uid) === c) byUid.delete(c.uid); }
    }
    if (id > 1 && !r.clients.size && now - r.emptySince > 120000) rooms.delete(id);
  }
}, 10000);

function statsPayload() {
  return {
    online: io.engine.clientsCount,
    playing: Array.from(rooms.values()).reduce((a, r) => a + r.count, 0),
    rooms: Array.from(rooms.values()).map((r) => ({ id: r.id, name: r.name, players: r.count, max: cfg.MAX_PER_ROOM }))
  };
}
setInterval(() => io.emit('stats', statsPayload()), 3000);

/* ---------- Utilidades ---------- */
function cleanName(s) {
  s = String(s || '').normalize('NFC').replace(/[^\p{L}\p{N} _.\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14);
  return s || 'Pájaro' + ((Math.random() * 900 + 100) | 0);
}
const ipCount = new Map();
function ipOf(sock) {
  const h = sock.handshake;
  return (h.headers['x-forwarded-for'] || h.address || '').toString().split(',')[0].trim();
}

io.on('connection', (sock) => {
  const ip = ipOf(sock);
  const cnt = (ipCount.get(ip) || 0) + 1;
  ipCount.set(ip, cnt);
  if (cnt > cfg.MAX_SOCKETS_PER_IP) { sock.disconnect(true); return; }
  sock.data = { uid: null, profile: null, client: null, inCount: 0, inReset: Date.now(), lastPlay: 0 };
  sock.emit('stats', statsPayload());

  const profileOut = () => Object.assign({ uid: sock.data.uid }, db.out(db.getOrCreate(sock.data.uid)));

  sock.on('hello', (m) => {
    if (!m || typeof m.token !== 'string' || !/^[a-f0-9]{32,64}$/.test(m.token)) return;
    const uid = crypto.createHash('sha256').update(m.token).digest('hex').slice(0, 24);
    sock.data.uid = uid;
    const name = cleanName(m.name);
    db.getOrCreate(uid, name);
    sock.data.profile = db.out(db.getOrCreate(uid));
    sock.emit('profile', profileOut());
    const old = byUid.get(uid);
    if (old && old.pendingDead) { sock.emit('dead', old.pendingDead); old.pendingDead = null; }
  });

  sock.on('play', (m) => {
    if (!sock.data.uid || !m) return;
    const now = Date.now();
    if (now - sock.data.lastPlay < 250) return;
    sock.data.lastPlay = now;
    const uid = sock.data.uid;
    const prof = db.out(db.getOrCreate(uid));
    const name = cleanName(m.name);
    const skin = prof.skins.includes(m.skin) ? m.skin : 'negro';
    const view = Array.isArray(m.view) ? m.view : null;

    // reconexion: reasociar jugador vivo sin socket
    const prev = byUid.get(uid);
    if (m.resume && prev && prev.player && !prev.sock.connected) {
      prev.sock = sock; sock.data.client = prev; prev.player.disc = null;
      prev.knownP.clear(); prev.knownF.clear(); prev.lbSeen = -1;
      if (view) prev.room.setView(prev, view[0], view[1]);
      sock.emit('joined', joinInfo(prev, true));
      return;
    }
    if (m.resume && prev && !prev.player && prev.pendingDead) {
      sock.data.client = prev; prev.sock = sock;
      sock.emit('dead', prev.pendingDead); prev.pendingDead = null; return;
    }
    // sesion duplicada (otra pestana): se expulsa la anterior
    if (prev && prev.sock !== sock) {
      const oldSock = prev.sock;
      prev.room.removeClient(prev);
      byUid.delete(uid);
      if (oldSock && oldSock.connected) { oldSock.data.client = null; oldSock.emit('kicked'); }
    }
    let client = sock.data.client;
    if (client && client.room.clients.has(sock.id)) {
      if (client.player) return; // ya esta jugando
      // sigue en la misma sala (espectador): reaparecer de inmediato
      if (client.room.count >= cfg.MAX_PER_ROOM) { client.room.removeClient(client); client = null; }
    } else client = null;
    if (!client) {
      const room = pickRoom(m.room | 0);
      client = room.addClient(sock, prof);
      sock.data.client = client;
    }
    client.profile = prof;
    client.sock = sock;
    client.pendingDead = null;
    client.onDeadOffline = (payload) => { client.pendingDead = payload; };
    byUid.set(uid, client);
    client.room.spawn(client, name, skin, view);
    sock.emit('joined', joinInfo(client, false));
  });

  function joinInfo(client, resumed) {
    const r = client.room, p = client.player;
    return { id: p ? p.id : 0, room: r.id, roomName: r.name, biome: r.biome, seed: r.seed, W: r.W, H: r.H, resumed, x: p ? p.x : 0, y: p ? p.y : 0 };
  }

  sock.on('in', (m) => {
    const c = sock.data.client;
    if (!c || !c.player || !Array.isArray(m)) return;
    const now = Date.now();
    if (now - sock.data.inReset > 1000) { sock.data.inReset = now; sock.data.inCount = 0; }
    if (++sock.data.inCount > 90) return;
    c.room.input(c, m[0] / 1000, m[1]);
  });
  sock.on('view', (m) => {
    const c = sock.data.client;
    if (c && Array.isArray(m)) c.room.setView(c, +m[0], +m[1]);
  });
  sock.on('leave', () => {
    const c = sock.data.client;
    if (c) { c.room.removeClient(c); if (byUid.get(c.uid) === c) byUid.delete(c.uid); sock.data.client = null; }
  });
  sock.on('buy', (m) => {
    if (!sock.data.uid || !m || !SK.byId[m.skin]) return;
    const r = db.buySkin(sock.data.uid, m.skin);
    sock.emit('bought', { skin: m.skin, ok: r.ok, error: r.error });
    sock.emit('profile', profileOut());
  });
  sock.on('lb', (m, cb) => {
    if (typeof cb !== 'function') return;
    m = m || {};
    try { cb(db.leaderboard(m.period, m.metric, sock.data.uid, 25)); } catch (e) { cb({ rows: [], you: null }); }
  });

  sock.on('disconnect', () => {
    const n = (ipCount.get(ip) || 1) - 1;
    if (n <= 0) ipCount.delete(ip); else ipCount.set(ip, n);
    const c = sock.data.client;
    if (!c || c.sock !== sock) return;
    if (c.player) {
      c.player.disc = Date.now(); // se mantiene unos segundos para permitir reconexion
      c.player.wantBoost = false;
    } else {
      c.room.removeClient(c);
      if (byUid.get(c.uid) === c && !c.pendingDead) byUid.delete(c.uid);
    }
  });
});

/* ---------- HTTP ---------- */
app.get('/api/stats', (req, res) => res.json(statsPayload()));
app.get('/api/leaderboard', (req, res) => res.json(db.leaderboard(req.query.period, req.query.metric, null, 25)));
app.get('/health', (req, res) => res.send('ok'));
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '1h', etag: true }));

server.listen(cfg.PORT, () => console.log(`BIRD.IO escuchando en http://localhost:${cfg.PORT}`));
process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
