const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const cfg = require('./config');
const SKINS = require('../public/js/skins.js');

fs.mkdirSync(path.dirname(cfg.DB_PATH), { recursive: true });
const db = new Database(cfg.DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.exec(`
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY, name TEXT, coins INTEGER DEFAULT 0, skins TEXT DEFAULT '["negro"]',
  best_score INTEGER DEFAULT 0, best_birds INTEGER DEFAULT 1, kills INTEGER DEFAULT 0,
  games INTEGER DEFAULT 0, created INTEGER, last_seen INTEGER
);
CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT, pid TEXT, name TEXT, score INTEGER, birds INTEGER,
  kills INTEGER, dur INTEGER, ts INTEGER
);
CREATE INDEX IF NOT EXISTS idx_scores_ts ON scores(ts);
CREATE INDEX IF NOT EXISTS idx_scores_pid ON scores(pid);
`);

const q = {
  get: db.prepare('SELECT * FROM players WHERE id=?'),
  ins: db.prepare('INSERT INTO players (id,name,created,last_seen) VALUES (?,?,?,?)'),
  seen: db.prepare('UPDATE players SET last_seen=?, name=? WHERE id=?'),
  run: db.prepare(`UPDATE players SET name=?, coins=coins+?, best_score=MAX(best_score,?), best_birds=MAX(best_birds,?),
                   kills=kills+?, games=games+1, last_seen=? WHERE id=?`),
  addScore: db.prepare('INSERT INTO scores (pid,name,score,birds,kills,dur,ts) VALUES (?,?,?,?,?,?,?)'),
  setSkins: db.prepare('UPDATE players SET skins=?, coins=? WHERE id=?')
};

function out(row) {
  return {
    coins: row.coins, skins: JSON.parse(row.skins || '["negro"]'),
    bestScore: row.best_score, bestBirds: row.best_birds, kills: row.kills, games: row.games
  };
}

function getOrCreate(id, name) {
  let row = q.get.get(id);
  if (!row) { q.ins.run(id, name || '', Date.now(), Date.now()); row = q.get.get(id); }
  return row;
}
function touch(id, name) { q.seen.run(Date.now(), name || '', id); }

function coinsFor(score, kills) { return score < 100 ? kills * 8 : Math.floor(score / 60) + kills * 8; }

function saveRun(pid, name, run) {
  const gained = coinsFor(run.score, run.kills);
  const before = q.get.get(pid);
  const tx = db.transaction(() => {
    q.run.run(name, gained, run.score, run.birds, run.kills, Date.now(), pid);
    if (run.score >= 50) q.addScore.run(pid, name, run.score, run.birds, run.kills, run.dur, Date.now());
  });
  tx();
  const after = q.get.get(pid);
  return {
    gained, total: after.coins, bestScore: after.best_score, bestBirds: after.best_birds,
    newBest: run.score > (before ? before.best_score : 0) && run.score > 0
  };
}

function buySkin(pid, skinId) {
  const skin = SKINS.byId[skinId];
  const row = q.get.get(pid);
  if (!skin || !row) return { ok: false, error: 'skin' };
  const owned = JSON.parse(row.skins);
  if (owned.includes(skinId)) return { ok: true, profile: out(row) };
  if (row.coins < skin.price) return { ok: false, error: 'coins' };
  owned.push(skinId);
  q.setSkins.run(JSON.stringify(owned), row.coins - skin.price, pid);
  return { ok: true, profile: out(q.get.get(pid)) };
}

function startOf(period) {
  if (period === 'all') return 0;
  const off = cfg.TZ_OFFSET_MIN * 60000;
  const d = new Date(Date.now() + off);
  d.setUTCHours(0, 0, 0, 0);
  let start = d.getTime();
  if (period === 'week') start -= ((new Date(start).getUTCDay() + 6) % 7) * 86400000;
  return start - off;
}

const cache = new Map();
function leaderboard(period, metric, pid, limit) {
  period = ['day', 'week', 'all'].includes(period) ? period : 'day';
  metric = metric === 'birds' ? 'birds' : 'score';
  limit = limit || 25;
  const key = period + metric;
  let c = cache.get(key);
  const t0 = startOf(period);
  if (!c || Date.now() - c.at > 5000) {
    const rows = db.prepare(`SELECT pid, name, MAX(${metric}) AS v FROM scores WHERE ts>=? GROUP BY pid ORDER BY v DESC LIMIT ?`).all(t0, limit);
    c = { at: Date.now(), rows };
    cache.set(key, c);
  }
  let you = null;
  if (pid) {
    const mine = db.prepare(`SELECT MAX(${metric}) AS v FROM scores WHERE ts>=? AND pid=?`).get(t0, pid);
    if (mine && mine.v) {
      const better = db.prepare(`SELECT COUNT(*) AS c FROM (SELECT pid, MAX(${metric}) AS v FROM scores WHERE ts>=? GROUP BY pid HAVING v > ?)`).get(t0, mine.v);
      you = { rank: better.c + 1, value: mine.v };
    }
  }
  return { rows: c.rows.map((r) => ({ name: r.name || 'Anónimo', value: r.v, you: r.pid === pid })), you };
}

module.exports = { getOrCreate, touch, saveRun, buySkin, leaderboard, out, coinsFor };
