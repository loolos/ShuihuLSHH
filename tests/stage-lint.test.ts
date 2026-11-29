// 每关自动体检（可维护性改进第 3 条，负责人 2026-11-29）：所有扩展包关卡都过一遍，新关卡放进 stages/ 就自动受检，不用往测试里登记。
// 只查写错了不会马上报错、但会让关卡悄悄出毛病的地方；某一关的玩法细节仍写在各自的测试里。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/rules/battle.ts';
import { buildT2S, loadGameData } from '../src/rules/load.ts';
import { compileStage, expandScript, stageKind } from '../src/packs/build.ts';
import { packIds, readPackDir } from '../src/packs/source-node.ts';
import type { PackStageJson } from '../src/packs/types.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';

const list = (v: unknown): string[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v.map(String) : [String(v)]);

/** 剧本判断过的标志：区块的 if / unless、{ flag } 触发、goals 的 if / unless */
function flagsRead(s: PackStageJson): Set<string> {
  const out = new Set<string>();
  for (const b of s.script) {
    for (const f of [...list(b.if), ...list(b.unless)]) out.add(f);
    if (b.on && typeof b.on === 'object' && 'flag' in b.on) out.add(String(b.on.flag));
  }
  for (const g of s.goals ?? []) for (const f of [...list(g.if), ...list(g.unless)]) out.add(f);
  return out;
}

/** 能设上标志的地方：["flag", 名字]、choice 的选项、以及关卡里任何写成 flag 字段的东西（潜行、伪装、囚车、陷阱等玩法的标志） */
function flagsSet(s: PackStageJson): Set<string> {
  const out = new Set<string>();
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) {
      if (n[0] === 'flag' && typeof n[1] === 'string') out.add(n[1]);
      if (n[0] === 'choice') for (const o of n.slice(2)) if (Array.isArray(o) && typeof o[1] === 'string') out.add(o[1]);
      n.forEach(walk);
    } else if (n && typeof n === 'object') {
      for (const [k, v] of Object.entries(n)) {
        if (k === 'flag' && typeof v === 'string') out.add(v);
        walk(v);
      }
    }
  };
  // 判断标志的地方（if / unless / on.flag / goals）不算设上
  walk({ ...s, goals: undefined, script: s.script.map(({ if: _i, unless: _u, on, ...rest }) => ({ ...rest, on: on && typeof on === 'object' && 'flag' in on ? undefined : on })) });
  return out;
}

/** 关卡里出现过的所有字符串（看隐藏单位有没有被剧本点到名） */
function strings(n: unknown, out = new Set<string>()): Set<string> {
  if (typeof n === 'string') out.add(n);
  else if (Array.isArray(n)) n.forEach((x) => strings(x, out));
  else if (n && typeof n === 'object') Object.values(n).forEach((x) => strings(x, out));
  return out;
}

const packs = packIds().map((id) => ({ id, ...readPackDir(id) }));

describe('每关体检：关卡 JSON', () => {
  for (const p of packs)
    for (const s of p.stages)
      it(`${p.id}/${s.id}`, () => {
        // 单位 id 不重复
        const ids = s.units.map((u) => u.id);
        expect(ids.filter((id, i) => ids.indexOf(id) !== i), '重复的单位 id').toEqual([]);
        // 判断过的标志都有地方设上（写错名字的话那个区块永远不触发 / 永远触发）
        const set = flagsSet(s);
        expect([...flagsRead(s)].filter((f) => !set.has(f)), '判断了但从来没设上的标志').toEqual([]);
        // 隐藏单位总要被剧本点到名才会登场，没点到的是多余的（"@标签" 按展开后的算）
        const named = strings([expandScript(s), { ...s, units: undefined, script: undefined }]);
        expect(s.units.filter((u) => u.hidden && !named.has(u.id)).map((u) => u.id), '从不登场的隐藏单位').toEqual([]);
      });
});

/**
 * 登场时走不到我方的敌人：有意这样摆的写在这里，注明原因。
 * 键是 "<包>/<关卡>"，值是单位显示名。
 */
const UNREACHABLE_OK: Record<string, string[]> = {
  // 盘陀路举灯庄客站在正中围栏里的望楼上，只能用远程打（§15.32）
  'mainline/panduolu': ['举灯庄客'],
};

const has = fs.existsSync(path.join(DATA, 'ShuiHu.exe'));
/** 往后推几个回合看增援（推得越多越慢；大多数关卡的增援前十几回合就都出来了） */
const TURNS = 12;

describe.skipIf(!has)('每关体检：开打', () => {
  const files = has ? new NodeFiles(DATA) : (null as unknown as NodeFiles);
  const tr = has ? buildT2S(files) : (s: string) => s;
  const base = has ? loadGameData(files, tr) : (null as never);
  for (const p of packs) {
    const rt = has ? loadPackFromDisk(p.id, base) : (null as never);
    for (const s of p.stages.filter((x) => stageKind(x) === '战役'))
      it(`${p.id}/${s.id}`, () => {
        const b = new Battle(compileStage(rt, s, files, { seed: 1, text: tr }));
        b.begin();
        while (b.pendingChoice) b.answer(0);
        // 开场在场的人都站在能走的格子上（纯剧情过场的演员可以站在布景上，所以只查要打的关）
        for (const u of b.units.filter((x) => x.present && !b.isDoor(x.uid))) expect(b.board.passable(u.x, u.y), `${u.name} (${u.x},${u.y})`).toBe(true);
        // 每个敌人（含增援）登场时都走得到我方或友军（负责人 2026-11-20；可以游水）；我方顶满体力只推回合
        const ok = new Set(UNREACHABLE_OK[`${p.id}/${s.id}`] ?? []);
        const seen = new Set<number>();
        const bad: string[] = [];
        for (let i = 0; i < TURNS && b.status === 'playing'; i++) {
          const ours = b.units.filter((u) => u.side !== 'enemy' && u.present && u.alive);
          const field = b.board.distanceField(ours.map((u) => ({ x: u.x, y: u.y })), undefined, true);
          for (const u of b.units) {
            if (u.side !== 'enemy' || !u.present || !u.alive || seen.has(u.uid) || b.isDoor(u.uid)) continue;
            seen.add(u.uid);
            if (field[u.y * b.board.width + u.x] === Infinity && !ok.has(u.name)) bad.push(`第 ${b.turn} 回合 ${u.name} (${u.x},${u.y})`);
          }
          for (const u of b.units) if (u.side === 'player') u.hp = 99999;
          b.endPlayerPhase();
          while (b.pendingChoice) b.answer(0);
        }
        expect(bad, '走不到我方的敌人').toEqual([]);
      }, 30_000); // 三打祝家庄这样的大关在 CI 上推 12 回合要五六秒
  }
});
