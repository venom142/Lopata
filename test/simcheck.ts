import { TargetPath, resolveStrike, PARAMS, DIFFICULTIES, FIELD_MARGIN, minStrikeGap, type Difficulty } from '../shared/sim';
// determinism + bounds + smart-bot hit rates
for (const d of DIFFICULTIES) {
  const a = new TargetPath(123, d), b = new TargetPath(123, d);
  let ok = true, min = 1, max = 0;
  for (let t = 0; t < 60000; t += 37) { const x = a.stateAt(t).x; if (x !== b.stateAt(t).x) ok = false; min = Math.min(min, x); max = Math.max(max, x); }
  // random order access must equal sequential access
  const c = new TargetPath(123, d); if (c.stateAt(50000).x !== a.stateAt(50000).x) ok = false;
  // bot: lines up under predicted impact point only when target is in pause (human-like strategy), cycle limited
  let hit = 0, n = 0, rbHit = 0, rn = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const p = new TargetPath(seed, d); let t = 1000;
    for (let i = 0; i < 30; i++) {
      // wait until target is crawling/paused slowly with a "reaction" lag
      let tt = t; while (p.stateAt(tt).mode === 'dash') tt += 20;
      const tx = p.stateAt(tt - 250).x; // aim with 250ms reaction lag
      const r = resolveStrike(p, d, tt, tx); n++; if (r.hit) hit++;
      t = tt + minStrikeGap(d) + 100;
    }
    const q = new TargetPath(seed + 999, d);
    for (let i = 0; i < 30; i++) { const tt = 1000 + i * 1500; const r = resolveStrike(q, d, tt, 0.5); rn++; if (r.hit) rbHit++; }
  }
  console.log(d.padEnd(7), 'deterministic', ok, 'range', min.toFixed(3), max.toFixed(3), 'reactive-bot', (100*hit/n).toFixed(0)+'%', 'blind-center', (100*rbHit/rn).toFixed(0)+'%');
}
