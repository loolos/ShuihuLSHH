// 扩展包目录格式（src/packs/source.ts）：职业一个文件、关卡按目录自动登记
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolvePack } from '../src/packs/source.ts';
import { AI_MODES, aiMode } from '../src/rules/ai-modes.ts';
import { PACKS_DIR, packIds, readPackDir } from '../src/packs/source-node.ts';
import { listPacks } from '../src/game/packs.ts';

describe('扩展包目录', () => {
  for (const id of packIds()) {
    it(`${id}：classes/ 里每个文件都登记在 pack.json，没有多余或缺的`, () => {
      const dir = path.join(PACKS_DIR, id, 'classes');
      const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : [];
      const listed = readPackDir(id).pack.classes.map((c) => c.id);
      expect(files.filter((f) => !listed.includes(f))).toEqual([]);
      expect(new Set(listed).size).toBe(listed.length);
    });
  }

  it('stages 不写时按文件名排序自动登记；写了按清单', () => {
    const files: Record<string, unknown> = {
      'pack.json': { id: 't', name: 't', entry: 'standalone', classes: ['a'] },
      'classes/a.json': { id: 'a' },
      'stages/b.json': { id: 'b' },
      'stages/a.json': { id: 'a' },
    };
    const list = () => ['stages/b.json', 'stages/a.json'];
    const r = resolvePack((p) => files[p], list);
    expect(r.pack.stages).toEqual(['stages/a.json', 'stages/b.json']);
    expect(r.pack.classes[0]).toEqual({ id: 'a' });
    (files['pack.json'] as { stages?: string[] }).stages = ['stages/b.json'];
    expect(resolvePack((p) => files[p], list).stages).toEqual([{ id: 'b' }]);
    (files['pack.json'] as { classes: string[] }).classes = ['missing'];
    expect(() => resolvePack((p) => files[p], list)).toThrow(/missing/);
  });

  it('AI 模式写名字：读包时换成数字（单位的 ai、setAi），数字照旧，写错报错', () => {
    expect(new Set(Object.values(AI_MODES)).size).toBe(Object.keys(AI_MODES).length);
    expect(aiMode('rush')).toBe(16);
    expect(aiMode(10)).toBe(10);
    expect(aiMode(undefined)).toBe(0);
    const stage = (ai: unknown) => ({
      id: 's',
      units: [{ id: 'a', ai }, { id: 'b', ai: 3 }],
      script: [{ on: 'start', do: [['setAi', 'a', 'still'], ['choice', 'x', ['好', 'f', [['setAi', 'b', 'chase']]]]] }],
    });
    const files: Record<string, unknown> = { 'pack.json': { id: 't', name: 't', entry: 'standalone', classes: [] }, 'stages/s.json': stage('intercept') };
    const [s] = resolvePack((p) => files[p], () => ['stages/s.json']).stages;
    expect(s.units.map((u) => u.ai)).toEqual([2, 3]);
    expect(JSON.stringify(s.script)).toBe(JSON.stringify([{ on: 'start', do: [['setAi', 'a', 8], ['choice', 'x', ['好', 'f', [['setAi', 'b', 10]]]]] }]));
    files['stages/s.json'] = stage('chaes');
    expect(() => resolvePack((p) => files[p], () => ['stages/s.json'])).toThrow(/t\/s a.*chaes/);
  });

  it('浏览器那边（import.meta.glob）读到的包和磁盘上一样', () => {
    for (const e of listPacks()) {
      const disk = readPackDir(e.pack.id);
      expect(e.pack.classes.map((c) => c.id)).toEqual(disk.pack.classes.map((c) => c.id));
      expect(e.stages.map((s) => s.id)).toEqual(disk.stages.map((s) => s.id));
    }
    expect(listPacks().map((e) => e.pack.id)).toEqual(packIds());
  });
});
