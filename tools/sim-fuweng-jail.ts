// 水浒大富翁：电脑对打，统计每局进牢城营的次数和原因
import { Fuweng, HEROES } from '../src/rules/fuweng/index.ts';
// 用法：node --experimental-transform-types tools/sim-fuweng-jail.ts [局数] [轮数]
const games = Number(process.argv[2] ?? 300), rounds = Number(process.argv[3] ?? 30);
const cause: Record<string, number> = {};
let total = 0, turnsIn = 0, playerTurns = 0, wantedTurns = 0;
for (let seed = 1; seed <= games; seed++) {
  const ids = HEROES.map((h) => h.id).sort(() => 0).slice((seed * 3) % 5, ((seed * 3) % 5) + 4);
  const g = new Fuweng({ seats: ids.map((hero) => ({ hero, human: false })), rounds, seed });
  const anyG = g as any;
  const orig = anyG.sendToJail.bind(g);
  anyG.sendToJail = (who: number) => {
    const L = (anyG.beats as any[]).filter((b) => b.t === "log" || b.t === "event" || b.t === "card").map((b) => b.text ?? b.title ?? JSON.stringify(b));
    const recent = JSON.stringify(L.slice(-4));
    let c = '其他';
    if (/连掷三次/.test(recent)) c = '连掷三次对子';
    else if (/海捕文书.*官差|官差拿人|做公的/.test(recent)) c = '通缉被官差认出';
    else if (/拿住了/.test(recent)) c = '被别家悬赏拿人';
    else if (/吃官司/.test(recent) || g.s.players[who].pos === 21) c = '停在吃官司';
    else if (/白虎节堂|反诗|枯井|霹雳火|张都监/.test(recent)) c = '事件/卡: ' + (recent.match(/白虎节堂|反诗|枯井|霹雳火|张都监/)![0]);
    cause[c] = (cause[c] ?? 0) + 1;
    total++;
    return orig(who);
  };
  let steps = 0, lastTurn = -1, lastRound = -1;
  while (g.s.phase !== 'over' && steps++ < 50000) {
    if (g.s.turn !== lastTurn || g.s.round !== lastRound) {
      lastTurn = g.s.turn; lastRound = g.s.round;
      const p = g.s.players[g.s.turn];
      if (!p.out) { playerTurns++; if (p.jail) turnsIn++; if (g.wanted(g.s.turn)) wantedTurns++; }
    }
    g.aiStep(); g.take();
  }
}
console.log(`${games} 局 × ${rounds} 轮，每家平均进牢 ${(total / games / 4).toFixed(2)} 次；回合里在牢中 ${(100 * turnsIn / playerTurns).toFixed(1)}%，被通缉 ${(100 * wantedTurns / playerTurns).toFixed(1)}%`);
for (const [k, v] of Object.entries(cause).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${(v / games / 4).toFixed(2)} 次/家（${(100 * v / total).toFixed(0)}%）`);
