// 水浒大富翁（§15.42）：比武——一颗骰子加本事；路上碰上别家（寻仇、劫纲、拿人、抡斧子）；凑帮手、结算输赢。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局；拆文件只是为了好找，规则不变。
import { YZ_HELP_POWER } from './yangzhi.ts';
import { ARRIVE_STEPS } from './arrive.ts';

import { BOARD, MAX_LEVEL } from './board.ts';

import { CARRIER_POWER, CARRIER_POWER_BIG, GUARD_POWER, HELP_BONUS, HELP_FEE, HELP_POWER, JOIN_NEAR, JOIN_NEAR_FROM, LEADER_SHARE, leaderLulin, LOOT_SHARE, missionOf, convoyRep, MISSION_FINE, ROB_CONVOY_PTS, MISSIONS, ROB_FINE, ROB_JAIL_DIFF } from './convoy.ts';

import { repName, REP_TOP, TROOP_COST, TROOP_POWER, TROOP_REP } from './factions.ts';
import type { Fuweng } from './game.ts';

import { ARROW_POWER, ARROW_RANGE, AXE_FAIL, AXE_PCT, HERO_POWER, LU_HELP_POWER, RUAN_LAND_POWER, RUAN_NEAR, RUAN_ROB_POWER, RUAN_WATER, RUAN_WATER_POWER, REVENGE_FAIL, REVENGE_MUL, ZHEN_RANGE } from './heroes.ts';

import { BOUNTY_FAIL, JIN_SPY, SPY_PAY, SPY_REP } from './law.ts';

import { SEIZE_DEF, WUSONG_SEIZE } from './inns.ts';
import { LC_HOLD } from './linchong.ts';

import type { Fight } from './types.ts';

import { inJk } from './zones.ts';

import { WAR_HEART } from './war-help.ts';


/** 沦陷战金纲金兵押运 */
export const JIN_ESCORT = 1;

/** 掷一颗骰子比武：进攻方 a 点本事、防守方 d 点本事，平手算防守方赢；返回进攻方赢的机会 */
/** 花荣百发百中（负责人 2026-12-06 改：比武掷两颗骰子取大的；原先掷出 1、2 重掷一次） */
/** 一颗骰子各点的机会（best = 掷两颗取大的：点数 v 的机会 (2v - 1) / 36） */
export function dieOdds(best = false): number[] {
  return [1, 2, 3, 4, 5, 6].map((v) => (best ? (2 * v - 1) / 36 : 1 / 6));
}
export function winChance(a: number, d: number, aReroll = false, dReroll = false): number {
  const pa = dieOdds(aReroll), pd = dieOdds(dReroll);
  let w = 0;
  for (let x = 1; x <= 6; x++) for (let y = 1; y <= 6; y++) if (x + a > y + d) w += pa[x - 1] * pd[y - 1];
  return w;
}

/** 阮氏三雄的「水边」：水边的格子和它们前后 RUAN_NEAR 格（负责人 2026-12-09；地图上阮氏三雄是玩家时标出来） */
export function inWater(i: number): boolean {
  const n = BOARD.length;
  for (let d = -RUAN_NEAR; d <= RUAN_NEAR; d++) if (RUAN_WATER.includes(BOARD[(i + d + n) % n].name)) return true;
  return false;
}

export const fightMethods = {
  /** 这回合路上（走过的和停下的格子）碰上的别家：押运队可以劫，被通缉的可以拿；一回合只碰一回 */
  encounter(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, me = s.players[who];
    const path = new Set(this.lastPath);
    this.lastPath = [];
    if (!path.size) return 'go';
    // 花荣百步穿杨（负责人 2026-12-06）：停下的地方往前 ARROW_RANGE 格内的也射得着（只算劫纲、拿人）
    const ahead = new Set<number>();
    if (me.hero === 'huarong') for (let k = 1; k <= ARROW_RANGE; k++) ahead.add((me.pos + k) % BOARD.length);
    // 负责人 2026-12-10：一路上碰到好几个通缉犯，拿通缉星最多的那个（一样多按座次）
    const reach = (j: number) => { const q = s.players[j]; return !q.out && !q.jail && (path.has(q.pos) || ahead.has(q.pos)); };
    let mostWanted = -1;
    for (let d = 1; d < s.players.length; d++) {
      const j = (who + d) % s.players.length;
      if (me.hero !== 'songjiang' && reach(j) && this.canHunt(who, s.players[j].pos) && !(me.hero === 'huarong' && path.has(s.players[j].pos)) && this.stars(j) > (mostWanted < 0 ? 0 : this.stars(mostWanted))) mostWanted = j;
    }
    for (let d = 1; d < s.players.length; d++) {
      const j = (who + d) % s.players.length, q = s.players[j];
      if (q.out || q.jail) continue;
      const near = path.has(q.pos), ranged = !near && ahead.has(q.pos);
      if (!near && !ranged) continue;
      // 负责人 2026-12-06：花荣劫纲、拿人只能对往前 ARROW_RANGE 格里的人下手，路上走过的、落脚那格的都不算（2026-12-07 去掉落脚那格）
      const arrowOnly = me.hero === 'huarong' && near;
      // 负责人 2026-12-06：武松有仇必报，三回合内武松走过仇家（原先谁走到谁都算）
      const avenger = near && this.grudgeOn(who, j) ? who : -1; // 负责人 2026-12-06 改：必须武松自己走过仇家
      if (avenger >= 0) {
        const foe = avenger === who ? j : who, g = this.grudgeOf(avenger, foe)!;
        const fr: Fight = { kind: 'revenge', def: foe, atk: avenger, defs: [], atks: [], resume: 0, at: 0 };
        const pc = Math.round(this.fightOdds(fr) * 100);
        return this.ask({
          kind: 'revenge', who: avenger, other: foe, title: '有仇必报',
          text: `${s.players[foe].name}${g.why}，这笔账武松还记着（${g.amt} 两）。寻仇比武各掷一颗骰子再加：${this.powerText(fr)}。赢了讨回 ${Math.round(g.amt * REVENGE_MUL)} 两、官府 -1；输了赔 ${this.inf(REVENGE_FAIL)} 两汤药钱。不管寻不寻，这笔仇都算了结。胜算约 ${pc}%。`,
          options: [{ key: 'go', label: `寻仇（讨回 ${Math.round(g.amt * REVENGE_MUL)} 两）` }, { key: 'no', label: '算了' }],
        });
      }
      // 负责人 2026-12-06：和拿人一样，要劫的人自己走过押运的才算；押运的走过别人身边不问
      // 负责人 2026-12-19：杨志不劫纲
      if (!me.convoy && q.convoy && !arrowOnly && me.hero !== 'yangzhi') {
        const carrier = j, robber = who;
        const c = s.players[carrier].convoy!, m = missionOf(this.s, c.m);
        const fc: Fight = { kind: 'convoy', def: carrier, atk: robber, defs: [], atks: [], resume: 0, at: 0, ranged };
        const pc = Math.round(this.fightOdds(fc) * 100);
        // 满江红里说清楚劫的是哪边的纲（负责人 2026-12-12）
        const cn = repName(convoyRep(s, m), s), whose = !inJk(s) ? '' : m.shang ? '劫商帮纲是得罪商帮。' : m.jin ? '劫金纲是跟金人作对（帮宋）。' : '劫宋纲是跟宋廷作对（帮金）。';
        return this.ask({
          kind: 'convoy', who: robber, other: carrier, ranged,
          title: `撞上${this.mName(m)}`,
          text: `${s.players[carrier].name}押着${this.mName(m)}（赏银 ${this.missionPay(m)} 两${c.guard ? '，雇了镖师' : ''}）${ranged ? '就在前头，花荣隔空放箭射得着' : '从这里过'}。劫下来能分走 ${Math.round(this.missionPay(m) * LOOT_SHARE)} 两，你是主犯再另拿 ${Math.round(this.missionPay(m) * LEADER_SHARE)} 两、绿林 +${leaderLulin(m.reward)}，但${cn} -1、商帮 -1；没劫成赔 ${this.inf(ROB_FINE)} 两、${cn} -1，输 ${ROB_JAIL_DIFF} 点以上当场被拿住坐牢；别家会选边站，帮着劫或帮着护送（每个帮手 +1，押纲的有随纲官兵）。比武各掷一颗骰子再加：${this.powerText(fc)}。眼下胜算约 ${pc}%。${whose}`,
          options: [{ key: 'rob', label: `劫纲（${cn} -1，绿林 +1）` }, { key: 'no', label: '不理，走自己的路' }],
        });
      }
      // 负责人 2026-12-05：只有拿人的一方走动、路过被通缉的人时才能拿；被通缉的自己走过别人身边不算
      const wj = this.stars(j);
      if (wj && j === mostWanted && this.open('law') && !arrowOnly) {
        const hunter = who, target = j, stars = wj;
        const fb: Fight = { kind: 'bounty', def: target, atk: hunter, defs: [], atks: [], resume: 0, at: 0, ranged };
        const pc = Math.round(this.fightOdds(fb) * 100);
        return this.ask({
          kind: 'bounty', who: hunter, other: target, ranged,
          title: '悬赏拿人',
          text: `${ranged ? '花荣看见前头有个要犯，隔空一箭就能射倒。' : ''}${s.players[target].name}是${this.lawAt(target, q.pos).spy ? (this.localRep(q.pos) === 'jin' ? '宋朝细作' : '金国细作') : '要犯'}（${'★'.repeat(stars)}），${this.localRep(q.pos) === 'jin' ? '金营' : '官府'}悬赏 ${this.bountyPay(target, q.pos, stars)} 两。拿住送官：${this.localRep(q.pos) === 'jin' ? '金国' : inJk(s) ? '宋廷' : '官府'} +1、绿林 -1；拿不住要赔 ${this.inf(BOUNTY_FAIL)} 两汤药钱。比武各掷一颗骰子再加：${this.powerText(fb)}。胜算约 ${pc}%。`,
          options: [{ key: 'hunt', label: `拿人领赏（${this.bountyPay(target, q.pos, stars)} 两）` }, { key: 'no', label: '放他一马' }],
        });
      }
      // 李逵双斧开路（负责人 2026-12-06）：停在别家好汉那一格才能抡斧子（原先走过就算；越狱保留 6 点后改的）
      if (near && q.pos === me.pos && me.hero === 'likui') {
        const fa: Fight = { kind: 'axe', def: j, atk: who, defs: [], atks: [], resume: 0, at: 0 };
        const pc = Math.round(this.fightOdds(fa) * 100), amt = Math.round(q.cash * AXE_PCT);
        return this.ask({
          kind: 'axe', who, other: j, title: '双斧开路',
          text: `${q.name}就在同一格，黑旋风手痒。抡斧子打一架：赢了抢走他 ${Math.round(AXE_PCT * 100)}% 的现银（${amt} 两），输了赔 ${this.inf(AXE_FAIL)} 两汤药钱；打不打得赢都官府 -1。比武各掷一颗骰子再加：${this.powerText(fa)}。胜算约 ${pc}%。`,
          options: [{ key: 'go', label: `抡斧子（抢 ${amt} 两）` }, { key: 'no', label: '忍了' }],
        });
      }
    }
    // 鲁智深拳打镇关西（负责人 2026-12-21）：路上或停下的地方前后 ZHEN_RANGE 格内有身家第一的别家，替穷苦人出头
    if (me.hero === 'luzhishen' && !me.jail) {
      const j = this.zhenTarget(who), q = s.players[j];
      if (j >= 0 && !q.jail && (path.has(q.pos) || this.ringDist(me.pos, q.pos) <= ZHEN_RANGE)) return this.offerZhen(who, j);
    }
    return 'go';
  },

  /** 棋盘上两格隔几步（绕圈取近的一边） */
  ringDist(this: Fuweng, a: number, b: number): number {
    const n = BOARD.length, d = Math.abs(a - b) % n;
    return Math.min(d, n - d);
  },

  /** 比武一方的骰子（花荣掷了两颗就带上两颗，动画里都画出来） */
  shotOf(this: Fuweng, who: number): { dice?: number[] } {
    const d = this.shots.get(who);
    return d ? { dice: d } : {};
  },

  /** 花荣百发百中：比武掷两颗骰子取大的（负责人 2026-12-06） */
  sureShot(this: Fuweng, who: number, v: number): number {
    const p = this.s.players[who];
    if (p.hero !== 'huarong') return v;
    const n = this.die(), best = Math.max(v, n);
    this.shots.set(who, [v, n]);
    this.log(`${p.name}百发百中：掷了 ${v} 和 ${n}，取 ${best}。`, who);
    return best;
  },

  /** 阮氏三雄的「水边」：水边的格子和它们前后 RUAN_NEAR 格（负责人 2026-12-09） */
  waterZone(this: Fuweng, i: number): boolean {
    return inWater(i);
  },

  /** 架两边的力气：一颗骰子 + 本事 + 帮手各 +1 + 镖师 + 关系 */
  fightPower(this: Fuweng, f: Fight): { a: number; d: number; aParts: string[]; dParts: string[] } {
    const P = this.s.players;
    const aParts: string[] = [], dParts: string[] = [];
    const add = (parts: string[], label: string, n: number) => n && parts.push(`${label} ${n > 0 ? '+' : ''}${n}`);
    const base = (parts: string[], lead: number, helpers: number[]) => {
      add(parts, '本事', HERO_POWER[P[lead].hero] ?? 0);
      add(parts, '醉意', P[lead].drunk?.n ?? 0);
      add(parts, '好汉助拳', P[lead].fist ?? 0);
      add(parts, '斧劲', P[lead].fury ? 1 : 0);
      add(parts, `帮手 ${helpers.length} 人`, HELP_POWER * helpers.length);
      // 负责人 2026-12-09：鲁智深最爱路见不平、拔刀相助，当帮手再 +1
      add(parts, '鲁智深拔刀相助', helpers.some((k) => P[k].hero === 'luzhishen') ? LU_HELP_POWER : 0);
    };
    base(aParts, f.atk, f.atks);
    base(dParts, f.def, f.defs);
    if (f.kind === 'convoy') add(dParts, '随纲官兵', P.length > 4 ? CARRIER_POWER_BIG : CARRIER_POWER);
    // 负责人 2026-12-09：阮氏三雄（带头或帮手）在水边比武 +2，劫纲再 +2；在哪里打看被劫、被拿的那家（劫寨看那块地）
    const at = f.tile ?? P[f.def].pos;
    if (this.waterZone(at)) {
      if ([f.atk, ...f.atks].some((k) => P[k].hero === 'ruan')) {
        add(aParts, '阮家兄弟水上功夫', RUAN_WATER_POWER);
        if (f.kind === 'convoy') add(aParts, '水路截纲', RUAN_ROB_POWER);
      }
      if ([f.def, ...f.defs].some((k) => P[k].hero === 'ruan')) add(dParts, '阮家兄弟水上功夫', RUAN_WATER_POWER);
    } else {
      // 负责人 2026-12-09：离了水，旱地上比武 -1（只算带头的）
      if (P[f.atk].hero === 'ruan') add(aParts, '阮家兄弟上了岸', RUAN_LAND_POWER);
      if (P[f.def].hero === 'ruan') add(dParts, '阮家兄弟上了岸', RUAN_LAND_POWER);
    }
    if (f.ranged) add(aParts, '百步穿杨', ARROW_POWER);
    if (f.kind === 'raid') {
      const lu = this.raidLulin ?? P[f.atk].rep.lulin;
      add(aParts, '山寨兄弟助阵', lu >= 5 ? 2 : lu >= 2 ? 1 : 0);
      add(aParts, `自家水寨 ${this.fightCamps(f.atk)} 座出人`, this.fightCamps(f.atk));
      if (P[f.def].rep.gov >= 2) add(dParts, '官府派兵', 1);
      if (this.s.level[f.tile!] >= MAX_LEVEL) add(dParts, '庄客护院', 1);
      // 负责人 2026-12-08：守寨的一方，自家每座山寨也 +1（山上兄弟下山帮着守）
      add(dParts, `自家水寨 ${this.fightCamps(f.def)} 座来援`, this.fightCamps(f.def));
    } else if (f.kind === 'huobing') {
      // 林冲火并王伦（负责人 2026-12-22）：寨主有喽啰助阵，自家每座水寨也来援
      add(dParts, '喽啰助阵', LC_HOLD);
      add(dParts, `自家水寨 ${this.fightCamps(f.def)} 座来援`, this.fightCamps(f.def));
    } else if (f.kind === 'seize') {
      add(dParts, '店主护店', SEIZE_DEF);
      if (P[f.atk].hero === 'wusong') add(aParts, '醉打蒋门神', WUSONG_SEIZE);
    } else if (f.kind === 'convoy') {
      if (P[f.def].convoy?.guard) add(dParts, '镖师', GUARD_POWER);
      if (f.troops) add(dParts, '调兵护纲', TROOP_POWER);
      // 负责人 2026-12-13：沦陷战里金纲有金兵押运，不论声望 +1
      if (inJk(this.s) && !this.s.stale && P[f.def].convoy && missionOf(this.s, P[f.def].convoy!.m).jin) add(dParts, '金兵押运', JIN_ESCORT);
      if (P[f.def].rep.gov >= 2) add(dParts, '官府派兵接应', 1);
      // 负责人 2026-12-06：押运的商帮 +4 以上也 +1（纲里也有商货，客商盼世道太平）
      if (this.shangAt(f.def) >= REP_TOP) add(dParts, '商帮雇人护纲', 1);
      if (P[f.atk].rep.lulin >= 2) add(aParts, '绿林兄弟助阵', 1);
      // 负责人 2026-12-19：杨志押纲，自家水寨出人护纲；军汉不肯出力 -1；杨志帮别家护纲 +1
      // 负责人 2026-12-19：水寨护纲最多 +1
      if (P[f.def].hero === 'yangzhi' && this.fightCamps(f.def)) add(dParts, '自家水寨出人护纲', 1);
      if (P[f.def].convoy?.weak) add(dParts, '纲队这回合不济', -P[f.def].convoy!.weak!);
      if (P[f.def].convoy?.boost) add(dParts, '军汉这回合精神足', P[f.def].convoy!.boost!);
      if (P[f.def].convoy?.power) add(dParts, '随行兵马', P[f.def].convoy!.power!);
      // 负责人 2026-12-19：杨志护纲自带 +1（负责人 2026-12-19 先定 +2，太强改 +1；自己押的、帮别家护的都算）
      if (P[f.def].hero === 'yangzhi' || f.defs.some((k) => P[k].hero === 'yangzhi')) add(dParts, '杨志护纲', YZ_HELP_POWER);
      // 负责人 2026-12-05：自己每有一座山寨，劫纲、劫寨时 +1；2026-12-10 改成扩成水寨（2 级）的才算
      add(aParts, `自家水寨 ${this.fightCamps(f.atk)} 座出人`, this.fightCamps(f.atk));
    } else if (f.kind === 'bounty') {
      if (P[f.def].rep.lulin >= 2) add(dParts, '绿林兄弟相助', 1);
      const auth = this.localRep(P[f.def].pos);
      if (auth && P[f.atk].rep[auth] >= 2) add(aParts, auth === 'jin' ? '金兵派人' : '官府派人', 1);
      // 负责人 2026-12-06：商帮 +4 以上也 +1，客商盼着世道太平
      if (this.shangAt(f.atk) >= REP_TOP) add(aParts, '商帮出资悬赏', 1);
      // 负责人 2026-12-12：心向宋的好汉（WAR_HEART 2 以上）拿金国 +2 以上的人 +1，天生多一份好处
      // 锄奸：精忠报国的人拿金国 +2 以上的人 +1（负责人 2026-12-14 从「心向宋的好汉」改成只有精忠报国）
      if (inJk(this.s) && this.loyal(f.atk) && P[f.def].rep.jin >= JIN_SPY) add(aParts, '锄奸', 1);
    }
    const sum = (parts: string[]) => parts.reduce((t, x) => t + Number(x.split(' ').pop()), 0);
    return { a: sum(aParts), d: sum(dParts), aParts, dParts };
  },

  /** 比武加值说明：「武松：本事 +1；宋江：镖师 +2」 */
  powerText(this: Fuweng, f: Fight): string {
    const { aParts, dParts } = this.fightPower(f), P = this.s.players;
    const one = (k: number, parts: string[]) => `${P[k].name}：${parts.length ? parts.join('、') : '不加'}`;
    return `${one(f.atk, aParts)}；${one(f.def, dParts)}；平手算${f.kind === 'convoy' ? '押运' : f.kind === 'raid' || f.kind === 'huobing' ? '守寨' : f.kind === 'seize' ? '店主' : f.kind === 'revenge' ? '仇家' : f.kind === 'axe' || f.kind === 'zhen' ? '挨打' : '被拿'}的赢`;
  },

  /** 进攻方赢的机会 */
  fightOdds(this: Fuweng, f: Fight): number {
    const { a, d } = this.fightPower(f), P = this.s.players;
    return winChance(a, d, P[f.atk].hero === 'huarong', P[f.def].hero === 'huarong');
  },

  /** 劫纲开打前问其他人帮哪边（排队，一人一问） */
  queueJoin(this: Fuweng): void {
    const s = this.s, f = s.fight!, m = missionOf(this.s, s.players[f.def].convoy!.m);
    // 官府 +2 以上：押运的可以用掉 1 点官府人情调兵护纲（负责人 2026-12-05；先定 +1，嫌电脑次次都用改 +2）
    const D = s.players[f.def], cr = convoyRep(s, m), jinC = cr === 'jin';
    // 商帮纲不能调兵（商帮 +4 另有雇人护纲）
    if (cr !== 'shang' && D.rep[cr] >= TROOP_REP && !D.out && this.open('power')) {
      s.queue!.push({
        kind: 'troops', who: f.def, other: f.atk, resume: ARRIVE_STEPS, at: -1,
        title: `${s.players[f.atk].name}要劫你的${this.mName(m)}`,
        text: `${s.players[f.atk].name}要劫你押的${this.mName(m)}。你在${jinC ? '金营' : '官府'}里说得上话，可以用掉 ${TROOP_COST} 点${jinC ? '金国' : '官府'}人情调兵护纲，比武 +${TROOP_POWER}。眼下：${this.powerText(f)}。`,
        options: [{ key: 'troops', label: `调兵护纲（${jinC ? '金国' : '官府'} -${TROOP_COST}）` }, { key: 'no', label: '不调兵' }],
      });
    }
    // 五家以上只问离押运的最近的 JOIN_NEAR 家（沿路前后都算，一样近的按座次）
    const n = BOARD.length, at = s.players[f.def].pos;
    const dist = (j: number) => { const d = Math.abs(s.players[j].pos - at) % n; return Math.min(d, n - d); };
    let asked = s.players.map((_, j) => j).filter((j) => j !== f.atk && j !== f.def && !s.players[j].out && !s.players[j].jail);
    if (s.players.length >= JOIN_NEAR_FROM) asked = [...asked].sort((x, y) => dist(x) - dist(y)).slice(0, JOIN_NEAR).sort((x, y) => x - y);
    const { a, d } = this.fightPower(f);
    for (const j of asked) {
      const q = s.players[j];
      s.queue!.push({
        kind: 'join', who: j, resume: ARRIVE_STEPS, at: -1,
        title: `${s.players[f.atk].name}劫${s.players[f.def].name}的${this.mName(m)}`,
        // 负责人 2026-12-11：提问只说谁劫谁、纲值多少、两边眼下多少点，规则放在「劫纲」提示里
        text: `${s.players[f.atk].name}要劫${s.players[f.def].name}押的${this.mName(m)}，这纲值 ${this.missionPay(m)} 两。眼下比武劫纲的 +${a}、押运的 +${d}，每个帮手再 +1。`,
        // 李逵只帮劫、不帮护送（负责人 2026-12-06）
        options: [
          ...(q.hero === 'yangzhi' ? [] : [{ key: 'atk', label: `帮着劫纲${!inJk(s) ? '' : m.jin ? '（跟金人作对，帮宋）' : '（跟宋廷作对，帮金）'}` }]),
          ...(q.hero === 'likui' ? [] : [{ key: 'def', label: `帮着护送${!inJk(s) ? '' : m.jin ? '（帮金）' : '（帮宋）'}` }]),
          { key: 'no', label: '袖手旁观' },
        ],
      });
    }
  },

  resolveFight(this: Fuweng): void {
    const s = this.s, f = s.fight!, P = s.players;
    s.fight = null;
    // 负责人 2026-12-11：站边同时揭晓
    if (f.joinAtks) f.atks.push(...f.joinAtks);
    if (f.joinDefs) f.defs.push(...f.joinDefs);
    f.joinAtks = f.joinDefs = undefined;
    const { a, d, aParts, dParts } = this.fightPower(f);
    // 负责人 2026-12-06：醉意打一架就用完
    for (const k of [f.atk, f.def]) if (P[k].drunk) {
      P[k].drunk = undefined;
      this.log(`${P[k].name}这一架打完，酒劲也过了。`, k);
    }
    for (const k of [f.atk, f.def]) P[k].fury = undefined;
    for (const k of [f.atk, f.def]) P[k].fist = undefined;
    this.shots.clear();
    const x = this.sureShot(f.atk, this.die()), y = this.sureShot(f.def, this.die());
    const side = (lead: number, help: number[]) => [lead, ...help].map((k) => P[k].name).join('、');
    const atkWin = x + a > y + d;
    const convoy = f.kind === 'convoy';
    this.raidLulin = null;
    if (convoy && inJk(s)) {
      // 劫纲里站到金这边的（劫宋纲、护金纲），不管输赢都算帮过金（负责人 2026-12-13）
      const jinM = !!missionOf(this.s, P[f.def].convoy!.m).jin;
      for (const k of jinM ? [f.def, ...f.defs] : [f.atk, ...f.atks]) this.markJinAid(k, jinM ? '帮着护送金纲' : '劫了宋纲');
    }
    if (f.kind === 'huobing') {
      const how = (roll: number, parts: string[], tot: number) => `掷 ${roll}${parts.map((q) => `，${q}`).join('')}，共 ${tot}`;
      this.beats.push({
        t: 'fight', who: f.atk, atkWin, title: `火并王伦 · ${BOARD[f.tile!].name}`,
        atk: { ids: [f.atk], label: '火并', roll: x, power: a, parts: aParts, ...this.shotOf(f.atk) },
        def: { ids: [f.def], label: '守寨', roll: y, power: d, parts: dParts, ...this.shotOf(f.def) },
      });
      return this.resolveHuobing(f, atkWin, `${P[f.atk].name}${how(x, aParts, x + a)}；${P[f.def].name}${how(y, dParts, y + d)}`);
    }
    if (f.kind === 'seize') return this.resolveSeize(f, x + a - (y + d), x, y, a, d, aParts, dParts);
    if (f.kind === 'raid') return this.resolveRaid(f, x + a - (y + d), x, y, a, d, aParts, dParts);
    this.beats.push({
      t: 'fight', who: f.atk, atkWin,
      title: convoy ? `劫${missionOf(this.s, P[f.def].convoy!.m).name}` : f.kind === 'revenge' ? '有仇必报' : f.kind === 'axe' ? '双斧开路' : f.kind === 'zhen' ? '拳打镇关西' : `悬赏拿人（通缉${'★'.repeat(this.wanted(f.def))}）`,
      atk: { ids: [f.atk, ...f.atks], label: convoy ? '劫纲' : f.kind === 'revenge' ? '寻仇' : f.kind === 'axe' ? '抡斧' : f.kind === 'zhen' ? '出头' : '拿人', roll: x, power: a, parts: aParts, ...this.shotOf(f.atk) },
      def: { ids: [f.def, ...f.defs], label: convoy ? '护送' : f.kind === 'revenge' ? '仇家' : f.kind === 'axe' || f.kind === 'zhen' ? '挨打' : '被通缉', roll: y, power: d, parts: dParts, ...this.shotOf(f.def) },
    });
    const how = (roll: number, parts: string[]) => `掷 ${roll}${parts.map((t) => `，${t}`).join('')}，共 ${roll + sum(parts)}`;
    const sum = (parts: string[]) => parts.reduce((t, x) => t + Number(x.split(' ').pop()), 0);
    const score = `${side(f.atk, f.atks)}${how(x, aParts)}；${side(f.def, f.defs)}${how(y, dParts)}`;
    if (f.kind === 'convoy') {
      const c = P[f.def].convoy!, m = missionOf(this.s, c.m), cr = convoyRep(s, m);
      if (atkWin) {
        const robbers = [f.atk, ...f.atks], loot = Math.round(this.missionPay(m) * LOOT_SHARE), share = Math.floor(loot / robbers.length);
        const extra = Math.round(this.missionPay(m) * LEADER_SHARE);
        this.event(f.atk, `${this.mName(m)}被劫`, `${score}。${side(f.atk, f.atks)}劫走了${P[f.def].name}的${this.mName(m)}，${robbers.length > 1 ? `每人分得 ${share} 两，主犯${P[f.atk].name}另拿 ${extra} 两、共 ${share + extra} 两` : `得 ${share + extra} 两`}。`);
        P[f.def].convoy = null;
        for (const k of robbers) {
          this.cash(k, k === f.atk ? share + extra : share);
          // 负责人 2026-12-06：劫成了官府只追主犯，帮手不扣官府、商帮
          if (k === f.atk) {
            this.repFx(k, cr, -1);
            this.repFx(k, 'shang', -1); // 纲里也有商货
          }
          this.repFx(k, 'lulin', k === f.atk ? leaderLulin(m.reward) : 1); // 主犯在绿林里出了名，劫大纲名气更大
        }
        // 负责人 2026-12-11：鲁智深拔刀相助有回报——帮着劫成了，主犯也跟着在绿林里多 +1
        for (const k of f.atks) if (P[k].hero === 'luzhishen') {
          this.log(`${P[k].name}拔刀相助，江湖上都说${P[f.atk].name}请得动花和尚。`, f.atk);
          this.repFx(f.atk, 'lulin', 1);
        }
        // 负责人 2026-12-13：满江红里劫宋纲算帮金、劫金纲算帮宋，主犯记 1 点战功
        if (inJk(s) && s.fronts?.length) {
          const ws = m.jin ? 'song' : 'jin';
          this.log(`${P[f.atk].name}劫了${m.jin ? '金人' : '宋军'}的纲，${this.heroWar(ws, ROB_CONVOY_PTS, f.atk)}。`, f.atk);
        }
        // 负责人 2026-12-13：满江红里劫成了，主犯在帮的那边也 +1（劫宋纲金国 +1，劫金纲宋廷 +1）
        if (inJk(s)) this.repFx(f.atk, m.jin ? 'gov' : 'jin', 1);
        const fine = this.convoyFine(c);
        this.log(`${P[f.def].name}失陷官物，和误期一样罚银 ${fine} 两。`, f.def);
        this.charge(f.def, fine, null);
        this.repFx(f.def, cr, -1);
        this.yzLost(f.def, cr);
        this.grudge(f.def, f.atk, this.inf(MISSION_FINE), `劫了他押的${this.mName(m)}`);
      } else {
        const caught = y + d - (x + a) >= ROB_JAIL_DIFF;
        // 负责人 2026-12-11：谢银、官府赏各一份，帮手平分，人越少拿得越多
        const fee = f.defs.length ? Math.floor(this.inf(HELP_FEE) / f.defs.length) : 0, bonus = f.defs.length ? Math.floor(this.inf(HELP_BONUS) / f.defs.length) : 0;
        this.event(f.def, `${this.mName(m)}保住了`, `${score}。${side(f.def, f.defs)}打退了劫纲的，劫匪每人赔 ${this.inf(ROB_FINE)} 两${caught ? `，主犯${P[f.atk].name}输了 ${ROB_JAIL_DIFF} 点以上，当场被拿住送了官` : ''}${f.defs.length ? `；${P[f.def].name}的谢银 ${this.inf(HELP_FEE)} 两和官府赏 ${this.inf(HELP_BONUS)} 两由帮手${f.defs.map((k) => P[k].name).join('、')}平分，每人谢银 ${fee} 两、官府赏 ${bonus} 两` : ''}。`);
        for (const k of [f.atk, ...f.atks]) {
          this.charge(k, this.inf(ROB_FINE), f.def);
          this.repFx(k, cr, -1);
        }
        for (const k of f.defs) {
          this.charge(f.def, fee, k);
          if (bonus) this.cash(k, bonus);
          // 负责人 2026-12-11：鲁智深拔刀相助有回报——帮着护住了，他和押运的都官府 +1
          if (P[k].hero === 'luzhishen') {
            this.log(`${P[k].name}拔刀相助护住了${this.mName(m)}，官府记下了他和${P[f.def].name}的功劳。`, k);
            this.repFx(k, cr, 1);
            this.repFx(f.def, cr, 1);
          } else this.repFx(k, this.rand() < 0.5 ? cr : 'shang', 1); // 负责人 2026-12-06：谢银之外官府或商帮随机 +1（原先不加声望，电脑八成五都帮劫）
        }
        // 负责人 2026-12-06：骰子输得多，主犯直接坐牢（帮手不坐）
        if (caught && !P[f.atk].out) {
          this.caughtBounty([f.def, ...f.defs], f.atk);
          this.sendToJail(f.atk);
          if (f.atk === s.turn) s.again = false;
        }
      }
    } else if (f.kind === 'zhen') {
      this.resolveZhen(f, atkWin, score);
    } else if (f.kind === 'axe') {
      const amt = Math.round(P[f.def].cash * AXE_PCT);
      if (atkWin) {
        this.event(f.atk, '双斧开路', `${score}。${P[f.atk].name}抡着板斧砍翻了${P[f.def].name}，抢走 ${amt} 两。官府 -1。`);
        this.charge(f.def, amt, f.atk);
        this.grudge(f.def, f.atk, amt, '被他抡斧子抢了银子');
      } else {
        this.event(f.def, '黑旋风吃了亏', `${score}。${P[f.def].name}打退了${P[f.atk].name}，${P[f.atk].name}赔 ${this.inf(AXE_FAIL)} 两汤药钱。官府 -1。`);
        this.charge(f.atk, this.inf(AXE_FAIL), f.def);
      }
      this.localFx(f.atk, -1);
    } else if (f.kind === 'revenge') {
      const amt = f.amt ?? 0;
      if (atkWin) {
        this.event(f.atk, '有仇必报', `${score}。${P[f.atk].name}打翻了${P[f.def].name}，讨回 ${Math.round(amt * REVENGE_MUL)} 两。官府 -1。`);
        this.charge(f.def, Math.round(amt * REVENGE_MUL), f.atk);
        this.localFx(f.atk, -1);
      } else {
        this.event(f.def, '寻仇不成', `${score}。${P[f.def].name}挡住了${P[f.atk].name}，${P[f.atk].name}赔 ${this.inf(REVENGE_FAIL)} 两汤药钱。`);
        this.charge(f.atk, this.inf(REVENGE_FAIL), f.def);
      }
    } else {
      const stars = this.stars(f.def), here = this.localRep(P[f.def].pos);
      // 负责人 2026-12-12：被拿的人对方那边声望超过 2（+3 以上）才算细作：额外赏钱、拿人那边战功 +1、细作那边声望 -1
      const spySide = here === 'jin' ? 'gov' : 'jin';
      const spy = inJk(s) && (here === 'jin' || here === 'gov') && P[f.def].rep[spySide] > SPY_REP;
      if (atkWin) {
        const n = this.bountyPay(f.def, P[f.def].pos, stars);
        const extra = spy ? this.inf(SPY_PAY) : 0;
        this.event(f.atk, '拿人领赏', `${score}。${P[f.atk].name}拿住了${P[f.def].name}，押送官府，领赏 ${n} 两。`);
        this.cash(f.atk, n);
        if (spy) {
          const side = here === 'jin' ? 'jin' : 'song';
          const how = s.fronts?.length ? `，${this.heroWar(side, 1, f.atk)}` : '';
          this.event(f.atk, '拿住细作', `${P[f.def].name}是${side === 'jin' ? '宋朝' : '金国'}细作，${P[f.atk].name}另得 ${extra} 两赏钱${how}；${P[f.def].name}${side === 'jin' ? '宋廷' : '金国'} -1。`);
          this.cash(f.atk, extra);
        }
        this.localFx(f.atk, 1, P[f.def].pos);
        this.repFx(f.atk, 'lulin', -1);
        this.grudge(f.def, f.atk, n, '拿他送官领赏');
        // 拿住的是细作：那边的门路也断了一些（负责人 2026-12-12，让投金的声望有个去处）
        if (spy) this.repFx(f.def, spySide, -1);
        // 负责人 2026-12-05：路上被拿住照样坐牢；和官差拿人一样，可能被绿林兄弟劫了囚车（rescued）
        if (this.rescued(f.def)) {
          this.log(`绿林兄弟半路劫了囚车，把${P[f.def].name}救走了！（绿林 -1）`, f.def);
        } else {
          this.sendToJail(f.def);
          if (f.def === s.turn) s.again = false;
        }
      } else {
        this.event(f.def, '拿人不成', `${score}。${P[f.def].name}打翻了来拿人的${P[f.atk].name}，扬长而去；${P[f.atk].name}赔 ${this.inf(BOUNTY_FAIL)} 两汤药钱。`);
        this.charge(f.atk, this.inf(BOUNTY_FAIL), f.def);
      }
    }
  },
};
