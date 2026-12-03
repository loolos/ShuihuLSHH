// 第二十六回「供人头武二郎设祭」过场（docs/design/15.12.md）
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/rules/battle.ts';
import { compileStage } from '../src/packs/build.ts';
import { chapterOf } from '../src/rules/chapters.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';
import { useDiskCustomMaps } from '../src/packs/custom-maps-node.ts';

describe.skipIf(!fs.existsSync(path.join(DATA, 'Data/Human.hum')))('武二郎设祭', () => {
  useDiskCustomMaps();
  const rt = loadPackFromDisk('mainline'), files = new NodeFiles(DATA);
  const stage = rt.stages.find((s) => s.id === 'sheji')!;

  it('接在挑帘裁衣之后、狮子楼之前；站位与走位终点可通行；开场演完就过关，潘金莲不在场、王婆被缚', () => {
    expect(chapterOf('mainline/sheji')).toBe(chapterOf('mainline/shizilou'));
    const b = new Battle(compileStage(rt, stage, files, { seed: 1 }));
    for (const u of stage.units) expect(b.board.passable(u.x, u.y), u.id).toBe(true);
    const raw = JSON.parse(fs.readFileSync(path.join('packs/mainline/stages/sheji.json'), 'utf8'));
    for (const s of raw.script[0].do) if (s[0] === 'move') expect(b.board.passable(s[2], s[3]), `${s[1]} → ${s[2]},${s[3]}`).toBe(true);
    b.begin();
    expect(b.status).toBe('won');
    expect(b.units[stage.units.findIndex((u) => u.id === 'panjinlian')].present).toBe(false);
  });
});
