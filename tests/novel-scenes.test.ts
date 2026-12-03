// 补原著情节的过场（负责人 2026-12-03）：武二郎设祭、坐楼杀惜、打虎之后、浔阳楼装疯、安平寨……
// 站位和走位终点都可通行，「at」登场的格子也可通行；开场演完就过关。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/rules/battle.ts';
import { compileStage } from '../src/packs/build.ts';
import { chapterOf } from '../src/rules/chapters.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';
import { useDiskCustomMaps } from '../src/packs/custom-maps-node.ts';

const SCENES = ['youjie', 'sheji', 'songjiang-yanshixi', 'zhuangfeng', 'anpingzhai'];

describe.skipIf(!fs.existsSync(path.join(DATA, 'Data/Human.hum')))('补原著情节的过场', () => {
  useDiskCustomMaps();
  const rt = loadPackFromDisk('mainline'), files = new NodeFiles(DATA);
  for (const id of SCENES)
    it(id, () => {
      const stage = rt.stages.find((s) => s.id === id)!;
      const b = new Battle(compileStage(rt, stage, files, { seed: 1 }));
      for (const u of stage.units.filter((x) => !x.offstage)) expect(b.board.passable(u.x, u.y), u.id).toBe(true);
      const raw = JSON.parse(fs.readFileSync(path.join(`packs/mainline/stages/${id}.json`), 'utf8'));
      for (const s of raw.script[0].do) {
        if (s[0] === 'move') expect(b.board.passable(s[2], s[3]), `${s[1]} → ${s[2]},${s[3]}`).toBe(true);
        if (s[0] === 'appear' && s[2]?.at) expect(b.board.passable(s[2].at[0], s[2].at[1]), `${s[1]} 登场 ${s[2].at}`).toBe(true);
      }
      const ev = b.begin();
      expect(b.status).toBe('won');
      // 每个 move 都真的走到了（走不到时剧本会原地不动）
      expect(ev.filter((e) => e.type === 'move').length).toBe(raw.script[0].do.filter((s: unknown[]) => s[0] === 'move').length);
    });

  it('武二郎设祭接在挑帘裁衣之后、狮子楼之前；潘金莲不在场', () => {
    expect(chapterOf('mainline/sheji')).toBe(chapterOf('mainline/shizilou'));
    const stage = rt.stages.find((s) => s.id === 'sheji')!;
    const b = new Battle(compileStage(rt, stage, files, { seed: 1 }));
    b.begin();
    expect(b.units[stage.units.findIndex((u) => u.id === 'panjinlian')].present).toBe(false);
  });
});
