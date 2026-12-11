// 水浒大富翁界面（§15.42）：几处共用的常数和小工具。
import { type BoardId, type Faction, type GameState, type HeroId, JK_START, lastRound } from '../../rules/fuweng/index.ts';
/** 「第 N / 共 M 轮」；直接从靖康以后开局的从第 97 轮算第 1 轮 */
export function roundText(s: GameState): string {
  const base = s.jk === 'late' ? JK_START - 1 : 0, end = lastRound(s);
  return `第 ${Math.min(s.round, end) - base} / ${end - base} 轮`;
}
export const SAVE_KEY = 'shuihu.fuweng';
export const PREFS_KEY = 'shuihu.fuweng.prefs';
/** 状态栏上的关系缩成一个字（负责人 2026-12-04） */
export const FACTION_SHORT: Record<Faction, string> = { gov: '官', lulin: '绿', shang: '商', jin: '金' };
/** 各家的颜色：地产的底色、棋子的边框（大棋盘最多八家） */
export const SEAT_COLORS = ['#e0b04a', '#d0503e', '#4f9fd0', '#7cc06a', '#b07ad8', '#e08a3c', '#4fc4b8', '#d8d0c0'];
export const DICE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
/** 动画快慢（毫秒）：真人看得清，电脑快一些（负责人 2026-12-03：电脑行动快一点，不用一直等）；电脑「快进」时不放动画 */
export const PACE = {
  /** result：自己那一栏的消息（交过路银、押纲、比武结果……）至少停多久才换、才轮到下一家（负责人 2026-12-09） */
  human: { think: 0, dice: 380, step: 200, card: 1100, log: 140, result: 1000 },
  ai: { think: 160, dice: 220, step: 95, card: 650, log: 60 },
  skip: { think: 0, dice: 0, step: 0, card: 0, log: 0 },
};

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function loadJson<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
export function saveJson(key: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* 存不下就算了 */
  }
}

export interface Prefs {
  hero: HeroId;
  rivals: number;
  rounds: number;
  /** 电脑回合快进（不放动画） */
  skipAi?: boolean;
  /** 日志区展开（高一些）还是收起（负责人 2026-12-10） */
  logOpen?: boolean;
  /** 棋盘画面：等距地图（默认）或原来的格子 */
  view?: 'map' | 'grid';
  /** 小棋盘（28 格，四家）或大棋盘（40 格，八家） */
  board?: BoardId;
  /** 几个真人轮流时每位挑的好汉（第一个同 hero；负责人 2026-12-10） */
  heroes?: HeroId[];
  /** 谁先走（负责人 2026-12-10）：自己先走（默认）或随机排座位 */
  order?: 'me' | 'random';
}

export interface FuwengShowOptions {
  /** 从哪里进来的（显示在退出按钮上） */
  from: string;
  onExit: () => void;
}

/** 负责人 2026-12-07：一笔银两进出超过 1000 两（跟着物价涨）的日志加粗 */
export const BIG_MONEY = 1000;
/** 这行日志里有没有一笔 ≥ limit 两的进出（身家、地产、行价这类不是进出的数不算） */
export function bigMoney(text: string, limit: number): boolean {
  for (const m of text.matchAll(/(身家|地产|行价|现有|手里|有)?\s*(\d+) 两/g)) if (!m[1] && Number(m[2]) >= limit) return true;
  return false;
}
