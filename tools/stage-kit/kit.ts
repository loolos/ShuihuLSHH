// 关卡生成工具（可维护性改进第 2 条，负责人 2026-11-29）：用 TypeScript 写关卡生成脚本时用的公共积木。
// 地图通行、寻路直接用游戏自己的 Board（src/rules/board.ts），所以「能不能站」「走不走得到」和游戏里一模一样。
// 用法见同目录 README.md，示例 example.ts。写出来的是普通关卡 JSON（packs/<包>/stages/<关卡>.json），游戏运行时不读这里。
import fs from 'node:fs';
import path from 'node:path';
import type { Board, Cell } from '../../src/rules/board.ts';
import { facingTowards } from '../../src/rules/unit.ts';
import { expandScript, stageBoard } from '../../src/packs/build.ts';
import { useDiskCustomMaps } from '../../src/packs/custom-maps-node.ts';
import type { PackBlockJson, PackOpJson, PackStageJson, PackTrigger, PackUnitJson } from '../../src/packs/types.ts';
import type { FileSource } from '../../src/rules/load.ts';
import { DATA, NodeFiles } from '../sim-lib.ts';

/** AI 模式的名字（src/rules/ai.ts 的 planAi；关卡 JSON 里仍写数字） */
export const AI = {
  /** 原版默认：找最近的打 */
  default: 0,
  /** 追击 target，只认目标 */
  chase: 1,
  /** 迎击：警戒半径内有敌人才出动 */
  intercept: 2,
  /** 固守：只打「移动 + 射程」内的，打不到不动 */
  hold: 3,
  /** 跟随 target，不打人 */
  follow: 5,
  /** 原地不动（剧情演员） */
  still: 8,
  /** 驻守：只从原位打射程内的 */
  guard: 11,
  /** 巡逻（潜行关，配 patrol） */
  patrol: 13,
  /** 逃跑 */
  flee: 14,
  /** 保镖：跟着 target，target 身边有敌人就出手 */
  bodyguard: 15,
  /** 直扑 target，顺路就打 */
  rush: 16,
} as const;

/** 朝向：0 = −y，1 = −x，2 = +y，3 = +x（屏幕上 −x 在左上、−y 在右上） */
export type Facing = 0 | 1 | 2 | 3;
type XY = [number, number];
const STEP: Record<Facing, XY> = { 0: [0, -1], 1: [-1, 0], 2: [0, 1], 3: [1, 0] };

export interface UnitOpts extends Partial<Omit<PackUnitJson, 'id' | 'class' | 'side' | 'x' | 'y'>> {
  /** 朝向：写数字，或写一个格子 / 单位 id，朝着它 */
  face?: Facing | XY | string;
  /** 一定站在这一格（不能站就报错）；不写时挪到最近的空格 */
  exact?: boolean;
}

/** 阵型里的一种兵：职业、人数，其余字段照抄到每个人身上（name、levelOffset、items……） */
export interface Troop extends Partial<Omit<PackUnitJson, 'id' | 'class' | 'side' | 'x' | 'y'>> {
  cls: number | string;
  n: number;
}

export interface FormationOpts extends Partial<Omit<PackUnitJson, 'id' | 'class' | 'side' | 'x' | 'y'>> {
  /** 单位 id 前缀，人按 前缀1、前缀2… 编号；同时当标签（剧本里写 "@前缀" 点整组） */
  prefix: string;
  side: PackUnitJson['side'];
  /** 阵型中心（前排正中） */
  at: XY;
  /** 面朝哪里：格子或单位 id（决定前后排方向） */
  face: XY | string;
  /** 前排（步兵） */
  front?: Troop;
  /** 后排（弓手），在前排身后一格 */
  back?: Troop;
  /** 第三排，在后排身后 */
  rear?: Troop;
  /** 两翼（骑兵），分在前排两头外侧、往前探一格 */
  flanks?: Troop;
  /** 同排两人之间隔几格（默认 1 = 挨着） */
  spacing?: number;
}

export interface WaveOpts extends FormationOpts {
  /** 第几回合登场；写 [从, 到] 时区间里第一次条件满足的那回合登场 */
  turn: number | [number, number];
  enemyPhase?: boolean;
  if?: string | string[];
  unless?: string | string[];
  /** 登场前的旁白 */
  narrate?: string;
  /** 镜头先移到这组的第一个人 */
  focus?: boolean;
  /** 登场以后再执行的指令 */
  then?: PackOpJson[];
}

export interface Problem {
  kind: 'unreachable' | 'blocked' | 'overlap' | 'duplicate' | 'script';
  text: string;
}

let filesCache: FileSource | undefined;
const gameFiles = () => (filesCache ??= (useDiskCustomMaps(), new NodeFiles(DATA)));

export class StageKit {
  readonly stage: PackStageJson;
  readonly board: Board;
  /** 有人站（或预留）的格子："x,y" */
  private taken = new Set<string>();

  constructor(head: Omit<PackStageJson, 'units' | 'script'> & Partial<Pick<PackStageJson, 'units' | 'script'>>, files: FileSource = gameFiles()) {
    this.stage = { ...head, units: head.units ?? [], script: head.script ?? [] } as PackStageJson;
    this.board = stageBoard(files, this.stage);
    for (const u of this.stage.units) if (!u.hidden) this.taken.add(`${u.x},${u.y}`);
  }

  get units() { return this.stage.units; }
  get script() { return this.stage.script; }

  // ───────── 格子 ─────────

  /** 能走、能站（不算有没有人） */
  passable(x: number, y: number): boolean {
    return this.board.inBounds(x, y) && this.board.passable(x, y);
  }

  /** 能站且没人 */
  free(x: number, y: number): boolean {
    return this.passable(x, y) && !this.taken.has(`${x},${y}`);
  }

  /** 最近的空格：从 (x, y) 沿能走的格子往外找（不会隔墙跳过去）；(x, y) 本身不能走时先找最近能走的格子。找不到报错 */
  snap(x: number, y: number, maxSteps = 12): XY {
    let start: XY = [x, y];
    if (!this.passable(x, y)) {
      // 起点在墙里：按直线距离找最近能走的格子当起点
      let best: XY | undefined, bd = Infinity;
      for (let yy = Math.max(0, y - maxSteps); yy <= Math.min(this.board.height - 1, y + maxSteps); yy++)
        for (let xx = Math.max(0, x - maxSteps); xx <= Math.min(this.board.width - 1, x + maxSteps); xx++) {
          const d = Math.abs(xx - x) + Math.abs(yy - y);
          if (d < bd && this.passable(xx, yy)) (best = [xx, yy]), (bd = d);
        }
      if (!best) throw new Error(`${this.stage.id}: (${x},${y}) 附近 ${maxSteps} 格内没有能站的格子`);
      start = best;
    }
    const seen = new Set([`${start[0]},${start[1]}`]);
    let frontier: XY[] = [start];
    for (let r = 0; r <= maxSteps && frontier.length; r++) {
      // 同一圈里挑直线离原点最近的，免得总往一个方向偏
      const hit = frontier.filter(([a, b]) => this.free(a, b)).sort((p, q) => Math.hypot(p[0] - x, p[1] - y) - Math.hypot(q[0] - x, q[1] - y))[0];
      if (hit) return hit;
      const next: XY[] = [];
      for (const [a, b] of frontier)
        for (const [dx, dy] of Object.values(STEP)) {
          const k = `${a + dx},${b + dy}`;
          if (!seen.has(k) && this.passable(a + dx, b + dy)) (seen.add(k), next.push([a + dx, b + dy]));
        }
      frontier = next;
    }
    throw new Error(`${this.stage.id}: (${x},${y}) 附近 ${maxSteps} 步内没有空格`);
  }

  /** 单位 id 或格子 → 格子 */
  cellOf(t: XY | string): XY {
    if (typeof t !== 'string') return t;
    const u = this.stage.units.find((v) => v.id === t);
    if (!u) throw new Error(`${this.stage.id}: 没有单位 ${t}`);
    return [u.x, u.y];
  }

  /** 从 from 朝向 to 的朝向 */
  toward(from: XY, to: XY | string): Facing {
    const [x, y] = this.cellOf(to);
    return facingTowards({ x: from[0], y: from[1] }, { x, y }) as Facing;
  }

  /** 文字地图：'.' 能走、'#' 不能走、'@' 已有人（隐藏的增援也算），行首是 y，看坐标用 */
  ascii(): string {
    const rows: string[] = [];
    for (let y = 0; y < this.board.height; y++) {
      let r = '';
      for (let x = 0; x < this.board.width; x++) r += this.taken.has(`${x},${y}`) ? '@' : this.passable(x, y) ? '.' : '#';
      rows.push(`${String(y).padStart(3)} ${r}`);
    }
    return rows.join('\n');
  }

  // ───────── 单位 ─────────

  /** 加一个人：默认挪到最近的空格；隐藏的人（hidden）也占格，免得登场时和别人重叠 */
  unit(id: string, cls: number | string, side: PackUnitJson['side'], x: number, y: number, opts: UnitOpts = {}): string {
    if (this.stage.units.some((u) => u.id === id)) throw new Error(`${this.stage.id}: 单位 id ${id} 重复`);
    const { face, exact, ...rest } = opts;
    let at: XY = [x, y];
    if (exact) {
      if (!this.passable(x, y)) throw new Error(`${this.stage.id}: ${id} 站的 (${x},${y}) 不能走`);
    } else at = this.snap(x, y);
    this.taken.add(`${at[0]},${at[1]}`);
    const facing = face === undefined ? 2 : typeof face === 'number' ? face : this.toward(at, face);
    this.stage.units.push({ id, class: cls, side, x: at[0], y: at[1], level: 30, facing, ...rest } as PackUnitJson);
    return id;
  }

  player(id: string, cls: number | string, x: number, y: number, opts: UnitOpts = {}) { return this.unit(id, cls, 'player', x, y, opts); }
  ally(id: string, cls: number | string, x: number, y: number, opts: UnitOpts = {}) { return this.unit(id, cls, 'ally', x, y, opts); }
  enemy(id: string, cls: number | string, x: number, y: number, opts: UnitOpts = {}) { return this.unit(id, cls, 'enemy', x, y, opts); }

  /**
   * 摆一个阵（负责人 2026-11-20：敌人成组摆，6–8 人、2–3 排，步兵在前、弓手在后、骑兵在两翼）。
   * 前排以 at 为中心横着排开（和朝向垂直），后排在身后一格，两翼在前排两头外侧往前探一格。每格挪到最近的空格。
   * 返回所有人的 id；每人带标签 prefix（剧本里 "@prefix" 点整组）。
   */
  formation(o: FormationOpts): string[] {
    const { prefix, side, at, face, front, back, rear, flanks, spacing = 1, ...common } = o;
    const dir = this.toward(at, face);
    const [fx, fy] = STEP[dir];
    const [lx, ly] = [-fy, fx]; // 横向
    const ids: string[] = [];
    let n = 0;
    const put = (t: Troop, cells: XY[]) => {
      const { cls, n: _n, ...extra } = t;
      for (const [x, y] of cells) {
        const id = `${prefix}${++n}`;
        this.unit(id, cls, side, x, y, { ...common, ...extra, face: dir, tags: [...(common.tags ?? []), ...(extra.tags ?? []), prefix] });
        ids.push(id);
      }
    };
    const row = (count: number, back: number): XY[] =>
      Array.from({ length: count }, (_, i) => {
        const off = (i - (count - 1) / 2) * spacing;
        const s = Math.round(off);
        return [at[0] + lx * s - fx * back, at[1] + ly * s - fy * back] as XY;
      });
    if (front) put(front, row(front.n, 0));
    if (flanks) {
      const half = Math.ceil(((front?.n ?? 1) - 1) / 2 * spacing) + spacing;
      put(flanks, Array.from({ length: flanks.n }, (_, i) => {
        const sideSign = i % 2 ? 1 : -1;
        const out = half + Math.floor(i / 2) * spacing;
        return [at[0] + lx * sideSign * out + fx, at[1] + ly * sideSign * out + fy] as XY;
      }));
    }
    if (back) put(back, row(back.n, 1));
    if (rear) put(rear, row(rear.n, 2));
    return ids;
  }

  /** 增援：先摆好（隐藏），到时候登场。返回 id */
  wave(o: WaveOpts): string[] {
    const { turn, enemyPhase, if: iff, unless, narrate, focus, then, ...f } = o;
    const ids = this.formation({ ...f, hidden: true });
    const ops: PackOpJson[] = [];
    if (narrate) ops.push(['narrate', narrate]);
    if (focus) ops.push(['focus', ids[0]]);
    ops.push(['appear', `@${f.prefix}`], ...(then ?? []));
    this.block({ turn, ...(enemyPhase ? { enemyPhase } : {}) }, ops, { if: iff, unless });
    return ids;
  }

  /** 亲兵：在 leader 身边围一圈，AI 保镖（跟着他，他身边有敌人就出手） */
  bodyguard(leader: string, t: Troop & { prefix: string; side?: PackUnitJson['side']; ai?: number }): string[] {
    const { prefix, side, ai = AI.bodyguard, ...troop } = t;
    const l = this.stage.units.find((u) => u.id === leader);
    if (!l) throw new Error(`${this.stage.id}: 没有单位 ${leader}`);
    const ring: XY[] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1], [2, 0], [-2, 0], [0, 2], [0, -2]];
    const { cls, n, ...extra } = troop;
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const [dx, dy] = ring[i % ring.length];
      ids.push(this.unit(`${prefix}${i + 1}`, cls, side ?? l.side, l.x + dx, l.y + dy, {
        face: l.facing as Facing, ai, target: leader, ...(l.hidden ? { hidden: true } : {}), ...extra, tags: [...(extra.tags ?? []), prefix],
      }));
    }
    return ids;
  }

  // ───────── 剧本 ─────────

  /** 加一个剧本区块 */
  block(on: PackTrigger, ops: PackOpJson[], opts: { if?: string | string[]; unless?: string | string[]; repeat?: boolean } = {}): PackBlockJson {
    const b: PackBlockJson = { on, ...(opts.if !== undefined ? { if: opts.if } : {}), ...(opts.unless !== undefined ? { unless: opts.unless } : {}), ...(opts.repeat ? { repeat: true } : {}), do: ops };
    this.stage.script.push(b);
    return b;
  }

  /** 过场站位：每人走到一格（被占了或走不到就走到最近的空格），都走完再转向（朝向 0–3 或朝着某人） */
  staging(moves: [who: string, x: number, y: number, face?: Facing | string][]): PackOpJson[] {
    const ops: PackOpJson[] = [];
    for (const [who, x, y] of moves) ops.push(['move', who, x, y, { nearest: true }]);
    for (const [who, , , face] of moves) if (face !== undefined) ops.push(['face', who, face]);
    return ops;
  }

  // ───────── 检查与输出 ─────────

  /**
   * 写出前的检查（和 tests/stage-lint.test.ts 查的是同一类问题，但在生成时就能看到）：
   * 站位能走、不重叠、id 不重复；每个敌人（含隐藏增援，按它自己的格子算）走得到开场的我方或友军（可以游水）。
   * unreachableOk：有意走不到的单位 id（望楼上的弓手之类）
   */
  check(unreachableOk: string[] = []): Problem[] {
    const out: Problem[] = [];
    const seen = new Map<string, string>();
    const ids = new Set<string>();
    for (const u of this.stage.units) {
      if (ids.has(u.id)) out.push({ kind: 'duplicate', text: `单位 id ${u.id} 重复` });
      ids.add(u.id);
      if (u.offstage) continue;
      if (!this.passable(u.x, u.y)) out.push({ kind: 'blocked', text: `${u.id} 站的 (${u.x},${u.y}) 不能走` });
      const k = `${u.x},${u.y}`;
      if (seen.has(k)) out.push({ kind: 'overlap', text: `${u.id} 和 ${seen.get(k)} 都站在 (${k})` });
      else seen.set(k, u.id);
    }
    const ours = this.stage.units.filter((u) => u.side !== 'enemy' && !u.hidden && !u.offstage).map((u) => ({ x: u.x, y: u.y }));
    const field = this.board.distanceField(ours, undefined, true);
    for (const u of this.stage.units)
      if (u.side === 'enemy' && !u.offstage && !unreachableOk.includes(u.id) && field[u.y * this.board.width + u.x] === Infinity)
        out.push({ kind: 'unreachable', text: `${u.id}（${u.name ?? u.class}）在 (${u.x},${u.y}) 走不到我方` });
    try { expandScript(this.stage); } catch (e) { out.push({ kind: 'script', text: String((e as Error).message) }); }
    return out;
  }

  /** 检查（有问题就报错）后写到 packs/<包>/stages/<id>.json；返回写到的路径 */
  save(opts: { pack?: string; dir?: string; unreachableOk?: string[]; force?: boolean } = {}): string {
    const problems = this.check(opts.unreachableOk);
    if (problems.length && !opts.force) throw new Error(`${this.stage.id} 有问题：\n${problems.map((p) => `  [${p.kind}] ${p.text}`).join('\n')}`);
    const dir = opts.dir ?? path.resolve(import.meta.dirname, '../../packs', opts.pack ?? 'mainline', 'stages');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${this.stage.id}.json`);
    fs.writeFileSync(file, JSON.stringify(this.stage, null, 1) + '\n');
    return file;
  }
}

// 剧本指令的小帮手（写起来短一点，内容和直接写数组一样）
export const say = (who: string, text: string): PackOpJson => ['say', who, text];
export const narrate = (text: string): PackOpJson => ['narrate', text];
export const flag = (name: string): PackOpJson => ['flag', name];
export const setAi = (who: string, mode: number): PackOpJson => ['setAi', who, mode];
export const focus = (who: string): PackOpJson => ['focus', who];
export const victory = (text: string): PackOpJson => ['victory', text];
export const defeat = (text: string): PackOpJson => ['defeat', text];
export type { Cell };
