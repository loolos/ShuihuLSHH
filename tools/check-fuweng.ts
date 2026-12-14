// 水浒大富翁状态检查（§15.42）：电脑对打，每一步核对银子都有记录、地产、坐牢、关系、选择文字、存档能读回，列出出错的种类和第一个例子
// 用法：node --experimental-transform-types tools/check-fuweng.ts [局数]（双数局大棋盘八家，每三局一局打到靖康之变）
import { Fuweng, HEROES, BOARD, MAX_LEVEL, maxLevelOf, JAIL } from '../src/rules/fuweng/index.ts';
const games = Number(process.argv[2] ?? 300);
const issues = new Map<string, { n: number; ex: string }>();
const bad = (k: string, ex: string) => { const e = issues.get(k); if (e) e.n++; else issues.set(k, { n: 1, ex }); };
const ids = HEROES.map((h) => h.id);
/** 文字里多于两位的小数（战功没取整之类） */
const LONG_DEC = /\d\.\d{3,}/;
for (let seed = 1; seed <= games; seed++) {
  // 大棋盘每三局一局打到绍兴四年、每五局一局从靖康以后开局（§15.43）
  const big = seed % 2 === 0, n = big ? 8 : 4, rounds = seed % 3 === 0 ? 0 : 30;
  const jk = big && seed % 3 === 0 ? 'full' : big && seed % 5 === 0 ? 'late' : undefined;
  const pick = [...ids].sort((a, b) => ((a.charCodeAt(0) * seed) % 7) - ((b.charCodeAt(1) * seed) % 7)).slice(0, n);
  const g = new Fuweng({ seats: pick.map((hero) => ({ hero, human: false })), rounds: jk ? 0 : rounds, seed, board: big ? 'big' : 'small', ...(jk ? { jk } : {}) });
  let k = 0;
  while (g.s.phase !== 'over' && k++ < 80000) {
    const before = g.s.players.map((p) => p.cash);
    const potBefore = g.s.pot;
    const ok = g.aiStep();
    if (!ok && (g.s.phase as string) !== 'over') bad('aiStep false', `${seed} phase ${g.s.phase}`);
    const beats = g.take();
    const s = g.s;
    // cash deltas logged
    const sum = s.players.map(() => 0);
    for (const b of beats) if (b.t === 'cash') sum[b.who] += b.delta;
    s.players.forEach((p, i) => { if (!p.out && p.cash - before[i] !== sum[i]) bad('cash beat mismatch', `${seed} ${p.hero} ${before[i]}→${p.cash} beats ${sum[i]}`); });
    s.players.forEach((p, i) => {
      if (!p.out && p.cash < 0) bad('negative cash alive', `${seed} ${p.hero} ${p.cash} phase ${s.phase}`);
      if (p.pos < 0 || p.pos >= BOARD.length || !Number.isInteger(p.pos)) bad('bad pos', `${seed} ${p.pos}`);
      if (p.jail && p.pos !== JAIL) bad('jailed off jail', `${seed} ${p.hero} pos ${p.pos}`);
      for (const f of ['gov', 'lulin', 'shang', 'jin'] as const) if (p.rep[f] < -6 || p.rep[f] > 6 || !Number.isInteger(p.rep[f])) bad('rep range', `${seed} ${f} ${p.rep[f]}`);
      if (p.yin < 0 || p.yin > g.yinMax(i)) bad('yin range', `${seed} ${p.yin}`);
      if (p.out && s.owner.some((o) => o === i)) bad('out still owns', `${seed} ${p.hero}`);
      
      if (p.convoy && p.convoy.left < 0) bad('convoy left<0', `${seed}`);
      if (!Number.isFinite(p.cash) || !Number.isInteger(p.cash)) bad('cash non-int', `${seed} ${p.cash}`);
    });
    if (!Number.isInteger(s.pot) || s.pot < 0) bad('pot', `${seed} ${s.pot}`);
    s.level.forEach((lv, i) => {
      if (lv < 0 || lv > maxLevelOf(i)) bad('level range', `${seed} ${BOARD[i].name} ${lv}`);
      if (lv > 0 && s.owner[i] === null) bad('level without owner', `${seed} ${BOARD[i].name} lv${lv}`);
    });
    s.owner.forEach((o, i) => { if (o !== null && !BOARD[i].price) bad('owned unbuyable', `${seed} ${BOARD[i].name}`); });
    if (s.phase === 'choice') {
      const pr = s.prompt;
      if (!pr) bad('choice w/o prompt', `${seed}`);
      else {
        if (!pr.options.length) bad('prompt no options', `${seed} ${pr.kind}`);
        if (s.players[pr.who].out) bad('prompt to out player', `${seed} ${pr.kind}`);
        if (pr.options.some((o) => /NaN|undefined|-1格|null/.test(o.label)) || /NaN|undefined/.test(pr.text)) bad('prompt text NaN', `${seed} ${pr.kind} ${pr.text.slice(0, 80)}`);
        for (const t of [pr.text, ...pr.options.map((o) => o.label)]) { const m = LONG_DEC.exec(t); if (m) bad('prompt long decimal', `${seed} ${pr.kind} …${t.slice(Math.max(0, m.index - 40), m.index + 20)}`); }
      }
    }
    for (const b of beats) {
      const t = 'text' in b ? (b as any).text : '';
      if (/NaN|undefined|null|\[object/.test(t)) bad('text NaN', `${seed} ${t.slice(0, 100)}`);
      { const m = LONG_DEC.exec(t); if (m) bad('text long decimal', `${seed} …${t.slice(Math.max(0, m.index - 40), m.index + 20)}`); }
      if (b.t === 'move' && b.path.some((x: number) => x < 0 || x >= BOARD.length)) bad('move path oob', `${seed}`);
    }
    for (const [i, r] of Object.entries(s.sealed)) if (r >= s.round && s.owner[+i] === null) bad('sealed unowned', `${seed} ${BOARD[+i].name}`);
    if (s.fight && [s.fight.atk, s.fight.def, ...s.fight.atks, ...s.fight.defs].some((j) => s.players[j].out)) bad('fight with out', `${seed} ${s.fight.kind}`);
    if (s.phase === 'buy' && (s.owner[s.players[s.turn].pos] !== null && s.owner[s.players[s.turn].pos] !== s.turn)) bad('buy phase on others land', `${seed}`);
    s.players.forEach((p, i) => { if (p.jail && p.out) bad('jail out', ''); if (!p.out && p.jail > 30) bad('long jail', `${seed} ${p.hero} ${p.jail}`); });
    if (s.turn < 0 || s.turn >= s.players.length) bad('turn oob', `${seed}`);
    if (s.players[s.turn].out && s.phase !== 'over' && s.phase !== 'done') bad('out player turn', `${seed} phase ${s.phase}`);
  }
  if (g.s.phase !== 'over') bad('game never ended', `${seed} round ${g.s.round}`);
  if (g.s.winner !== null && g.s.players[g.s.winner].out) bad('winner is out', `${seed}`);
  const save = JSON.parse(JSON.stringify(g.s));
  try { Fuweng.load(save); } catch (e) { bad('load fail', String(e)); }
}
for (const [k, v] of issues) console.log(k, v.n, '|', v.ex);
console.log('done', games);
