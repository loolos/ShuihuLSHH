// Battle 的一部分：囚车：法场劫人推囚车、砸囚车救人（cart / prisonCart，§15.23）。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import type { Battle, CartView } from './battle.ts';
import { type Cell } from './board.ts';
import { dist, type Unit } from './unit.ts';

/** 三打祝家庄放囚车的对白【新】（负责人 2026-11-25） */
const RESCUE_LINES = ['{who}兄弟，我来救你了！', '{who}兄弟莫慌，我这就砸开囚车！', '{who}兄弟，受苦了！快出来！'];
const FREED_LINES = ['多谢相救！这口鸟气，正要去找祝家庄讨回来！', '好兄弟！且拿件兵器来，与他们厮杀一场！', '憋死我了！祝家庄的鸟人，吃我一顿好打！'];

export const cartMethods = {
  /** 重新刷出（已倒下或还没登场的）一个人：回到开场位置附近，血气回满，AI 照开场 */
  /**
   * 囚车前方第 k 格（负数 = 后方）再偏 (dx, dy)；那格走不通就取路线上那格。超过终点夹在终点；
   * 后方不够 k 格（囚车还在起点附近）就顺着第一段路线反方向往起点外面延伸，走不通的格子停下
   * （负责人 2026-11-28：后方刷的兵要离囚车约 5 格，不能挤在车边）
   */
  cartCell(this: Battle, [k, dx, dy]: [number, number, number]): Cell {
    const r = this.cart!.route;
    const i = this.cartAt + k;
    let c = r[Math.max(0, Math.min(i, r.length - 1))];
    if (i < 0 && r.length > 1) {
      const sx = Math.sign(r[0].x - r[1].x), sy = Math.sign(r[0].y - r[1].y);
      for (let n = 1; n <= -i && this.board.passable(r[0].x + sx * n, r[0].y + sy * n); n++) c = { x: r[0].x + sx * n, y: r[0].y + sy * n };
    }
    if (this.board.passable(c.x + dx, c.y + dy)) return { x: c.x + dx, y: c.y + dy };
    // 偏出去那格走不通（街边房子）：先在路线上前后挪一格、保持同样的偏移，免得几个人都挤回路线上（法场拦路骑兵隔格站开，负责人 2026-11-29）
    if (dx || dy) for (const j of [i + 1, i - 1]) {
      const d = r[j];
      if (j >= 0 && j < r.length && this.board.passable(d.x + dx, d.y + dy)) return { x: d.x + dx, y: d.y + dy };
    }
    return { x: c.x, y: c.y };
  },

  /** 我方或友军站到囚车旁边：放出车里的人 */
  freeCaptives(this: Battle) {
    if (!this.siege) return;
    for (const c of this.units) {
      if (!c.alive || !c.present || !this.prisonCarts.has(c.uid) || !this.isBound(c)) continue;
      const by = this.active().find((u) => (u.side === 'player' || u.side === 'ally') && u !== c && !this.spectators.has(u.uid) && !this.isBound(u) && dist(u, c) === 1);
      if (!by) continue;
      by.turnStart = null;
      c.stunTurns = 0;
      c.hp = Math.ceil(c.stats.maxHp / 2); // 放出来是半血【新】（负责人 2026-11-25）：开场关着的、后来被拖进去的都一样
      (this.spectators as Set<number>).delete(c.uid);
      if (c.side === this.phase) {
        c.ended = false;
        c.acted = false;
        c.movementRemaining = c.stats.move;
      }
      this.emit({ type: 'status', uid: c.uid, text: '解開' });
      this.emit({ type: 'hp', uid: c.uid, hp: c.hp, mp: c.mp, delta: 0 });
      // 放人有对白（负责人 2026-11-25）：救人的、被救的各一句；伪装的内应动手放人，旁边的庄客当场喊破
      const k = this.turn + c.uid;
      this.emit({ type: 'say', uid: by.uid, speaker: by.name, text: RESCUE_LINES[k % RESCUE_LINES.length].replace('{who}', c.name) });
      this.emit({ type: 'message', text: `${by.name}打开囚车，救出了${c.name}！` });
      this.emit({ type: 'say', uid: c.uid, speaker: c.name, text: FREED_LINES[k % FREED_LINES.length] });
      if (by.disguised) {
        const foes = this.active().filter((u) => u.side === 'enemy' && !this.isDoor(u.uid) && !this.spectators.has(u.uid) && u.stunTurns === 0);
        const w = foes.sort((p, q) => dist(p, by) - dist(q, by))[0];
        if (w) this.emit({ type: 'say', uid: w.uid, speaker: w.name, text: '有人劫囚车！那厮不是自家人，是梁山泊的奸细！' });
        this.unmask(by, '识破');
      }
    }
  },

  /** 车旁一格（周围 8 格）：c 是不是挨着囚车 */
  nextToCart(this: Battle, c: Cell, at?: Cell): boolean {
    const v = this.cart && (at ?? this.cart.route[this.cartAt]);
    return !!v && Math.max(Math.abs(c.x - v.x), Math.abs(c.y - v.y)) === 1;
  },

  /** 算人数的人：在场、没倒下、没被绑、不是观战的 */
  cartCrowd(this: Battle, at: Cell): { ours: number; foes: number } {
    let ours = 0, foes = 0;
    for (const u of this.active()) {
      if (this.spectators.has(u.uid) || this.isBound(u) || this.isDoor(u.uid) || !this.nextToCart(u, at)) continue;
      if (u.side === 'enemy') foes++;
      else ours++;
    }
    return { ours, foes };
  },

  cartView(this: Battle): CartView | null {
    const c = this.cart;
    if (!c) return null;
    const u = this.unit(c.uid);
    if (!u?.alive || !u.present) return null;
    return { uid: c.uid, route: c.route, at: this.cartAt, ...this.cartCrowd(u) };
  },

  cartTick(this: Battle, who: 'ours' | 'enemy') {
    const c = this.cart!;
    const u = this.unit(c.uid);
    if (!u?.alive || !u.present || this.cartAt >= c.route.length - 1) return;
    const { ours, foes } = this.cartCrowd(u);
    const diff = who === 'ours' ? ours - foes : foes - ours;
    if (diff <= 0) return;
    const dir = who === 'ours' ? 1 : -1;
    const steps = Math.min(diff, who === 'ours' ? c.forward : c.back);
    const path: Cell[] = [{ x: u.x, y: u.y }];
    const swaps: { t: Unit; to: Cell }[] = [];
    let blocker: Unit | undefined;
    for (let k = 0; k < steps; k++) {
      const i = this.cartAt + dir;
      if (i < 0 || i >= c.route.length) break;
      const next = c.route[i];
      const t = this.unitAt(next.x, next.y);
      // 推车时前面站着自己人就换位置；敌人（拉车时是我方）挡着就走不动
      if (t && !(t.side !== 'enemy' && who === 'ours' && !this.spectators.has(t.uid) && !this.isBound(t))) {
        blocker = t;
        break;
      }
      const from = { x: u.x, y: u.y };
      if (t) {
        t.x = from.x;
        t.y = from.y;
        swaps.push({ t, to: from });
      }
      u.x = next.x;
      u.y = next.y;
      this.cartAt = i;
      path.push({ x: next.x, y: next.y });
    }
    const moved = path.length - 1;
    if (moved > 0) {
      const last = path[moved], prev = path[moved - 1];
      // 车头朝向终点（拉回时也不掉头）
      const dx = (last.x - prev.x) * dir, dy = (last.y - prev.y) * dir;
      u.facing = dx > 0 ? 3 : dx < 0 ? 1 : dy > 0 ? 2 : 0;
      this.emit({ type: 'move', uid: u.uid, path, facing: u.facing, script: true });
      for (const sw of swaps) this.emit({ type: 'move', uid: sw.t.uid, path: [sw.to], facing: sw.t.facing, script: true });
    }
    const left = c.route.length - 1 - this.cartAt;
    if (who === 'ours') {
      if (moved) this.emit({ type: 'status', uid: u.uid, text: `推進 ${moved} 格` });
      if (blocker) this.emit({ type: 'message', text: `${blocker.name}擋在囚車前面，車推不動了！` });
      else if (moved && left > 0) this.emit({ type: 'message', text: `好漢們推著囚車往前走了 ${moved} 格，還有 ${left} 格。` });
    } else {
      if (moved) {
        this.emit({ type: 'status', uid: u.uid, text: `被拉回 ${moved} 格` });
        this.emit({ type: 'message', text: `官兵把囚車往回拉了 ${moved} 格，還有 ${left} 格。` });
      }
    }
    if (this.cartAt >= c.route.length - 1) {
      this.flags.add(c.flag);
      this.runCondBlocks();
    }
  },
};
