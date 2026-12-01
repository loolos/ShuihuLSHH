// 试打时我方好汉的 AI【新】（负责人 2026-12-01）：像真人一样用上一看就会的小技巧，让试打胜率更接近真人。
// 只给 tools/sim-pack.ts 的我方用；敌方、友军仍走 src/rules/ai.ts（负责人：敌人本来就不该太聪明）。SIM_AI=old 切回旧逻辑对照。
//
// 1. 不能死的人（剧本里他倒下就判负的我方，原版关卡的主角）：只在安全或打得倒人时出手，否则退到队友身后、敌人够得着最少的格子防御；
//    体力不到六成先吃药；别人的回复技先给他（不到四分之三就治）。每回合最后才动。
// 2. 集火、补刀：按对方真实的防御、敏捷、朝向算预期伤害（同单挑 AI），打得倒的、打残了的优先；一个人打完下一个人重新算，自然就集火了。
// 3. 落脚点安全：出手和赶路都按「下回合够得着这格的敌人会打过来多少」扣分；身边没队友、会被围就不强行军冲过去。
//    全场连着两回合没人受伤（敌人守着不动）就不再顾忌，照常往前打，免得僵住。
import type { Battle, StageInput } from '../src/rules/battle.ts';
import { forcedExtra } from '../src/rules/battle.ts';
import type { Cell } from '../src/rules/board.ts';
import { previewAttack } from '../src/rules/combat.ts';
import type { SkillDef } from '../src/rules/data.ts';
import type { PasCond } from '../src/formats/pas.ts';
import { allyChargePlan, healIfLow, healPlan, planAi, withCharge, type AiPlan } from '../src/rules/ai.ts';
import { attackRange, attackSkill, dist, facingTowards, type Unit } from '../src/rules/unit.ts';
import { falloffSkill, isHealSkill, isRechargeSkill, isSupportSkill, learnedSkills } from '../src/rules/skills.ts';

export const SMART = process.env.SIM_AI !== 'old';

/** 风险折算：预期挨打的体力 × ALPHA 抵一点打出去的伤害；不能死的人 × VIP_ALPHA */
const ALPHA = Number(process.env.SIM_ALPHA ?? 0.6);
const VIP_ALPHA = Number(process.env.SIM_VIP_ALPHA ?? 1);
/** 不能死的人：下回合预期挨打到现有体力的这个比例就开始躲 */
const VIP_SAFE = Number(process.env.SIM_VIP_SAFE ?? 0.4);
/** 打倒一个敌人另加：他每回合能打我方的预期伤害 × KILL_TURNS */
const KILL_TURNS = 2;
/** 赶路：风险等于自己全部体力时，抵 MARCH_CELLS 格的路 */
const MARCH_CELLS = Number(process.env.SIM_MARCH ?? 10);
/** 赶路的落脚处 2 格内有队友：风险只算这么多（去帮手不算孤身冒进） */
const GROUPED = Number(process.env.SIM_GROUPED ?? 0);

/** 剧本里「他倒下就判负」的我方单位（角色号 1000 = 主角），和这种友军跟着走的我方 */
export function vipUids(b: Battle, input: StageInput): Set<number> {
  const chars = new Set<number>();
  // 条件树里「或」连着的死亡条件（诱敌蓼儿洼：阮小五或阮小七死就判负）也算
  const walk = (c: PasCond) => {
    if ('op' in c) { if (c.op === 'or') { walk(c.a); walk(c.b); } }
    else if (c.type === 1) chars.add(c.arg === 1000 ? 0 : c.arg >= 1000 ? c.arg - 1000 : c.arg);
  };
  for (const k of input.blocks) {
    if (b.hasFired(k.index) || !k.ops.some((o) => o.op === 30)) continue;
    if (k.trigger.kind === 'death') chars.add(k.trigger.char === 1000 ? 0 : k.trigger.char);
    else if (k.trigger.kind === 'cond') walk(k.cond);
  }
  const out = new Set(b.active().filter((u) => u.side === 'player' && chars.has(u.classId)).map((u) => u.uid));
  // 倒下就判负的友军跟着某个我方走（护母奔延安的王母跟着王進）：带她的人也得小心，她就站在他身边
  for (const a of b.active()) if (a.side === 'ally' && a.ai.mode === 5 && chars.has(a.classId)) { const l = b.unitByChar(a.ai.target); if (l?.side === 'player') out.add(l.uid); }
  return out;
}

/** 每局的状态：上回合各人体力、连着几回合没人受伤（休息回血不算） */
const quiet = new WeakMap<Battle, { hp: Map<number, number>; turns: number; turn: number }>();
/** 我方回合开头调用一次：记下全场是不是僵住了 */
export function noteTurn(b: Battle) {
  const hp = new Map(b.units.map((u) => [u.uid, u.alive && u.present ? u.hp : 0]));
  const q = quiet.get(b);
  if (!q) { quiet.set(b, { hp, turns: 0, turn: b.turn }); return; }
  if (q.turn === b.turn) return;
  const hurt = [...hp].some(([k, v]) => v < (q.hp.get(k) ?? 0));
  q.turns = hurt ? 0 : q.turns + 1;
  q.hp = hp;
  q.turn = b.turn;
}
const stalled = (b: Battle) => (quiet.get(b)?.turns ?? 0) >= 2;

interface Threat { e: Unit; r: number; dmg: number; targets: number }

/** 敌人一招打这个人的预期伤害（命中率 × 普通 / 必杀加权）；朝向按正面算 */
function expected(att: Unit, def: Unit, skill: SkillDef, at: Cell, from: Cell): number {
  const a = { ...att, x: from.x, y: from.y, facing: facingTowards(from, at, att.facing) };
  const d = { ...def, x: at.x, y: at.y };
  const p = previewAttack(a as Unit, d as Unit, skill);
  const c = p.crit / 100;
  return (p.hit / 100) * (p.damage * (1 - c) + p.critDamage * c);
}

/** 下回合可能打过来的敌人：够得着的半径（同 sim-orders 的 threatsAt）、打这个人的预期伤害、它够得着的我方人数 */
function threats(b: Battle, u: Unit): Threat[] {
  const mates = b.active().filter((x) => x !== u && (x.side === 'player' || x.side === 'ally') && !b.spectators.has(x.uid));
  const out: Threat[] = [];
  for (const e of b.foesOf(u)) {
    if (e.side !== 'enemy' || b.isBound(e) || e.stunTurns > 0) continue;
    const [, hi] = attackRange(e, b.data);
    const still = e.ai.mode === 8 || e.ai.mode === 11 || e.ai.mode === 12 || e.ai.mode === 13 || e.ai.mode === 14;
    const r = still ? hi : e.stats.move + hi;
    if (dist(e, u) > r + u.stats.move + 2) continue;
    const skills = [attackSkill(e, b.data), ...learnedSkills(e, b.data).filter((s) => !isSupportSkill(s) && !s.drug && !s.calm && s.mpCost <= e.mp)];
    const front = { x: u.x + Math.sign(e.x - u.x), y: u.y + (e.x === u.x ? Math.sign(e.y - u.y) : 0) };
    const dmg = Math.max(...skills.map((s) => expected(e, u, s, u, front)));
    // 追击指定的人（模式 1、10：双夺宝珠寺、怒破何观察专追杨志）：追的就是他就全算，追别人就不算
    const chase = (e.ai.mode === 1 || e.ai.mode === 10) && e.ai.target ? b.unitByChar(e.ai.target) : undefined;
    if (chase && chase !== u && chase.alive && chase.present) continue;
    const targets = chase === u ? 1 : 1 + mates.filter((m) => dist(e, m) <= r).length;
    out.push({ e, r, dmg, targets });
  }
  return out;
}

/** 站在 c 下回合预期挨的打（够得着的敌人按它可选的目标数分摊；skip：这一下就打倒的人不算；wary：不能死的人往坏处想，只按目标数的平方根分摊） */
function risk(ts: Threat[], c: Cell, skip?: Set<Unit>, wary = false): number {
  let s = 0;
  for (const t of ts) if (!skip?.has(t.e) && dist(t.e, c) <= t.r) s += t.dmg / (wary ? Math.sqrt(t.targets) : t.targets);
  return s;
}

/** 这格附近（2 格内）有没有队友 */
const grouped = (b: Battle, u: Unit, c: Cell) => b.active().some((x) => x !== u && (x.side === 'player' || x.side === 'ally') && dist(x, c) <= 2);

/**
 * 我方好汉这一步怎么走。返回 null 表示照旧走 planAi（关卡给了特殊模式等）。
 * vip：这人倒下就判负。
 */
export function smartPlan(b: Battle, u: Unit, vip: Set<number>): AiPlan {
  const m = u.ai.mode;
  // 关卡给了特殊模式、抢囚车（法场劫人：要挤到车旁推车）等，照旧走 planAi
  if ((m !== 0 && m !== 7 && m !== 9) || u.panicTurns || b.escape?.hold || b.cart || b.spectators.has(u.uid)) return planAi(b, u);
  const isVip = vip.has(u.uid);
  // 先照顾人：不能死的人体力不到四分之三就治；其余照旧（自己快不行了吃药、给不到一半的人回血、援气）
  const vh = vipHeal(b, u, vip);
  if (vh) return vh;
  const heal = healIfLow(b, u) ?? healPlan(b, u) ?? allyChargePlan(b, u);
  if (heal) return heal;

  const ts = threats(b, u);
  const calm = stalled(b);
  const alpha = calm ? 0 : isVip ? VIP_ALPHA : ALPHA;
  const hurt = u.hp < u.stats.maxHp * 0.4;
  const reach = b.reachOf(u, u.stats.move);
  const occ = b.occupancy(u);
  const duels = b.duelPairs();
  const foes = b.aiFoesOf(u);
  const skills = [attackSkill(u, b.data), ...learnedSkills(u, b.data).filter((s) => !isSupportSkill(s) && !s.drug && !s.calm && s.mpCost <= u.mp)];
  const threatOf = new Map(ts.map((t) => [t.e, t]));
  b.refreshChains();

  let best: { score: number; at: Cell; skill?: SkillDef; cell?: Cell; target?: Unit } | null = null;
  let ties = 0;
  const consider = (o: NonNullable<typeof best>) => {
    if (!best || o.score > best.score + 1e-9) { best = o; ties = 1; }
    else if (Math.abs(o.score - best.score) <= 1e-9 && b.rng.int(++ties) === 0) best = o;
  };
  // 不能死的人也按「够得着的敌人个数」管住（同开局不冒头）：多于 4 个、又比队友（中位数）多 2 个以上就当送命
  const reachN = (c: Cell, skip?: Set<Unit>) => ts.filter((t) => !skip?.has(t.e) && dist(t.e, c) <= t.r).length;
  const mateN = b.active().filter((x) => x !== u && x.side === 'player' && !b.spectators.has(x.uid)).map((x) => reachN(x)).sort((p, q) => p - q);
  const crowd = Math.max(4, (mateN[mateN.length >> 1] ?? 0) + 1);
  const mobbed = (c: Cell, skip?: Set<Unit>) => (isVip && !calm && reachN(c, skip) > crowd ? 2 * u.stats.maxHp : 0);
  // 一个人送命的代价：体力全丢，不能死的人更重
  // 不能死的人：预期挨打超过现有体力的 VIP_SAFE 就开始重罚，到全部体力时罚满（体力多的照样上去打，快不行了才退）
  const death = (r: number) => (isVip ? 5 * u.stats.maxHp * Math.min(1, Math.max(0, (r / Math.max(1, u.hp) - VIP_SAFE) / (1 - VIP_SAFE))) : r >= u.hp ? u.stats.maxHp : 0);

  for (const n of reach.values()) {
    const at = { x: n.x, y: n.y };
    const self = { ...u, x: n.x, y: n.y } as Unit;
    for (const skill of skills)
      for (const cell of b.skillCells(u, skill, at)) {
        if (skill.volley && !foes.some((t) => dist(t, cell) <= Math.max(1, skill.area) + 1)) continue;
        const hit = b.affected(u, skill, cell, at, occ);
        if (!hit.length || hit.some((t) => b.isBound(t) || !(duels.get(t)?.has(u) ?? true))) continue;
        let value = 0;
        const killed = new Set<Unit>();
        for (const t of hit) {
          if (b.walled(t, at)) continue;
          const p = previewAttack(self, t, falloffSkill(skill, self, cell, t));
          const h = p.hit / 100, c = p.crit / 100;
          const e = h * (Math.min(p.damage, t.hp) * (1 - c) + Math.min(p.critDamage, t.hp) * c);
          const pKill = p.damage >= t.hp ? h : p.critDamage >= t.hp ? h * c : 0;
          if (pKill >= 0.5) killed.add(t);
          const hurtBonus = 1 + 0.5 * (1 - t.hp / t.stats.maxHp);
          const tDmg = threatOf.get(t)?.dmg ?? expected(t, u, attackSkill(t, b.data), at, t);
          value += e * hurtBonus + pKill * (KILL_TURNS * tDmg + 0.3 * t.stats.maxHp);
        }
        if (value <= 0) continue;
        const r = risk(ts, at, killed, isVip);
        const onCell = b.unitAt(cell.x, cell.y);
        const target = onCell && hit.includes(onCell) ? onCell : hit[0];
        // 远射技只打一个人：没有别的招可用才用（同 bestAttack）
        const lone = skill.volley && hit.length < 2 ? 0.5 : 1;
        consider({ score: value * lone - alpha * r - (calm ? 0 : death(r)) - mobbed(at, killed), at, skill, cell, target });
      }
  }
  // 不出手、找个安全的地方防御：不能死的人、残血的人才考虑（其余的人打得到就打，免得畏手畏脚）
  if ((isVip || hurt) && !calm && best) {
    const safe = safeCell(b, u, ts, reach, isVip);
    const r = risk(ts, safe, undefined, isVip) * 0.3; // 防御：命中 × 0.4、伤害 × 0.7
    const s = -alpha * r - death(r) - mobbed(safe);
    if (s > (best as { score: number }).score) return { path: b.pathOf(reach, safe) };
  }
  if (process.env.TRACE_SMART && best) { const o = best as { at: Cell; score: number; skill: SkillDef; target: Unit }; console.log(`  ${b.turn} ${u.name}${isVip ? '(保)' : ''} 体力 ${u.hp} 打 ${o.target.name} 用 ${o.skill.name} 站 (${o.at.x},${o.at.y}) 分 ${o.score.toFixed(0)} 风险 ${risk(ts, o.at, undefined, isVip).toFixed(0)} 威胁 ${ts.length}${calm ? ' 僵' : ''}`); }
  if (best) {
    const o = best as { at: Cell; skill: SkillDef; cell: Cell; target: Unit };
    return { path: b.pathOf(reach, o.at), target: o.target, skill: o.skill, cell: o.cell };
  }
  // 打不到人
  if (!calm && (isVip || (hurt && ts.length))) {
    const safe = safeCell(b, u, ts, reach, isVip);
    return { path: b.pathOf(reach, safe), rest: u.hp < u.stats.maxHp };
  }
  return march(b, u, ts, calm);
}

/** 敌人够得着最少、离队友（中位数位置）近的格子；不能死的人站在队友身后 */
function safeCell(b: Battle, u: Unit, ts: Threat[], reach: ReturnType<Battle['reachOf']>, vip = false): Cell {
  const mates = b.active().filter((x) => x !== u && x.side === 'player' && !b.spectators.has(x.uid) && !b.isBound(x));
  const med = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1];
  const g = mates.length ? { x: med(mates.map((m) => m.x)), y: med(mates.map((m) => m.y)) } : { x: u.x, y: u.y };
  let best = { x: u.x, y: u.y }, bs = Infinity;
  for (const n of reach.values()) {
    if (b.unitAt(n.x, n.y) && (n.x !== u.x || n.y !== u.y)) continue;
    const s = risk(ts, n, undefined, vip) * 1000 / Math.max(1, u.stats.maxHp) + (vip ? 30 * ts.filter((t) => dist(t.e, n) <= t.r).length : 0) + dist(n, g);
    if (s < bs) { bs = s; best = { x: n.x, y: n.y }; }
  }
  return best;
}

/** 不能死的人体力不到四分之三：够得着就用回复技先治他 */
function vipHeal(b: Battle, u: Unit, vip: Set<number>): AiPlan | null {
  const need = b.active().filter((t) => vip.has(t.uid) && t.hp < t.stats.maxHp * 0.75);
  if (!need.length) return null;
  const skills = learnedSkills(u, b.data).filter((k) => isHealSkill(k) && k.mpCost <= u.mp);
  if (!skills.length) return null;
  const reach = b.reachOf(u, u.stats.move);
  const occ = b.occupancy(u);
  for (const n of reach.values())
    for (const skill of skills)
      for (const cell of b.skillCells(u, skill, n)) {
        const hit = b.affected(u, skill, cell, n, occ);
        if (hit.some((t) => need.includes(t)) && !(skill.cure && hit.some((t) => b.isBound(t)))) return { path: b.pathOf(reach, n), skill, cell };
      }
  return null;
}

/** 赶路：往最近的敌人走，但别独自走进敌人够得着的地方；体力满、终点又安全才强行军 */
function march(b: Battle, u: Unit, ts: Threat[], calm: boolean): AiPlan {
  const goals = b.aiFoesOf(u).map((t) => ({ x: t.x, y: t.y }));
  if (!goals.length) return {};
  const field = b.fieldFor(u, goals);
  const w = b.board.width;
  const cost = (c: Cell) => field[c.y * w + c.x] + (calm ? 0 : (MARCH_CELLS * risk(ts, c)) / Math.max(1, u.hp) * (grouped(b, u, c) ? GROUPED : 1));
  const pick = (budget: number) => {
    const reach = b.reachOf(u, budget);
    let best = { x: u.x, y: u.y, cost: 0 }, bc = cost(u);
    for (const n of reach.values()) {
      if (b.unitAt(n.x, n.y) && (n.x !== u.x || n.y !== u.y)) continue;
      const c = cost(n);
      if (c < bc - 1e-9) { bc = c; best = n; }
    }
    return { reach, best, bc };
  };
  const normal = pick(u.stats.move);
  if (u.hp >= u.stats.maxHp) {
    const forced = pick(u.stats.move + forcedExtra(u));
    if (forced.bc < normal.bc - 1e-9 && field[forced.best.y * w + forced.best.x] < field[normal.best.y * w + normal.best.x] && (calm || risk(ts, forced.best) === 0))
      return { path: b.pathOf(forced.reach, forced.best) };
  }
  const plan: AiPlan = normal.best.x === u.x && normal.best.y === u.y ? {} : { path: b.pathOf(normal.reach, normal.best) };
  if (u.hp >= u.stats.maxHp) return withCharge(b, u, plan);
  const lackHp = 1 - u.hp / u.stats.maxHp;
  const lackMp = u.stats.maxMp > 0 ? 1 - u.mp / u.stats.maxMp : 0;
  const charge = learnedSkills(u, b.data).find(isRechargeSkill);
  if (charge && lackMp > lackHp) {
    const end = plan.path?.at(-1) ?? { x: u.x, y: u.y };
    return { ...plan, skill: charge, cell: { x: end.x, y: end.y } };
  }
  return { ...plan, rest: true };
}

/** 本回合我方的出手次序：不能死的人最后动（先看清局面） */
export function actOrder(units: Unit[], vip: Set<number>): Unit[] {
  return [...units.filter((u) => !vip.has(u.uid)), ...units.filter((u) => vip.has(u.uid))];
}

