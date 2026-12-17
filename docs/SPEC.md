# Space Out of Control — Game Specification

**Version:** 1.6 (touch and mobile support, full-screen handling, phone camera and HUD fixes, quieter battle background, secret computer fleet, new name; build of 2026-12-16)
**Name:** Space Out of Control (repo `space-out-of-control`). Called "Nova Melee" during development; renamed in 1.6. The name covers the whole game, so later modes beyond melee can sit under it.
**Status:** Implemented and playable
**License:** MIT (see `LICENSE`)
**Platforms:**
- iPad and iPhone (touch, 1 player vs computer)
- Desktop browsers (keyboard, 1 or 2 players)

All platforms need WebGL 2.
**Play:** `dist/space-out-of-control.html` (single file), or `dist/` served by any static web server (see 10.4)

---

## 1. Overview

Space Out of Control is a local head-to-head starship battle game. Two sides each bring a small fleet of
ships. Ships fight one at a time in a duel. The winner stays on the field, the loser sends in its
next ship, and the first side to lose every ship loses the match.

The format is inspired by the "melee" mode of classic 2D space-combat games such as Star Control II.
The ships, names, artwork, effects and sounds are all original and generated procedurally. There are
no external assets.

**Design pillars**

1. **Readable 1-v-1 dogfights:** a top-down view, a camera that always frames both ships, and space inertia.
2. **Rock-paper-scissors matchups that skill can overcome:** every ship has clear counters, but good flying can beat a bad matchup.
3. **Fleet attrition:** damage carries over, so each pick is a decision about who to send in, in what order, and when to cash in a damaged ship.
4. **Couch play:** two players on one keyboard, plus a CPU opponent at three skill levels.
5. **Touch-first on mobile:** iPad and iPhone play against the CPU with on-screen controls. Two players on separate devices over a network is planned for later.

---

## 2. Match rules (core loop)

1. **Fleet setup.** Each side builds a fleet. The fleet size is set per match (1–10 slots, default 3). Any ship can be used, and duplicates are allowed.
   - **Against the computer, its fleet is secret.** Its setup column shows face-down "?" cards. When you launch, the computer picks a random fleet of the chosen size, without looking at yours. You first see it on the ship-select screen, where its cards flip over one by one.
   - This applies whenever one side is Human and the other CPU (on desktop, either way round). In Watch (CPU vs CPU) and 2-player games both fleets are built openly on the setup screen.
2. **Pick.** Each side that has no ship on the field picks one from its surviving fleet. Picks are made at the same time and are visible on screen, with one exception: while you are still choosing, the computer's pick is hidden. It shows READY with no card highlighted, and its card is revealed once you choose yours.
3. **Battle.** Both ships warp in and fight.
4. **Kill.** When a ship's hull reaches 0 it explodes and that fleet slot is marked destroyed. The game runs in slow motion for about 1.1 s (time scale drops to 0.3 and eases back). The field then stays live for **3.2 s**, so the survivor can still be hit by lingering missiles, mines and so on.
5. **Next round.** All projectiles are cleared.
   - **The surviving ship stays in play and keeps its current hull damage.** It is re-placed in the arena with full energy.
   - The side that lost picks its next ship. If both ships died, both sides pick.
6. **End.** When a side has no surviving ships, the other side wins. If both sides are out at the same time, the match is a draw.

**Game-over screen:** winner, rounds played, ships remaining, kills and damage dealt per side. Options: Rematch (Enter, same fleets, including the computer's now-known fleet), Change fleets (the computer picks a new secret fleet at the next launch), Main menu.

---

## 3. Modes and settings

| Mode      | Player 1 | Player 2 | Desktop | iPad / iPhone |
|-----------|----------|----------|:-------:|:-------------:|
| 1 Player  | Human    | CPU      | ✓       | ✓ ("Play")    |
| 2 Players | Human    | Human    | ✓       | — (networked play planned) |
| Watch     | CPU      | CPU      | ✓       | ✓             |

**Desktop:** either side can be switched between Human and CPU on the Fleet Setup screen.

**Touch devices:** it's always "You" vs "Computer", and the HUD, banners and game-over screen use those names ("YOU WIN", "Computer holds the field").

| Setting    | Values                               | Default |
|------------|--------------------------------------|---------|
| Fleet size | 1–10                                 | 3       |
| CPU skill  | Easy / Normal / Hard                 | Normal  |
| Fleets     | Hand-picked, or "Random fleet" per side. The computer's fleet is secret and random when you play against it. | Random |

---

## 4. Controls

Each player has exactly five controls: thrust, rotate left, rotate right, main weapon and special. Holding a weapon control auto-fires at the weapon's cooldown rate. Touch devices use on-screen controls (4.1); desktops use the keyboard (4.2).

### 4.1 Touch controls (iPad / iPhone)

| Area | Stick style (default) | Buttons style |
|---|---|---|
| **Left thumb** | **Floating stick.** Touch anywhere on the left half of the screen (below the HUD) and the stick appears under your thumb. The ship turns to face the stick direction. Pushed past 55% of its radius, it also thrusts once the ship faces within 0.75 rad of the stick; the ring turns orange while thrusting. Below 22% nothing happens. The base follows the thumb if you drag past the rim. | **◀ ▲ ▶ pad.** One touch area, read by finger position: left part rotates left, right part rotates right, top part thrusts, and the diagonals combine (for example thrust plus turn). You can rock your thumb between them. |
| **Right thumb** | **FIRE**: large, hold to auto-fire. **SPECIAL**: smaller, above and to the left of Fire; hold for Phase Shift. Both are labelled with the current ship's weapon (for example "BLASTERS" and "BLINK") and dim when there isn't enough energy or the cooldown isn't ready. | Same |

- **Settings:** Control style (Stick / Buttons), Layout (Fire on right / Fire on left, which mirrors all controls for left-handed play) and Sound. They are saved per device, and the screen is reachable from the title or the pause menu.
- **Pause:** a ❚❚ button sits at the top centre. The game also pauses automatically when the app goes to the background or leaves full screen.
- **Multi-touch:** steering, Fire and Special all work at the same time. Built on Pointer Events with `touch-action: none`.
- **Menus:** tap. In the ship picker, tapping a ship launches it. In fleet setup, tapping a roster ship adds it and shows its info.
- **Orientation:**
  - **Phone:** held upright it shows a "Turn your phone sideways" screen and holds the game until rotated.
  - **iPad:** works in both orientations.
- **Gyro / tilt:** not used. It was considered for a later 1-player option, and it would need HTTPS hosting.

### 4.2 Keyboard (desktop)

| Action          | Player 1 | Player 2                          |
|-----------------|----------|-----------------------------------|
| Thrust          | `1`      | `↑`                               |
| Rotate left     | `2`      | `←`                               |
| Rotate right    | `3`      | `→`                               |
| Main weapon     | `4`      | `/` (also Right Ctrl, Numpad 0)   |
| Special ability | `5`      | `.` (also Right Shift, Numpad .)  |

- **Rebinding:** the Controls screen lets you click an action and press a key. Bindings are saved in the browser (localStorage). Binding a key removes it from any other action, and "Reset to defaults" restores the table above.
- **Ship picker:** rotate keys move the cursor, the weapon key (or thrust) launches the ship, and the special key picks at random. You can also click a card.
- **Global:** `Esc` pauses or resumes (pause menu: Resume, Controls, Quit match). `M` toggles mute.
- **Ghosting:** some keyboards can't register many keys at once. The Controls screen warns about this and suggests rebinding.

---

## 5. Arena and physics

The simulation runs at a fixed **1/120 s** timestep. All values below are in world units (u) and seconds.

### 5.1 Arena
- **Wraparound space:** the arena is **4800 × 3200** u. Leaving one edge brings you back on the opposite edge. All distances and targeting use the shortest wrapped path.
- **Planet:** at the centre, radius **150**.
- **Asteroids:** **5** at all times (see 5.5).
- **Spawning:** Player 1 spawns at about x = −1008 and Player 2 at about x = +1008 (±160), each with y within ±704. Ships spawn at least 500 u from the planet centre, facing each other (±0.4 rad).
  - Spawns are kept less than half the arena width apart, so Player 1 always starts on the left of the screen.
  - The spawn spot is chosen to maximise distance from the enemy, with a little randomness.
  - On arrival a ship gets full energy, **1.0 s of invulnerability** and a 0.3 s delay before it can fire.

### 5.2 Ship movement
- **Rotation:** constant angular speed while a rotate key is held (`turn`, in rad/s). Rotation is continuous, not stepped.
- **Thrust:** adds `accel` along the ship's heading. Thrust can't push speed above `maxSpeed`, but you can still steer at full speed.
- **Inertia:** there is no friction, so ships drift until thrust or gravity changes their velocity.
- **Overspeed:** speed above `maxSpeed` (from gravity or impacts) bleeds off at 150 u/s². There is a hard cap of 2.2 × `maxSpeed`.

### 5.3 Gravity
- **Pull strength:** acceleration toward the planet is `a = min(300, 1.35e7 / d²)`, applied within 1500 u of the centre. That is about 150 u/s² at d = 300 and about 38 u/s² at d = 600. This allows slingshot manoeuvres.
- **Who it affects:** gravity acts on ships only. Projectiles fly straight.

### 5.4 Collisions and damage
| Contact | Result |
|---|---|
| Ship ↔ planet | Pushed out and bounced (1.6 × normal velocity reflected, at least 140 u/s outward). **1 damage**, at most once per 0.5 s. |
| Ship ↔ ship | Elastic bounce weighted by mass (restitution 0.8). No damage. |
| Ship ↔ asteroid | Bounce (restitution 0.9). No damage. |
| Projectile → enemy ship | The ship takes the projectile's damage and the projectile is destroyed. The hit radius is projectile radius + 0.9 × ship radius. |
| Projectile ↔ enemy projectile | They only collide if at least one is *shootable* (missiles, orbs, mines, drones) or an *interceptor* (flak shards). Each loses hp equal to the other's damage, and a projectile at 0 hp is destroyed. |
| Projectile → asteroid / planet | The asteroid breaks. The projectile loses 1 hp; most projectiles have 1 hp, so they are destroyed. |

- **Hull and energy:** hull is hit points. Energy powers weapons and specials and regenerates continuously at the ship's `regen` rate, except while phased.
- **No friendly fire:** a side's projectiles never hurt its own ship.
- **Projectile velocity:** projectiles inherit the firing ship's velocity, except homing missiles, which fly on their own heading.
- **Phased ships:** a phased Wraith ignores all damage and collisions with projectiles, ships and asteroids. It still bounces off the planet, but takes no damage from it.

### 5.5 Asteroids
- **Size and motion:** radius 18–36, drifting at 30–90 u/s, tumbling. They ignore gravity and bounce off the planet.
- **Shots:** they block projectiles. Any hit breaks one into debris, and a new asteroid spawns 4–9 s later at least 700 u from both ships.

---

## 6. Ships

### 6.1 Stats

| Ship      | Class            | Hull | Energy | Regen /s | Accel | Max speed | Turn (rad/s) | Radius | Mass |
|-----------|------------------|-----:|-------:|---------:|------:|----------:|-------------:|-------:|-----:|
| Kestrel   | Interceptor      | 11   | 12     | 3.6      | 950   | 600       | 5.0          | 20     | 1.0  |
| Leviathan | Dreadnought      | 22   | 28     | 2.6      | 230   | 265       | 1.6          | 44     | 4.0  |
| Arbiter   | Missile Cruiser  | 16   | 18     | 2.7      | 430   | 400       | 3.0          | 30     | 2.0  |
| Wraith    | Phase Raider     | 12   | 16     | 3.0      | 640   | 520       | 4.2          | 24     | 1.3  |
| Tempest   | Storm Caller     | 15   | 24     | 3.4      | 500   | 440       | 3.6          | 26     | 1.6  |
| Mantis    | Gravity Engineer | 16   | 24     | 3.2      | 420   | 390       | 3.1          | 27     | 2.0  |

Each ship is drawn about 1.22× its collision size.

### 6.2 Weapons and specials

#### Kestrel — Interceptor
*A fragile, blisteringly fast striker. Dance circles around heavy ships and blink straight through danger.*
- **Pulse Blasters (main):** costs 1 energy, 0.13 s cooldown. Bolts alternate between two muzzles (±7 u) and fly at 1250 u/s for 0.38 s (about 475 u). 1 damage each.
- **Blink Drive (special):** costs 5, 0.45 s cooldown.
  - Teleports the ship **340 u forward** instantly, keeping its velocity plus a +60 u/s forward nudge.
  - The ship is **invulnerable for 0.22 s**, so it can blink through incoming fire.
  - It never lands inside the planet; the landing point is pushed outside.

#### Leviathan — Dreadnought
*A lumbering fortress with a devastating long-range cannon and a hangar full of attack drones.*
- **Nova Cannon (main):** costs 5, 0.85 s cooldown.
  - Fires a plasma orb at 540 u/s for 1.75 s (about 945 u). **4 damage.**
  - The orb has **3 hp**, so it absorbs small shots.
  - Firing kicks the ship back 22 u/s.
- **Drone Bay (special):** costs 9, 1.0 s cooldown. Launches a **pair of drones**, and only when no drones are alive.
  - Each drone has 1 hp and lives 10 s. It circles the enemy at about 210 u (up to 520 u/s) and steers around the planet.
  - Drones fire a 1-damage shot (800 u/s, 0.55 s life) every 1.3–1.7 s when within 440 u.
  - Drones don't ram. If the enemy is phased, they return to orbit their own ship.

#### Arbiter — Missile Cruiser
*Launches homing seekers from long range and shreds anything that gets close with a flak nova.*
- **Seeker Missiles (main):** costs 3, 0.55 s cooldown.
  - Missiles alternate between pods (±20 u). They launch at max(260, ship's forward speed + 180) u/s and accelerate at 950 u/s² up to 760 u/s.
  - Homing starts 0.12 s after launch. Missiles turn at 3.1 rad/s with lead targeting.
  - Each lasts 3.2 s and does **3 damage**. Missiles have 1 hp and can be shot down.
  - Against a phased target, missiles fly straight.
- **Flak Nova (special):** costs 7, 0.5 s cooldown.
  - Releases **18 shards** in a ring at 860 u/s for 0.37 s (about 320 u). 1 damage each.
  - Shards are interceptors, so they destroy **any** enemy projectile they touch. This is the Arbiter's answer to drones, mines and point-blank brawlers.

#### Wraith — Phase Raider
*A predator that slips out of phase to pass through enemy fire, then unloads at point-blank range.*
- **Scatter Cannon (main):** costs 3, 0.42 s cooldown.
  - Fires **5 pellets** spread 0.12 rad apart (±0.24 rad overall) at 1050 u/s (±5%) for 0.34 s (about 360 u).
  - 1 damage per pellet, so up to 5 at point-blank range. Firing kicks the ship back 18 u/s.
- **Phase Shift (special, hold):** needs at least 3 energy and its cooldown ready to start, then drains **8 energy/s**. Energy doesn't regenerate while phased.
  - **While phased:** the Wraith is intangible to projectiles, ships and asteroids, and immune to EMP and singularity damage (gravity still pulls it). It **can't fire**, and gets +35% thrust and +20% top speed.
  - **On release:** 0.35 s special cooldown and a 0.15 s delay before firing.
  - **If drained to 0:** forced out, with a 0.8 s cooldown.

#### Tempest — Storm Caller
*Auto-targeting lightning shreds ships, missiles and drones alike. Get too close and an EMP locks you down.*
- **Arc Lightning (main):** costs 2, 0.17 s cooldown. An **instant** zap that hits the best target within **360 u** of the nose and ±1.25 rad (about 72°) of facing.
  - **Damage:** 1 to a ship, 1 hp to a projectile, or breaks an asteroid.
  - **Targeting:** nearest target wins, with these adjustments: the enemy ship counts 60 u closer, projectiles closing on the Tempest count 90 u closer, and asteroids count 40 u farther.
  - **Dormant mines are invisible to arcs.** Only mines that are actively chasing can be targeted.
  - With no valid target it doesn't fire or spend energy, and retries in 0.12 s.
- **EMP Burst (special):** costs 14, 1.5 s cooldown, radius **380 u**.
  - An enemy ship inside the radius takes **2 damage**, is **disabled for 1.6 s** (no thrust, turning, weapons or special) and is pushed 260 u/s outward.
  - Every enemy projectile inside the radius is destroyed.
  - A phased Wraith is immune.

#### Mantis — Gravity Engineer
*Seeds space with hunting mines, then drags enemies into them with a pocket singularity.*
- **Mag Mines (main):** costs 3, 0.45 s cooldown.
  - Dropped 34 u behind the ship with 0.6 × ship velocity minus 150 u/s backward, then drag brings them to a stop.
  - A mine **arms after 0.7 s**. When armed and an enemy comes within **330 u**, it chases at 950 u/s² up to 500 u/s.
  - **4 damage** on contact, **2 hp**, 20 s life. At most **6 per Mantis**; dropping a 7th makes the oldest fizzle.
- **Singularity (special):** costs 14, 1.6 s cooldown.
  - Launches a gravity well at 520 u/s (+0.4 × ship velocity). It decelerates to a stop (drag 2.4/s) and lasts **4.6 s**, fading over the last 0.4 s.
  - **Pull, radius 540 u:** enemy ships accelerate toward it at `720·(1−d/540)+130` u/s². All projectiles except missiles and other singularities are pulled at `650·(1−d/540)+100`, **including the Mantis's own mines**. That is the combo.
  - **Core:** an enemy ship within about 26 + 0.6 × its radius takes 1 damage every 0.45 s. Enemy projectiles that reach the core are destroyed.
  - The Mantis itself is unaffected.

---

## 7. Matchups

### 7.1 Designed counters
Every ship beats two ships, fears two and is roughly even with one. Each ship appears exactly twice in the "Beats" column and twice in "Fears".

| Ship      | Beats              | Fears              | Even with |
|-----------|--------------------|--------------------|-----------|
| Kestrel   | Leviathan, Mantis  | Tempest, Arbiter   | Wraith    |
| Leviathan | Arbiter, Tempest   | Kestrel, Wraith    | Mantis    |
| Arbiter   | Kestrel, Mantis    | Leviathan, Wraith  | Tempest   |
| Wraith    | Arbiter, Leviathan | Tempest, Mantis    | Kestrel   |
| Tempest   | Kestrel, Wraith    | Leviathan, Mantis  | Arbiter   |
| Mantis    | Tempest, Wraith    | Kestrel, Arbiter   | Leviathan |

In the ship picker, the ship holding the field marks the picking side's cards: **COUNTER** (green) if the card's ship beats it, **RISKY** (red) if it fears it.

### 7.2 Measured win rates (CPU vs CPU, Hard, 80 fights per pairing)
Each cell is the row ship's win %. Sides alternate between fights to cancel any side bias.

| Row vs →  | Kestrel | Leviathan | Arbiter | Wraith | Tempest | Mantis |
|-----------|--------:|----------:|--------:|-------:|--------:|-------:|
| Kestrel   | —       | **65**    | 48      | 90     | 10      | **93** |
| Leviathan | 39      | —         | 45      | 46     | **71**  | 48     |
| Arbiter   | 56      | 53        | —       | 4      | 49      | **69** |
| Wraith    | 11      | 55        | **96**  | —      | 18      | 21     |
| Tempest   | **89**  | 30        | 51      | **86** | —       | 29     |
| Mantis    | 6       | 48        | 19      | **79** | **83**  | —      |

**Overall win rate (Hard):** Kestrel 61%, Leviathan 50%, Arbiter 46%, Wraith 40%, Tempest 57%, Mantis 47%.

**Overall win rate (Normal):** Kestrel 43%, Leviathan 60%, Arbiter 46%, Wraith 48%, Tempest 53%, Mantis 49%.

**Interpretation**
- **Counters that hold:** 9 of the 12 intended counters win clearly (65–96%). Three come out roughly even, at 40–60% depending on which side's row you read: Arbiter vs Kestrel, Leviathan vs Arbiter, and Wraith vs Leviathan. These are the first candidates for tuning.
- **Normal difficulty:** weaker CPU pilots dodge less, so slow heavy shots land more often. Leviathan does better and Kestrel worse.
- **Human play:** pilots will differ from the CPU, so treat these numbers as a starting point, not ground truth.

---

## 8. CPU opponent

### 8.1 Skill levels
| Level  | Reaction interval | Aim error (rad) | Extra fire cone | Dodge chance | Special usage | Holds fire to pace bursts |
|--------|------------------:|----------------:|----------------:|-------------:|--------------:|--------------------------:|
| Easy   | 0.24 s            | ±0.20           | 0.10            | 20%          | 45%           | 45% of decisions          |
| Normal | 0.075 s           | ±0.06           | 0.05            | 72%          | 85%           | 10%                       |
| Hard   | 0.04 s            | ±0.025          | 0               | 92%          | 100%          | never                     |

### 8.2 Behaviour
- **Decide, then steer:** the CPU decides at its reaction interval and steers toward the chosen heading every frame. Aim uses intercept prediction based on projectile speed and relative velocity.
- **Movement controller:**
  - Keeps the ship's preferred range, matches the enemy's drift and strafes sideways. The strafe direction flips every 2–5 s.
  - Turns to brake when it would overshoot.
  - Brawlers and ambushers circle behind slow-turning targets (flanking).
- **Styles per ship:**
  - Kestrel and Tempest *brawl* (range about 300 and 220).
  - Leviathan plays *artillery*: always aims first, range about 700.
  - Arbiter *kites*: range about 560, and launches missiles while retreating.
  - Wraith *ambushes*: range about 150, and phases in against ranged ships.
  - Mantis follows a *mine-layer* loop: approach, fire the singularity, then turn tail and sow mines behind it.
- **Threat response:**
  - The CPU predicts which projectiles will hit within 0.9 s and decides once per projectile, by its dodge chance, whether to dodge.
  - Dodges are a sideways burn. Ships also react with specials: Kestrel blinks away from heavy hits (≥ 3 damage), Wraith phases, Arbiter fires flak, and Tempest zaps incoming projectiles or EMPs crowds.
- **Planet avoidance:** the highest-priority behaviour. The CPU predicts its position 0.9 s ahead and steers tangentially away from the planet.
- **Ship picking:**
  - **Easy:** picks at random.
  - **Normal and Hard:** score each surviving ship +3 if it beats the ship holding the field and −3 if it fears it, plus a random amount (up to 2.5 on Normal, up to 1 on Hard). The best score wins.
  - The CPU picks 0.7–1.5 s after the picker opens.

---

## 9. Presentation

### 9.0 Mobile presentation
- **Detection:** a touch device means the primary pointer is coarse, or iPadOS presenting itself as a Mac with touch points. `?touch=1` or `?touch=0` in the URL forces either mode.
- **Layout:**
  - **Viewport:** fixed, no page zoom or bounce, `viewport-fit=cover`.
  - **Safe areas:** HUD, controls and menus respect safe-area insets (notch, home indicator).
  - **Phones:** at heights of 540 px and below, a compact layout shrinks the HUD, setup, picker and dialogs to fit a landscape phone. Tested at 667×375 (iPhone SE), 844×390 and 844×340 (iPhone with Safari's toolbar).
  - **Phone HUD:** each panel is one title row (who, ship name, and a pip per fleet ship: filled = alive, ringed = active, faded = lost) plus thin Hull and Energy bars, about 53 px tall instead of 118. The status line floats just below the panel.
  - **No accidental zoom:** menus allow scrolling only (`touch-action: pan-x pan-y`) and the battle layer allows no browser gestures, so pinches can't zoom the page (iOS ignores `user-scalable=no`). If the page does end up zoomed, the game resets the zoom by rewriting the viewport tag.
  - **Resizing:** besides the window `resize` event, the view watches its container (ResizeObserver), the visual viewport, and re-checks 0.1, 0.35 and 0.8 s after an orientation change, because iOS can report stale sizes right after a rotation.
- **Camera on touch:** zooms in further (minimum visible height 640 instead of 720) and keeps more space around the ships (margin 520 instead of 430), leaving room for thumbs. It also fits the ships into the part of the screen clear of the notch and home bar, and zooms out (up to the limit) rather than leave a ship under a HUD panel or a touch button. See 9.1.
  - **Portrait screens:** may zoom out vertically so both ships, which spawn side by side, still fit across.
- **Performance:**
  - The render resolution starts at the device pixel ratio, capped at 2.
  - After a 4 s warm-up, if frames average slower than 45 fps over 2 s, it drops by 0.25 steps, down to a minimum of 1.
  - The nebula uses 4 noise octaves on touch devices instead of 5.
- **Full screen:**
  - **Home Screen app:** a web-app manifest (full-screen display) and app icons (180 px and 512 px, rendered from the Kestrel model) let iPad and iPhone users "Add to Home Screen" and launch without browser toolbars. The icon is labelled **Space Out**, because iPhone Home Screen labels only fit about 12 characters; the full name is used everywhere else.
  - **Full screen button:** on touch devices the title screen shows a Full screen button unless the game already runs full screen or as a Home Screen app.
  - **Where the browser supports it** (Android, iPad), the button switches to real full screen. On phones it also locks the screen to landscape where allowed (Android). The pause menu then offers the same button, and leaving full screen during a match (e.g. Android's back swipe) pauses the game.
  - **iPhone:** Safari only lets `<video>` go full screen, so the button opens a short "Play full screen" card with the Add to Home Screen steps instead. The card also opens by itself the first time the game starts in such a browser (once per device), and it appears if a full-screen request fails or does nothing within 1.5 s.

### 9.1 Camera
- **View:** a top-down perspective camera (40° FOV) that always frames both ships, using the shortest wrapped distance between them. The framing sits slightly low (5% of view height on desktop; touch screens below) so ships stay clear of the top HUD panels, and the fit includes 8% extra headroom.
- **Zoom:**
  - Visible height = `max(|dy| + 430, (|dx| + 430) / aspect)`.
  - Clamped to between **720** and min(1900, 98% of the arena height, 98% of the arena width / aspect), so the view never shows the same point twice.
  - With one ship on the field the camera centres on it at a visible height of 1150.
- **Touch screens:**
  - The fit uses only the part of the screen clear of the safe-area insets (notch, home bar), and the framing centre is shifted to the middle of that area. The downward nudge is 5% of view height on phones (screen height ≤ 540 px) and 3% on tablets.
  - If a ship would sit under a HUD panel or a Fire / Special / pad button, the camera zooms out in 6% steps (up to the zoom limit) until it doesn't.
- **Your ship stays on screen:** with exactly one human player, when the ships are too far apart to both fit, the framing shifts so the human's ship stays inside the clear area (below the HUD panels, clear of the notch, with a margin of its radius + 60 units). The other ship may leave the screen.
- **Off-screen arrows:** during a battle, any ship that is off screen or hidden under a HUD panel or touch button gets a team-coloured arrow on the screen edge pointing at it. The arrow itself stays clear of the HUD panels and buttons.
- **Smoothing:**
  - Panning eases at rate 7.
  - Zooming out eases at rate 6 and zooming in at 2.2, so the camera pulls back quickly and moves in gently.
- **Wraparound rendering:** the camera position is continuous and unbounded. Every object is drawn at its copy closest to the camera, so crossing an edge never pops.
- **Screen shake** on hits, collisions, EMPs and deaths.

### 9.2 Visual style
- **Ships:** procedural low-poly models built from extruded silhouettes and primitives, with flat shading, metallic materials and environment reflections. Each ship has its own palette and silhouette.
- **Team identity:**
  - Player 1 is cyan `#3ad7ff` and Player 2 is orange `#ff8a3a`.
  - Team colour appears on accent lights, engine glow, flames and projectiles, and in a soft ring under each ship.
- **Ship animation:**
  - **Turning:** ships bank (roll) visibly.
  - **Thrust:** engines show flame cones and spray exhaust particles.
  - **Hits:** the hull flashes when hit.
  - **Warp-in:** ships scale in with a small overshoot.
- **Post-processing:** HDR bloom (UnrealBloom 0.95 / 0.55 / 0.8) and ACES filmic tone mapping. The pixel ratio is capped at 2.
- **Background:**
  - Three depth layers of twinkling stars (parallax comes from real depth).
  - A procedural fbm nebula in purple, teal and rose.
  - The planet uses a procedural ocean-world texture with a separate drifting cloud layer, a fresnel atmosphere and a rim light. Its geometry is flattened in depth, keeping its normals, so ships always draw over it.
- **Battle mode (quieter background):** menus show the full-colour backdrop. When a battle starts, the backdrop fades back over about 2 s so the ships, weapons and effects stand out, and fades back in (about 1 s) on the ship picker and menus. It stays faded through the end of a round and while paused. In battle mode:
  - **Nebula:** drains to faint slate-blue wisps, at about 30% brightness and 20% of its colour.
  - **Stars:** dim (the far layers by 60% and 45%, the near layer by 30%, so motion is still easy to read) and mostly lose their colour and twinkle.
  - **Planet:** keeps its shape and shading, but its surface and clouds lose about half their colour and are 18% darker. Its blue halo is halved; the rim light is unchanged, so its edge stays easy to see.
  - Ships, shots, explosions, particles, asteroids and the HUD are unchanged.
- **Effects:**
  - A CPU particle system with up to 7000 additive particles.
  - Expanding shockwave rings, flash sprites and brief point lights.
  - Jagged animated lightning ribbons.
  - Tumbling debris.
  - A swirling accretion disk with in-spiralling particles for the singularity, and a translucent ghost for phasing.
  - Ship deaths get multi-stage explosions, debris, two shockwaves and slow motion.

### 9.3 Audio
All sounds are synthesized live with WebAudio (oscillator sweeps and filtered noise), with stereo panning by screen position and a master compressor.

- **Sounds:** each weapon and special, hits, small and big explosions, asteroid breaks, collisions, planet bumps, warp-in, UI blips and a victory fanfare.
- **Behaviour:** the background demo on the menus is silent. `M` mutes, and the setting is saved. There is no music.

### 9.4 Screens and HUD
| Screen | Contents |
|---|---|
| Title | Two-line logo over a live CPU-vs-CPU demo battle: "SPACE" in large italic gradient letters, and "OUT OF CONTROL" below with every letter tilted and slowly drifting (still for players who turn on Reduce Motion). Tagline "Fleet vs fleet starship duels". Buttons: 1 Player, 2 Players, Watch, Controls, How to play. On touch devices: Play, Watch, Settings, How to play, and Full screen (see 9.0). |
| Fleet Setup | Per side: Human/CPU toggle, fleet slots (click to remove), roster cards (click to add), Random fleet, Clear. Against the computer, its column instead shows one face-down "?" card per fleet slot and the note "The computer's fleet is secret". Centre: ship info card (3D thumbnail, description, Hull/Energy/Speed/Agility bars, weapon and special text, Strong vs / Weak vs chips), fleet size stepper, CPU skill, Back, Launch battle. |
| Ship Pick | Bottom panels per side: remaining ships (dead ones crossed out), cursor highlight, COUNTER/RISKY tags, READY state, key hints. On the first pick against the computer, its fleet flips face up card by card (about 0.25 s + 0.09 s per card; the computer waits for this before choosing). While you're choosing, its pick is hidden ("Its pick stays hidden until you choose yours"). A side holding the field shows its ship and current hull. Launches 0.4 s after both sides are ready. |
| Battle HUD | Top corners per side: ship thumbnail, name and class, segmented **Hull** bar (red and blinking at ≤ 30%) and **Energy** bar with values, status line (SYSTEMS DISABLED / PHASED / LOW ENERGY), fleet icons. On phones a slim version (see 9.0). Off-screen arrows at the screen edges (see 9.1). Centre banners: "Round N — X vs Y", "X destroyed — Player N holds the field". |
| Pause | Resume, Controls (Settings on touch), Full screen (touch devices with full-screen support, when not already full screen), Quit match. |
| Game Over | Winner banner, stats table, Rematch / Change fleets / Main menu. |
| Controls (desktop) | Rebinding tables for both players, global keys, ghosting tip, Reset to defaults. |
| Settings (touch) | Control style (Stick / Buttons) with a description, Layout (Fire on right / left), Sound (with a note about the iPhone silent switch). |
| How to Play | Rules summary, key reference, ship roster with matchups. |

---

## 10. Technical design

### 10.1 Stack
- Vanilla JavaScript ES modules, **three.js 0.187**, bundled with **esbuild**.
- No frameworks, no asset files: every model, texture and sound is generated at runtime. Ship thumbnails are rendered once at startup with an offscreen renderer.

### 10.2 Architecture
The **simulation is fully separate from rendering**. `sim.js` has no three.js or DOM dependency, so it runs in Node for headless testing. The simulation produces an **event queue** (sfx, hit, explosion, arc, emp, warpIn, shipDestroyed, …). The view turns those events into effects and sound, and the match controller turns them into match logic.

| Module | Responsibility |
|---|---|
| `config.js` | Arena, planet, team colours, default keys, camera limits, round delay |
| `util.js` | Wraparound math, angle helpers, intercept solver |
| `ships.js` | Ship stats and weapon/special behaviour |
| `sim.js` | Ships, projectile kinds, gravity, collisions, damage, asteroids, events |
| `ai.js` | CPU pilot and CPU ship picking |
| `view.js` | Renderer, camera, background, planet, entity meshes, particles, effects, thumbnails |
| `models.js` | Procedural ship models and glow sprites |
| `planet.js` | Procedural planet surface and cloud textures |
| `audio.js` | Synthesized sound effects |
| `input.js` | Keyboard state, edge detection, rebinding and persistence |
| `storage.js` | Names of the settings saved in localStorage (prefix `space-out-of-control-`); copies settings saved under the old `nova-melee-` names once, so players keep their controls, touch settings and mute after the rename |
| `touch.js` | Touch device detection, touch settings, on-screen stick / pad / Fire / Special controls, mapping to the five control flags |
| `main.js` | Game state machine (title → setup → pick → battle → round over → game over), menus, HUD, main loop |
| `index.html` | Layout and all CSS |

**Main loop.** Each `requestAnimationFrame` tick:
1. The frame delta is clamped to 50 ms.
2. Slow motion is applied if active.
3. The simulation advances in fixed 1/120 s steps, at most 12 per frame. Before each step, human input or the CPU writes each ship's five control flags. For Player 1, keyboard and touch input are combined, so either works.
4. Events are processed.
5. The HUD updates (DOM, only when values change).
6. The scene renders.

### 10.3 Build and tools
| Command | Purpose |
|---|---|
| `npm run build` | Produces `dist/index.html` + `dist/main.js` (the script URL carries a content hash so iOS never runs a stale cached build), copies `public/` (manifest, icons) into `dist/`, and writes **`dist/space-out-of-control.html`**, a self-contained single file that works from `file://` with the icon embedded |
| `node tools/build.mjs --dev` | Unminified build with inline source maps |
| `npm run balance [n] [level]` | Headless CPU-vs-CPU win-rate matrix |
| `node tools/duel.mjs A B [n] [level]` | Damage-by-source breakdown and shots fired for one matchup |
| `node tools/trace.mjs A B [level]` | Step-by-step text trace of a single fight |
| `npm run serve` | Serves `dist/` locally with `tools/serve.py` (http://localhost:8765) |
| `npm run deploy -- <folder>` | Builds, then copies the game into the folder a web server serves (see 10.4) |

The bundle is about 710 KB minified; the single-file build is about 800 KB.

The source lives at https://github.com/fernandoviton/space-out-of-control. `dist/` and `node_modules/` are not committed; `npm install && npm run build` recreates them.

### 10.4 Hosting
- **Any static host works.** The build in `dist/` is plain files: `index.html`, `main.js`, `manifest.json`, `apple-touch-icon.png` and `icon-512.png`.
- **Current test hosting:** a private machine serves the game to the owner's devices over a private, encrypted network (Tailscale). It's plain HTTP inside that network. The server runs `tools/serve.py` as a background service.
- **Caching (`tools/serve.py`):** the server sends `Cache-Control: no-cache` for the page, manifest and icons, so browsers check for a new version on every visit, and `immutable` for the content-hashed `main.js?v=<hash>`. (Plain `python3 -m http.server` sends no cache headers, and iPhone Safari then kept showing an old build for up to an hour.)
- **Layout reports:** when served over http, the game sends a few `GET /diag?...` requests per session with the screen sizes it sees (window, game area, visual viewport and zoom, screen, pixel ratio, safe-area insets, HUD height, Home Screen app / full screen, device type and OS version). `tools/serve.py` answers 204 and only logs the request line. This is a debugging aid for real phones and can be removed; nothing is sent from the single-file build.
- **Deploy:** `npm run deploy -- <folder>` builds and copies those five files into the folder the server serves. The script and icons are copied before `index.html`. It refuses to deploy uncommitted changes (`--allow-dirty` overrides), so the live game always matches a commit. No server restart is needed.
- **On iPad / iPhone:** open the URL in Safari, then Share → Add to Home Screen for a full-screen app icon.
- **HTTPS:** not needed for play. Tilt/gyro controls would need it.

---

## 11. Testing done
- **Headless simulation:** thousands of CPU-vs-CPU fights across all 36 pairings and all three skill levels. A stress run of 648 fights found no NaN or invalid states, no stalemates past 150 s, and at most about 40 live projectiles.
- **In-browser (Playwright/Chromium):**
  - Every screen, a full match through to the game-over screen, and both players' keyboard controls (thrust, rotate, fire, special) in the picker and in battle.
  - Pause/resume, key rebinding, and the single-file build from `file://` and from the hosted copy over HTTP, with no console errors.
  - Battle mode: the backdrop fades from 0 to full over about 2 s once the battle starts (measured in steps), on desktop and at iPhone size, with no console errors.
  - Secret computer fleet (iPhone size and desktop):
    - The "?" cards follow the fleet size.
    - Launch builds a fleet for the computer, and the flip animation runs on its cards only.
    - The computer shows READY with no card marked until you pick, by tap or by key.
    - Desktop toggles: Human vs CPU and CPU vs Human hide the CPU side; 2-player and CPU vs CPU hide nothing.
- **Touch / mobile (emulated in Chromium with multi-touch through the DevTools protocol):**
  - Sizes: iPhone 844×390 and 667×375 landscape, phone portrait (rotate prompt), iPad 1180×820 landscape and 820×1180 portrait.
  - Stick steering plus Fire at the same time (the ship turned to within 0.01 rad of the stick direction, thrust to full speed and fired).
  - The Buttons pad (thrust + rotate + Fire together), the left-handed layout, settings persistence, the pause button, and the full flow from setup to game over.
  - The desktop keyboard path was re-checked for regressions.
- **Not verified:** real iPhone and iPad hardware (Safari touch feel, performance, audio), frame rate on a real GPU (the test VM renders in software at about 11 fps), and audio output, which can't be heard on the VM.

---

## 12. Known limitations
- Balance was tuned with CPU pilots; human-vs-human play will likely need tuning. On Normal, the CPU's Leviathan is relatively strong and its Kestrel relatively weak.
- In mirror matches (the same ship on both sides), the ships are told apart only by team colour: ring, engines, flames and projectiles.
- Touch devices are 1 player only. Two players need the desktop keyboard until networked play exists.
- No online multiplayer, no gamepad, no music.
- iOS mutes Web Audio when the ring/silent switch is on, and audio only starts after the first tap.
- The test hosting is plain HTTP on a private network. That is fine for play, but tilt/gyro would need HTTPS.
- Keyboard ghosting can drop simultaneous key presses on some keyboards. Rebinding is the workaround.

## 13. Ideas for future versions
- More original ships, especially new mechanics: cloaking, energy or hull leeching, tractor beams, self-repair, ramming spikes.
- A fleet point budget (ships cost points by strength) as an alternative to a fixed slot count.
- **Networked 2-player** (planned next). The design already suits it: the simulation is separate from rendering and input, and each ship is driven purely by five control flags per fixed 1/120 s step. That fits deterministic lockstep (exchange each player's inputs per tick) or a host-authoritative model (host simulates, streams state). A small relay or WebRTC signalling server would be needed.
- Optional tilt steering for 1 player (needs HTTPS hosting).
- Gamepad support.
- A practice mode against a passive target, and a ship stat/rebalance screen.
- Music, more arena layouts (no planet, twin planets, dense asteroid field).
