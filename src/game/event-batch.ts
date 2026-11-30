// 连着的几个人的状态变化一起播放（BattleScene.run）【新】
import type { BattleEvent } from '../rules/battle.ts';

/** 可以和别人同时播放的事件属于哪一类（同一批只放同一类）；null = 不能一起放 */
export function batchFamily(e: BattleEvent): 'state' | 'move' | `act-${string}` | null {
  if (atStepOf(e) !== undefined) return null; // 跟着前面那批走位按格数播（见 atStepRun）
  switch (e.type) {
    case 'status':
    case 'look':
    case 'die':
    case 'leave':
      return 'state';
    case 'hp':
      return e.text ? 'state' : null;
    case 'defend':
      return e.on ? 'state' : null;
    case 'move':
      return e.script && e.path.length > 1 ? 'move' : null;
    case 'act':
      return `act-${e.action}`;
    default:
      return null;
  }
}

function atStepOf(e: BattleEvent): number | undefined {
  return (e.type === 'move' || e.type === 'hp') ? e.atStep : undefined;
}

/**
 * 集体冲锋（指令 135）【新】：从 events[i] 起的剧本走位（一个或一批），后面紧跟着带 atStep 的事件（撞到人被挤开、掉血），
 * 这些事件要和走位一起播，在走到第 atStep 格时放（负责人 2026-11-30：撞上那一刹那掉血）。
 * 返回走位有几个（moves）、带 atStep 的有几个（hits）；不是这种情形返回 null。
 */
export function atStepRun(events: BattleEvent[], i: number): { moves: number; hits: number } | null {
  const e = events[i];
  if (e.type !== 'move' || !e.script || e.path.length < 2 || e.atStep !== undefined) return null;
  const moves = Math.max(1, batchLength(events, i));
  let j = i + moves;
  while (j < events.length && atStepOf(events[j]) !== undefined) j++;
  return j > i + moves ? { moves, hits: j - i - moves } : null;
}

/** 夹在一批中间也不打断它的瞬时事件（文字、音效、转身、只改状态条） */
function batchPassThrough(e: BattleEvent) {
  return e.type === 'message' || e.type === 'sound' || e.type === 'face' || (e.type === 'hp' && !e.text) || (e.type === 'defend' && !e.on);
}

/**
 * 从 events[i] 起能一起播放的一批有多长（0/1 = 照常一个个放）【新】：同一类事件、每人每种事件只出现一次、至少两个人，
 * 中间可以夹瞬时事件（尾巴上的瞬时事件不算进来）。
 */
export function batchLength(events: BattleEvent[], i: number): number {
  const fam = batchFamily(events[i]);
  if (!fam) return 0;
  const seen = new Set<string>(), uids = new Set<number>();
  let end = i;
  for (let j = i; j < events.length; j++) {
    const e = events[j];
    if (batchPassThrough(e)) continue;
    if (batchFamily(e) !== fam || !('uid' in e) || e.uid === null) break;
    const k = `${e.type}:${e.uid}`;
    if (seen.has(k)) break;
    seen.add(k);
    uids.add(e.uid);
    end = j;
  }
  return uids.size > 1 ? end - i + 1 : 0;
}

type MoveEvent = Extract<BattleEvent, { type: 'move' }>;
type Cell = { x: number; y: number };

/** AI 行动里的走位（不是剧本走位、真的挪了格子） */
function isAiWalk(e: BattleEvent): e is MoveEvent {
  return e.type === 'move' && !e.script && e.path.length > 1;
}

/**
 * 敌方 / 友军回合里连着好几个人只是走路：一起走【新】（负责人 2026-11-29：大批敌军挨个走太慢）。
 * AI 照旧一个个按顺序算好（引擎的事件顺序不变），这里只把播放合在一起：
 * - 从 events[i] 起收集连着的 AI 走位，每人一次；走完紧跟的本人休息之类状态变化（如"休息"回血）挪到这批走完以后一起放；
 * - 夹着的瞬时事件（文字、音效、转身）也挪到走完以后放（转身要在走完以后才不会被走位的朝向盖掉）；
 * - 碰到出手、别人的状态变化（发现、登场……）、剧本事件就停：出手的人自己的走位已经跟着这批走完，出手动画仍然单独放；
 * - fits 判断这批人（起点和终点）能不能同在一个画面里，放不下就分批。
 * 少于两个人返回 null（照常一个个放）。
 */
export function walkBatch(
  events: BattleEvent[],
  i: number,
  fits: (cells: Cell[]) => boolean = () => true,
): { n: number; walks: MoveEvent[]; after: BattleEvent[] } | null {
  if (!isAiWalk(events[i])) return null;
  const walks: MoveEvent[] = [], after: BattleEvent[] = [];
  const walked = new Set<number>(), settled = new Set<number>();
  const cells: Cell[] = [];
  let end = i, pending: BattleEvent[] = [];
  for (let j = i; j < events.length; j++) {
    const e = events[j];
    if (batchPassThrough(e)) {
      if (e.type === 'face' && !walked.has(e.uid)) break; // 还没走的人先转身：不挪到走完以后
      pending.push(e);
      continue;
    }
    if (isAiWalk(e)) {
      if (walked.has(e.uid)) break;
      const next = [...cells, e.path[0], e.path[e.path.length - 1]];
      if (walks.length && !fits(next)) break;
      cells.push(e.path[0], e.path[e.path.length - 1]);
      walked.add(e.uid);
      walks.push(e);
      after.push(...pending);
    } else if (batchFamily(e) === 'state' && 'uid' in e && e.uid !== null && walked.has(e.uid) && !settled.has(e.uid)) {
      settled.add(e.uid);
      after.push(...pending, e);
    } else break;
    pending = [];
    end = j;
  }
  return walks.length > 1 ? { n: end - i + 1, walks, after } : null;
}
