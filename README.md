# Operation Shadow

A first-person shooter that runs in the browser: a deserted, rain-soaked Times Square, two game modes, and online rooms for up to 8 players. Works on computers, phones and tablets.

## Play

Open `index.html` in a browser, or host the folder on GitHub Pages and share the link (Settings → Pages → Deploy from a branch → `main`, `/ (root)`).

- **Team Deathmatch**: your squad against the other; first to the kill limit wins.
- **Endless Survival**: hold the square against waves that never stop.
- **Multiplayer**: one player hosts a room and gets a 5-character code; the others join with the code or the invite link. Versus (players on both teams), co-op against bots, or co-op survival. Bots fill the empty places.

### Controls

| | Computer | Phone / tablet |
|---|---|---|
| Move | W A S D | Left thumb: drag |
| Look | Mouse | Right thumb: drag |
| Fire | Left click | FIRE (drag it to keep aiming) |
| Aim down sights | Right click | AIM (on / off) |
| Sprint | Shift | Push the stick to its edge |
| Jump / crouch | Space / C | JUMP / CROUCH |
| Reload | R | RELOAD (also automatic) |
| Switch weapon | 1 to 5, mouse wheel | Tap the weapon panel |
| Open loot chest | E | OPEN |
| Med kit / grenade | Q / G | MED / FRAG |
| Scoreboard | Tab | Tap the score |
| Pause | Esc | Pause button |

Phones and tablets play in landscape and start on the Low graphics preset (Settings can raise it).

## How multiplayer works

There is no game server. Players connect directly to the host's browser (WebRTC), so:

- the host should be on the best connection of the group and must keep the game open;
- a free public service (the PeerJS server) is used only to introduce the players to each other when they join; if it is down, rooms cannot be opened or joined for a while;
- like any peer-to-peer game, players in a room can see each other's IP address: share room codes with people you know;
- a few networks (some mobile carriers, school or office Wi-Fi) block direct connections.

## Change and rebuild

The game is plain JavaScript modules in `src/`, bundled into `dist/game.js`.

```
npm install
node tools/build.mjs          # production build
node tools/build.mjs --dev    # with a source map
node tools/serve.mjs          # local server on http://localhost:5173
```

`dist/assets.js` holds the photo textures. To rebuild it, run `python tools/assets_fetch.py` and `python tools/assets_process.py`, then build.

## Credits

- [three.js](https://threejs.org/) (MIT licence), bundled in `dist/game.js`.
- Surface textures from [Poly Haven](https://polyhaven.com/) (CC0).
- Every advertisement, brand and sign in the game is fictional.
