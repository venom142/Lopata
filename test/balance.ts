import { TargetPath, resolveStrike, DIFFICULTIES, minStrikeGap } from '../shared/sim';
for (const d of DIFFICULTIES) {
  let hit = 0, n = 0, waitSum = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const p = new TargetPath(seed, d); let t = 1000;
    for (let i = 0; i < 25; i++) {
      // human strategy: strike when target has been paused for >=180ms (reaction), aim at its x then
      let tt = t;
      for (;; tt += 16) { const s = p.stateAt(tt), s0 = p.stateAt(tt - 180); if (s.mode === 'pause' && s0.seg === s.seg) break; }
      waitSum += tt - t;
      const r = resolveStrike(p, d, tt, p.stateAt(tt).x); n++; if (r.hit) hit++;
      t = tt + minStrikeGap(d) + 150;
    }
  }
  console.log(d.padEnd(7), 'pause-waiting hit rate', (100 * hit / n).toFixed(0) + '%', 'avg wait', (waitSum / n | 0) + 'ms');
}
