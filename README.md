# How Well Do You Know Us? 🎉

A chaotic, local-network party game for you, Edith, and Anna. Round 1 (Predictions)
is fully playable: someone gets a prompt, the others guess what they'll write,
and points get awarded based on how close the guesses were.

## Setup (only you need to do this)

1. Make sure you have [Node.js](https://nodejs.org) installed (v18+).
2. Open a terminal in this folder and run:
   ```
   npm install
   npm start
   ```
3. The terminal will print something like:
   ```
   On your network: http://192.168.1.42:3000
   ```
   That's the link. Send it to Edith and Anna over text/Discord/whatever —
   they just open it in any browser on the same WiFi.
4. Open the same link yourself (or `http://localhost:3000`) to join as a player too.

## How to play Round 1: Predictions

1. Everyone types their name and hits **Join the chaos**.
2. Once 2+ people have joined, anyone can hit **Start Game**.
3. Each turn, one player is randomly picked as the target and gets a private
   prompt (e.g. "What's the weirdest thing you've Googled at 3am?"). They write
   their real answer.
4. Everyone else sees the same prompt and guesses what the target wrote.
5. Once all guesses are in, everyone sees the real answer and all the guesses.
6. **The target** decides which guesses were "close enough" (✓ / ✗) — this is
   deliberately loose/subjective since answers are free text, so use your best
   judgment (or pettiness).
7. Hit **Next Turn** to rotate to the next target. Anyone can hit **End Game**
   to see final standings.

## Customizing prompts

Edit the `PROMPTS` array near the top of `server.js` — swap in real inside
jokes about your group. No restart needed beyond `npm start` again.

## Notes

- Everyone needs to be on the same WiFi/network as the host machine.
- If a player's phone screen locks or they refresh, they can just rejoin with
  the same name — the game will pick back up.
- This is Round 1 only for now. Easy to extend with more rounds
  ("Most Likely To", "Two Truths and a Lie", etc.) later — just ask.
