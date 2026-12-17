# Space Out of Control

![Title screen](docs/images/title.png)

A head-to-head fleet battle game in the browser, built with three.js. Each side brings a small
fleet of starships. Each round both sides pick one ship and fight one-on-one in a wrap-around arena
with a gravity well (planet) in the middle. **The winner stays on the field with the damage it has taken**,
the loser picks their next ship, and the first side to run out of ships loses.

![A battle: Kestrel vs Leviathan near the planet](docs/images/battle.png)

## Play

* **Easiest:** open `dist/space-out-of-control.html` (a single self-contained file) in Chrome, Edge or Firefox.
* Or serve the `dist/` folder: `npm run serve` and open http://localhost:8765

The full game design is in [docs/SPEC.md](docs/SPEC.md).

Modes: 1 Player (you vs CPU), 2 Players (same keyboard, desktop only), Watch (CPU vs CPU). The CPU has Easy / Normal / Hard skill.

### iPad / iPhone

Touch devices get on-screen controls and play 1 player vs the computer. iPhones need to be held sideways.

- **Stick style (default):** drag on the left half and the ship turns to face your thumb. Push past halfway to thrust.
- **Buttons style:** a ◀ ▲ ▶ pad for rotating and thrusting.
- **Right thumb:** FIRE (hold) and SPECIAL.

Change the style or mirror the layout for left-handed play in **Settings**. Open the hosted URL in Safari, then Share → **Add to Home Screen** to play full screen (iPhone Safari can't make a web page full screen; the in-game **Full screen** button explains this, and on Android/iPad it switches to full screen directly).

## Keyboard controls (desktop; rebindable in-game, saved in the browser)

| Action          | Player 1 | Player 2                         |
|-----------------|----------|----------------------------------|
| Thrust          | `1`      | `↑`                              |
| Rotate left     | `2`      | `←`                              |
| Rotate right    | `3`      | `→`                              |
| Main weapon     | `4`      | `/`  (also Right Ctrl, Numpad 0) |
| Special ability | `5`      | `.`  (also Right Shift, Numpad .) |

`Esc` pauses, `M` mutes. In the ship picker, use your rotate keys to choose and your weapon key to launch
(special = random pick).

## Ships

| Ship      | Class            | Main weapon      | Special                    | Beats               | Fears               |
|-----------|------------------|------------------|----------------------------|---------------------|---------------------|
| Kestrel   | Interceptor      | Pulse Blasters   | Blink Drive (teleport)     | Leviathan, Mantis   | Tempest, Arbiter    |
| Leviathan | Dreadnought      | Nova Cannon      | Drone Bay                  | Arbiter, Tempest    | Kestrel, Wraith     |
| Arbiter   | Missile Cruiser  | Seeker Missiles  | Flak Nova (anti-projectile)| Kestrel, Mantis     | Leviathan, Wraith   |
| Wraith    | Phase Raider     | Scatter Cannon   | Phase Shift (hold)         | Arbiter, Leviathan  | Tempest, Mantis     |
| Tempest   | Storm Caller     | Arc Lightning    | EMP Burst                  | Kestrel, Wraith     | Leviathan, Mantis   |
| Mantis    | Gravity Engineer | Mag Mines        | Singularity                | Tempest, Wraith     | Kestrel, Arbiter    |

Each ship beats two others, fears two and is even with one. The matchups were tuned with a headless
CPU-vs-CPU simulator (`npm run balance`).

## Development

```
npm install
npm run build             # -> dist/index.html + dist/main.js + dist/space-out-of-control.html (single file)
node tools/build.mjs --dev  # unminified with source maps
npm run serve             # http://localhost:8765
npm run balance           # win-rate matrix: node tools/balance.mjs [fightsPerPair] [easy|normal|hard]
node tools/duel.mjs kestrel leviathan 40 hard   # damage breakdown for one matchup
node tools/trace.mjs wraith arbiter hard        # step-by-step trace of one fight
python3 tools/serve.py --directory dist --bind <addr> --port 8765   # static server with sensible cache headers (used for hosting)
npm run deploy -- <folder>  # build, then copy the game into <folder> for a web server (needs a clean git tree)
```

Code layout (`src/`):

* `sim.js` – pure game simulation (physics, gravity, projectiles, collisions). It has no rendering code, so it runs in Node.
* `ships.js` – ship stats, weapons and specials.
* `ai.js` – CPU pilots and CPU ship picking (counter-picks the ship holding the field).
* `view.js`, `models.js`, `planet.js` – three.js rendering: procedural ship models, planet, nebula/starfield, particles, bloom.
* `audio.js` – all sound effects are synthesized with WebAudio (no asset files).
* `input.js`, `main.js`, `index.html` – controls, menus, fleet setup, match flow and HUD.
* `touch.js` – touch detection and the on-screen stick / pad / Fire / Special controls.
* `storage.js` – names of the settings saved in the browser (and carrying over settings from the old name, Nova Melee).
* `public/` – web-app manifest and home-screen icons, copied into `dist/` by the build.

Add `?touch=1` or `?touch=0` to the URL to force touch or desktop mode when testing.

Everything (models, textures, sounds) is generated procedurally. There are no external assets.

## License

[MIT](LICENSE). The game uses [three.js](https://threejs.org/) (also MIT); its license notice is kept in the built files.
