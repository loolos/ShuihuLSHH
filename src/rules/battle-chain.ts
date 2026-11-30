// Battle 的一部分：连环马：连锁分伤、勾连枪、绊倒、冲阵（§15.36、§15.39）。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import { CHAIN_CAP, CHAIN_EACH, CHAIN_FIRST, CHAIN_RADIUS, CHAIN_SHARE, CHAIN_SHARE_MAX, CHAIN_TRIP, type Battle } from './battle.ts';
import { type Cell } from './board.ts';
import { rollAttack } from './combat.ts';
import { takenExp } from './exp.ts';
import { applyBuffs } from './data.ts';
import { attackRange, attackSkill, DIRS, dist, hostile, refreshStats, resists, type Unit } from './unit.ts';

const CHAIN_SOURCE = '连环马';

export const chainMethods = {
  /** 连环分担：返回目标自己承担的伤害，其余分给 4 格内别的连环马（近的先分） */
  chainShare(this: Battle, t: Unit, damage: number): number {
    if (damage <= 0 || !this.data.classes[t.classId]?.chain) return damage;
    const mates = this.units
      .filter((m) => m !== t && m.alive && m.present && m.side === t.side && !this.spectators.has(m.uid) && this.data.classes[m.classId]?.chain && Math.abs(m.x - t.x) + Math.abs(m.y - t.y) <= CHAIN_RADIUS)
      .sort((p, q) => Math.abs(p.x - t.x) + Math.abs(p.y - t.y) - (Math.abs(q.x - t.x) + Math.abs(q.y - t.y)))
      .slice(0, CHAIN_SHARE_MAX);
    let own = damage;
    for (const m of mates) {
      const part = Math.min(m.hp - 1, Math.floor((damage * CHAIN_SHARE) / 100));
      if (part <= 0) continue;
      own -= part;
      m.hp -= part;
      this.emit({ type: 'hp', uid: m.uid, hp: m.hp, mp: m.mp, delta: -part, text: '分担' });
    }
    return own;
  },

  /**
   * 连环马【新】（呼延灼挂帅，负责人 2026-11-28）：菱形 4 格内有同阵营的连环马（职业 chain），就防御 +30%、受伤按体力 +30% 折算（×100/130），
   * 每多一匹再 +5%，封顶 +60%。邻马倒下、走开立刻重算：走路、倒下、登场、剧本、每次出手前都算一遍。防御挂成增益「连环马」，状态栏看得到
   */
  refreshChains(this: Battle) {
    const chain = this.units.filter((u) => u.alive && u.present && this.data.classes[u.classId]?.chain);
    if (!chain.length && !this.units.some((u) => u.chainBonus)) return;
    for (const u of this.units) {
      if (!this.data.classes[u.classId]?.chain) continue;
      const n = u.alive && u.present ? chain.filter((v) => v !== u && v.side === u.side && Math.abs(v.x - u.x) + Math.abs(v.y - u.y) <= CHAIN_RADIUS).length : 0;
      const bonus = n ? Math.min(CHAIN_CAP, CHAIN_FIRST + CHAIN_EACH * (n - 1)) : 0;
      const old = u.buffs.find((b) => b.source?.startsWith(CHAIN_SOURCE));
      const source = `${CHAIN_SOURCE}×${n + 1}`;
      if ((u.chainBonus ?? 0) === bonus && (bonus === 0 ? !old : old?.source === source)) continue;
      u.chainBonus = bonus;
      const def0 = u.stats.defense - (old?.value ?? 0);
      u.buffs = u.buffs.filter((b) => b !== old);
      if (bonus) u.buffs.push({ stat: 'defense', value: Math.round((def0 * bonus) / 100), turns: 0, source });
      refreshStats(u, this.data);
    }
  },

  /** 连在一起的连环马【新】：从 t 起，同阵营的连环马 4 格内一匹接一匹往外找（递推），含 t 自己（活着的） */
  chainGroup(this: Battle, t: Unit): Unit[] {
    const pool = this.active().filter((v) => v.side === t.side && !this.spectators.has(v.uid) && this.data.classes[v.classId]?.chain);
    const seen = new Set<Unit>([t]), queue: Unit[] = [t];
    while (queue.length) {
      const a = queue.shift()!;
      for (const v of pool) if (!seen.has(v) && Math.abs(v.x - a.x) + Math.abs(v.y - a.y) <= CHAIN_RADIUS) { seen.add(v); queue.push(v); }
    }
    return [...seen].filter((v) => v.alive && v.present);
  },

  /** 勾连枪法【新】（负责人 2026-11-28）：打中一匹连环马，连着的整串马一齐昏迷 turns 回合（同 stunFor 的记法） */
  hookChain(this: Battle, t: Unit, turns: number) {
    const group = this.chainGroup(t);
    for (const v of group) {
      if (resists(v, 'resistStun')) continue;
      v.stunTurns = Math.max(v.stunTurns, turns + (this.actsLater(v) ? 0 : 1));
      if (v.side === this.phase) v.ended = true;
    }
    if (group.length) this.emit({ type: 'message', text: `鉤倒了連著的 ${group.length} 匹連環馬！` });
    for (const v of group) this.emit({ type: 'status', uid: v.uid, text: '被鉤倒了！' });
  },

  /** 连环马倒下【新】（负责人 2026-11-28）：铁环连着，紧挨着它的连环马被绊住，移动 −3 一回合（还能出手） */
  tripChain(this: Battle, t: Unit) {
    for (const v of this.active()) {
      if (v.side !== t.side || !this.data.classes[v.classId]?.chain || Math.abs(v.x - t.x) + Math.abs(v.y - t.y) !== 1) continue;
      v.buffs = applyBuffs(v.buffs, [{ stat: 'move', value: -CHAIN_TRIP, turns: 1 }], '连环绊');
      refreshStats(v, this.data);
      if (v.side === this.phase && !v.acted) v.movementRemaining = Math.min(v.movementRemaining, v.stats.move);
      this.emit({ type: 'status', uid: v.uid, text: '被絆住' });
    }
    this.refreshChains();
  },

  /**
   * 集体冲锋【新】（呼延灼挂帅，负责人 2026-11-28）：units 这几个人一齐朝 dir 方向笔直冲 dist 格（离前头近的先冲）。撞到我方 / 友军：
   * 按冲锋的人普通攻击必中结算伤害（hurt 倍；写了 damage 就固定扣这么多点，负责人 2026-11-30 大破连环马 30 点；撞不死人，至少留 1 点体力），把人挤到冲锋方向的左右空格（挤不开就停在他跟前）；自己人挡路就从身边穿过去（停在最后一个空格），走不通就停。
   * 我方回合以外冲锋，冲过的人本回合不再行动。panic = 冲锋时在场的友军小兵（ally 里 classes 这几种职业）逃窜几回合
   */
  charge(this: Battle, a: { units?: number[]; dir?: number; dist?: number; hurt?: number; damage?: number; panic?: number; classes?: number[] }) {
    const d = DIRS[a.dir ?? 2]; // 朝向：0 = −y、1 = −x、2 = +y、3 = +x
    const who = (a.units ?? []).map((i) => this.units[i]).filter((u) => u?.alive && u.present);
    who.sort((p, q) => (q.x - p.x) * d.x + (q.y - p.y) * d.y);
    const hurt = a.hurt ?? 1;
    const moves: { u: Unit; path: Cell[] }[] = [];
    const hits: { u: Unit; t: Unit; damage: number; step: number }[] = [];
    const pushes: { t: Unit; path: Cell[]; step: number }[] = [];
    for (const u of who) {
      const path: Cell[] = [{ x: u.x, y: u.y }];
      // 自己人挡在前面就从他身边穿过去（只是不能停在他那一格），最后停在走过的最后一个空格
      let cur = { x: u.x, y: u.y }, stop = 0;
      for (let s = 0; s < (a.dist ?? 6); s++) {
        const n = { x: cur.x + d.x, y: cur.y + d.y };
        if (!this.board.inBounds(n.x, n.y) || !this.board.passable(n.x, n.y)) break;
        const t = this.unitAt(n.x, n.y);
        if (t && (t.side === u.side || this.spectators.has(t.uid) || !hostile(u, t))) {
          cur = n;
          path.push(n);
          continue;
        }
        if (t) {
          // 撞上了：先算伤害，再往两边挤（左右随机先后）
          const damage = a.damage ?? Math.max(1, Math.round(rollAttack(u, t, attackSkill(u, this.data), this.rng, true).damage * hurt));
          hits.push({ u, t, damage, step: path.length });
          const sides = [{ x: d.y, y: -d.x }, { x: -d.y, y: d.x }];
          if (this.rng.chance(50)) sides.reverse();
          const to = sides.map((o) => ({ x: t.x + o.x, y: t.y + o.y })).find((c) => this.board.inBounds(c.x, c.y) && this.board.passable(c.x, c.y) && !this.unitAt(c.x, c.y));
          if (!to) break;
          pushes.push({ t, path: [{ x: t.x, y: t.y }, to], step: path.length });
          t.x = to.x;
          t.y = to.y;
        }
        cur = n;
        path.push(n);
        stop = path.length - 1;
      }
      path.length = stop + 1;
      u.x = path[stop].x;
      u.y = path[stop].y;
      u.facing = a.dir ?? u.facing;
      if (path.length > 1) moves.push({ u, path });
    }
    if (who[0]) this.emit({ type: 'focus', x: who[0].x, y: who[0].y });
    for (const m of moves) this.emit({ type: 'move', uid: m.u.uid, path: m.path, facing: m.u.facing, script: true });
        // 挤开、掉血都在马撞上的那一刹那播（atStep = 马走到第几格；负责人 2026-11-30）
    for (const p of pushes) this.emit({ type: 'move', uid: p.t.uid, path: p.path, facing: p.t.facing, script: true, atStep: p.step });
    for (const h of hits) {
      if (!h.t.alive) continue;
      const hp0 = h.t.hp;
      // 冲锋撞不死人（至少留 1 点体力），撞倒了交给之后的厮杀
      h.t.hp = Math.max(1, h.t.hp - h.damage);
      this.emit({ type: 'hp', uid: h.t.uid, hp: h.t.hp, mp: h.t.mp, delta: h.t.hp - hp0, text: '被撞', atStep: h.step });
      if (h.t.side === 'player') this.gainExp(h.t, takenExp(h.damage, false, this.rng), 'taken');
    }
    if (hits.length) this.emit({ type: 'message', text: `連環馬衝撞了 ${new Set(hits.map((h) => h.t.uid)).size} 人！` });
    if (a.panic) {
      for (const u of this.active()) {
        if (u.side !== 'ally' || this.spectators.has(u.uid) || this.isBound(u) || !(a.classes ?? []).includes(u.classId)) continue;
        u.panicTurns = Math.max(u.panicTurns ?? 0, a.panic);
        if (u.defending) {
          u.defending = false;
          this.emit({ type: 'defend', uid: u.uid, on: false });
        }
        this.emit({ type: 'status', uid: u.uid, text: '逃竄' });
      }
    }
    this.refreshChains();
    // 冲到跟前就顺手砍一下（负责人 2026-11-28：冲锋完要攻击）：打得到谁就打体力最少的那个，照常结算反击和经验。
    // 这一下不限直线：周围菱形 2 格（射程更远就按射程）内的都打得到（负责人 2026-11-28）
    for (const u of who) {
      if (!u.alive || !u.present) continue;
      const [lo, hi] = this.onTower(u, attackRange(u, this.data));
      const reach = Math.max(2, hi);
      const foes = this.foesOf(u).filter((t) => !this.spectators.has(t.uid) && dist(u, t) >= lo && dist(u, t) <= reach);
      if (!foes.length) continue;
      foes.sort((p, q) => p.hp - q.hp);
      this.cast(u, attackSkill(u, this.data), foes[0], false);
    }
    this.refreshChains();
    // 敌军回合冲锋的人（连同顺手的这一下）这一回合不再行动
    for (const u of who) {
      if (this.phase !== 'player' && u.side === this.phase) {
        u.acted = true;
        u.ended = true;
        u.movementRemaining = 0;
      }
    }
  },
};
