// Trace one fight: node tools/trace.mjs wraith leviathan hard
import { Sim } from '../src/sim.js';
import { AI } from '../src/ai.js';
import { wdx, wdy } from '../src/util.js';
const [a, b, LEVEL = 'hard'] = process.argv.slice(2);
const sim = new Sim();
sim.spawnShip(0, a); sim.spawnShip(1, b);
const ais = [new AI(0, LEVEL), new AI(1, LEVEL)];
const DT = 1 / 120; let next = 0;
for (let t = 0; t < 60; t += DT) {
  ais[0].update(sim, DT); ais[1].update(sim, DT); sim.step(DT);
  for (const e of sim.events) {
    if (e.type === 'hit') console.log(`  t=${t.toFixed(2)} HIT side${e.side} -${e.amount}`);
    if (e.type === 'phase') console.log(`  t=${t.toFixed(2)} phase ${e.on}`);
    if (e.type === 'blink') console.log(`  t=${t.toFixed(2)} blink`);
    if (e.type === 'emp') console.log(`  t=${t.toFixed(2)} EMP`);
  }
  sim.events.length = 0;
  const [s0, s1] = sim.ships;
  if (!s0 || !s1) { console.log('end', t.toFixed(2), s0 ? 'side0 wins' : 'side1 wins'); break; }
  if (t >= next) {
    next += 0.25;
    const d = Math.hypot(wdx(s1.x - s0.x), wdy(s1.y - s0.y));
    const f = (s) => `${s.def.id.slice(0,4)} hull${s.hull} en${s.energy.toFixed(0)} v${Math.hypot(s.vx,s.vy).toFixed(0)} ${s.ctrl.thrust?'T':'-'}${s.ctrl.left?'L':s.ctrl.right?'R':'-'}${s.ctrl.fire?'F':'-'}${s.ctrl.special?'S':'-'}${s.phased?' PH':''}`;
    console.log(`t=${t.toFixed(2)} d=${d.toFixed(0)} | ${f(s0)} | ${f(s1)} | objs ${sim.objects.length}`);
  }
}
