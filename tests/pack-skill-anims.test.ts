// 借原版模型（sprite.fromClass）的扩展包职业：每个技能的 anim 都要对得上那个原版职业真有的出手动作，
// 否则放技能时没有动作（负责人 2026-11-29：徐宁雁翎护体、金枪连环没有动作——当初按林冲写的动作号，改成洪教头模型后没跟着改）。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readPackDir } from '../src/packs/source-node.ts';

const root = path.join(__dirname, '..');
const man = JSON.parse(fs.readFileSync(path.join(root, 'gamedata/sprites/man.json'), 'utf8')) as { sheets: Record<string, unknown> };
const has = (cls: number, action: number) => `${cls}/${action}` in man.sheets;
const actionCount = (cls: number) => Object.keys(man.sheets).filter((k) => k.startsWith(`${cls}/`)).length;

interface PartJson { fromClass: number; action: number }
interface ClassJson { id: string; sprite?: { fromClass?: number; parts?: Record<string, PartJson> }; skills: { id: string; anim: unknown }[] }

describe('扩展包技能的出手动作', () => {
  for (const dir of fs.readdirSync(path.join(root, 'packs'))) {
    const file = path.join(root, 'packs', dir, 'pack.json');
    if (!fs.existsSync(file)) continue;
    it(dir, () => {
      const pack = readPackDir(dir).pack as unknown as { classes?: ClassJson[] };
      const bad: string[] = [];
      for (const c of pack.classes ?? []) {
        const from = c.sprite?.fromClass;
        // 原版只有一张走路图的平民（阎婆惜、武大郎……）本来就没有出手动作，不查
        if (from === undefined || (actionCount(from) < 4 && !c.sprite?.parts)) continue;
        for (const s of c.skills) {
          if (typeof s.anim !== 'number') continue;
          const part = c.sprite?.parts?.[String(s.anim)];
          const [cls, action] = part ? [part.fromClass, part.action] : [from, 3 + s.anim];
          if (!has(cls, action)) bad.push(`${c.id} ${s.id} anim ${s.anim} → ${cls}/${action}`);
        }
      }
      expect(bad).toEqual([]);
    });
  }
});
