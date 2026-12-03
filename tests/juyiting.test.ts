// 第二十五章末的过场「宋公明上梁山」（docs/design/15.27.md §15.27.4）
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/rules/battle.ts';
import { compileStage } from '../src/packs/build.ts';
import { CHAPTERS, chapterOf } from '../src/rules/chapters.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';

describe.skipIf(!fs.existsSync(path.join(DATA, 'Data/Human.hum')))('宋公明上梁山', () => {
  const rt = loadPackFromDisk('mainline'), files = new NodeFiles(DATA);
  const stage = rt.stages.find((s) => s.id === 'juyiting')!;

  it('接在割黄文炳、黄门山之后、搬取宋太公之前；众人走到座位上，演完就过关', () => {
    expect(chapterOf('mainline/juyiting')).toBe(25);
    const ch = CHAPTERS[24].stages;
    expect(ch.indexOf('mainline/huangmenshan')).toBe(ch.indexOf('mainline/jiehuang') + 1);
    expect(ch.indexOf('mainline/juyiting')).toBe(ch.indexOf('mainline/huangmenshan') + 1);
    expect(chapterOf('mainline/banqu')).toBe(26);
    const b = new Battle(compileStage(rt, stage, files, { seed: 1 }));
    const seen = new Set<string>();
    for (const u of stage.units) {
      expect(b.board.passable(u.x, u.y), u.id).toBe(true);
      expect(seen.has(`${u.x},${u.y}`), `${u.id} 重叠`).toBe(false);
      seen.add(`${u.x},${u.y}`);
    }
    b.begin();
    expect(b.status).toBe('won');
    const at = (id: string) => { const u = b.units[stage.units.findIndex((s) => s.id === id)]; return [u.x, u.y]; };
    expect(at('chaogai')).toEqual([9, 6]);
    expect(at('songjiang')).toEqual([10, 6]);
    expect(at('linchong')).toEqual([7, 7]);
    expect(at('huarong')).toEqual([11, 7]);
    expect(at('lvfang')).toEqual([11, 17]);
  });
});
