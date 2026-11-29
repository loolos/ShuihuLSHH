// Battle 的一部分：路障与陷阱：剧本 trap、给好汉让路时打开路障。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import type { Battle } from './battle.ts';
import type { PasOp } from '../formats/pas.ts';
import { key, type Cell } from './board.ts';
import { facingTowards, type Unit } from './unit.ts';

export const trapsMethods = {
  /** 127 + reach【新】（盘陀路石秀带路，负责人 2026-11-23）：一处一处拽开 trap 设下的路障，直到原来能走的每一格路都通得到 goal；只开需要的 */
  openTrapsToward(this: Battle, goal: Cell) {
    const W = this.board.width;
    const closed = () => this.trapSeals.map((c) => c.y * W + c.x).filter((i) => !this.unsealed.has(i) && this.board.blocked[i]);
    // 连在一起的路障格算一处
    const pieces: number[][] = [];
    for (const i of closed()) {
      const p = pieces.find((q) => q.some((j) => Math.abs((j % W) - (i % W)) + Math.abs(Math.floor(j / W) - Math.floor(i / W)) === 1));
      if (p) p.push(i); else pieces.push([i]);
    }
    const all = pieces.flat();
    for (const i of all) this.board.blocked[i] = 0;
    const want = this.board.distanceField([goal]);
    for (const i of all) this.board.blocked[i] = 1;
    const opened: Cell[] = [];
    for (let guard = 0; guard < pieces.length; guard++) {
      const f = this.board.distanceField([goal]);
      const shut = new Set(all.filter((i) => this.board.blocked[i]));
      if (want.every((d, i) => !Number.isFinite(d) || shut.has(i) || Number.isFinite(f[i]))) break;
      const nb = (i: number) => [i - 1, i + 1, i - W, i + W];
      const p = pieces.find((q) => this.board.blocked[q[0]] && q.some((i) => nb(i).some((j) => Number.isFinite(f[j]))) && q.some((i) => nb(i).some((j) => !shut.has(j) && Number.isFinite(want[j]) && !Number.isFinite(f[j]))));
      if (!p) break;
      for (const i of p) { this.board.blocked[i] = 0; this.unsealed.add(i); opened.push({ x: i % W, y: Math.floor(i / W) }); }
    }
    if (opened.length) this.emit({ type: 'unseal', cells: opened });
  },

  /** 指令 129：就近摆路障、放伏兵（盘陀路）【新】 */
  trap(this: Battle, a: NonNullable<PasOp['args']>) {
    const W = this.board.width;
    const heroes = this.units.filter((u) => u.side === 'player' && u.present && u.alive && !this.spectators.has(u.uid));
    if (!heroes.length) return;
    const dHero = this.board.distanceField(heroes.map((u) => ({ x: u.x, y: u.y })));
    const taken = this.occupied();
    const sealedNow = new Set([...this.sealed, ...this.trapSeals].map((c) => c.y * W + c.x).filter((i) => !this.unsealed.has(i)));
    const sites = (a.sites ?? [])
      .filter((s) => !(s.tag && a.exclude?.includes(s.tag)))
      .filter((s) => s.cells.every((c) => this.board.inBounds(c.x, c.y) && !sealedNow.has(c.y * W + c.x) && !taken.has(key(c.x, c.y))))
      .map((s) => ({ s, d: Math.min(...s.cells.map((c) => dHero[c.y * W + c.x])) }))
      .filter((o) => Number.isFinite(o.d) && o.d >= (a.min ?? 2))
      .sort((p, q) => p.d - q.d);
    const groupUnits = (a.groups ?? []).map((g) => this.unit(this.groups.get(g) ?? -1)).filter((u): u is Unit => !!u && u.alive && !u.present);
    // 一次设几处时，尽量各找不同的好汉（分散的几波人各挨一处），找不够再照远近补
    const heroField = new Map(heroes.map((h) => [h.uid, this.board.distanceField([{ x: h.x, y: h.y }])]));
    const nearestHero = (st: (typeof sites)[number]['s']) => heroes.reduce((b, h) => {
      const dd = (v: Unit) => Math.min(...st.cells.map((c) => heroField.get(v.uid)![c.y * W + c.x]));
      return dd(h) < dd(b) ? h : b;
    });
    const want = a.count ?? 1;
    const chosen: typeof sites = [];
    const hit: Unit[] = [];
    // reach：连同已挑的几处一起堵上以后，每个好汉都还走得到 reach 这一格才挑
    const keeps = (o: (typeof sites)[number]) => {
      if (!a.reach) return true;
      // 不光好汉站的格子：原来通得到出口的每一格路，堵上以后也都要还通得到（负责人 2026-11-23：所有的路都至少能到出口）
      const cells = [...chosen, o].flatMap((v) => v.s.cells).map((c) => c.y * W + c.x).filter((i) => !this.board.blocked[i]);
      const before = this.board.distanceField([a.reach]);
      for (const i of cells) this.board.blocked[i] = 1;
      const f = this.board.distanceField([a.reach]);
      for (const i of cells) this.board.blocked[i] = 0;
      const shut = new Set(cells);
      return before.every((d, i) => !Number.isFinite(d) || shut.has(i) || Number.isFinite(f[i])) && heroes.every((h) => Number.isFinite(f[h.y * W + h.x]));
    };
    for (const o of sites) {
      if (chosen.length >= want) break;
      if (!keeps(o)) continue;
      const h = nearestHero(o.s);
      if (hit.some((v) => Math.abs(v.x - h.x) + Math.abs(v.y - h.y) <= 4)) continue;
      chosen.push(o);
      hit.push(h);
    }
    for (const o of sites) if (chosen.length < want && !chosen.includes(o) && keeps(o)) chosen.push(o);
    for (const [k, { s, d }] of chosen.entries()) {
      const tile = s.tile ?? a.tile;
      for (const c of s.cells) {
        const i = c.y * W + c.x;
        this.unsealed.delete(i);
        this.board.blocked[i] = 1;
        this.trapSeals = this.trapSeals.filter((t) => t.x !== c.x || t.y !== c.y);
        this.trapSeals.push({ x: c.x, y: c.y, ...(tile !== undefined ? { tile } : {}) });
      }
      this.emit({ type: 'seal', cells: s.cells.map((c) => ({ x: c.x, y: c.y })), ...(tile !== undefined ? { tile } : {}) });
      // 伏兵：分到这处的人前后包抄离路障最近的好汉（负责人 2026-11-23：别挤在一处，从前后围上来）。
      // 以那人为中心，走 3–6 步的空格里取两个落点：一个靠路障（前），一个离前点最远（后）；人马交替分到两边。
      const mine = groupUnits.filter((_, n) => n % chosen.length === k);
      if (!mine.length) continue;
      const fromSite = this.board.distanceField(s.cells.map((c) => ({ x: c.x, y: c.y })));
      const target = heroes.reduce((b, v) => (fromSite[v.y * W + v.x] < fromSite[b.y * W + b.x] ? v : b));
      const fromT = this.board.distanceField([{ x: target.x, y: target.y }]);
      const occ = this.occupied();
      // 落点不够（好汉被路障关在小块地方）就放宽距离，最后退到贴身
      let near: Cell[] = [];
      for (const [lo, hi, gap] of [[3, 6, 2], [3, 9, 2], [2, 12, 1], [1, 99, 1]]) {
        near = [];
        for (let y = 0; y < this.board.height; y++)
          for (let x = 0; x < W; x++) {
            const i = y * W + x;
            if (!this.board.passable(x, y) || occ.has(key(x, y)) || !(fromT[i] >= lo && fromT[i] <= hi) || !(dHero[i] >= gap)) continue;
            near.push({ x, y });
          }
        if (near.length >= mine.length) break;
      }
      if (!near.length) continue;
      const front = near.reduce((b, c) => (fromSite[c.y * W + c.x] < fromSite[b.y * W + b.x] ? c : b));
      const far = (c: Cell) => (c.x - front.x) ** 2 + (c.y - front.y) ** 2;
      const back = near.reduce((b, c) => (far(c) > far(b) ? c : b));
      const used = new Set<string>();
      const pick = (anchor: Cell) => {
        const c = near.filter((v) => !used.has(key(v.x, v.y))).sort((p, q) => Math.abs(p.x - anchor.x) + Math.abs(p.y - anchor.y) - (Math.abs(q.x - anchor.x) + Math.abs(q.y - anchor.y)) || fromT[q.y * W + q.x] - fromT[p.y * W + p.x])[0];
        if (c) used.add(key(c.x, c.y));
        return c;
      };
      // scatter：一个个散开站，每人挑离已站好的人最远的格子（开场第一波，负责人 2026-11-23：尽量分散）
      const spread = (): Cell | undefined => {
        const placed = near.filter((v) => used.has(key(v.x, v.y)));
        if (!placed.length) return pick(front);
        const gap = (c: Cell) => Math.min(...placed.map((v) => Math.abs(v.x - c.x) + Math.abs(v.y - c.y)));
        const c = near.filter((v) => !used.has(key(v.x, v.y))).sort((p, q) => gap(q) - gap(p))[0];
        if (c) used.add(key(c.x, c.y));
        return c;
      };
      for (const [n, u] of mine.entries()) {
        const c = a.scatter ? spread() : pick(n % 2 === 0 ? front : back);
        if (!c) break;
        u.x = c.x;
        u.y = c.y;
        this.ambushers.delete(u.uid);
        this.appear(u);
        const h = heroes.reduce((b, v) => (Math.abs(v.x - u.x) + Math.abs(v.y - u.y) < Math.abs(b.x - u.x) + Math.abs(b.y - u.y) ? v : b));
        u.facing = facingTowards(u, h);
      }
    }
  },
};
