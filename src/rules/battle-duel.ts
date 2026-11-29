// Battle 的一部分：单挑：选人出阵、打完回原位（大名府斗武等）。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import type { Battle, BattleEvent } from './battle.ts';
import { pathTo, type Cell } from './board.ts';
import { type Unit } from './unit.ts';

export const duelMethods = {
  /**
   * 单挑选人选好【新】（叫阵晁家庄）：其余在场的我方原地观战（不能行动、不能被打），选上的人出列走到擂台，
   * 开场选的进第 1 回合；回合中间选的把本回合开始的时光倒流记录换成选好之后的（免得倒流回到没人出战的时候）。
   */
  chooseDuelist(this: Battle, picked: number[]): BattleEvent[] {
    const to = this.pickTo!;
    this.pickTo = null;
    this.pendingPick = null;
    this.scriptFlag = false;
    const sp = this.spectators as Set<number>;
    for (const u of this.units) {
      if (u.side !== 'player' || !u.alive || !u.present) continue;
      if (picked.includes(u.uid)) continue;
      if (!sp.has(u.uid)) {
        sp.add(u.uid);
        u.defending = false;
        this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
      }
    }
    for (const id of picked) {
      const u = this.unit(id);
      if (!u) continue;
      sp.delete(u.uid);
      this.fought.add(u.uid);
      this.duelist = { uid: u.uid, x: u.x, y: u.y };
      this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
      this.walkNear(u, to.x, to.y);
      if (u.side === this.phase) {
        u.ended = u.stunTurns > 0;
        u.acted = false;
        u.movementRemaining = u.stats.move;
        u.turnStart = null;
      }
    }
    this.runCondBlocks();
    if (this.turn === 0 && this.status === 'playing') {
      this.startTurn(1);
      this.record();
    } else {
      this.afterAction();
      if (this.status === 'playing' && this.phase === 'player' && this.history.at(-1)?.turn === this.turn) {
        this.history.pop();
        this.record();
      }
    }
    return this.flush();
  },

  /** 上一阵出战的人走回出列前的位置（站不了就站最近的空格），改成观战 */
  sendDuelistBack(this: Battle) {
    const d = this.duelist;
    this.duelist = null;
    const u = d && this.unit(d.uid);
    if (!d || !u || !u.alive || !u.present || u.side !== 'player') return;
    (this.spectators as Set<number>).add(u.uid);
    u.defending = false;
    this.walkNear(u, d.x, d.y);
    this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
  },

  /** 走到 (x, y)，或走得到的、离它最近的空格（剧本演出，不耗移动力） */
  walkNear(this: Battle, u: Unit, x: number, y: number) {
    const reach = this.reachOf(u, 99);
    const taken = this.occupied(u);
    let best: Cell[] = [], bestD = Math.abs(u.x - x) + Math.abs(u.y - y);
    for (const k of reach.keys()) {
      if (taken.has(k)) continue;
      const [cx, cy] = k.split(',').map(Number);
      const d = Math.abs(cx - x) + Math.abs(cy - y);
      if (d > bestD) continue;
      const path = pathTo(reach, cx, cy);
      if (path.length > 1 && (d < bestD || path.length < best.length)) { best = path; bestD = d; }
    }
    if (best.length) this.walk(u, best, true);
  },
};
