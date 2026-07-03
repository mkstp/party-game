// Game registry. To add a game to the Playhouse:
//   1. Create games/<your-game>.js exporting { meta, Game } (see README "Adding a game").
//   2. Require it here and add it to the list below.
//   3. Create public/js/games/<your-game>.js exporting the client module,
//      and register it in public/js/main.js.
// It will appear in the lobby as its own portal automatically.
const predictions = require('./predictions');
const magnetMasterpieces = require('./magnet-masterpieces');
const crankIt = require('./crank-it');
const understage = require('./understage');
const trapdoorDerby = require('./trapdoor-derby');

const GAMES = [predictions, magnetMasterpieces, crankIt, understage, trapdoorDerby];

module.exports = {
  list: GAMES.map(g => g.meta),
  byId: Object.fromEntries(GAMES.map(g => [g.meta.id, g])),
};
