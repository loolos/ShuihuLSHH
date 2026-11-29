// 剧本压缩（§15.2「剧本简写」），两步，都用 expandScript 展开回去核对，核对不过的不改：
// 1. 一条区块里连着对一组人做同一件事（["appear", "k1"]、["appear", "k2"]…），而这组人正好是 id 为「前缀 + 数字」的全部单位（按 units 的先后），
//    就给这些单位加标签 tags: [前缀]，几条并成一条 ["appear", "@前缀"]。展开后必须和原来一字不差。
// 2. 把「只差回合号、回合连着」的一串区块并成一个 on.turn: [从, 到] + repeat: true 的区块。
//    展开后核对：同一回合里会一起执行的区块先后不变、其他区块先后不变，核对不过的那一串不并。
// 用法：node --experimental-transform-types tools/compact-script.ts [--write] [包/关卡 ...]   不写关卡 = 全部扩展包关卡；不加 --write 只打印能省多少
import fs from 'node:fs';
import path from 'node:path';
import { expandScript } from '../src/packs/build.ts';
import type { PackBlockJson, PackStageJson } from '../src/packs/types.ts';
import { PACKS_DIR, packIds } from '../src/packs/source-node.ts';

const LINE_ID = /^#\d+$/;

/** 回合触发（单个回合号）的区块：返回回合号，否则 undefined */
const turnOf = (b: PackBlockJson): number | undefined => (typeof b.on === 'object' && 'turn' in b.on && typeof b.on.turn === 'number' && !b.repeat ? b.on.turn : undefined);

/** 去掉回合号和多语言编号以后的样子：一样就算同一段剧本 */
function keyOf(b: PackBlockJson): string {
  const strip = (n: unknown): unknown =>
    Array.isArray(n) ? n.filter((x, i) => !(i === n.length - 1 && i > 0 && typeof x === 'string' && LINE_ID.test(x))).map(strip) : n && typeof n === 'object' ? Object.fromEntries(Object.entries(n).map(([k, v]) => [k, strip(v)])) : n;
  const { on, ...rest } = b;
  const { turn: _t, ...onRest } = on as { turn: number };
  return JSON.stringify(strip({ ...rest, on: onRest }));
}

/** 两个区块会不会在同一时刻一起执行：都是回合触发就看回合号，有一个不是就算会（保守） */
const coFire = (a: PackBlockJson, b: PackBlockJson) => {
  const ta = turnOf(a) ?? rangeOf(a), tb = turnOf(b) ?? rangeOf(b);
  if (ta === undefined || tb === undefined) return true;
  const [a0, a1] = typeof ta === 'number' ? [ta, ta] : ta;
  const [b0, b1] = typeof tb === 'number' ? [tb, tb] : tb;
  return a0 <= b1 && b0 <= a1;
};
const rangeOf = (b: PackBlockJson): [number, number] | undefined => (typeof b.on === 'object' && 'turn' in b.on && Array.isArray(b.on.turn) ? b.on.turn : undefined);

/** 展开后的剧本里，会一起执行的每一对区块先后都和原来一样 */
function sameOrder(before: PackBlockJson[], after: PackBlockJson[]): boolean {
  if (before.length !== after.length) return false;
  const sig = (b: PackBlockJson) => `${turnOf(b) ?? 'x'}|${keyOf(b)}`;
  // 每个区块按（回合，内容）找到展开后的位置；同样的区块按出现先后对应
  const slots = new Map<string, number[]>();
  after.forEach((b, i) => slots.set(sig(b), [...(slots.get(sig(b)) ?? []), i]));
  const pos = before.map((b) => slots.get(sig(b))?.shift());
  if (pos.some((p) => p === undefined)) return false;
  for (let i = 0; i < before.length; i++)
    for (let j = i + 1; j < before.length; j++) if (coFire(before[i], before[j]) && pos[i]! > pos[j]!) return false;
  return true;
}

const NUMBERED = /^(.*[^\d])(\d+)$/;

/** 第 1 步：给「前缀 + 数字」的整组单位加标签，连着的同样指令并成一条 "@前缀" */
export function tagRuns(stage: PackStageJson): PackStageJson {
  const groups = new Map<string, string[]>();
  for (const u of stage.units) {
    const m = NUMBERED.exec(u.id);
    if (m) groups.set(m[1], [...(groups.get(m[1]) ?? []), u.id]);
  }
  const taken = new Set(stage.units.flatMap((u) => u.tags ?? []));
  const used = new Set<string>();
  const sameRest = (a: unknown[], b: unknown[]) => a[0] === b[0] && JSON.stringify(a.slice(2)) === JSON.stringify(b.slice(2));
  const script = stage.script.map((b) => {
    const ops: PackBlockJson['do'] = [];
    for (let i = 0; i < b.do.length; ) {
      const m = typeof b.do[i][1] === 'string' ? NUMBERED.exec(b.do[i][1] as string) : null;
      const g = m && !taken.has(m[1]) ? groups.get(m[1]) : undefined;
      if (g && g.length >= 3 && g.every((id, k) => b.do[i + k]?.[1] === id && sameRest(b.do[i + k], b.do[i]))) {
        ops.push([b.do[i][0], `@${m![1]}`, ...b.do[i].slice(2)]);
        used.add(m![1]);
        i += g.length;
      } else ops.push(b.do[i++]);
    }
    return ops.length === b.do.length ? b : { ...b, do: ops };
  });
  if (!used.size) return stage;
  const units = stage.units.map((u) => {
    const m = NUMBERED.exec(u.id);
    return m && used.has(m[1]) ? { ...u, tags: [...(u.tags ?? []), m[1]] } : u;
  });
  const out = { ...stage, units, script };
  return JSON.stringify(expandScript(out)) === JSON.stringify(expandScript(stage)) ? out : stage;
}

/** 第 2 步：合并只差回合号的区块 */
export function compact(stage: PackStageJson): PackBlockJson[] {
  const script = stage.script;
  // 1. 找链：同内容、回合连着；中间夹着非回合触发的区块就断开（它可能和链上任何一份一起执行）
  const chainOf = new Array<number>(script.length).fill(-1);
  const chains: number[][] = [];
  const open = new Map<string, number>(); // 内容 → 链号
  script.forEach((b, i) => {
    const t = turnOf(b);
    if (t === undefined) return void open.clear();
    const k = keyOf(b);
    const c = open.get(k);
    if (c !== undefined && turnOf(script[chains[c].at(-1)!]) === t - 1) {
      chains[c].push(i);
      chainOf[i] = c;
    } else {
      chains.push([i]);
      chainOf[i] = chains.length - 1;
      open.set(k, chains.length - 1);
    }
  });
  // 2. 一串一串试着并，核对不过就不并（长的先试）
  const merged = new Set<number>();
  const build = (use: Set<number>) => {
    // 条目：并掉的链算一个，其余每个区块一个；按约束排先后（会一起执行的保持原来先后），同等时按原来最早的位置
    const item = (i: number) => (chainOf[i] >= 0 && use.has(chainOf[i]) ? `c${chainOf[i]}` : `b${i}`);
    const first = new Map<string, number>();
    script.forEach((_, i) => { if (!first.has(item(i))) first.set(item(i), i); });
    const edges = new Map<string, Set<string>>();
    const indeg = new Map<string, number>([...first.keys()].map((k) => [k, 0]));
    for (let i = 0; i < script.length; i++)
      for (let j = i + 1; j < script.length; j++) {
        const a = item(i), b = item(j);
        if (a === b || !coFire(script[i], script[j])) continue;
        if (!edges.has(a)) edges.set(a, new Set());
        if (!edges.get(a)!.has(b)) { edges.get(a)!.add(b); indeg.set(b, indeg.get(b)! + 1); }
      }
    const ready = [...indeg].filter(([, d]) => d === 0).map(([k]) => k);
    const order: string[] = [];
    while (ready.length) {
      ready.sort((x, y) => first.get(x)! - first.get(y)!);
      const k = ready.shift()!;
      order.push(k);
      for (const n of edges.get(k) ?? []) { indeg.set(n, indeg.get(n)! - 1); if (indeg.get(n) === 0) ready.push(n); }
    }
    if (order.length !== first.size) return undefined; // 有环
    return order.map((k): PackBlockJson => {
      const b = script[first.get(k)!];
      if (k.startsWith('b')) return b;
      const c = chains[Number(k.slice(1))];
      return { ...b, on: { ...(b.on as object), turn: [turnOf(script[c[0]])!, turnOf(script[c.at(-1)!])!] } as PackBlockJson['on'], repeat: true };
    });
  };
  const candidates = chains.map((c, i) => [c.length, i] as const).filter(([n]) => n > 1).sort((a, b) => b[0] - a[0]);
  const original = expandScript(stage);
  for (const [, c] of candidates) {
    const trial = new Set([...merged, c]);
    const out = build(trial);
    if (out && sameOrder(original, expandScript({ ...stage, script: out }))) merged.add(c);
  }
  return build(merged)!;
}

const args = process.argv.slice(2);
const write = args.includes('--write');
const wanted = args.filter((a) => !a.startsWith('--'));
let before = 0, after = 0;
for (const pack of packIds()) {
  const dir = path.join(PACKS_DIR, pack, 'stages');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const ref = `${pack}/${f.slice(0, -5)}`;
    if (wanted.length && !wanted.includes(ref)) continue;
    const file = path.join(dir, f);
    const text = fs.readFileSync(file, 'utf8');
    const orig = JSON.parse(text) as PackStageJson;
    const ops = (s: PackStageJson) => s.script.reduce((n, b) => n + b.do.length, 0);
    const tagged = tagRuns(orig);
    const script = compact(tagged);
    const stage = { ...tagged, script };
    before += ops(orig);
    after += ops(stage);
    if (stage === orig || (tagged === orig && script.length === orig.script.length)) continue;
    console.log(`${ref}: ${orig.script.length} → ${script.length} 个区块，${ops(orig)} → ${ops(stage)} 条指令`);
    if (!write) continue;
    const indent = /^\{\n( +)"/.exec(text)?.[1].length ?? 2;
    fs.writeFileSync(file, JSON.stringify(stage, null, indent) + (text.endsWith('\n') ? '\n' : ''));
  }
}
console.log(`合计 ${before} → ${after} 条指令${write ? '（已写回）' : '（加 --write 写回）'}`);
