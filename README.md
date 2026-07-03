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

### Crank It!

Press-your-luck with Old Poppy, a cursed jack-in-the-box. The box goes around the circle and every crank plays the next note of *Pop Goes the Weasel* and winds the spring tighter. Crank twice in one turn to earn a charm (skip, reverse, peek, overwind, velvet gloves). Pop it and you lose a life — ghosts get to secretly haunt the crank. Last monster standing wins.

### The Understage

A first-person mask hunt in the tunnels below the stage. Wander a generated maze in classic dungeon-crawl view, grab golden masks, dodge invisible jack-in-the-box traps that steal masks and fling you across the map, and watch for glowing eyes in the dark — that's the other players. Most masks when the ghost light dies wins.

### Trapdoor Derby

A board-game footrace across a booby-trapped stage. Each round everyone secretly picks a pace card; matching cards collide, and one card per round is secretly cursed. The floor itself plays too: trapdoors, portal pairs, springs, and jack-in-the-boxes with opinions. First to the spotlight wins.

## Heckling

The emoji tray in the corner flings reactions across everyone's screens, in the lobby or mid-game. The 🔊 button mutes the pit orchestra (a tiny WebAudio synth — no sound files).

## Scripts

```sh
npm start   # run the party server
npm run dev # run with fast game timers
npm test    # drive three socket clients through all five games
```

## Adding A Game

Server games live in `games/` and export `{ meta, Game }`. Client renderers live in `public/js/games/` and are registered in `public/js/main.js`. Add the server module to `games/index.js` and it appears as a lobby portal.

The server owns scoring and phase transitions. Clients send `game-event` messages and render the state returned by each game's `stateFor(player)`.
