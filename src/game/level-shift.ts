// 等级调整【新】（负责人 2026-11-29）：主菜单里直接定我方、敌方的平均等级（null = 默认），进关时按默认平均等级算出差几级，
// 整方每个人加减这么多（battle.ts levelTarget）。是设置不是存档：存在 localStorage，「清空存档」不动它。

export interface LevelTarget {
  player: number | null;
  enemy: number | null;
}

const KEY = 'shuihu.levelTarget';
export const LEVEL_MIN = 1;
export const LEVEL_MAX = 99;
/** 从「默认」第一次调时的起点 */
export const LEVEL_START = 30;

const clamp = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(LEVEL_MIN, Math.min(LEVEL_MAX, Math.round(n))) : null);

let memo: LevelTarget | null = null;

export function loadLevelTarget(): LevelTarget {
  if (memo) return { ...memo };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<LevelTarget>;
    memo = { player: clamp(v.player), enemy: clamp(v.enemy) };
  } catch {
    memo = { player: null, enemy: null };
  }
  return { ...memo };
}

export function saveLevelTarget(t: LevelTarget) {
  memo = { player: clamp(t.player), enemy: clamp(t.enemy) };
  try {
    if (memo.player === null && memo.enemy === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(memo));
  } catch {
    /* 隐私模式：本次打开有效 */
  }
}

/** 战斗输入用：默认的那一方不填 */
export function battleLevelTarget(): { player?: number; enemy?: number } | undefined {
  const t = loadLevelTarget();
  if (t.player === null && t.enemy === null) return undefined;
  return { ...(t.player !== null ? { player: t.player } : {}), ...(t.enemy !== null ? { enemy: t.enemy } : {}) };
}

/** 「平均 30 级」「默认」 */
export const targetLabel = (n: number | null) => (n === null ? '默认' : `平均 ${n} 级`);
