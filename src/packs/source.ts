// 扩展包目录 → PackJson（浏览器和 Node 共用）。
// pack.json 的 classes 只写职业 id（字符串），每个职业的内容在 classes/<id>.json；先后决定职业号（72 起，存档里存的是职业号），只能往后加。
// 关卡里写名字的 AI 模式（units[].ai、["setAi", 谁, 模式]，src/rules/ai-modes.ts）读进来时换成数字，后面的代码、工具、测试只看到数字。
// pack.json 可以不写 stages：按 stages/ 目录里的文件自动登记（文件名排序）。也兼容旧写法（classes 写对象、stages 写清单）。
import { aiMode } from '../rules/ai-modes.ts';
import type { PackClassJson, PackJson, PackStageJson } from './types.ts';

/** pack.json 文件本身的格式 */
export type PackFileJson = Omit<PackJson, 'classes' | 'stages'> & { classes: (string | PackClassJson)[]; stages?: string[] };

export interface PackSource {
  pack: PackJson;
  stages: PackStageJson[];
}

/**
 * @param read 读包里一个 JSON（相对包目录，如 "classes/likui.json"），没有就返回 undefined
 * @param listStages stages/ 目录里的关卡文件（相对包目录，如 "stages/sanda.json"）
 */
export function resolvePack(read: (rel: string) => unknown, listStages: () => string[]): PackSource {
  const file = read('pack.json') as PackFileJson | undefined;
  if (!file) throw new Error('没有 pack.json');
  const classes = file.classes.map((c) => {
    if (typeof c !== 'string') return c;
    const j = read(`classes/${c}.json`) as PackClassJson | undefined;
    if (!j) throw new Error(`${file.id}: 职业 ${c} 没有 classes/${c}.json`);
    if (j.id !== c) throw new Error(`${file.id}: classes/${c}.json 里的 id 是 ${j.id}`);
    return j;
  });
  const paths = file.stages ?? [...listStages()].sort();
  const stages = paths.map((p) => {
    const s = read(p) as PackStageJson | undefined;
    if (!s) throw new Error(`${file.id}: 关卡文件 ${p} 不存在`);
    return numericAi(s, `${file.id}/${s.id}`);
  });
  return { pack: { ...file, classes, stages: paths }, stages };
}

/** AI 模式名字 → 数字（单位的 ai、剧本里任何一处 setAi 指令） */
function numericAi(s: PackStageJson, where: string): PackStageJson {
  const mode = (v: unknown, who: string) => {
    try {
      return aiMode(v);
    } catch (e) {
      throw new Error(`${where} ${who}：${(e as Error).message}`);
    }
  };
  const ops = (n: unknown): unknown => {
    if (!Array.isArray(n)) return n && typeof n === 'object' ? Object.fromEntries(Object.entries(n).map(([k, v]) => [k, ops(v)])) : n;
    if (n[0] === 'setAi' && typeof n[2] === 'string') return [n[0], n[1], mode(n[2], `setAi ${String(n[1])}`), ...n.slice(3)];
    return n.map(ops);
  };
  return {
    ...s,
    ...(s.units ? { units: s.units.map((u) => (typeof u.ai === 'string' ? { ...u, ai: mode(u.ai, u.id) } : u)) } : {}),
    ...(s.script ? { script: ops(s.script) as PackStageJson['script'] } : {}),
  };
}
