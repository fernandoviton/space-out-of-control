// CPU pilot. Decides at a "reaction" interval, steers every frame.

import { PLANET } from './config.js';
import { SHIPS } from './ships.js';
import { wdx, wdy, angNorm, interceptTime, rand } from './util.js';

export const AI_LEVELS = {
  easy: { react: 0.24, noise: 0.2, slop: 0.1, dodge: 0.2, special: 0.45, burst: 0.55 },
  normal: { react: 0.075, noise: 0.06, slop: 0.05, dodge: 0.72, special: 0.85, burst: 0.9 },
  hard: { react: 0.04, noise: 0.025, slop: 0.0, dodge: 0.92, special: 1.0, burst: 1 },
};

export class AI {
  constructor(side, level = 'normal') {
    this.side = side;
    this.L = AI_LEVELS[level] || AI_LEVELS.normal;
    this.timer = 0;
    this.heading = 0;
    this.wantThrust = false;
    this.aimAng = null;
    this.fireWanted = false;
    this.special = false;
    this.avoid = false;
    this.strafe = Math.random() < 0.5 ? 1 : -1;
    this.strafeT = rand(2, 5);
    this.noiseA = 0;
    this.noiseT = 0;
    this.dodgeId = -1;
    this.dodgeOk = false;
    this.phaseHold = 0;
    this.holdFire = 0;
  }

  update(sim, dt) {
    const me = sim.ships[this.side];
    if (!me || me.dead) return;
    this.timer -= dt;
    this.phaseHold -= dt;
    this.holdFire -= dt;
    if (this.timer <= 0) {
      this.timer = this.L.react * rand(0.7, 1.3);
      this.decide(sim, me);
    }
    const c = me.ctrl;
    const diff = angNorm(this.heading - me.angle);
    const dead = 0.035;
    c.left = diff > dead;
    c.right = diff < -dead;
    c.thrust = this.wantThrust && Math.abs(diff) < (this.avoid ? 1.1 : 0.6);
    let fire = false;
    if (this.fireWanted === 'always') fire = true;
    else if (this.fireWanted && this.aimAng != null) {
      fire = Math.abs(angNorm(this.aimAng - me.angle)) < me.def.ai.cone + this.L.slop;
    }
    c.fire = fire && this.holdFire <= 0;
    c.special = this.special;
  }

  findThreat(sim, me) {
    let best = null;
    let bestT = Infinity;
    for (const o of sim.objects) {
      if (o.side === me.side || o.dead || !o.hitsShips) continue;
      const dx = wdx(me.x - o.x);
      const dy = wdy(me.y - o.y);
      if (dx * dx + dy * dy > 900 * 900) continue;
      const rvx = o.vx - me.vx;
      const rvy = o.vy - me.vy;
      const rv2 = rvx * rvx + rvy * rvy;
      if (rv2 < 1) continue;
      const t = (dx * rvx + dy * rvy) / rv2;
      if (t < 0 || t > 0.9) continue;
      const miss = Math.hypot(dx - rvx * t, dy - rvy * t);
      if (miss < me.radius + o.radius + 14 && t < bestT) {
        bestT = t;
        best = o;
      }
    }
    return best ? { o: best, t: bestT } : null;
  }

  decide(sim, me) {
    const def = me.def;
    const ai = def.ai;
    const L = this.L;
    const en = sim.enemyOf(this.side);

    this.strafeT -= L.react;
    if (this.strafeT <= 0) {
      this.strafe *= -1;
      this.strafeT = rand(2, 5);
    }
    this.noiseT -= L.react;
    if (this.noiseT <= 0) {
      this.noiseA = rand(-1, 1) * L.noise;
      this.noiseT = rand(0.3, 0.8);
    }

    let heading = me.angle;
    let wantThrust = false;
    let fire = false;
    let special = false;
    this.aimAng = null;

    const threat = this.findThreat(sim, me);
    if (threat && threat.o.id !== this.dodgeId) {
      this.dodgeId = threat.o.id;
      this.dodgeOk = Math.random() < L.dodge;
    }
    const dodging = threat && this.dodgeOk;

    if (en) {
      const dx = wdx(en.x - me.x);
      const dy = wdy(en.y - me.y);
      const dist = Math.hypot(dx, dy) || 1;
      const rvx = en.vx - me.vx;
      const rvy = en.vy - me.vy;
      let t = interceptTime(dx, dy, rvx, rvy, ai.projSpeed);
      if (t == null || t > 3) t = dist / ai.projSpeed;
      const aim = Math.atan2(dy + rvy * t, dx + rvx * t) + this.noiseA;
      const toEn = Math.atan2(dy, dx);
      const closing = -(dx * rvx + dy * rvy) / dist;
      const facingErr = Math.abs(angNorm(aim - me.angle));
      const R = ai.range;
      this.aimAng = aim;
      const inRange = dist < ai.fireRange;
      const energyFor = (cost) => me.energy >= cost;

      // Velocity controller: hold the preferred range, follow the enemy and
      // strafe sideways. Ships turn to brake when they would overshoot.
      const maxS = def.maxSpeed;
      let nX = dx / dist;
      let nY = dy / dist;
      let gap = dist - R;
      if ((ai.style === 'brawl' || ai.style === 'ambush') && en.def.turn < def.turn * 0.75) {
        // circle round behind slow-turning ships
        const bx = dx - Math.cos(en.angle) * R;
        const by = dy - Math.sin(en.angle) * R;
        const bd = Math.hypot(bx, by) || 1;
        if (bd > R * 0.5) {
          nX = bx / bd;
          nY = by / bd;
          gap = bd;
        }
      }
      const vc = Math.max(-maxS * 0.7, Math.min(maxS * 0.95, gap * 1.3));
      const vs = this.strafe * maxS * (ai.strafe ?? 0.3);
      const dvx = en.vx * 0.6 + nX * vc - nY * vs - me.vx;
      const dvy = en.vy * 0.6 + nY * vc + nX * vs - me.vy;
      const dvMag = Math.hypot(dvx, dvy);
      const moveHeading = Math.atan2(dvy, dvx);
      const moveErr = Math.abs(angNorm(moveHeading - me.angle));
      if (ai.aimFirst || (dvMag < maxS * (ai.moveThresh ?? 0.55) && inRange)) {
        heading = aim;
        wantThrust = dvMag > 50 && moveErr < 0.8;
      } else {
        heading = moveHeading;
        wantThrust = moveErr < 0.5;
      }
      fire = inRange;
      const behind = Math.abs(angNorm(toEn - (me.angle + Math.PI)));
      if (ai.style === 'kite' && heading !== aim && inRange && me.energy > 8) {
        // homing missiles can be launched while running away
        fire = 'always';
      }
      if (ai.style === 'mines') {
        // approach -> lob a singularity -> turn tail and sow mines behind
        const singReady =
          me.energy >= def.special.cost && sim.countObjs(me.side, 'singularity') === 0 && me.specialCd <= 0;
        if (singReady && dist > 240 && dist < 760) {
          heading = aim;
          wantThrust = false;
        } else if (dist < 680) {
          heading = toEn + Math.PI + this.strafe * 0.5;
          wantThrust = true;
        } else {
          heading = aim;
          wantThrust = dist > 900 && closing < maxS * 0.5;
        }
        this.aimAng = null;
        fire = dist < 760 && behind < 1.1 ? 'always' : false;
        if (closing > 150 && dist < 850 && behind < 1.3) fire = 'always';
      }
      void facingErr;

      // ---- specials -------------------------------------------------------
      const sp = def.special;
      const useSpecial = Math.random() < L.special;
      switch (def.id) {
        case 'kestrel':
          if (dodging && threat.t < 0.3 && threat.o.damage >= 3 && energyFor(sp.cost)) special = true;
          else if (
            useSpecial &&
            dist > 650 &&
            dist < 1300 &&
            facingErr < 0.25 &&
            me.energy >= def.energy - 1 &&
            Math.random() < 0.25
          )
            special = true;
          break;
        case 'leviathan':
          if (useSpecial && dist < 1600 && sim.countObjs(me.side, 'drone') === 0 && energyFor(sp.cost + 5))
            special = true;
          break;
        case 'arbiter': {
          let near = 0;
          for (const o of sim.objects) {
            if (o.side === me.side || o.dead || !o.solid) continue;
            if (Math.hypot(wdx(o.x - me.x), wdy(o.y - me.y)) < 190) near++;
          }
          if (
            energyFor(sp.cost) &&
            ((dodging && threat.t < 0.35) || (useSpecial && (dist < 240 || near >= 2)))
          )
            special = true;
          break;
        }
        case 'wraith': {
          const reserve = def.primary.cost * 2;
          if (dodging && threat.t < 0.4 && me.energy > 1.5) this.phaseHold = 0.22;
          // dash in phased against ships that out-range us
          if (
            useSpecial &&
            dist > 380 &&
            dist < 800 &&
            ['leviathan', 'arbiter', 'mantis'].includes(en.def.id) &&
            me.energy > reserve + 5
          )
            this.phaseHold = Math.max(this.phaseHold, 0.3);
          if (me.phased && me.energy < reserve && !(dodging && threat.t < 0.25)) this.phaseHold = 0;
          special = this.phaseHold > 0 && me.energy > 0.5;
          if (special) fire = false;
          break;
        }
        case 'tempest': {
          let near = 0;
          for (const o of sim.objects) {
            if (o.side === me.side || o.dead || !o.solid) continue;
            if (Math.hypot(wdx(o.x - me.x), wdy(o.y - me.y)) < 300) near++;
          }
          if (energyFor(sp.cost) && useSpecial && ((dist < 330 && !en.phased) || near >= 3)) special = true;
          // zap incoming missiles / drones / hunting mines in front of us
          for (const o of sim.objects) {
            if (o.side === me.side || o.dead || !o.shootable || (o.kind === 'mine' && !o.chasing)) continue;
            const ox = wdx(o.x - me.x);
            const oy = wdy(o.y - me.y);
            if (ox * ox + oy * oy > 340 * 340) continue;
            if (Math.abs(angNorm(Math.atan2(oy, ox) - me.angle)) < 1.1) fire = 'always';
          }
          // don't burn the EMP charge on zaps when the enemy is closing in
          if (dist < 600 && me.energy < sp.cost + 2 && me.energy > 6 && L.special > 0.7 && dist > 330)
            fire = false;
          break;
        }
        case 'mantis': {
          const fwd = Math.abs(angNorm(aim - me.angle));
          if (fwd < 0.28) fire = false;
          if (
            useSpecial &&
            energyFor(sp.cost) &&
            dist > 200 &&
            dist < 780 &&
            fwd < 0.28 &&
            sim.countObjs(me.side, 'singularity') === 0
          )
            special = true;
          if (special) heading = aim;
          break;
        }
      }
    }

    // ---- dodge ---------------------------------------------------------------
    if (dodging && def.id !== 'leviathan' && !(def.id === 'wraith' && special)) {
      const o = threat.o;
      const perp = Math.atan2(o.vy - me.vy, o.vx - me.vx) + Math.PI / 2;
      // pick the perpendicular closest to our current heading
      const alt = perp + Math.PI;
      heading =
        Math.abs(angNorm(perp - me.angle)) < Math.abs(angNorm(alt - me.angle)) ? perp : alt;
      wantThrust = true;
    }

    // ---- planet avoidance (highest priority) ---------------------------------
    const px = wdx(me.x - PLANET.x);
    const py = wdy(me.y - PLANET.y);
    const fx = px + me.vx * 0.9;
    const fy = py + me.vy * 0.9;
    const danger = PLANET.radius + me.radius + 110;
    this.avoid = false;
    if (Math.hypot(fx, fy) < danger || Math.hypot(px, py) < danger - 30) {
      const out = Math.atan2(py, px);
      const cross = px * me.vy - py * me.vx;
      heading = out + (cross > 0 ? 0.65 : -0.65);
      wantThrust = true;
      this.avoid = true;
    }

    if (!en) {
      fire = false;
      special = false;
      if (!this.avoid) {
        heading = me.angle + 0.3;
        wantThrust = Math.hypot(me.vx, me.vy) < 120;
      }
    }

    if (Math.random() > L.burst && fire) this.holdFire = rand(0.2, 0.5);
    this.heading = heading;
    this.wantThrust = wantThrust;
    this.fireWanted = fire;
    this.special = special;
  }
}

// CPU fleet pick: counter the ship currently on the field when it can.
export function aiPickShip(choices, enemyId, level = 'normal') {
  if (!choices.length) return null;
  if (!enemyId || level === 'easy') return choices[Math.floor(Math.random() * choices.length)];
  let best = null;
  let bestScore = -Infinity;
  for (const c of choices) {
    const def = SHIPS[c.id];
    let score = 0;
    if (def.strong.includes(enemyId)) score += 3;
    if (def.weak.includes(enemyId)) score -= 3;
    score += Math.random() * (level === 'hard' ? 1 : 2.5);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}
