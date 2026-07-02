# Portal Playhouse

A local-network party arcade. One person runs the server, everyone on the same WiFi opens the printed network URL, and the room picks a game from the portal lobby.

## Setup

1. Install Node.js 18 or newer.
2. From this folder, run:
   ```sh
   npm install
   npm start
   ```
3. The server prints links like:
   ```text
   Locally:         http://localhost:3000
   On your network: http://192.168.1.42:3000
   ```
4. Share the network link with everyone playing.

For quick timer-heavy testing:

```sh
npm run dev
```

## Games

### How Well Do You Know Us?

Everyone sees the prompt at the start of the round. The spotlight player writes their true answer while everyone else writes an anonymous prediction. The spotlight ranks the anonymous predictions, names reveal after the ranking is locked, and only the top prediction gets 1 point.

### Magnet Masterpieces

Everyone throws words onto the fridge. The round's Curator builds a short prompt from the magnets, everyone else draws it, then the Curator ranks the anonymous gallery for points.

## Scripts

```sh
npm start   # run the party server
npm run dev # run with fast game timers
npm test    # drive three socket clients through both games
```

## Adding A Game

Server games live in `games/` and export `{ meta, Game }`. Client renderers live in `public/js/games/` and are registered in `public/js/main.js`. Add the server module to `games/index.js` and it appears as a lobby portal.

The server owns scoring and phase transitions. Clients send `game-event` messages and render the state returned by each game's `stateFor(player)`.
