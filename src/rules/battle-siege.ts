// Battle 的一部分：攻城：庄门、门卫、内应开门、望楼、绊马索（三打祝家庄 siege / towers，§15.34）。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import { BOUND_TURNS, type Battle } from './battle.ts';
import { key, type Cell } from './board.ts';
import { type Unit } from './unit.ts';

export const siegeMethods = {
  /** 第 i 座门开了没有（门板格子打开了） */
  gateOpen(this: Battle, i: number): boolean {
    const c = this.siege?.gates[i]?.cells[0];
    return !c || this.unsealed.has(c.y * this.board.width + c.x);
  },

  /** 关着的门的格子号 */
  closedGateCells(this: Battle): number[] {
    return (this.siege?.gates ?? []).flatMap((g, i) => (this.gateOpen(i) ? [] : g.cells.map((c) => c.y * this.board.width + c.x)));
  },

  /** 这个人是不是门（画面上不画人，只画体力条） */
  isDoor(this: Battle, uid: number) {
    return this.doors.has(uid);
  },

  /** 门卫不受墙外的人伤害：t 是门卫、出手的人站在 at（墙外） */
  walled(this: Battle, t: Unit, at: Cell): boolean {
    return !!this.siege && this.gateGuards.has(t.uid) && at.y > this.siege.wallY;
  },

  /** 站在城楼上出手：射程加成也算进远程伤害的递减（1 格最高，加长后的最远一格最低）（负责人 2026-11-25 方案 2） */
  towerSelf<T extends Unit>(this: Battle, u: T): T {
    if (u.side !== 'enemy' || !this.towerBonus || !this.towerCells.has(u.y * this.board.width + u.x)) return u;
    return { ...u, stats: { ...u.stats, rangeBonus: u.stats.rangeBonus + this.towerBonus } };
  },

  /** 开门：门板去掉、门（还在的话）退场、设上标志 */
  openGate(this: Battle, i: number, how: string) {
    const g = this.siege?.gates[i];
    if (!g || this.gateOpen(i)) return;
    for (const c of g.cells) {
      const k = c.y * this.board.width + c.x;
      this.board.blocked[k] = 0;
      this.unsealed.add(k);
    }
    const door = this.unit(g.door);
    if (door?.alive && door.present) {
      door.alive = false;
      this.emit({ type: 'leave', uid: door.uid });
    }
    this.emit({ type: 'unseal', cells: g.cells.map((c) => ({ x: c.x, y: c.y })) });
    this.emit({ type: 'message', text: `${g.name}${how}！` });
    this.emit({ type: 'subtitle', text: `${g.name}${how}` });
    if (g.flag !== undefined) this.flags.add(g.flag);
  },

  /** 回合结束：门卫都不在场、我方有人站在门里侧 → 开门 */
  insiderGates(this: Battle) {
    this.siege?.gates.forEach((g, i) => {
      if (this.gateOpen(i)) return;
      if (g.guards.some((id) => { const u = this.unit(id); return u?.alive && u.present; })) return;
      const hero = this.active().find((u) => u.side === 'player' && !this.spectators.has(u.uid) && !this.isBound(u) && g.inner.some((c) => c.x === u.x && c.y === u.y));
      if (hero) this.openGate(i, `被${hero.name}从里面打开了`);
    });
  },

  /** 挠钩拖翻：拖进一辆空囚车，囚车旁刷出一组看守 */
  snare(this: Battle, t: Unit) {
    const sg = this.siege!;
    const occ = this.occupied(t);
    const cart = sg.carts.find((c) => !occ.has(key(c.x, c.y)));
    if (!cart) return;
    this.emit({ type: 'status', uid: t.uid, text: '被挠钩拖翻！' });
    this.emit({ type: 'message', text: `${t.name}被挠钩拖翻，押进了后院的囚车！` });
    t.defending = false;
    t.present = false;
    this.emit({ type: 'leave', uid: t.uid });
    t.x = cart.x;
    t.y = cart.y;
    t.present = true;
    t.stunTurns = BOUND_TURNS;
    t.turnStart = null;
    (this.spectators as Set<number>).add(t.uid);
    (this.prisonCarts as Set<number>).add(t.uid);
    this.emit({ type: 'appear', uid: t.uid, x: t.x, y: t.y, ambush: false });
    const set = sg.cartGuards.find((ids) => ids.every((id) => this.offField(id)));
    for (const id of set ?? []) {
      const g = this.unit(id)!;
      this.homes.set(g.uid, { ...this.homes.get(g.uid)!, x: cart.x, y: cart.y });
      this.respawn(g);
    }
  },

  /** 城楼加射程【新】（三打祝家庄）：敌人站在城楼格上，射程上限 ≥ 2 的再远 towerBonus 格（近战不变） */
  onTower(this: Battle, u: Unit, [lo, hi]: [number, number], at: Cell = u): [number, number] {
    return u.side === 'enemy' && hi >= 2 && this.towerCells.has(at.y * this.board.width + at.x) ? [lo, hi + this.towerBonus] : [lo, hi];
  },
};
