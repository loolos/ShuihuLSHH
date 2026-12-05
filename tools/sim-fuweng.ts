// 水浒大富翁好汉平衡：电脑四家对打（从 8 位里随机挑），打印每位好汉的胜率、平均身家、破产率
// 用法：node --experimental-transform-types tools/sim-fuweng.ts [局数] [轮数（0 = 打到靖康之变）]
import { Fuweng, HEROES } from '../src/rules/fuweng.ts';
const games = Number(process.argv[2] ?? 800), rounds = Number(process.argv[3] ?? 30);
const ids = HEROES.map((h) => h.id);
const st: Record<string, { n: number; w: number; worth: number; out: number; jail: number }> = {};
for (const id of ids) st[id] = { n: 0, w: 0, worth: 0, out: 0, jail: 0 };
let r = 12345;
const rnd = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
for (let seed = 1; seed <= games; seed++) {
  const pick = [...ids].sort(() => rnd() - 0.5).slice(0, 4);
  const g = new Fuweng({ seats: pick.map((hero) => ({ hero, human: false })), rounds, seed });
  let k = 0;
  while (g.s.phase !== 'over' && k++ < 60000) { g.aiStep(); g.take(); }
  g.s.players.forEach((p, i) => {
    const s = st[p.hero]; s.n++; if (g.s.winner === i) s.w++; s.worth += p.out ? 0 : g.worth(i); if (p.out) s.out++;
  });
}
console.log(`${games} 局 × ${rounds} 轮，四家随机（期望胜率 25%）`);
for (const id of ids.sort((a, b) => st[b].w / st[b].n - st[a].w / st[a].n)) {
  const s = st[id];
  console.log(`${id.padEnd(10)} 胜 ${(100 * s.w / s.n).toFixed(1)}%  平均身家 ${Math.round(s.worth / s.n)}  破产 ${(100 * s.out / s.n).toFixed(0)}%  (${s.n})`);
}
