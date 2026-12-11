// 水浒大富翁·靖康以后（§15.43，负责人 2026-12-11）：第 97–192 轮，大棋盘的格子分成宋、金、无主三区，按三段时间线换归属。
import { BOARD } from './board.ts';
import type { GameState } from './types.ts';

/** 靖康以后从第几轮起（1127 年正月）、打到第几轮（1134 年十二月） */
export const JK_START = 97, JK_END = 192;
/** 三段时间线（大事件用）：第二段、第三段从第几轮起；格子归属是逐月换的，见 ZONE_TIMELINE */
export const JK_PHASES = [JK_START, 121, 157] as const;

export type Zone = 'song' | 'jin' | 'free';
export const ZONE_NAMES: Record<Zone, string> = { song: '宋', jin: '金', free: '无主' };

/**
 * 每块能买的地第 97 轮的归属，和以后哪一轮换成什么（负责人 2026-12-11：金区一块一块逐步扩张，不要一下天翻地覆）。
 * 山寨、表里没有的地永远无主。推测：照《宋史》大致的沦陷先后排，为平衡把一部分放成无主；月份以后按试打再调。
 */
const S = 'song', J = 'jin', F = 'free';
export const ZONE_TIMELINE: Record<string, { start: Zone; changes: [number, Zone, string][] }> = {
  蓟州: { start: J, changes: [] },
  沧州: { start: J, changes: [] },
  曾头市: { start: S, changes: [[100, J, '金兵北撤，顺手占了曾头市']] },
  高唐州: { start: S, changes: [[104, J, '金兵渡河，高唐州失守']] },
  孟州: { start: S, changes: [[110, F, '河南大乱，孟州官府跑散了']] },
  十字坡酒店: { start: S, changes: [[110, F, '孟州道上没了官府']] },
  快活林: { start: S, changes: [[110, F, '孟州道上没了官府']] },
  登州: { start: S, changes: [[113, J, '金兵从海路破了登州']] },
  青州: { start: S, changes: [[117, J, '青州降金']] },
  清风寨: { start: S, changes: [[117, J, '清风寨随青州归金']] },
  大名府: { start: S, changes: [[119, J, '北京大名府失守']] },
  阳谷县: { start: S, changes: [[123, J, '金兵南下，阳谷县失守']] },
  景阳冈: { start: S, changes: [[123, J, '景阳冈一带归金']] },
  史家村: { start: S, changes: [[125, F, '陕西战乱，史家村没人管了'], [142, J, '富平一败，陕西归金']] },
  华州: { start: S, changes: [[125, F, '华州官府逃散'], [142, J, '富平一败，华州归金']] },
  东京: { start: S, changes: [[133, J, '宗泽死后东京守不住，金兵进了城']] },
  揭阳镇: { start: S, changes: [] }, 江州: { start: S, changes: [] }, 无为军: { start: S, changes: [] }, 浔阳楼: { start: S, changes: [] },
};

/** 这一局有没有靖康以后（只有大棋盘） */
export const hasJk = (s: GameState) => !!s.jk;
/** 已经进入靖康以后 */
export const inJk = (s: GameState) => !!s.jk && s.round >= JK_START;
/** 这一局最后一轮 */
export const lastRound = (s: GameState) => s.rounds || (s.jk ? JK_END : JK_START - 1);
/** 第几段（1–3；靖康以前 0） */
export function jkPhase(round: number): 0 | 1 | 2 | 3 {
  if (round < JK_START) return 0;
  return round < JK_PHASES[1] ? 1 : round < JK_PHASES[2] ? 2 : 3;
}

/** 战局时钟上下限（月）：最多推迟一年半、最多提前半年 */
export const JK_DELAY_MIN = -6, JK_DELAY_MAX = 18;

/** 一块地照历史在第几轮的归属（不算战局快慢、不算玩家翻过的；只给说明用） */
export function tableZone(name: string, round: number): Zone {
  const z = ZONE_TIMELINE[name];
  if (!z) return 'free';
  let cur = z.start;
  for (const [r, to] of z.changes) if (round >= r) cur = to;
  return cur;
}

/** 一块地现在按时间线的归属（已经换过几次） */
export function zoneNow(s: GameState, name: string): Zone {
  const z = ZONE_TIMELINE[name];
  if (!z) return 'free';
  const n = s.zoneStep?.[name] ?? 0;
  return n ? z.changes[n - 1][1] : z.start;
}

/** 这个月按战局时钟该换归属的地都换掉（顺序照历史，快慢看 jkDelay）；返回 [地名, 新归属, 说法] */
export function advanceZones(s: GameState): [string, Zone, string][] {
  const out: [string, Zone, string][] = [];
  const delay = s.jkDelay ?? 0;
  for (const [name, z] of Object.entries(ZONE_TIMELINE)) {
    let n = s.zoneStep?.[name] ?? 0;
    while (n < z.changes.length && s.round >= z.changes[n][0] + delay) {
      out.push([name, z.changes[n][1], z.changes[n][2]]);
      n++;
    }
    if (n !== (s.zoneStep?.[name] ?? 0)) s.zoneStep = { ...s.zoneStep, [name]: n };
  }
  return out;
}

/** 这块地下一次换归属还有几个月（0 = 这个月就换；不会再换了 null） */
export function monthsToChange(s: GameState, name: string): number | null {
  const z = ZONE_TIMELINE[name];
  const n = s.zoneStep?.[name] ?? 0;
  if (!z || n >= z.changes.length || !s.jk) return null;
  return Math.max(0, z.changes[n][0] + (s.jkDelay ?? 0) - s.round);
}

/** 下一块要换归属的地还有几个月（没有了就 null） */
export function nextFall(s: GameState): { name: string; months: number } | null {
  const delay = s.jkDelay ?? 0;
  let best: { name: string; months: number } | null = null;
  for (const [name, z] of Object.entries(ZONE_TIMELINE)) {
    const n = s.zoneStep?.[name] ?? 0;
    if (n >= z.changes.length) continue;
    const months = Math.max(1, z.changes[n][0] + delay - s.round);
    if (!best || months < best.months) best = { name, months };
  }
  return best;
}

/** 第 i 格现在归谁；靖康以前没有归属（undefined）。不能买的格子跟着前面最近的一块地 */
export function zoneOf(s: GameState, i: number): Zone | undefined {
  if (!inJk(s)) return undefined;
  const n = BOARD.length;
  for (let d = 0; d < n; d++) {
    const k = (i - d + n) % n, t = BOARD[k];
    if (!t.price) continue;
    return s.zoneFlip?.[k] ?? zoneNow(s, t.name);
  }
  return 'free';
}
