// 水浒大富翁·靖康以后（§15.43，负责人 2026-12-11）：第 97–192 轮，大棋盘的格子分成宋、金、无主三区。
// 前 48 轮金兵照历史先后一处处圈成战区往南推（守不住，只能拖）；第 145 轮起两边在边境拉锯（见 war.ts）。
import { BOARD } from './board.ts';
import type { GameState } from './types.ts';

/** 靖康以后从第几轮起（1127 年正月）、打到第几轮（1134 年十二月） */
export const JK_START = 97, JK_END = 192;
/** 第几轮起进入边境拉锯（前 48 轮金兵南下） */
export const JK_STALE = 145;
/** 废墟比空地低一级：买价打几折（负责人 2026-12-11）；地主停下要先花一次盖楼的钱清理成空地；不收过路银 */
export const RUIN_PRICE = 0.5;
/** 三段（金兵兵力、大事用）：第二段、第三段从第几轮起 */
export const JK_PHASES = [JK_START, 121, JK_STALE] as const;

export type Zone = 'song' | 'jin' | 'free';
export const ZONE_NAMES: Record<Zone, string> = { song: '宋', jin: '金', free: '无主' };

const S = 'song', J = 'jin', F = 'free';
/** 第 97 轮每块地的归属（负责人 2026-12-11：一开始没有金区，北边也要先打成战区才归金）；表里没有的（山寨等）永远无主 */
export const ZONE_START: Record<string, Zone> = {
  蓟州: S, 沧州: S,
  曾头市: S, 高唐州: S, 孟州: S, 十字坡酒店: S, 快活林: S, 登州: S, 青州: S, 清风寨: S, 大名府: S,
  阳谷县: S, 景阳冈: S, 史家村: S, 华州: S, 东京: S, 揭阳镇: S, 江州: S, 无为军: S, 浔阳楼: S,
};

/**
 * 前 48 轮金兵（或乱兵）照历史先后要打下来的地：每一项同时圈成一个战区，打下来归 to。
 * 推测：照《宋史》大致的沦陷先后排，为平衡把一部分放成无主。每局相邻的会随机调换一些（负责人 2026-12-11：不要每次都一样）。
 * after：必须排在第几项后面（同一块地先成无主、再归金）。
 */
export const FALL_ORDER: { names: string[]; to: Zone; why: string; after?: number }[] = [
  { names: ['蓟州'], to: J, why: '金兵北撤，先占了燕山府路的蓟州' },
  { names: ['沧州'], to: J, why: '河北东路告急，沧州失守' },
  { names: ['曾头市'], to: J, why: '金兵北撤，顺手占了曾头市' },
  { names: ['高唐州'], to: J, why: '金兵渡河，高唐州失守' },
  { names: ['孟州', '十字坡酒店', '快活林'], to: F, why: '河南大乱，孟州一带官府跑散了' },
  { names: ['登州'], to: J, why: '金兵从海路破了登州' },
  { names: ['青州', '清风寨'], to: J, why: '青州降金' },
  { names: ['大名府'], to: J, why: '北京大名府失守' },
  { names: ['阳谷县', '景阳冈'], to: J, why: '金兵南下，阳谷县一带失守' },
  { names: ['史家村', '华州'], to: F, why: '陕西战乱，华州官府逃散' },
  { names: ['东京'], to: J, why: '宗泽死后东京守不住，金兵进了城' },
  { names: ['史家村', '华州'], to: J, why: '富平一败，陕西归金', after: 9 },
];

/** 这一局金兵进攻的先后：照历史，相邻的各有一半机会对调（不破坏 after） */
export function fallOrder(rand: () => number): number[] {
  const o = FALL_ORDER.map((_, k) => k);
  for (let k = 0; k + 1 < o.length; k++) {
    const a = o[k], b = o[k + 1];
    if (FALL_ORDER[b].after === a || rand() >= 0.5) continue;
    o[k] = b; o[k + 1] = a;
    k++;
  }
  return o;
}

/** 这一局有没有靖康以后（只有大棋盘） */
export const hasJk = (s: GameState) => !!s.jk;
/** 已经进入靖康以后 */
export const inJk = (s: GameState) => !!s.jk && s.round >= JK_START;
/** 进入边境拉锯了 */
/** 拉锯开始了没有：沦陷表上的战役全打完就开始（负责人 2026-12-11），不看回合 */
export const inStale = (s: GameState) => !!s.jk && !!s.stale;
/** 这一局最后一轮 */
export const lastRound = (s: GameState) => s.rounds || (s.jk ? JK_END : JK_START - 1);
/** 第几段（1–3；靖康以前 0） */
export function jkPhase(round: number): 0 | 1 | 2 | 3 {
  if (round < JK_START) return 0;
  return round < JK_PHASES[1] ? 1 : round < JK_PHASES[2] ? 2 : 3;
}

/** 第 i 块地（能买的）现在的归属 */
export function lotZone(s: GameState, i: number): Zone {
  return s.zone?.[i] ?? ZONE_START[BOARD[i].name] ?? 'free';
}

/** 第 i 格现在归谁；靖康以前没有归属（undefined）。不能买的格子跟着前面最近的一块地 */
export function zoneOf(s: GameState, i: number): Zone | undefined {
  if (!inJk(s)) return undefined;
  const n = BOARD.length;
  for (let d = 0; d < n; d++) {
    const k = (i - d + n) % n;
    if (BOARD[k].price) return lotZone(s, k);
  }
  return 'free';
}
