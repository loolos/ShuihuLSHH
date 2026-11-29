// 剧本简写（§15.2）：on.turn 写 [从, 到]（只执行一次 / repeat 每回合执行）、指令第一项写 "@标签"，编译前由 expandScript 展开
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileStage, expandScript } from '../src/packs/build.ts';
import type { PackStageJson, PackUnitJson } from '../src/packs/types.ts';
import { Battle } from '../src/rules/battle.ts';
import { buildT2S, loadGameData } from '../src/rules/load.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';

const unit = (id: string, extra: Partial<PackUnitJson> = {}): PackUnitJson => ({ id, class: 1, side: 'enemy', x: 0, y: 0, level: 1, ...extra }) as PackUnitJson;
const stage = (script: PackStageJson['script'], units: PackUnitJson[] = []): PackStageJson =>
  ({ id: 't', title: 't', map: { base: 'Train1' }, units, script }) as unknown as PackStageJson;

describe('剧本简写展开', () => {
  it('回合区间 + repeat：每回合一份，内容不变', () => {
    const out = expandScript(stage([{ on: { turn: [3, 5] }, repeat: true, if: 'a', do: [['narrate', 'x']] }]));
    expect(out).toEqual([3, 4, 5].map((t) => ({ on: { turn: t }, if: 'a', do: [['narrate', 'x']] })));
  });

  it('回合区间不写 repeat：每份都带同一个内部标志，执行时设上，只执行一次', () => {
    const out = expandScript(stage([{ on: { turn: [2, 3], enemyPhase: true }, unless: 'done', do: [['narrate', 'x']] }]));
    expect(out).toEqual([2, 3].map((t) => ({ on: { turn: t, enemyPhase: true }, unless: ['done', '$once0'], do: [['flag', '$once0'], ['narrate', 'x']] })));
  });

  it('"@标签" 按 units 的先后对组里每个人各写一条，其余参数照抄', () => {
    const units = [unit('b', { tags: ['g'] }), unit('a', { tags: ['g', 'h'] }), unit('c')];
    const out = expandScript(stage([{ on: 'start', do: [['setAi', '@g', 0], ['say', 'c', '来'], ['appear', '@h']] }], units));
    expect(out[0].do).toEqual([['setAi', 'b', 0], ['setAi', 'a', 0], ['say', 'c', '来'], ['appear', 'a']]);
  });

  it('写错了直接报错', () => {
    expect(() => expandScript(stage([{ on: 'start', do: [['appear', '@nobody']] }]))).toThrow(/nobody/);
    expect(() => expandScript(stage([{ on: { turn: [5, 3] }, do: [] }]))).toThrow(/从, 到/);
    expect(() => expandScript(stage([{ on: { turn: 3 }, repeat: true, do: [] }]))).toThrow(/repeat/);
  });
});

const has = fs.existsSync(path.join(DATA, 'ShuiHu.exe'));

describe.skipIf(!has)('剧本简写：实际开打', () => {
  const files = has ? new NodeFiles(DATA) : (null as unknown as NodeFiles);
  const tr = has ? buildT2S(files) : (s: string) => s;
  const rt = has ? loadPackFromDisk('mainline', loadGameData(files, tr)) : (null as never);
  /** 拿教场那一关的地图和人，换上自己的剧本 */
  const run = (script: PackStageJson['script'], turns: number) => {
    const base = rt.stages.find((s) => s.id === 'jiaochang')!;
    const s = { ...base, goals: undefined, tutorial: undefined, script: [{ on: 'start', do: [['turnLimit', 99]] }, ...script] } as PackStageJson;
    const b = new Battle(compileStage(rt, s, files, { seed: 1, text: tr }));
    const said: number[] = [];
    const note = (ev: { type: string; text?: string }[]) => { for (const e of ev) if (e.type === 'say' && e.text === '到') said.push(b.turn); };
    note(b.begin() as never);
    for (let i = 0; i < turns; i++) {
      for (const u of b.units) if (u.side === 'player') u.hp = 99999;
      note(b.endPlayerPhase() as never);
    }
    return said;
  };

  it('只执行一次：区间里第一回合执行，以后不再执行', () => {
    expect(run([{ on: { turn: [2, 5] }, do: [['narrate', '到']] }], 6)).toEqual([2]);
  });

  it('repeat：区间里每回合各执行一次', () => {
    expect(run([{ on: { turn: [2, 4] }, repeat: true, do: [['narrate', '到']] }], 6)).toEqual([2, 3, 4]);
  });

  it('只执行一次 + 条件：等到条件成立的那一回合才执行', () => {
    expect(run([{ on: { turn: 3 }, do: [['flag', 'go']] }, { on: { turn: [2, 6] }, if: 'go', do: [['narrate', '到']] }], 7)).toEqual([3]);
  });
});
