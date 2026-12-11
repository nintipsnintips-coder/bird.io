const path = require('path');
const env = process.env;
module.exports = {
  PORT: +env.PORT || 3000,
  DB_PATH: env.DB_PATH || path.join(__dirname, '..', 'data', 'birdio.db'),
  TZ_OFFSET_MIN: env.RANK_TZ_OFFSET_MIN !== undefined ? +env.RANK_TZ_OFFSET_MIN : -180, // Argentina
  WORLD: 6400,
  TICK: 30,
  SNAP_DIV: 1,
  MAX_PER_ROOM: +env.MAX_PER_ROOM || 40,
  BASE_SPEED: 175,
  BOOST_SPEED: 340,
  TURN_RATE: 3.6,
  ENERGY_DRAIN: 34,
  ENERGY_REGEN: 16,
  ENERGY_MIN_TO_BOOST: 12,
  FOOD_TARGET: 2600,
  DROP_RATIO: 0.6,
  DROP_LIFETIME: 55000,
  SPAWN_PROTECTION: 2500,
  DISCONNECT_GRACE: 10000,
  MAX_SOCKETS_PER_IP: +env.MAX_SOCKETS_PER_IP || 12
};
