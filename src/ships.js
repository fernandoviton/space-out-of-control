// Ship roster: stats, weapons and special abilities.
// Every weapon function receives the firing ship and the simulation.
// Returning false from fire/use means "did not fire" (no energy is spent).

import { PLANET } from './config.js';
import { wrapX, wrapY, wdx, wdy, angNorm, rand, TAU } from './util.js';

function dir(a) {
  return { x: Math.cos(a), y: Math.sin(a) };
}

// World position relative to the ship: fwd along the nose, lat to the ship's left.
export function muzzle(s, fwd, lat = 0) {
  const c = Math.cos(s.angle);
  const n = Math.sin(s.angle);
  return { x: wrapX(s.x + c * fwd - n * lat), y: wrapY(s.y + n * fwd + c * lat) };
}

function bolt(sim, s, kind, m, angle, speed, extra) {
  const d = dir(angle);
  return sim.addObj({
    kind,
    side: s.side,
    x: m.x,
    y: m.y,
    vx: s.vx + d.x * speed,
    vy: s.vy + d.y * speed,
    angle,
    ...extra,
  });
}

export const SHIPS = {
  kestrel: {
    id: 'kestrel',
    name: 'Kestrel',
    cls: 'Interceptor',
    blurb:
      'A fragile, blisteringly fast striker. Dance circles around heavy ships and blink straight through danger.',
    hull: 11,
    energy: 12,
    regen: 3.6,
    accel: 950,
    maxSpeed: 600,
    turn: 5.0,
    radius: 20,
    mass: 1,
    primary: {
      name: 'Pulse Blasters',
      short: 'Blasters',
      desc: 'Rapid alternating bolts. Short range, relentless pressure.',
      cost: 1,
      cooldown: 0.13,
      speed: 1250,
      life: 0.38,
      fire(s, sim) {
        s.st.alt = !s.st.alt;
        const m = muzzle(s, 20, s.st.alt ? 7 : -7);
        bolt(sim, s, 'bolt', m, s.angle, this.speed, { radius: 5, damage: 1, life: this.life });
        sim.emit('sfx', { name: 'blaster', x: m.x, y: m.y });
      },
    },
    special: {
      name: 'Blink Drive',
      short: 'Blink',
      desc: 'Jump instantly forward a short distance, briefly untouchable.',
      cost: 5,
      cooldown: 0.45,
      use(s, sim) {
        const d = dir(s.angle);
        const dist = 340;
        let nx = s.x + d.x * dist;
        let ny = s.y + d.y * dist;
        // never materialise inside the planet
        const px = wdx(nx - PLANET.x);
        const py = wdy(ny - PLANET.y);
        const pd = Math.hypot(px, py);
        const minD = PLANET.radius + s.radius + 25;
        if (pd < minD) {
          const k = pd > 1 ? minD / pd : 0;
          nx = PLANET.x + (k ? px * k : d.x * minD);
          ny = PLANET.y + (k ? py * k : d.y * minD);
        }
        const ox = s.x;
        const oy = s.y;
        const dx = wdx(nx - ox);
        const dy = wdy(ny - oy);
        s.x = wrapX(nx);
        s.y = wrapY(ny);
        s.vx += d.x * 60;
        s.vy += d.y * 60;
        s.invuln = Math.max(s.invuln, 0.22);
        sim.emit('blink', { side: s.side, x: ox, y: oy, dx, dy, angle: s.angle, ship: s });
        sim.emit('sfx', { name: 'blink', x: s.x, y: s.y });
      },
    },
    strong: ['leviathan', 'mantis'],
    weak: ['tempest', 'arbiter'],
    ai: { range: 300, fireRange: 480, projSpeed: 1250, cone: 0.16, style: 'brawl', strafe: 0.35, moveThresh: 0.7 },
  },

  leviathan: {
    id: 'leviathan',
    name: 'Leviathan',
    cls: 'Dreadnought',
    blurb:
      'A lumbering fortress with a devastating long-range cannon and a hangar full of attack drones.',
    hull: 22,
    energy: 28,
    regen: 2.6,
    accel: 230,
    maxSpeed: 265,
    turn: 1.6,
    radius: 44,
    mass: 4,
    primary: {
      name: 'Nova Cannon',
      short: 'Cannon',
      desc: 'Heavy plasma orb. Massive damage, slow to travel, shrugs off small shots.',
      cost: 5,
      cooldown: 0.85,
      speed: 540,
      life: 1.75,
      fire(s, sim) {
        const m = muzzle(s, 68);
        bolt(sim, s, 'orb', m, s.angle, this.speed, {
          radius: 14,
          damage: 4,
          hp: 3,
          shootable: true,
          life: this.life,
        });
        const d = dir(s.angle);
        s.vx -= d.x * 22;
        s.vy -= d.y * 22;
        sim.emit('muzzle', { x: m.x, y: m.y, angle: s.angle, side: s.side, size: 2 });
        sim.emit('sfx', { name: 'orb', x: m.x, y: m.y });
      },
    },
    special: {
      name: 'Drone Bay',
      short: 'Drones',
      desc: 'Launch a pair of attack drones that hunt the enemy (one pair at a time).',
      cost: 9,
      cooldown: 1.0,
      use(s, sim) {
        if (sim.countObjs(s.side, 'drone') > 0) return false;
        for (const lat of [-40, 40]) {
          const m = muzzle(s, -8, lat);
          const d = dir(s.angle + Math.sign(lat) * Math.PI * 0.5);
          sim.addObj({
            kind: 'drone',
            side: s.side,
            x: m.x,
            y: m.y,
            vx: s.vx + d.x * 240,
            vy: s.vy + d.y * 240,
            angle: s.angle,
            radius: 10,
            damage: 1,
            hp: 1,
            shootable: true,
            hitsShips: false,
            life: 10,
            orbitA: rand(0, TAU),
            orbitDir: lat > 0 ? 1 : -1,
            fireCd: rand(0.5, 1.0),
          });
        }
        sim.emit('sfx', { name: 'drone', x: s.x, y: s.y });
      },
    },
    strong: ['arbiter', 'tempest'],
    weak: ['kestrel', 'wraith'],
    ai: { range: 700, fireRange: 1020, projSpeed: 540, cone: 0.1, style: 'artillery', aimFirst: true, strafe: 0 },
  },

  arbiter: {
    id: 'arbiter',
    name: 'Arbiter',
    cls: 'Missile Cruiser',
    blurb:
      'Launches homing seekers from long range and shreds anything that gets close with a flak nova.',
    hull: 16,
    energy: 18,
    regen: 2.7,
    accel: 430,
    maxSpeed: 400,
    turn: 3.0,
    radius: 30,
    mass: 2,
    primary: {
      name: 'Seeker Missiles',
      short: 'Missiles',
      desc: 'Homing missiles that chase the enemy. Can be shot down.',
      cost: 3,
      cooldown: 0.55,
      speed: 760,
      life: 3.2,
      fire(s, sim) {
        s.st.alt = !s.st.alt;
        const m = muzzle(s, 30, s.st.alt ? 20 : -20);
        const fwd = s.vx * Math.cos(s.angle) + s.vy * Math.sin(s.angle);
        sim.addObj({
          kind: 'missile',
          side: s.side,
          x: m.x,
          y: m.y,
          angle: s.angle,
          speed: Math.max(260, fwd + 180),
          maxSpeed: this.speed,
          accel: 950,
          turn: 3.1,
          radius: 7,
          damage: 3,
          hp: 1,
          shootable: true,
          life: this.life,
        });
        sim.emit('sfx', { name: 'missile', x: m.x, y: m.y });
      },
    },
    special: {
      name: 'Flak Nova',
      short: 'Flak',
      desc: 'A ring of shrapnel that destroys incoming projectiles and punishes close ships.',
      cost: 7,
      cooldown: 0.5,
      use(s, sim) {
        const n = 18;
        for (let i = 0; i < n; i++) {
          const a = s.angle + (i / n) * TAU + rand(-0.04, 0.04);
          const m = muzzle(s, 0);
          bolt(sim, s, 'shard', m, a, 860, {
            radius: 7,
            damage: 1,
            life: 0.37,
            interceptor: true,
            spin: rand(-20, 20),
          });
        }
        sim.emit('flak', { x: s.x, y: s.y, side: s.side });
        sim.emit('sfx', { name: 'flak', x: s.x, y: s.y });
      },
    },
    strong: ['kestrel', 'mantis'],
    weak: ['leviathan', 'wraith'],
    ai: { range: 560, fireRange: 1050, projSpeed: 600, cone: 0.55, style: 'kite', strafe: 0.35 },
  },

  wraith: {
    id: 'wraith',
    name: 'Wraith',
    cls: 'Phase Raider',
    blurb:
      'A predator that slips out of phase to pass through enemy fire, then unloads at point-blank range.',
    hull: 12,
    energy: 16,
    regen: 3.0,
    accel: 640,
    maxSpeed: 520,
    turn: 4.2,
    radius: 24,
    mass: 1.3,
    primary: {
      name: 'Scatter Cannon',
      short: 'Scatter',
      desc: 'Five-pellet spread. Devastating up close, weak at range.',
      cost: 3,
      cooldown: 0.42,
      speed: 1050,
      life: 0.34,
      fire(s, sim) {
        const m = muzzle(s, 24);
        for (let i = -2; i <= 2; i++) {
          const a = s.angle + i * 0.12 + rand(-0.02, 0.02);
          bolt(sim, s, 'pellet', m, a, this.speed * rand(0.95, 1.05), {
            radius: 5,
            damage: 1,
            life: this.life,
          });
        }
        const d = dir(s.angle);
        s.vx -= d.x * 18;
        s.vy -= d.y * 18;
        sim.emit('muzzle', { x: m.x, y: m.y, angle: s.angle, side: s.side, size: 1.4 });
        sim.emit('sfx', { name: 'scatter', x: m.x, y: m.y });
      },
    },
    special: {
      name: 'Phase Shift',
      short: 'Phase',
      desc: 'Hold to become intangible: shots and ships pass through you. Drains energy, can’t fire.',
      cost: 3,
      cooldown: 0.35,
      drain: 8,
      hold(s, sim, pressed, dt) {
        const can = s.phased ? s.energy > 0 : s.energy >= this.cost && s.specialCd <= 0;
        if (pressed && can) {
          if (!s.phased) {
            s.phased = true;
            sim.emit('phase', { side: s.side, on: true, ship: s });
            sim.emit('sfx', { name: 'phaseOn', x: s.x, y: s.y });
          }
          s.energy -= this.drain * dt;
          if (s.energy <= 0) {
            s.energy = 0;
            s.phased = false;
            s.specialCd = 0.8;
            sim.emit('phase', { side: s.side, on: false, ship: s });
            sim.emit('sfx', { name: 'phaseOff', x: s.x, y: s.y });
          }
        } else if (s.phased) {
          s.phased = false;
          s.specialCd = this.cooldown;
          s.fireCd = Math.max(s.fireCd, 0.15);
          sim.emit('phase', { side: s.side, on: false, ship: s });
          sim.emit('sfx', { name: 'phaseOff', x: s.x, y: s.y });
        }
      },
    },
    strong: ['arbiter', 'leviathan'],
    weak: ['tempest', 'mantis'],
    ai: { range: 150, fireRange: 320, projSpeed: 1050, cone: 0.2, style: 'ambush', strafe: 0.25 },
  },

  tempest: {
    id: 'tempest',
    name: 'Tempest',
    cls: 'Storm Caller',
    blurb:
      'Auto-targeting lightning shreds ships, missiles and drones alike. Get too close and an EMP locks you down.',
    hull: 15,
    energy: 24,
    regen: 3.4,
    accel: 500,
    maxSpeed: 440,
    turn: 3.6,
    radius: 26,
    mass: 1.6,
    primary: {
      name: 'Arc Lightning',
      short: 'Arc',
      desc: 'Instant zap that auto-aims at the nearest target in front of you. Short range.',
      cost: 2,
      cooldown: 0.17,
      range: 360,
      cone: 1.25,
      fire(s, sim) {
        const m = muzzle(s, 22);
        let best = null;
        let bestScore = Infinity;
        const consider = (t, bonus) => {
          const dx = wdx(t.x - m.x);
          const dy = wdy(t.y - m.y);
          const d = Math.hypot(dx, dy);
          if (d > this.range + t.radius) return;
          if (d > t.radius && Math.abs(angNorm(Math.atan2(dy, dx) - s.angle)) > this.cone) return;
          const score = d - bonus;
          if (score < bestScore) {
            bestScore = score;
            best = { t, dx, dy };
          }
        };
        const en = sim.enemyOf(s.side);
        if (en && !en.phased) consider(en, 60);
        for (const o of sim.objects) {
          // dormant mines run cold and don't attract arcs; only hunting ones do
          if (o.side !== s.side && o.shootable && !o.dead && !(o.kind === 'mine' && !o.chasing)) {
            // projectiles closing in on us get priority
            const closing = -(wdx(o.x - s.x) * (o.vx - s.vx) + wdy(o.y - s.y) * (o.vy - s.vy));
            consider(o, closing > 0 ? 90 : 0);
          }
        }
        for (const a of sim.asteroids) if (!a.dead) consider(a, -40);
        if (!best) {
          s.fireCd = 0.12;
          return false;
        }
        const t = best.t;
        if (t.kind === 'ship') sim.damage(t, 1, s.side, 'arc');
        else if (t.kind === 'asteroid') sim.breakAsteroid(t);
        else {
          t.hp -= 1;
          if (t.hp <= 0) sim.killObj(t, 'shot');
        }
        sim.emit('arc', { side: s.side, x: m.x, y: m.y, dx: best.dx, dy: best.dy });
        sim.emit('sfx', { name: 'arc', x: m.x, y: m.y });
      },
    },
    special: {
      name: 'EMP Burst',
      short: 'EMP',
      desc: 'Shockwave that damages, disables the enemy’s controls and wipes out nearby enemy projectiles.',
      cost: 14,
      cooldown: 1.5,
      radius: 380,
      use(s, sim) {
        const en = sim.enemyOf(s.side);
        if (en && !en.phased) {
          const dx = wdx(en.x - s.x);
          const dy = wdy(en.y - s.y);
          const d = Math.hypot(dx, dy) || 1;
          if (d < this.radius + en.radius) {
            sim.damage(en, 2, s.side, 'emp');
            en.disabled = Math.max(en.disabled, 1.6);
            en.vx += (dx / d) * 260;
            en.vy += (dy / d) * 260;
          }
        }
        for (const o of sim.objects) {
          if (o.side === s.side || o.dead || !o.solid) continue;
          const d = Math.hypot(wdx(o.x - s.x), wdy(o.y - s.y));
          if (d < this.radius) sim.killObj(o, 'shot');
        }
        sim.emit('emp', { x: s.x, y: s.y, side: s.side, radius: this.radius });
        sim.emit('sfx', { name: 'emp', x: s.x, y: s.y });
      },
    },
    strong: ['kestrel', 'wraith'],
    weak: ['leviathan', 'mantis'],
    ai: { range: 220, fireRange: 360, projSpeed: 99999, cone: 0.9, style: 'brawl', strafe: 0.4 },
  },

  mantis: {
    id: 'mantis',
    name: 'Mantis',
    cls: 'Gravity Engineer',
    blurb:
      'Seeds space with hunting mines, then drags enemies into them with a pocket singularity.',
    hull: 16,
    energy: 24,
    regen: 3.2,
    accel: 420,
    maxSpeed: 390,
    turn: 3.1,
    radius: 27,
    mass: 2,
    primary: {
      name: 'Mag Mines',
      short: 'Mines',
      desc: 'Dropped behind you. They arm, then chase any enemy that comes near (max 6).',
      cost: 3,
      cooldown: 0.45,
      fire(s, sim) {
        const mines = sim.objects.filter((o) => o.side === s.side && o.kind === 'mine' && !o.dead);
        if (mines.length >= 6) sim.killObj(mines[0], 'fizzle');
        const m = muzzle(s, -34);
        const d = dir(s.angle);
        sim.addObj({
          kind: 'mine',
          side: s.side,
          x: m.x,
          y: m.y,
          vx: s.vx * 0.6 - d.x * 150,
          vy: s.vy * 0.6 - d.y * 150,
          angle: rand(0, TAU),
          radius: 10,
          damage: 4,
          hp: 2,
          shootable: true,
          life: 20,
          armT: 0.7,
        });
        sim.emit('sfx', { name: 'mine', x: m.x, y: m.y });
      },
    },
    special: {
      name: 'Singularity',
      short: 'Gravity',
      desc: 'Fires a gravity well that drags ships and projectiles inward and crushes anything at its core.',
      cost: 14,
      cooldown: 1.6,
      use(s, sim) {
        const m = muzzle(s, 46);
        const d = dir(s.angle);
        sim.addObj({
          kind: 'singularity',
          side: s.side,
          x: m.x,
          y: m.y,
          vx: s.vx * 0.4 + d.x * 520,
          vy: s.vy * 0.4 + d.y * 520,
          radius: 26,
          damage: 1,
          solid: false,
          hitsShips: false,
          life: 4.6,
          pullR: 540,
          tick: 0,
        });
        sim.emit('sfx', { name: 'singularity', x: m.x, y: m.y });
      },
    },
    strong: ['tempest', 'wraith'],
    weak: ['kestrel', 'arbiter'],
    ai: { range: 460, fireRange: 650, projSpeed: 520, cone: 0.35, style: 'mines', strafe: 0.35 },
  },
};

export const SHIP_IDS = Object.keys(SHIPS);

// Normalised 0..1 stat values for UI bars.
export function statBars(def) {
  return {
    Hull: def.hull / 26,
    Energy: def.energy / 28,
    Speed: def.maxSpeed / 600,
    Agility: def.turn / 5,
  };
}
