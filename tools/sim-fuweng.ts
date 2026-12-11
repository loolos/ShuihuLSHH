// 水浒大富翁好汉平衡：电脑对打（从全部好汉里随机挑），打印每位好汉的平均名次、胜率、进前一半、平均身家、破产率（§15.42「平衡调整流程」）
// 用法：node --experimental-transform-types tools/sim-fuweng.ts [局数] [轮数（0 = 打到靖康之变；192 = 打到绍兴四年、late = 从靖康以后开局，这两种只有大棋盘，§15.43）] [big（40 格大棋盘、八家）] [-j 进程数]
// 名次：赢家第 1，其余没出局的按身家排，出局的按出局先后排在最后（越晚出局越靠前）。校准看平均名次（四家中间值 2.5、八家 4.5）
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { Fuweng, HEROES } from '../src/rules/fuweng/index.ts';

type Row = { n: number; w: number; rank: number; top: number; worth: number; out: number; last: number; sq: number };
const ids = HEROES.map((h) => h.id);
const empty = () => Object.fromEntries(ids.map((id) => [id, { n: 0, w: 0, rank: 0, top: 0, worth: 0, out: 0, last: 0, sq: 0 }])) as Record<string, Row>;

function run(from: number, to: number, rounds: number, board: 'small' | 'big'): Record<string, Row> {
  const seats = board === 'big' ? 8 : 4, st = empty();
  for (let seed = from; seed <= to; seed++) {
    let r = seed * 7919 + 17;
    const rnd = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = [...ids].sort(() => rnd() - 0.5).slice(0, seats);
    const jk = rounds === -1 ? 'full' : rounds === -2 ? 'late' : undefined;
    const g = new Fuweng({ seats: pick.map((hero) => ({ hero, human: false })), rounds: Math.max(0, rounds), seed, board, ...(jk ? { jk } : {}) });
    const outAt = pick.map(() => Infinity);
    let k = 0;
    while (g.s.phase !== 'over' && k++ < 60000) {
      g.aiStep();
      g.take();
      g.s.players.forEach((p, i) => { if (p.out && outAt[i] === Infinity) outAt[i] = k; });
    }
    const order = g.s.players.map((_, i) => i).sort((a, b) => (a === g.s.winner ? -1 : b === g.s.winner ? 1 : outAt[b] - outAt[a] || g.worth(b) - g.worth(a)));
    order.forEach((i, rank) => {
      const p = g.s.players[i], s = st[p.hero];
      s.n++; s.rank += rank + 1; s.sq += (rank + 1) ** 2; if (rank === seats - 1) s.last++; if (rank === 0) s.w++; if (rank < seats / 2) s.top++;
      s.worth += p.out ? 0 : g.worth(i); if (p.out) s.out++;
    });
  }
  return st;
}

const args = process.argv.slice(2), jAt = args.indexOf('-j');
const jobs = jAt >= 0 ? Number(args.splice(jAt, 2)[1]) : availableParallelism();
if (args[0] === '--worker') {
  const [, a, b, rr, bb] = args;
  process.send!(run(Number(a), Number(b), Number(rr), bb === 'big' ? 'big' : 'small'));
  process.exit(0);
}
const games = Number(args[0] ?? 800), rounds = args[1] === '192' ? -1 : args[1] === 'late' ? -2 : Number(args[1] ?? 30), board = args[2] === 'big' ? 'big' : 'small', seats = board === 'big' ? 8 : 4;
const per = Math.ceil(games / jobs);
const parts = await Promise.all(Array.from({ length: Math.min(jobs, games) }, (_, i) => new Promise<Record<string, Row>>((res) => {
  const a = i * per + 1, b = Math.min(games, (i + 1) * per);
  if (a > b) return res(empty());
  const c = fork(new URL(import.meta.url).pathname, ['--worker', String(a), String(b), String(rounds), board], { execArgv: ['--experimental-transform-types', '--no-warnings'] });
  c.on('message', (m) => res(m as Record<string, Row>));
})));
const st = empty();
for (const p of parts) for (const id of ids) for (const k of Object.keys(st[id]) as (keyof Row)[]) st[id][k] += p[id][k];
console.log(`${games} 局 × ${rounds} 轮，${seats} 家随机（${board === 'big' ? '大棋盘，' : ''}平均名次中间值 ${((seats + 1) / 2).toFixed(1)}，期望胜率 ${(100 / seats).toFixed(1)}%）`);
for (const id of ids.sort((a, b) => st[a].rank / st[a].n - st[b].rank / st[b].n)) {
  const s = st[id];
  console.log(`${id.padEnd(10)} 名次 ${(s.rank / s.n).toFixed(2)}  胜 ${(100 * s.w / s.n).toFixed(1)}%  前一半 ${(100 * s.top / s.n).toFixed(0)}%  垫底 ${(100 * s.last / s.n).toFixed(1)}%  名次标准差 ${Math.sqrt(s.sq / s.n - (s.rank / s.n) ** 2).toFixed(2)}  平均身家 ${Math.round(s.worth / s.n)}  破产 ${(100 * s.out / s.n).toFixed(0)}%  (${s.n})`);
}
