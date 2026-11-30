// Battle 的一部分：拦截追兵（只身断追兵重做，负责人 2026-11-30，docs/design/15.41.md）。
// 敌人回合结束时站在「敌逃」区里的敌人算放走了：离开地图，按兵种扣点；扣满 limit 点判负。
// 这一关敌人能从别的敌人身上穿过（不能停），免得进攻型的兵把追击型的路堵死（Battle.reachOf）。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗。
import type { Battle } from './battle.ts';
import type { Cell } from './board.ts';

export interface EscapeInput {
  /** 敌逃区（含两端） */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** 区域旁写的字 */
  label?: string;
  /** 每个敌人放走扣几点（单位序号 → 点数）；不在表里的扣 base 点 */
  points: Record<number, number>;
  base: number;
  /** 扣到这么多点判负 */
  limit: number;
  /** 判负的话 */
  lose: string;
  /** 试打的我方 AI 守的格子（真人玩家不受影响）：我方每人站一格，站上了就原地出手 */
  hold?: Cell[];
}

export const escapeMethods = {
  inEscapeZone(this: Battle, c: Cell): boolean {
    const z = this.escape;
    return !!z && c.x >= z.x1 && c.x <= z.x2 && c.y >= z.y1 && c.y <= z.y2;
  },

  /** 敌逃区的格子（追击型敌人的目标） */
  escapeCells(this: Battle): Cell[] {
    const z = this.escape;
    if (!z) return [];
    const out: Cell[] = [];
    for (let y = z.y1; y <= z.y2; y++) for (let x = z.x1; x <= z.x2; x++) if (this.board.passable(x, y)) out.push({ x, y });
    return out;
  },

  escapePointsOf(this: Battle, uid: number): number {
    return this.escape?.points[uid] ?? this.escape?.base ?? 0;
  },

  /** 敌方回合结束：站在敌逃区里的敌人离开地图、扣点 */
  escapeTick(this: Battle) {
    const z = this.escape;
    if (!z) return;
    for (const u of this.active()) {
      if (u.side !== 'enemy' || this.spectators.has(u.uid) || !this.inEscapeZone(u)) continue;
      const p = this.escapePointsOf(u.uid);
      this.escaped += p;
      this.hide(u, false);
      this.emit({ type: 'message', text: `${u.name}冲过去了！放走扣 ${p} 点（共 ${this.escaped} / ${z.limit} 点）` });
      if (this.escaped >= z.limit) {
        this.finish('lost', z.lose);
        return;
      }
    }
  },
};
