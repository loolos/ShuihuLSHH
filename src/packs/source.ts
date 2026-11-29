// 扩展包目录 → PackJson（浏览器和 Node 共用）。
// pack.json 的 classes 只写职业 id（字符串），每个职业的内容在 classes/<id>.json；先后决定职业号（72 起，存档里存的是职业号），只能往后加。
// pack.json 可以不写 stages：按 stages/ 目录里的文件自动登记（文件名排序）。也兼容旧写法（classes 写对象、stages 写清单）。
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
    return s;
  });
  return { pack: { ...file, classes, stages: paths }, stages };
}
