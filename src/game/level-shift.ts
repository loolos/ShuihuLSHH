// 等级调整【新】（负责人 2026-11-29）：主菜单里设我方、敌方各加减几级，进关时加在按规则定好的等级上（battle.ts levelShift）。
// 是设置不是存档：存在 localStorage，「清空存档」不动它。

export interface LevelShift {
  player: number;
  enemy: number;
}

const KEY = 'shuihu.levelShift';
/** 每边最多调多少级 */
export const LEVEL_SHIFT_MAX = 20;

const clamp = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(-LEVEL_SHIFT_MAX, Math.min(LEVEL_SHIFT_MAX, Math.round(n))) : 0);

let memo: LevelShift | null = null;

export function loadLevelShift(): LevelShift {
  if (memo) return { ...memo };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<LevelShift>;
    memo = { player: clamp(v.player), enemy: clamp(v.enemy) };
  } catch {
    memo = { player: 0, enemy: 0 };
  }
  return { ...memo };
}

export function saveLevelShift(s: LevelShift) {
  memo = { player: clamp(s.player), enemy: clamp(s.enemy) };
  try {
    if (!memo.player && !memo.enemy) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(memo));
  } catch {
    /* 隐私模式：本次打开有效 */
  }
}

/** 「+3」「−2」「不变」 */
export const shiftLabel = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '不变');
