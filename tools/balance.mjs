// Headless CPU-vs-CPU balance test: runs every matchup N times and prints a win matrix.
import { Sim } from '../src/sim.js';
import { AI } from '../src/ai.js';
import { SHIP_IDS } from '../src/ships.js';

const N = +(process.argv[2] || 20);
const LEVEL = process.argv[3] || 'hard';
const DT = 1 / 120;
const LIMIT = 120; // seconds of sim time per fight

function fight(a, b) {
  const sim = new Sim();
  sim.spawnShip(0, a);
  sim.spawnShip(1, b);
  const ais = [new AI(0, LEVEL), new AI(1, LEVEL)];
  let t = 0;
  while (t < LIMIT) {
    ais[0].update(sim, DT);
    ais[1].update(sim, DT);
    sim.step(DT);
    sim.events.length = 0;
    t += DT;
    const s0 = sim.ships[0], s1 = sim.ships[1];
    if (!s0 || !s1) {
      return { winner: s0 ? 0 : s1 ? 1 : -1, t, hull: (s0 || s1) ? (s0 || s1).hull / (s0 || s1).def.hull : 0 };
    }
  }
  return { winner: -2, t, hull: 0 };
}

const ids = SHIP_IDS;
const pad = (s, n = 10) => String(s).padEnd(n);
console.log(`Level ${LEVEL}, ${N} fights per pairing (row ship win % vs column ship). T = avg fight seconds`);
console.log(pad('') + ids.map((i) => pad(i)).join(''));
const totals = {};
let timeouts = 0;
for (const a of ids) {
  let row = pad(a);
  totals[a] = 0;
  for (const b of ids) {
    let wins = 0, losses = 0, tsum = 0;
    for (let i = 0; i < N; i++) {
      // alternate sides to cancel any side bias
      const r = i % 2 === 0 ? fight(a, b) : fight(b, a);
      const aSide = i % 2 === 0 ? 0 : 1;
      if (r.winner === aSide) wins++;
      else if (r.winner === 1 - aSide) losses++;
      else if (r.winner === -2) timeouts++;
      tsum += r.t;
    }
    if (a !== b) totals[a] += wins / N;
    row += pad(`${Math.round((wins / N) * 100)}% ${Math.round(tsum / N)}s`);
  }
  console.log(row);
}
console.log('\nOverall win rate (excluding mirror):');
for (const a of ids) console.log(pad(a), Math.round((totals[a] / (ids.length - 1)) * 100) + '%');
console.log('timeouts:', timeouts);
