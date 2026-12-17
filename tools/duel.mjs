// Diagnose one matchup: node tools/duel.mjs kestrel leviathan 40 hard
import { Sim } from '../src/sim.js';
import { AI } from '../src/ai.js';

const [a, b] = [process.argv[2], process.argv[3]];
const N = +(process.argv[4] || 30);
const LEVEL = process.argv[5] || 'hard';
const DT = 1 / 120;
const dmg = [{}, {}]; // damage taken by side, by source kind
let wins = [0, 0, 0], tsum = 0, fired = [{}, {}];
for (let i = 0; i < N; i++) {
  const sim = new Sim();
  const orig = sim.damage.bind(sim);
  sim.damage = (s, amt, src, kind) => {
    const ok = orig(s, amt, src, kind);
    if (ok) dmg[s.side][kind] = (dmg[s.side][kind] || 0) + amt;
    return ok;
  };
  const origAdd = sim.addObj.bind(sim);
  sim.addObj = (p) => { fired[p.side][p.kind] = (fired[p.side][p.kind] || 0) + 1; return origAdd(p); };
  sim.spawnShip(0, a);
  sim.spawnShip(1, b);
  const ais = [new AI(0, LEVEL), new AI(1, LEVEL)];
  let t = 0;
  for (; t < 120; t += DT) {
    ais[0].update(sim, DT); ais[1].update(sim, DT); sim.step(DT); sim.events.length = 0;
    if (!sim.ships[0] || !sim.ships[1]) break;
  }
  tsum += t;
  wins[sim.ships[0] ? 0 : sim.ships[1] ? 1 : 2]++;
}
const f = (o) => Object.entries(o).map(([k, v]) => `${k}:${(v / N).toFixed(1)}`).join(' ');
console.log(`${a} vs ${b} (${LEVEL}): wins ${wins[0]}-${wins[1]} draws ${wins[2]}, avg ${(tsum / N).toFixed(1)}s`);
console.log(`  ${a} took: ${f(dmg[0])}   | fired: ${f(fired[0])}`);
console.log(`  ${b} took: ${f(dmg[1])}   | fired: ${f(fired[1])}`);
