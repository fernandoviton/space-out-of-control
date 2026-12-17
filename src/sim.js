// Pure game simulation: no rendering, no DOM. The view reads its state and the
// `events` queue to draw effects and play sounds. It also runs headless in Node
// for balance testing (tools/balance.mjs).

import { ARENA_W, ARENA_H, PLANET } from './config.js';
import { SHIPS } from './ships.js';
import { wrapX, wrapY, wdx, wdy, angNorm, clamp, rand, TAU } from './util.js';

export const NOCTRL = Object.freeze({
  thrust: false,
  left: false,
  right: false,
  fire: false,
  special: false,
});

export class Ship {
  constructor(sim, def, side) {
    this.kind = 'ship';
    this.id = sim.nextId++;
    this.def = def;
    this.side = side;
    this.hull = def.hull;
    this.energy = def.energy;
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.angle = 0;
    this.radius = def.radius;
    this.mass = def.mass;
    this.ctrl = { ...NOCTRL };
    this.fireCd = 0;
    this.specialCd = 0;
    this.disabled = 0;
    this.invuln = 0;
    this.phased = false;
    this.planetCd = 0;
    this.dead = false;
    this.thrusting = false;
    this.turning = 0;
    this.age = 0;
    this.damageDealt = 0;
    this.st = {};
  }
}

// Per-kind behaviour for projectiles and other free-flying objects.
const OBJ = {
  orb: {
    update(o, sim, dt) {
      o.angle += dt * 4;
    },
    die(o, sim, cause) {
      sim.emit('explosion', { x: o.x, y: o.y, size: cause === 'expire' ? 0.7 : 1.4, side: o.side });
      if (cause !== 'expire') sim.emit('sfx', { name: 'boomSmall', x: o.x, y: o.y });
    },
  },
  shard: {
    update(o, sim, dt) {
      o.angle += o.spin * dt;
    },
  },
  missile: {
    update(o, sim, dt) {
      const t = sim.enemyOf(o.side);
      if (t && !t.phased && o.age > 0.12) {
        const dx = wdx(t.x - o.x);
        const dy = wdy(t.y - o.y);
        const d = Math.hypot(dx, dy);
        const lead = Math.min(0.45, d / Math.max(o.speed, 1)) * 0.6;
        const want = Math.atan2(dy + t.vy * lead, dx + t.vx * lead);
        const diff = angNorm(want - o.angle);
        o.angle += clamp(diff, -o.turn * dt, o.turn * dt);
      }
      o.speed = Math.min(o.maxSpeed, o.speed + o.accel * dt);
      o.vx = Math.cos(o.angle) * o.speed;
      o.vy = Math.sin(o.angle) * o.speed;
    },
    die(o, sim, cause) {
      sim.emit('explosion', { x: o.x, y: o.y, size: cause === 'hit' ? 1 : 0.55, side: o.side });
      if (cause === 'hit') sim.emit('sfx', { name: 'boomSmall', x: o.x, y: o.y });
    },
  },
  mine: {
    update(o, sim, dt) {
      if (!o.armed && o.age > o.armT) o.armed = true;
      const t = sim.enemyOf(o.side);
      let chasing = false;
      if (o.armed && t && !t.phased) {
        const dx = wdx(t.x - o.x);
        const dy = wdy(t.y - o.y);
        const d = Math.hypot(dx, dy) || 1;
        if (d < 330) {
          chasing = true;
          o.vx += (dx / d) * 950 * dt;
          o.vy += (dy / d) * 950 * dt;
          const sp = Math.hypot(o.vx, o.vy);
          if (sp > 500) {
            o.vx *= 500 / sp;
            o.vy *= 500 / sp;
          }
        }
      }
      if (!chasing) {
        const drag = Math.exp(-1.6 * dt);
        o.vx *= drag;
        o.vy *= drag;
      }
      if (chasing && !o.chasing) sim.emit('sfx', { name: 'mineArm', x: o.x, y: o.y });
      o.chasing = chasing;
      o.angle += dt * (chasing ? 7 : 1.2);
    },
    die(o, sim, cause) {
      if (cause === 'fizzle' || cause === 'expire') {
        sim.emit('spark', { x: o.x, y: o.y, side: o.side });
        return;
      }
      sim.emit('explosion', { x: o.x, y: o.y, size: cause === 'hit' ? 1.3 : 0.8, side: o.side });
      sim.emit('sfx', { name: 'boomSmall', x: o.x, y: o.y });
    },
  },
  drone: {
    update(o, sim, dt) {
      const t = sim.enemyOf(o.side);
      let tx;
      let ty;
      if (t && !t.phased) {
        o.orbitA += dt * 1.4 * o.orbitDir;
        tx = t.x + Math.cos(o.orbitA) * 210;
        ty = t.y + Math.sin(o.orbitA) * 210;
      } else {
        const home = sim.ships[o.side];
        if (home && !home.dead) {
          o.orbitA += dt * 2 * o.orbitDir;
          tx = home.x + Math.cos(o.orbitA) * 110;
          ty = home.y + Math.sin(o.orbitA) * 110;
        } else {
          tx = o.x + o.vx;
          ty = o.y + o.vy;
        }
      }
      const dx = wdx(tx - o.x);
      const dy = wdy(ty - o.y);
      const d = Math.hypot(dx, dy) || 1;
      const want = Math.min(520, d * 3);
      let ax = (dx / d) * want - o.vx;
      let ay = (dy / d) * want - o.vy;
      const al = Math.hypot(ax, ay);
      const maxA = 1000 * dt;
      if (al > maxA) {
        ax *= maxA / al;
        ay *= maxA / al;
      }
      o.vx += ax;
      o.vy += ay;
      const px = wdx(o.x - PLANET.x);
      const py = wdy(o.y - PLANET.y);
      const pd = Math.hypot(px, py) || 1;
      if (pd < PLANET.radius + 100) {
        o.vx += (px / pd) * 1400 * dt;
        o.vy += (py / pd) * 1400 * dt;
      }
      if (t && !t.phased) {
        const ex = wdx(t.x - o.x);
        const ey = wdy(t.y - o.y);
        const ed = Math.hypot(ex, ey);
        o.angle = Math.atan2(ey, ex);
        o.fireCd -= dt;
        if (o.fireCd <= 0 && ed < 440) {
          o.fireCd = rand(1.3, 1.7);
          const sp = 800;
          const tt = (ed / sp) * 0.8;
          const a = Math.atan2(ey + (t.vy - o.vy) * tt, ex + (t.vx - o.vx) * tt) + rand(-0.06, 0.06);
          sim.addObj({
            kind: 'droneShot',
            side: o.side,
            x: o.x,
            y: o.y,
            vx: o.vx + Math.cos(a) * sp,
            vy: o.vy + Math.sin(a) * sp,
            angle: a,
            radius: 4,
            damage: 1,
            life: 0.55,
          });
          sim.emit('sfx', { name: 'droneShot', x: o.x, y: o.y });
        }
      } else {
        o.angle = Math.atan2(o.vy, o.vx);
      }
    },
    die(o, sim, cause) {
      sim.emit('explosion', { x: o.x, y: o.y, size: 0.7, side: o.side });
      if (cause !== 'expire') sim.emit('sfx', { name: 'pop', x: o.x, y: o.y });
    },
  },
  singularity: {
    update(o, sim, dt) {
      const drag = Math.exp(-2.4 * dt);
      o.vx *= drag;
      o.vy *= drag;
      o.angle += dt * 2;
      o.tick -= dt;
      const R = o.pullR;
      const fade = o.life - o.age < 0.4 ? (o.life - o.age) / 0.4 : 1;
      for (const s of sim.ships) {
        if (!s || s.dead || s.side === o.side) continue;
        const dx = wdx(o.x - s.x);
        const dy = wdy(o.y - s.y);
        const d = Math.hypot(dx, dy) || 1;
        if (d < R) {
          const f = (720 * (1 - d / R) + 130) * fade;
          s.vx += (dx / d) * f * dt;
          s.vy += (dy / d) * f * dt;
          if (d < o.radius + s.radius * 0.6 && o.tick <= 0) {
            if (sim.damage(s, 1, o.side, 'singularity')) o.tick = 0.45;
          }
        }
      }
      for (const p of sim.objects) {
        if (p === o || p.dead || p.kind === 'singularity' || p.kind === 'missile') continue;
        const dx = wdx(o.x - p.x);
        const dy = wdy(o.y - p.y);
        const d = Math.hypot(dx, dy) || 1;
        if (d < R) {
          const f = (650 * (1 - d / R) + 100) * fade;
          p.vx += (dx / d) * f * dt;
          p.vy += (dy / d) * f * dt;
          if (d < o.radius * 0.8 && p.side !== o.side && p.solid) sim.killObj(p, 'shot');
        }
      }
    },
    die(o, sim) {
      sim.emit('collapse', { x: o.x, y: o.y, side: o.side });
    },
  },
};

export class Sim {
  constructor({ asteroids = 5 } = {}) {
    this.nextId = 1;
    this.time = 0;
    this.ships = [null, null];
    this.objects = [];
    this.asteroids = [];
    this.asteroidTimers = [];
    this.events = [];
    for (let i = 0; i < asteroids; i++) this.spawnAsteroid();
  }

  emit(type, data = {}) {
    data.type = type;
    this.events.push(data);
  }

  takeEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  enemyOf(side) {
    const s = this.ships[1 - side];
    return s && !s.dead ? s : null;
  }

  countObjs(side, kind) {
    let n = 0;
    for (const o of this.objects) if (!o.dead && o.side === side && o.kind === kind) n++;
    return n;
  }

  addObj(p) {
    const o = {
      id: this.nextId++,
      kind: 'bolt',
      side: 0,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      angle: 0,
      radius: 4,
      damage: 1,
      hp: 1,
      life: 1,
      age: 0,
      shootable: false,
      interceptor: false,
      solid: true,
      hitsShips: true,
      dead: false,
      ...p,
    };
    this.objects.push(o);
    return o;
  }

  killObj(o, cause) {
    if (o.dead) return;
    o.dead = true;
    const k = OBJ[o.kind];
    if (k && k.die) k.die(o, this, cause);
    else if (cause !== 'expire') this.emit('spark', { x: o.x, y: o.y, side: o.side });
  }

  // ---- ships -------------------------------------------------------------

  spawnShip(side, defId, opts = {}) {
    const s = new Ship(this, SHIPS[defId], side);
    if (opts.hull != null) s.hull = opts.hull;
    this.ships[side] = s;
    this.placeShip(s);
    return s;
  }

  placeShip(s) {
    const other = this.ships[1 - s.side];
    let best = null;
    let bestScore = -Infinity;
    for (let i = 0; i < 24; i++) {
      const sign = s.side === 0 ? -1 : 1;
      // keep spawns less than half the arena apart so player 1 starts on the left
      const x = sign * ARENA_W * 0.21 + rand(-160, 160);
      const y = rand(-ARENA_H * 0.22, ARENA_H * 0.22);
      const pd = Math.hypot(wdx(x - PLANET.x), wdy(y - PLANET.y));
      if (pd < PLANET.radius + 350) continue;
      let score = Math.random() * 100;
      if (other && !other.dead) {
        const od = Math.hypot(wdx(x - other.x), wdy(y - other.y));
        score += Math.min(od, 1800);
      }
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
    s.x = wrapX(best.x);
    s.y = wrapY(best.y);
    s.vx = 0;
    s.vy = 0;
    if (other && !other.dead) {
      s.angle = Math.atan2(wdy(other.y - s.y), wdx(other.x - s.x)) + rand(-0.4, 0.4);
    } else {
      s.angle = s.side === 0 ? 0 : Math.PI;
    }
    s.energy = s.def.energy;
    s.fireCd = 0.3;
    s.specialCd = 0.3;
    s.disabled = 0;
    s.phased = false;
    s.invuln = 1.0;
    s.ctrl = { ...NOCTRL };
    s.st = {};
    this.emit('warpIn', { side: s.side, x: s.x, y: s.y, ship: s });
  }

  damage(s, amount, srcSide = -1, srcKind = 'other') {
    if (!s || s.dead || s.phased || s.invuln > 0) return false;
    s.hull -= amount;
    if (this.stats) this.stats[srcKind] = (this.stats[srcKind] || 0) + amount;
    this.emit('hit', { x: s.x, y: s.y, side: s.side, amount, ship: s });
    const src = srcSide >= 0 ? this.ships[srcSide] : null;
    if (src && src !== s) src.damageDealt += amount;
    if (s.hull <= 0) {
      s.hull = 0;
      s.dead = true;
      s.phased = false;
      this.ships[s.side] = null;
      this.emit('shipDestroyed', {
        side: s.side,
        x: s.x,
        y: s.y,
        vx: s.vx,
        vy: s.vy,
        defId: s.def.id,
        ship: s,
      });
    }
    return true;
  }

  updateShip(s, dt) {
    const d = s.def;
    s.age += dt;
    const c = s.disabled > 0 ? NOCTRL : s.ctrl;
    s.disabled = Math.max(0, s.disabled - dt);
    s.invuln = Math.max(0, s.invuln - dt);
    s.fireCd -= dt;
    s.specialCd -= dt;
    s.planetCd -= dt;

    s.turning = (c.left ? 1 : 0) - (c.right ? 1 : 0);
    s.angle = angNorm(s.angle + s.turning * d.turn * dt);

    const boost = s.phased ? 1.35 : 1;
    const maxS = d.maxSpeed * (s.phased ? 1.2 : 1);
    s.thrusting = !!c.thrust;
    if (c.thrust) {
      const sp0 = Math.hypot(s.vx, s.vy);
      let nvx = s.vx + Math.cos(s.angle) * d.accel * boost * dt;
      let nvy = s.vy + Math.sin(s.angle) * d.accel * boost * dt;
      const sp1 = Math.hypot(nvx, nvy);
      if (sp1 > maxS && sp1 > sp0) {
        const k = Math.max(sp0, maxS) / sp1;
        nvx *= k;
        nvy *= k;
      }
      s.vx = nvx;
      s.vy = nvy;
    }
    // bleed off excess speed picked up from gravity or impacts
    const sp = Math.hypot(s.vx, s.vy);
    if (sp > maxS) {
      const ns = Math.min(Math.max(maxS, sp - 150 * dt), maxS * 2.2);
      s.vx *= ns / sp;
      s.vy *= ns / sp;
    }
    this.applyGravity(s, dt);
    s.x = wrapX(s.x + s.vx * dt);
    s.y = wrapY(s.y + s.vy * dt);

    if (!s.phased) s.energy = Math.min(d.energy, s.energy + d.regen * dt);

    if (c.fire && s.fireCd <= 0 && !s.phased && s.energy >= d.primary.cost) {
      if (d.primary.fire(s, this) !== false) {
        s.energy -= d.primary.cost;
        s.fireCd = d.primary.cooldown;
      }
    }
    if (s.dead) return;
    if (d.special.hold) {
      d.special.hold(s, this, !!c.special, dt);
    } else if (c.special && s.specialCd <= 0 && s.energy >= d.special.cost) {
      if (d.special.use(s, this) !== false) {
        s.energy -= d.special.cost;
        s.specialCd = d.special.cooldown;
      }
    }
  }

  applyGravity(b, dt) {
    const dx = wdx(PLANET.x - b.x);
    const dy = wdy(PLANET.y - b.y);
    const d2 = dx * dx + dy * dy;
    if (d2 > PLANET.range * PLANET.range) return;
    const d = Math.sqrt(d2) || 1;
    const a = Math.min(PLANET.maxAccel, PLANET.gm / d2);
    b.vx += (dx / d) * a * dt;
    b.vy += (dy / d) * a * dt;
  }

  // ---- asteroids -----------------------------------------------------------

  spawnAsteroid() {
    let x = 0;
    let y = 0;
    for (let tries = 0; tries < 40; tries++) {
      x = rand(-ARENA_W / 2, ARENA_W / 2);
      y = rand(-ARENA_H / 2, ARENA_H / 2);
      let ok = Math.hypot(wdx(x - PLANET.x), wdy(y - PLANET.y)) > PLANET.radius + 400;
      for (const s of this.ships) {
        if (s && Math.hypot(wdx(x - s.x), wdy(y - s.y)) < 700) ok = false;
      }
      if (ok) break;
    }
    const r = rand(18, 36);
    const sp = rand(30, 90);
    const a = rand(0, TAU);
    this.asteroids.push({
      kind: 'asteroid',
      id: this.nextId++,
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      radius: r,
      mass: r / 22,
      angle: rand(0, TAU),
      spin: rand(-1.5, 1.5),
      seed: Math.random(),
      dead: false,
    });
  }

  breakAsteroid(a) {
    if (a.dead) return;
    a.dead = true;
    this.emit('asteroidBreak', { x: a.x, y: a.y, radius: a.radius, vx: a.vx, vy: a.vy });
    this.emit('sfx', { name: 'rock', x: a.x, y: a.y });
    this.asteroidTimers.push(rand(4, 9));
  }

  // ---- main step -----------------------------------------------------------

  step(dt) {
    this.time += dt;
    for (const s of this.ships.slice()) if (s && !s.dead) this.updateShip(s, dt);

    for (const o of this.objects) {
      if (o.dead) continue;
      o.age += dt;
      if (o.age >= o.life) {
        this.killObj(o, 'expire');
        continue;
      }
      const k = OBJ[o.kind];
      if (k && k.update) k.update(o, this, dt);
      o.x = wrapX(o.x + o.vx * dt);
      o.y = wrapY(o.y + o.vy * dt);
    }

    for (const a of this.asteroids) {
      if (a.dead) continue;
      a.angle += a.spin * dt;
      a.x = wrapX(a.x + a.vx * dt);
      a.y = wrapY(a.y + a.vy * dt);
    }

    this.collide();

    this.objects = this.objects.filter((o) => !o.dead);
    this.asteroids = this.asteroids.filter((a) => !a.dead);
    for (let i = this.asteroidTimers.length - 1; i >= 0; i--) {
      this.asteroidTimers[i] -= dt;
      if (this.asteroidTimers[i] <= 0) {
        this.asteroidTimers.splice(i, 1);
        this.spawnAsteroid();
      }
    }
  }

  collide() {
    const ships = this.ships.filter((s) => s && !s.dead);

    // ships vs planet
    for (const s of ships) {
      const dx = wdx(s.x - PLANET.x);
      const dy = wdy(s.y - PLANET.y);
      const d = Math.hypot(dx, dy) || 1;
      const min = PLANET.radius + s.radius * 0.85;
      if (d < min) {
        const nx = dx / d;
        const ny = dy / d;
        s.x = wrapX(PLANET.x + nx * min);
        s.y = wrapY(PLANET.y + ny * min);
        const vn = s.vx * nx + s.vy * ny;
        if (vn < 0) {
          s.vx -= 1.6 * vn * nx;
          s.vy -= 1.6 * vn * ny;
        }
        const out = s.vx * nx + s.vy * ny;
        if (out < 140) {
          s.vx += nx * (140 - out);
          s.vy += ny * (140 - out);
        }
        if (s.planetCd <= 0) {
          s.planetCd = 0.5;
          this.emit('bump', { x: PLANET.x + nx * PLANET.radius, y: PLANET.y + ny * PLANET.radius });
          this.emit('sfx', { name: 'bump', x: s.x, y: s.y });
          this.damage(s, 1, -1, 'planet');
        }
      }
    }

    // ship vs ship
    if (ships.length === 2 && !ships[0].phased && !ships[1].phased) {
      this.bounce(ships[0], ships[1], 0.85, 0.8);
    }

    // ships vs asteroids, asteroids vs planet
    for (const a of this.asteroids) {
      if (a.dead) continue;
      for (const s of ships) {
        if (!s.phased) this.bounce(s, a, 0.85, 0.9);
      }
      const dx = wdx(a.x - PLANET.x);
      const dy = wdy(a.y - PLANET.y);
      const d = Math.hypot(dx, dy) || 1;
      if (d < PLANET.radius + a.radius) {
        const nx = dx / d;
        const ny = dy / d;
        a.x = wrapX(PLANET.x + nx * (PLANET.radius + a.radius));
        a.y = wrapY(PLANET.y + ny * (PLANET.radius + a.radius));
        const vn = a.vx * nx + a.vy * ny;
        if (vn < 0) {
          a.vx -= 2 * vn * nx;
          a.vy -= 2 * vn * ny;
        }
      }
    }

    // objects vs ships
    for (const o of this.objects) {
      if (o.dead || !o.hitsShips) continue;
      const t = this.ships[1 - o.side];
      if (!t || t.dead || t.phased || t.invuln > 0) continue;
      const dx = wdx(t.x - o.x);
      const dy = wdy(t.y - o.y);
      const r = o.radius + t.radius * 0.9;
      if (dx * dx + dy * dy < r * r) {
        this.damage(t, o.damage, o.side, o.kind);
        this.killObj(o, 'hit');
      }
    }

    // objects vs objects (only where something is shootable or an interceptor)
    const objs = this.objects;
    const n = objs.length;
    for (let i = 0; i < n; i++) {
      const a = objs[i];
      if (a.dead || !a.solid) continue;
      for (let j = i + 1; j < n; j++) {
        const b = objs[j];
        if (b.dead || !b.solid || a.side === b.side) continue;
        if (!(a.shootable || b.shootable || a.interceptor || b.interceptor)) continue;
        const dx = wdx(b.x - a.x);
        const dy = wdy(b.y - a.y);
        const r = a.radius + b.radius;
        if (dx * dx + dy * dy >= r * r) continue;
        a.hp -= b.damage;
        b.hp -= a.damage;
        this.emit('clash', { x: wrapX(a.x + dx / 2), y: wrapY(a.y + dy / 2) });
        if (b.hp <= 0) this.killObj(b, 'shot');
        if (a.hp <= 0) {
          this.killObj(a, 'shot');
          break;
        }
      }
    }

    // objects vs asteroids and planet
    for (const o of objs) {
      if (o.dead || !o.solid) continue;
      for (const a of this.asteroids) {
        if (a.dead) continue;
        const dx = wdx(a.x - o.x);
        const dy = wdy(a.y - o.y);
        const r = a.radius + o.radius;
        if (dx * dx + dy * dy < r * r) {
          this.breakAsteroid(a);
          o.hp -= 1;
          if (o.hp <= 0) this.killObj(o, 'hit');
          break;
        }
      }
      if (o.dead) continue;
      const dx = wdx(o.x - PLANET.x);
      const dy = wdy(o.y - PLANET.y);
      const d = Math.hypot(dx, dy);
      if (d < PLANET.radius + o.radius * 0.5) this.killObj(o, 'hit');
    }
  }

  // Elastic-ish collision between two round bodies.
  bounce(a, b, overlapK, restitution) {
    const dx = wdx(b.x - a.x);
    const dy = wdy(b.y - a.y);
    const d = Math.hypot(dx, dy) || 1;
    const min = (a.radius + b.radius) * overlapK;
    if (d >= min) return false;
    const nx = dx / d;
    const ny = dy / d;
    const ma = a.mass;
    const mb = b.mass;
    const tot = ma + mb;
    const overlap = min - d;
    a.x = wrapX(a.x - (nx * overlap * mb) / tot);
    a.y = wrapY(a.y - (ny * overlap * mb) / tot);
    b.x = wrapX(b.x + (nx * overlap * ma) / tot);
    b.y = wrapY(b.y + (ny * overlap * ma) / tot);
    const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (rv < 0) {
      const j = (-(1 + restitution) * rv) / (1 / ma + 1 / mb);
      a.vx -= (j / ma) * nx;
      a.vy -= (j / ma) * ny;
      b.vx += (j / mb) * nx;
      b.vy += (j / mb) * ny;
      if (-rv > 60) {
        this.emit('clang', { x: wrapX(a.x + nx * a.radius), y: wrapY(a.y + ny * a.radius), power: -rv });
        this.emit('sfx', { name: 'clang', x: a.x, y: a.y });
      }
    }
    return true;
  }

  // Clear the field between rounds; surviving ships are re-placed.
  resetRound() {
    this.objects = [];
    for (const s of this.ships) if (s && !s.dead) this.placeShip(s);
  }
}
