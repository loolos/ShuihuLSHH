// 试走雪夜出沧州的「混出关」路线（不打人）：柴进每回合沿大路走 7 步，好汉每回合挑离柴进（或他本回合起点）两步以内、离关外最近的格子。
// 用来确认不被识破也能过关（AI 试打 tools/sim-pack.ts 只会开打）。运行：node --experimental-transform-types tools/stages/xueye-quiet.ts [种子数]
import { Battle } from '../../src/rules/battle.ts';
import { buildT2S, exeTables, loadGameData, loadStage } from '../../src/rules/load.ts';
import { jumpTo } from '../../src/rules/preset.ts';
import { joinLevel, newCampaign, partyOf } from '../../src/rules/campaign.ts';
import { DATA, NodeFiles } from '../sim-lib.ts';

const files = new NodeFiles(DATA);
const tr = buildT2S(files);
const data = loadGameData(files, tr);
const stages = exeTables(files).stages;
const st = stages.find((s) => s.mapName.toUpperCase() === 'N-ADD11')!;
const c = jumpTo(files, data, stages, st.index, newCampaign(0));
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
let ok = 0;
const n = Number(process.argv[2] ?? 5);
for (let seed = 1; seed <= n; seed++) {
  const b = new Battle(loadStage(files, data, st.mapName, { seed, text: tr, party: partyOf(c), joinLevel: joinLevel(c) }));
  b.begin();
  const goal = { x: 16, y: 31 };
  const field = b.board.distanceField([goal]);
  const fd = (p: { x: number; y: number }) => field[p.y * b.board.width + p.x];
  const flagName = (f: number) => f;
  void flagName;
  while (b.status === 'playing' && b.turn <= 30) {
    const heroes = b.units.filter((u) => u.side === 'player' && u.alive && u.present);
    const chai = b.units.find((u) => u.classId === 26 && u.present);
    // 每个好汉：能到的格子里，离柴进两步以内、离关外最近的（不挡柴进前面那格）
    for (const u of [...heroes].sort((a, b2) => fd(a) - fd(b2))) {
      if (!b.canAct(u)) continue;
      const r = b.reachOf(u, u.stats.move);
      let pick: { x: number; y: number } | undefined, pd = Infinity;
      for (const p of [...r.values(), { x: u.x, y: u.y }]) {
        if (b.unitAt(p.x, p.y) && !(p.x === u.x && p.y === u.y)) continue;
        // 掩护：离柴进两步以内，或离他本回合开始时站的地方两步以内和他这回合走过的路两步以内（Battle.coverTrail）
        const d = chai ? Math.min(dist(p, chai), ...b.coverTrail.map((q) => dist(p, q))) : 0;
        const score = (d <= 2 ? 0 : 1000 + d * 10) + fd(p) * 2 + (chai && p.x === chai.x && p.y > chai.y && p.y - chai.y <= 3 ? 50 : 0);
        if (score < pd) (pd = score), (pick = p);
      }
      if (pick && (pick.x !== u.x || pick.y !== u.y)) b.move(u, pick.x, pick.y);
      if (b.status !== 'playing') break;
    }
    if (b.status !== 'playing') break;
    const ev = b.endPlayerPhase();
    if (process.env.V) {
      console.log(`  回合 ${b.turn - 1} 后：` + b.units.filter((u) => u.present && u.alive && (u.side !== 'enemy' || u.name.includes('巡') || u.name.includes('军'))).map((u) => `${u.name}(${u.x},${u.y})${u.disguised ? '' : '!'}`).join(' '));
      for (const e of ev) if (e.type === 'say' || e.type === 'status' || e.type === 'narrate') console.log('    ', JSON.stringify(e).slice(0, 120));
    }
  }
  const revealed = b.units.some((u) => u.side === 'player' && !u.disguised && u.alive);
  console.log(`种子 ${seed}: ${b.status} 第 ${b.turn} 回合${revealed ? '（被识破了）' : ''}  ${b.units.filter((u) => u.side === 'player' && u.alive).map((u) => `${u.name}(${u.x},${u.y})`).join(' ')}`);
  if (b.status === 'won' && !revealed) ok++;
}
console.log(`不被识破过关 ${ok}/${n}`);
