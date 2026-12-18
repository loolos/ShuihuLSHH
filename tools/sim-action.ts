// 江湖快打（§15.44）试打：玩家交给一个简单的 AI（躲红格、低血吃药、能打就打、没气回气、朝最近的敌人走），
// 每位可选的好汉打 N 局，打印胜率、平均拍数、剩余体力。用来调关卡 action 字段的数值。
// 用法：node --experimental-transform-types tools/sim-action.ts [局数] [关卡 id，默认 action-trial]
import { compileStage } from '../src/packs/build.ts';
import { loadGameData } from '../src/rules/load.ts';
import { ActionBattle } from '../src/rules/action/engine.ts';
import { DIRS } from '../src/rules/unit.ts';
import { DATA, NodeFiles } from './sim-lib.ts';
import { loadPackFromDisk } from './sim-pack.ts';

/** 试打 AI 的一拍 */
export function simStep(b: ActionBattle): void {
  const p = b.player;
  const free = (x: number, y: number) => b.board.passable(x, y) && !b.units.some((u) => u.alive && u.x === x && u.y === y);
  if (b.playerBusy) return void b.beat({ kind: 'wait' });
  const danger = new Set(b.windups().flatMap((w) => w.w.area.map((c) => `${c.x},${c.y}`)));
  if (danger.has(`${p.x},${p.y}`)) {
    const d = [0, 1, 2, 3].find((i) => free(p.x + DIRS[i].x, p.y + DIRS[i].y) && !danger.has(`${p.x + DIRS[i].x},${p.y + DIRS[i].y}`));
    if (d !== undefined) return void b.beat({ kind: 'move', dir: d });
  }
  // 缺血时附近有药包就去踩（6 步以内）
  if (p.hp < p.stats.maxHp * 0.6) {
    const it = [...b.items].sort((a, c) => Math.abs(a.x - p.x) + Math.abs(a.y - p.y) - Math.abs(c.x - p.x) - Math.abs(c.y - p.y))[0];
    if (it && Math.abs(it.x - p.x) + Math.abs(it.y - p.y) <= 6 && !b.enemies.some((e) => Math.abs(e.x - p.x) + Math.abs(e.y - p.y) <= 1)) {
      const d = b.routeDir(it);
      if (d !== null) return void b.beat({ kind: 'move', dir: d });
    }
  }
  if (p.hp < p.stats.maxHp * 0.35 && b.potions > 0) return void b.beat({ kind: 'potion' });
  for (let f = 0; f < 4; f++) {
    const facing = (p.facing + f) % 4;
    for (let slot = b.moves.length - 1; slot >= 0; slot--) {
      if (!b.canUse(slot) || !b.aim(p, b.moves[slot], facing).foes.length) continue;
      b.turn(facing);
      return void b.beat({ kind: 'skill', slot });
    }
  }
  const near = (u: { x: number; y: number }) => Math.abs(u.x - p.x) + Math.abs(u.y - p.y);
  if (p.mp < p.stats.maxMp * 0.3 && !b.enemies.some((e) => near(e) <= 3)) return void b.beat({ kind: 'charge' });
  const t = [...b.enemies].sort((a, c) => near(a) - near(c))[0];
  // 先按地形找路（绕墙），找不到再直冲
  const r = b.routeDir({ x: t.x, y: t.y });
  if (r !== null) return void b.beat({ kind: 'move', dir: r });
  const dx = t.x - p.x, dy = t.y - p.y;
  const opts = [Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 3 : 1) : dy > 0 ? 2 : 0, Math.abs(dx) < Math.abs(dy) ? (dx > 0 ? 3 : 1) : dy > 0 ? 2 : 0];
  b.beat({ kind: 'move', dir: opts.find((i) => free(p.x + DIRS[i].x, p.y + DIRS[i].y)) ?? opts[0] });
}

export function simGame(b: ActionBattle, maxBeats = 3000): void {
  while (b.status === 'playing' && b.beatNo < maxBeats) simStep(b);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = Number(process.argv[2] ?? 20);
  const id = process.argv[3] ?? 'action-trial';
  const files = new NodeFiles(DATA);
  const rt = loadPackFromDisk('mainline', loadGameData(files));
  const stage = rt.stages.find((s) => s.id === id);
  if (!stage?.action) throw new Error(`没有江湖快打关卡 ${id}`);
  for (const hero of stage.action.heroes) {
    let wins = 0, beats = 0, hp = 0, picks = 0, name = '';
    for (let seed = 1; seed <= n; seed++) {
      const st = { ...stage, units: stage.units.map((u) => (u.side === 'player' ? { ...u, class: hero, level: stage.action!.level ?? u.level } : u)) };
      const b = ActionBattle.fromStage(compileStage(rt, st, files, { seed }), stage.action);
      name = b.player.name;
      simGame(b);
      if (b.status === 'won') wins++;
      beats += b.beatNo;
      hp += b.player.hp / b.player.stats.maxHp;
      picks += b.stats.pickups;
    }
    console.log(`${name}：胜 ${wins}/${n}，平均 ${Math.round(beats / n)} 拍，剩体力 ${Math.round((hp / n) * 100)}%，捡药包 ${(picks / n).toFixed(1)}`);
  }
}
