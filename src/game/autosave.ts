/**
 * 战斗中的自动存档（docs/game-design.md §8.4）：每个我方回合开始时，把时光倒流记下的状态写进 localStorage。
 * 刷新页面、更新到新版本、浏览器因内存不足重新载入后，再进同一关时可以从那一回合接着打。
 * 主线存档（shuihu.campaign）只记在关卡开头；这份只管「本关打到哪一回合」，只留一份。
 */
import type { Battle } from '../rules/battle.ts';

const KEY = 'shuihu.battle';

export interface BattleAutosave {
  /** 关卡（BattleScene 的 stage：原版地图名，或外传 / 插关的 包/关卡） */
  stage: string;
  /** 开打时的主线存档指纹：存档变了（过关、进城镇改了装备、选关重配）就不再接着打这一份；外传为 '' */
  camp: string;
  turn: number;
  /** 存档时间（毫秒） */
  at: number;
  history: { turn: number; state: string }[];
}

/** 主线存档的指纹（短哈希，不必存整份） */
export function campaignPrint(json: string | null): string {
  if (!json) return '';
  let h = 2166136261;
  for (let i = 0; i < json.length; i++) h = Math.imul(h ^ json.charCodeAt(i), 16777619);
  return `${json.length}:${(h >>> 0).toString(36)}`;
}

export function writeAutosave(stage: string, camp: string, b: Battle) {
  if (b.status !== 'playing' || !b.history.length) return;
  const save: BattleAutosave = { stage, camp, turn: b.turn, at: Date.now(), history: b.history };
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // 空间不够（几 MB 上限）：只留最近一回合再试一次
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...save, history: b.history.slice(-1) }));
    } catch {
      /* 隐私模式等：不自动存档也能玩 */
    }
  }
}

/** 这一关（且主线存档没变）有没有能接着打的自动存档；第 1 回合开头的不算（跟从头打一样） */
export function readAutosave(stage: string, camp: string): BattleAutosave | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as BattleAutosave | null;
    if (!s || s.stage !== stage || s.camp !== camp || !Array.isArray(s.history) || !s.history.length) return null;
    return s.turn > 1 ? s : null;
  } catch {
    return null;
  }
}

/** 打完（胜负已分）或存档不能用时删掉 */
export function clearAutosave() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 没有就算了 */
  }
}
