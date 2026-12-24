import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BIG_BOARD_V1, BIG_BOARD_V2, BOARD, BOUNTY_PER_STAR, BRIBE_COST, BUILD_COST, HOUSE_NIGHTS, HOUSE_STEAL_CAP, HOUSE_STEAL_PCT, CARDS, CHARGES, dateOf, EVENTS, Fuweng, HERO_REP, HEROES, JAIL, leaderLulin, MISSIONS, missionTurns, SALT_PROFIT, UNLOCK, useBoard, type HeroId } from '../src/rules/fuweng/index.ts';
import { declineAll, neutralRep, openAll, realHeroRep, realUnlock, seats, setupFuweng, tile, walk } from './fuweng-helpers.ts';

setupFuweng();

describe('水浒大富翁 · 花荣、李逵（负责人 2026-12-06）', () => {
  it('李逵双斧开路：停在别家那一格才能打一架（走过不算），赢了抢 5% 现银、官府 -1；别人走过李逵不问', () => {
    const g = new Fuweng({ seats: seats(['likui', 'songjiang']), rounds: 0, seed: 1 });
    const [k, q] = g.s.players;
    k.pos = 5; q.pos = 6; q.cash = 2000;
    (g as any).lastPath = [4, 5, 6];
    expect((g as any).encounter(1)).toBe('go');
    (g as any).lastPath = [6, 5];
    expect((g as any).encounter(0)).toBe('go'); // 只是走过（负责人 2026-12-06）
    k.pos = 6;
    (g as any).lastPath = [5, 6];
    expect((g as any).encounter(0)).toBe('ask');
    expect(g.s.prompt?.kind).toBe('axe');
    g.s.prompt!.at = -1;
    g.s.phase = 'choice';
    (g as any).die = (() => { let n = 0; return () => (n++ ? 1 : 6); })();
    const cash = k.cash, gov = k.rep.gov;
    g.choose(0);
    expect(k.cash).toBe(cash + 100);
    expect(q.cash).toBe(1900);
    expect(k.rep.gov).toBe(gov - 1);
  });

  it('李逵掷出对子斧劲上来，下一场比武 +1，打完就用完', () => {
    const g = new Fuweng({ seats: seats(['likui', 'songjiang']), rounds: 0, seed: 1 });
    const k = g.s.players[0];
    (g as any).die = () => 3;
    g.roll();
    expect(k.fury).toBe(true);
    const f = { kind: 'axe', def: 1, atk: 0, defs: [], atks: [], resume: 0, at: 0 };
    expect((g as any).fightPower(f).a).toBe(2 + 1);
    g.s.fight = f as any;
    (g as any).resolveFight();
    expect(k.fury).toBeUndefined();
  });

  it('黄泥冈：公家收的钱一半进奖池；超过 400 两要掷骰 4 点以上，成不成都官府 -1（负责人 2026-12-07）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 1 });
    const me = g.s.players[0];
    g.s.pot = 0;
    (g as any).charge(1, 100, null);
    expect(g.s.pot).toBe(50);
    // 小奖池：照旧直接拿走
    me.rep.gov = 0;
    let cash = me.cash;
    (g as any).grabPot(0);
    expect(me.cash).toBe(cash + 50);
    expect(me.rep.gov).toBe(0);
    // 大奖池掷 3：没劫成，奖池还在，官府照样 -1
    g.s.pot = 600;
    cash = me.cash;
    (g as any).die = () => 3;
    (g as any).grabPot(0);
    expect(me.cash).toBe(cash);
    expect(g.s.pot).toBe(600);
    expect(me.rep.gov).toBe(-1);
    // 掷 4：劫成
    (g as any).die = () => 4;
    (g as any).grabPot(0);
    expect(me.cash).toBe(cash + 600);
    expect(g.s.pot).toBe(0);
    expect(me.rep.gov).toBe(-2);
    // 吴用智取：不用掷骰，但官府照样 -1
    g.s.pot = 600;
    (g as any).die = () => 1;
    (g as any).grabPot(0, true);
    expect(g.s.pot).toBe(0);
    expect(me.rep.gov).toBe(-3);
  });

  it('传闻「方田均税」：每家按地产（地价 + 建筑）交 5%，其中四分之一进黄泥冈（负责人 2026-12-07）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong', 'wuyong']), rounds: 0, seed: 1 });
    const [a, b, c] = g.s.players;
    const i = tile('东京'), j = tile('江州');
    g.s.owner[i] = 0; g.s.level[i] = 2;
    g.s.owner[j] = 1;
    const ea = BOARD[i].price! + 2 * BUILD_COST[BOARD[i].group!], eb = BOARD[j].price!;
    expect((g as any).estateOf(0)).toBe(ea);
    const ca = a.cash, cb = b.cash, cc = c.cash;
    g.s.pot = 0;
    (g as any).applyFx(2, { t: 'landTax' });
    const ta = Math.round((ea * 0.05) / 5) * 5, tb = Math.round((eb * 0.05) / 5) * 5;
    expect(a.cash).toBe(ca - ta);
    expect(b.cash).toBe(cb - tb);
    expect(c.cash).toBe(cc); // 没地产不交
    expect(g.s.pot).toBe(Math.round(ta * 0.25) + Math.round(tb * 0.25));
    expect(CARDS.chuanwen.some((k) => k.fx.t === 'landTax')).toBe(true);
  });

  it('花荣劫纲、拿人只对射程里（落脚点前方）的人，路上走过的不算（负责人 2026-12-06）', () => {
    const g = new Fuweng({ seats: seats(['huarong', 'songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const [h, a, b] = g.s.players;
    h.pos = 5;
    a.pos = 4; a.rep.gov = -1; // 路上走过的要犯：不算
    b.pos = 20;
    (g as any).lastPath = [3, 4, 5];
    expect((g as any).encounter(0)).toBe('go');
    b.pos = 8; b.rep.gov = -1; // 射程里的
    (g as any).lastPath = [3, 4, 5];
    expect((g as any).encounter(0)).toBe('ask');
    expect(g.s.prompt).toMatchObject({ kind: 'bounty', other: 2, ranged: true });
    g.s.prompt = null as any;
    b.pos = 20; a.pos = 5; // 落在同一格的也不算（负责人 2026-12-07：只算前方的）
    (g as any).lastPath = [3, 4, 5];
    expect((g as any).encounter(0)).toBe('go');
  });

  it('花荣百步穿杨：停下的地方往前 8 格（ARROW_RANGE）内的押运队也能劫，隔空放箭 +2；再远就射不着（负责人 2026-12-06）', () => {
    const g = new Fuweng({ seats: seats(['huarong', 'songjiang']), rounds: 0, seed: 1 });
    const [h, q] = g.s.players;
    h.pos = 5;
    q.convoy = { m: 0, left: 5, via: true, guard: false };
    q.pos = 13;
    (g as any).lastPath = [4, 5];
    expect((g as any).encounter(0)).toBe('ask');
    expect(g.s.prompt).toMatchObject({ kind: 'convoy', ranged: true });
    const f = { kind: 'convoy', def: 1, atk: 0, defs: [], atks: [], resume: 0, at: 0, ranged: true };
    expect((g as any).fightPower(f).aParts).toContain('百步穿杨 +2');
    q.pos = 14;
    (g as any).lastPath = [4, 5];
    expect((g as any).encounter(0)).toBe('go');
    // 别的好汉没有这本事
    const g2 = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    g2.s.players[0].pos = 5;
    g2.s.players[1].convoy = { m: 0, left: 5, via: true, guard: false };
    g2.s.players[1].pos = 7;
    (g2 as any).lastPath = [4, 5];
    expect((g2 as any).encounter(0)).toBe('go');
  });

  it('花荣百发百中：比武掷两颗骰子取大的，胜算也算进去', () => {
    const g = new Fuweng({ seats: seats(['huarong', 'songjiang']), rounds: 0, seed: 1 });
    const seq = [2, 5, 6, 3];
    (g as any).die = () => seq.shift();
    expect((g as any).sureShot(0, (g as any).die())).toBe(5);
    expect((g as any).sureShot(0, (g as any).die())).toBe(6);
    expect((g as any).sureShot(1, 1)).toBe(1);
    const f = { kind: 'axe', def: 1, atk: 0, defs: [], atks: [], resume: 0, at: 0 };
    const g2 = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    // 本事都是 0：花荣两颗取大的，赢面更高
    expect(g.fightOdds(f as any)).toBeGreaterThan(g2.fightOdds(f as any) + 0.05);
  });
});

describe('水浒大富翁 · 李逵劫法场（负责人 2026-12-06）', () => {
  it('李逵走过牢城营能掷骰劫出坐牢的一家：成了收谢银、绿林 +1，不成自己下狱，都官府 -1', () => {
    const g = new Fuweng({ seats: seats(['likui', 'songjiang']), rounds: 0, seed: 1 });
    const [k, q] = g.s.players;
    q.pos = JAIL; q.jail = 2; q.cash = 500;
    k.pos = JAIL + 2;
    (g as any).passedJail = true;
    expect((g as any).offerRescue(0)).toBe('ask');
    expect(g.s.prompt?.kind).toBe('rescue');
    g.s.prompt!.at = -1;
    g.s.phase = 'choice';
    const cash = k.cash, lu = k.rep.lulin, gov = k.rep.gov;
    (g as any).die = () => 4; // 4 + 本事 2 = 6，刚好劫成
    g.choose(0);
    expect(q.jail).toBe(0);
    expect(q.cash).toBe(400);
    expect(k.cash).toBe(cash + 100);
    expect(k.rep.lulin).toBe(lu + 1);
    expect(k.rep.gov).toBe(gov - 1);
    // 掷不够：李逵自己下狱、官府 -1
    q.jail = 1;
    k.pos = JAIL + 2; k.rep.lulin = 0;
    (g as any).passedJail = true;
    expect((g as any).offerRescue(0)).toBe('ask');
    g.s.prompt!.at = -1;
    g.s.phase = 'choice';
    (g as any).die = () => 3;
    const gov2 = k.rep.gov;
    g.choose(0);
    expect(q.jail).toBe(1);
    expect(k.jail).toBe(1);
    expect(k.pos).toBe(JAIL);
    expect(k.rep.gov).toBe(gov2 - 1);
    k.jail = 0; k.pos = JAIL + 2;
    // 牢里两家：必须一起劫，要 7 点，各给谢银
    const g3 = new Fuweng({ seats: seats(['likui', 'songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const [k3, a3, b3] = g3.s.players;
    a3.jail = 1; b3.jail = 2; a3.pos = b3.pos = JAIL; k3.pos = JAIL + 1;
    (g3 as any).passedJail = true;
    expect((g3 as any).offerRescue(0)).toBe('ask');
    expect(g3.s.prompt!.options.map((o) => o.key)).toEqual(['all', 'no']);
    expect(g3.rescueNeed(0)).toBe(7);
    g3.s.prompt!.at = -1;
    g3.s.phase = 'choice';
    (g3 as any).die = () => 5; // 5 + 本事 2 = 7
    const c3 = k3.cash;
    g3.choose(0);
    expect([a3.jail, b3.jail]).toEqual([0, 0]);
    expect(k3.cash).toBe(c3 + 200);
    // 没走过牢城营不问；别的好汉也不问
    (g as any).passedJail = false;
    q.jail = 1;
    expect((g as any).offerRescue(0)).toBe('go');
    const g2 = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    g2.s.players[1].jail = 1;
    (g2 as any).passedJail = true;
    expect((g2 as any).offerRescue(0)).toBe('go');
  });
});

describe('水浒大富翁 · 李逵只劫纲（负责人 2026-12-06）', () => {
  it('李逵不接押运，别人劫纲时不能帮护送', () => {
    const g = new Fuweng({ seats: seats(['likui', 'songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const [k] = g.s.players;
    k.pos = BOARD.findIndex((t) => t.name === MISSIONS[0].from);
    (g as any).rand = () => 0;
    expect((g as any).offerMission(0)).toBe('go');
    // 吴用劫宋江的纲，李逵只能帮劫或旁观
    g.s.players[1].convoy = { m: 0, left: 5, via: true, guard: false };
    g.s.fight = { kind: 'convoy', def: 1, atk: 2, defs: [], atks: [], resume: 0, at: 0 } as any;
    g.s.queue = [];
    (g as any).queueJoin();
    const ask = g.s.queue!.find((q: any) => q.kind === 'join' && q.who === 0)!;
    expect(ask.options.map((o: any) => o.key)).toEqual(['atk', 'no']);
  });

  it('李逵天杀星：停在盖了楼的州县上有机会砍掉一级，自己的也砍', () => {
    const g = new Fuweng({ seats: seats(['likui', 'songjiang']), rounds: 0, seed: 1 });
    const k = g.s.players[0], i = BOARD.findIndex((t) => t.kind === 'town');
    k.pos = i;
    g.s.owner[i] = 1; g.s.level[i] = 3;
    (g as any).rand = () => 0;
    const cash = [k.cash, g.s.players[1].cash];
    (g as any).likuiRaze(0);
    expect(g.s.level[i]).toBe(2);
    expect(g.s.players[1].cash - cash[1]).toBe(k.cash === cash[0] ? -1 : cash[0] - k.cash); // 赔给楼主
    expect(k.cash).toBeLessThan(cash[0]);
    g.s.owner[i] = 0;
    const c2 = k.cash;
    (g as any).likuiRaze(0);
    expect(g.s.level[i]).toBe(1);
    expect(k.cash).toBe(c2); // 自己的不赔
    (g as any).rand = () => 0.9;
    (g as any).likuiRaze(0);
    expect(g.s.level[i]).toBe(1);
  });
});

describe('水浒大富翁 · 李逵越狱（负责人 2026-12-06）', () => {
  it('李逵坐牢时可以掷一颗骰子砍出去：到 6 点出狱、官府 -1、绿林 +1、接着照常掷骰；不到再挨一回合', () => {
    const g = new Fuweng({ seats: seats(['likui', 'songjiang']), rounds: 0, seed: 1 });
    const k = g.s.players[0];
    k.pos = JAIL; k.jail = 1; k.rep.lulin = 0;
    g.s.phase = 'start';
    expect(g.canBreakOut()).toBe(true);
    (g as any).die = () => 3; // 3 + 本事 2 = 5，不够
    const gov = k.rep.gov;
    expect(g.breakOut()).toBe(true);
    expect(k.jail).toBe(2);
    expect(g.s.phase).toBe('done');
    expect(k.rep.gov).toBe(gov);
    g.s.phase = 'start';
    (g as any).die = () => 4; // 4 + 2 = 6
    expect(g.breakOut()).toBe(true);
    expect(k.jail).toBe(0);
    expect(g.s.phase).toBe('start');
    expect(k.rep.gov).toBe(gov - 1);
    expect(k.rep.lulin).toBe(1); // 越狱成了绿林 +1（负责人 2026-12-06）
    expect(g.canBreakOut()).toBe(false);
    // 别的好汉不能砍出去
    const g2 = new Fuweng({ seats: seats(['songjiang', 'likui']), rounds: 0, seed: 1 });
    g2.s.players[0].jail = 1;
    g2.s.phase = 'start';
    expect(g2.canBreakOut()).toBe(false);
  });
});

describe('水浒大富翁 · 宋江回山、鲁智深帮手（负责人 2026-12-09）', () => {
  it('宋江经过梁山泊不再自动加绿林（负责人 2026-12-15 改成义气账）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 1 });
    const me = g.s.players[0];
    me.rep.lulin = 0;
    g.passGo(0);
    expect(me.rep.lulin).toBe(0);
  });

  it('鲁智深当帮手比武再 +1，自己带头不加', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong', 'luzhishen']), rounds: 0, seed: 1 });
    const fp = (atks: number[], atk = 0) => g.fightPower({ kind: 'convoy', def: 1, atk, atks, defs: [] } as any);
    expect(fp([2]).aParts.join()).toContain('鲁智深拔刀相助 +1');
    expect(fp([2]).a - fp([]).a).toBe(2) // 帮手 +1（负责人 2026-12-11 由 +2 改），鲁智深再 +1;
    expect(fp([], 2).aParts.join()).not.toContain('拔刀相助');
  });

  it('劫纲：押纲的一方随纲官兵四人局 +1、五人以上 +2；押运赏银跟着身家第一的涨（负责人 2026-12-11）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong', 'luzhishen']), rounds: 0, seed: 1 });
    expect(g.fightPower({ kind: 'convoy', def: 1, atk: 0, atks: [], defs: [] } as any).dParts.join()).toContain('随纲官兵 +1');
    const m = { reward: 300 };
    const base = g.missionPay(m);
    g.s.players[0].cash += 20000;
    expect(g.missionPay(m)).toBeGreaterThan(base);
  });
});

describe('水浒大富翁 · 柴进好汉解囊（负责人 2026-12-09）', () => {
  it('头一回要破产的那笔钱由身家前三名平摊，只救一回', () => {
    const g = new Fuweng({ seats: seats(['chaijin', 'wusong', 'songjiang', 'linchong', 'daizong']), rounds: 0, seed: 1, board: 'big' });
    const P = g.s.players, me = P[0];
    g.s.owner.fill(null);
    me.cash = 50;
    P[1].cash = 3000; P[2].cash = 4000; P[3].cash = 5000; P[4].cash = 100;
    g.charge(0, 600, 1);
    expect(me.out).toBe(false);
    expect(me.cash).toBe(50);
    // 前三名：林冲、宋江、武松；武松是收钱的，免自己那份
    expect(P[3].cash).toBe(4800);
    expect(P[2].cash).toBe(3800);
    expect(P[1].cash).toBe(3400);
    expect(P[4].cash).toBe(100);
    g.charge(0, 500, 1);
    expect(me.out).toBe(true);
  });
});

describe('水浒大富翁 · 戴宗四甲马（负责人 2026-12-10）', () => {
  it('能一次掷 4 颗，用掉后经过梁山泊补一次，最多 1 次', () => {
    const g = new Fuweng({ seats: seats(['daizong', 'songjiang']), rounds: 30, seed: 1 });
    const d = g.s.players[0];
    expect(g.diceChoices()).toEqual([1, 2, 3, 4]);
    g.s.phase = 'start';
    d.pos = 1;
    expect(g.roll(4)).toBe(true);
    expect(g.s.dice.length).toBe(4);
    expect(d.jiama).toBe(0);
    g.s.turn = 0;
    expect(g.diceChoices()).toEqual([1, 2, 3]);
    g.passGo(0);
    g.passGo(0);
    expect(d.jiama).toBe(1);
  });
});

describe('花荣坐牢掷两次（负责人 2026-12-14：整局、哪边的牢都算）', () => {
  it('没掷出对子再掷一次；别的好汉只掷一次', () => {
    let twice = 0, other = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const hero of ['huarong', 'wuyong'] as HeroId[]) {
        const g = new Fuweng({ seats: seats([hero, 'linchong']), rounds: 0, seed });
        const p = g.s.players[0];
        p.jail = 1; p.pos = JAIL; p.rep.gov = 0;
        g.s.turn = 0; g.s.phase = 'start';
        g.beats = [];
        g.roll();
        const n = g.beats.filter((b) => b.t === 'dice').length;
        if (hero === 'huarong') twice += n === 2 ? 1 : 0;
        else other += n === 2 ? 1 : 0;
      }
    }
    expect(twice).toBeGreaterThan(20);
    expect(other).toBe(0);
  });
});

describe('水浒大富翁 · 宋江及时雨义气账（负责人 2026-12-15）', () => {
  const pick = (g: Fuweng, key: string) => {
    const k = g.s.prompt!.options.findIndex((o) => o.key === key);
    expect(k).toBeGreaterThanOrEqual(0);
    g.choose(k);
  };
  const ask = (g: Fuweng, step: 'offerJiyu' | 'offerFavor', path: number[]) => {
    (g as any).songPath = path;
    g.s.turn = 0;
    const r = (g as any)[step](0);
    if (r === 'ask') g.s.phase = 'choice';
    return r;
  };

  it('替人打点分两档：1–3 星 100 两义气 +2，4 星以上 250 两义气 +3', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong', 'linchong']), rounds: 0, seed: 1 });
    const P = g.s.players;
    P[0].cash = 2000;
    P[1].jail = 1; P[1].rep.gov = -2; P[1].pos = JAIL;
    P[2].jail = 1; P[2].rep.gov = -5; P[2].pos = JAIL;
    expect(ask(g, 'offerJiyu', [JAIL])).toBe('ask');
    const labels = g.s.prompt!.options.map((o) => o.key);
    expect(labels).toContain('bail:1');
    expect(labels).toContain('bail:2');
    pick(g, 'bail:1');
    expect(P[1].jail).toBe(0);
    expect(P[0].cash).toBe(1900);
    expect(P[0].favor).toBe(2);
    expect(P[0].rep.lulin).toBe(0); // 济困只加义气，不顺带加声望
    ask(g, 'offerJiyu', [JAIL]);
    pick(g, 'bail:2');
    expect(P[2].jail).toBe(0);
    expect(P[0].cash).toBe(1650);
    expect(P[0].favor).toBe(5);
  });

  it('雪中送炭只给身家最少的两家；通风报信降一星', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong', 'linchong', 'wuyong']), rounds: 0, seed: 1 });
    const P = g.s.players;
    P[0].cash = 3000; P[1].cash = 4000; P[2].cash = 200; P[3].cash = 100;
    P[1].pos = 5; P[2].pos = 5; P[3].pos = 6;
    P[1].rep.gov = -3;
    ask(g, 'offerJiyu', [5, 6]);
    const keys = g.s.prompt!.options.map((o) => o.key);
    expect(keys).toContain('aid:2');
    expect(keys).toContain('aid:3');
    expect(keys).not.toContain('aid:1');
    expect(keys).toContain('warn:1');
    pick(g, 'aid:3');
    expect(P[3].cash).toBe(200);
    expect(P[0].cash).toBe(2940);
    expect(P[0].favor).toBe(1);
    ask(g, 'offerJiyu', [5, 6]);
    pick(g, 'warn:1');
    expect(P[1].rep.gov).toBe(-2);
    expect(P[0].favor).toBe(2);
  });

  it('别的好汉没有济困；宋江不能拿通缉犯', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 1 });
    const P = g.s.players;
    P[1].jail = 1; P[1].pos = JAIL;
    expect(ask(g, 'offerJiyu', [JAIL])).toBe('go');
    for (const [hero, want] of [['songjiang', 'go'], ['linchong', 'ask']] as const) {
      const h = new Fuweng({ seats: seats([hero, 'wusong']), rounds: 0, seed: 1 });
      h.s.players[1].rep.gov = -3;
      h.s.players[1].pos = 3;
      (h as any).lastPath = [1, 2, 3];
      expect(h.encounter(0)).toBe(want);
    }
  });

  it('回梁山泊拿义气换助拳、声望 1–3 点、白盖楼', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 1 });
    const P = g.s.players, i = tile('阳谷县');
    g.s.owner[i] = 0;
    P[0].favor = 6;
    ask(g, 'offerFavor', [39, 0]);
    const keys = g.s.prompt!.options.map((o) => o.key);
    expect(keys).toContain('fist');
    expect(keys).toContain('rep:gov:3');
    expect(keys).toContain(`build:${i}`);
    pick(g, 'rep:gov:2');
    expect(P[0].rep.gov).toBe(2);
    expect(P[0].favor).toBe(2);
    P[0].favor = 6;
    ask(g, 'offerFavor', [0]);
    pick(g, `build:${i}`);
    expect(g.s.level[i]).toBe(1);
    expect(P[0].favor).toBe(3);
    P[0].favor = 3;
    ask(g, 'offerFavor', [0]);
    pick(g, 'fist');
    expect(P[0].fist).toBe(2);
    expect(P[0].favor).toBe(0);
    // 没路过梁山泊不问
    P[0].favor = 6;
    expect(ask(g, 'offerFavor', [5])).toBe('go');
  });

  it('坐牢时花 3 点义气出狱', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 1 });
    const p = g.s.players[0];
    g.s.turn = 0; g.s.phase = 'start';
    p.jail = 1; p.pos = JAIL; p.favor = 2;
    expect(g.canFavorOut()).toBe(false);
    p.favor = 4;
    expect(g.favorOut()).toBe(true);
    expect(p.jail).toBe(0);
    expect(p.favor).toBe(1);
  });
});

describe('水浒大富翁 · 宋江仗义疏财（负责人 2026-12-15）', () => {
  it('宋江不在最后两名时给身家最少的两家各 100 两', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong', 'linchong', 'wuyong']), rounds: 0, seed: 1 });
    const P = g.s.players;
    P[0].cash = 5000; P[1].cash = 3000; P[2].cash = 500; P[3].cash = 200;
    const ev = EVENTS.find((e) => e.title === '仗义疏财' && e.hero === 'songjiang')!;
    expect(ev).toBeTruthy();
    g.s.round = 60; P[0].pos = tile('东京');
    expect((g as any).eventOk(ev, 0)).toBe(true);
    g.applyFx(0, ev.fx![0]);
    expect(P[0].cash).toBe(4800);
    expect(P[2].cash).toBe(600);
    expect(P[3].cash).toBe(300);
    P[0].cash = 100;
    expect((g as any).eventOk(ev, 0)).toBe(false);
  });
});

describe('水浒大富翁 · 不置田产的好汉（负责人 2026-12-21）', () => {
  it('时迁停在空州县不买；空山寨、空酒店照样能买', () => {
    const g = new Fuweng({ seats: seats(['shiqian', 'songjiang']), rounds: 0, seed: 1 });
    const town = BOARD.findIndex((t) => t.kind === 'town'), camp = BOARD.findIndex((t) => t.kind === 'camp');
    expect(g.mayOwn(0, town)).toBe(false);
    expect(g.mayOwn(0, camp)).toBe(true);
    expect(g.mayOwn(1, town)).toBe(true);
    g.s.turn = 0;
    g.s.players[0].pos = town;
    g.settle(0, false);
    expect(g.s.phase).toBe('done');
    expect(g.s.owner[town]).toBe(null);
    g.s.players[0].pos = camp;
    g.settle(0, false);
    expect(g.s.phase).toBe('buy');
  });
});

describe('水浒大富翁 · 时迁偷高级房（负责人 2026-12-21）', () => {
  it('路过、停下的别家酒楼以上州县能偷：每点偷过路银的四成（封顶），掷 1 失手官府 -1；偷一回用掉，经过梁山泊补满', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const g = new Fuweng({ seats: seats(['shiqian', 'songjiang']), rounds: 0, seed });
      const [q, o] = g.s.players;
      const towns = BOARD.map((t, i) => i).filter((i) => BOARD[i].kind === 'town');
      const [a, b] = towns;
      g.s.owner[a] = 1; g.s.level[a] = 3;
      g.s.owner[b] = 1; g.s.level[b] = 2; // 酒肆不算高级房
      o.cash = 100000;
      q.pos = a; g.s.turn = 0;
      (g as any).stealPath = [b];
      expect(g.houseLoot(0, b)).toBe(0);
      const per = g.houseLoot(0, a);
      expect(per).toBe(Math.round(Math.min(g.inf(HOUSE_STEAL_CAP), g.rent(a, 7) * HOUSE_STEAL_PCT)));
      expect(g.offerSteal(0)).toBe('ask');
      g.s.phase = 'choice';
      const keys = g.s.prompt!.options.map((x) => x.key);
      expect(keys).toEqual([`h${a}`, 'no']);
      const cash = q.cash, gov = q.rep.gov;
      g.choose(0);
      const got = q.cash - cash;
      if (got === 0) expect(q.rep.gov).toBe(gov - 1);
      else { expect(got % per).toBe(0); expect(got / per).toBeGreaterThanOrEqual(2); expect(q.rep.gov).toBe(gov); }
      expect(q.night).toBe(HOUSE_NIGHTS - 1);
      expect(g.houseLoot(0, a)).toBe(0);
      g.passGo(0);
      expect(q.night).toBe(HOUSE_NIGHTS);
    }
  });
});

describe('水浒大富翁 · 鲁智深出家人、拳打镇关西（负责人 2026-12-21）', () => {
  it('不买州县，山寨照买', () => {
    const g = new Fuweng({ seats: seats(['luzhishen', 'wusong']), rounds: 0, seed: 1 });
    const t = BOARD.findIndex((x) => x.kind === 'town'), c = BOARD.findIndex((x) => x.kind === 'camp');
    expect(g.mayOwn(0, t)).toBe(false);
    expect(g.mayOwn(0, c)).toBe(true);
  });

  it('附近有身家第一的别家就能打：打下一成半现银，一半给最穷的，绿林 +1，逃往五台山再走几步', () => {
    const g = new Fuweng({ seats: seats(['luzhishen', 'wusong', 'songjiang']), rounds: 0, seed: 1 });
    const P = g.s.players;
    P[1].cash = 5000; P[2].cash = 100; P[0].cash = 1000;
    const from = tile('东京');
    P[1].pos = (from + 9) % BOARD.length; // 走 6 步后，前后 6 格内
    P[2].pos = (from + 25) % BOARD.length;
    (g as any).die = () => 6;
    const lulin = P[0].rep.lulin, gov = P[0].rep.gov;
    walk(g, 0, from, 6);
    expect(g.s.prompt?.kind).toBe('zhen');
    g.choose(0);
    expect(P[1].cash).toBe(4250);
    expect(P[2].cash).toBe(475);
    expect(P[0].rep.lulin).toBe(lulin + 1);
    expect(P[0].rep.gov).toBe(gov);
    expect(P[0].pos).toBe((from + 12) % BOARD.length);
  });

  it('身家第一是自己就不问', () => {
    const g = new Fuweng({ seats: seats(['luzhishen', 'wusong']), rounds: 0, seed: 1 });
    const P = g.s.players;
    P[0].cash = 9000; P[1].cash = 100;
    const from = tile('东京');
    P[1].pos = (from + 6) % BOARD.length;
    walk(g, 0, from, 6);
    expect(g.s.prompt?.kind).not.toBe('zhen');
  });
});

describe('水浒大富翁 · 林冲火并王伦（负责人 2026-12-22）', () => {
  const setup = (lv: number) => {
    const g = new Fuweng({ seats: seats(['linchong', 'luzhishen']), rounds: 0, seed: 1 });
    const P = g.s.players, c = BOARD.findIndex((x) => x.kind === 'camp');
    g.s.owner[c] = 1; g.s.level[c] = lv;
    P[0].cash = 3000; P[1].cash = 1000;
    (g as any).rand = () => 0.99; // 不出地点事件
    return { g, P, c };
  };

  it('停在别家山寨：赢了夺寨（连水寨），付地价 + 扩建花费，绿林 +1，不交过路银，用掉一次', () => {
    const { g, P, c } = setup(1);
    const dice = [6, 1];
    (g as any).die = () => dice.shift() ?? 3;
    const lulin = P[0].rep.lulin, pay = g.huobingPay(c);
    expect(pay).toBeGreaterThan(BOARD[c].price!);
    walk(g, 0, (c - 4 + BOARD.length) % BOARD.length, 4);
    expect(g.s.prompt?.kind).toBe('huobing');
    g.choose(0);
    declineAll(g);
    expect(g.s.owner[c]).toBe(0);
    expect(g.s.level[c]).toBe(1);
    expect(P[1].cash).toBe(1000 + pay);
    expect(P[0].cash).toBe(3000 - pay);
    expect(P[0].rep.lulin).toBe(lulin + 2); // 火并 +1，停在自家山寨又 +1
    expect(P[0].huobing).toBe(0);
  });

  it('输了赔汤药钱、过路银照交；用掉以后不再问，经过梁山泊补上', () => {
    const { g, P, c } = setup(0);
    const dice = [1, 6];
    (g as any).die = () => dice.shift() ?? 3;
    const rent = g.rentDue(0, c);
    walk(g, 0, (c - 4 + BOARD.length) % BOARD.length, 4);
    g.choose(0);
    declineAll(g);
    expect(g.s.owner[c]).toBe(1);
    expect(P[0].cash).toBe(3000 - 100 - rent);
    walk(g, 0, (c - 4 + BOARD.length) % BOARD.length, 4);
    expect(g.s.prompt?.kind).not.toBe('huobing');
    declineAll(g);
    walk(g, 0, BOARD.length - 2, 4);
    declineAll(g);
    expect(P[0].huobing).toBe(1);
  });

  it('路过不问，林冲的地不再多收过路银', () => {
    const { g, c } = setup(0);
    walk(g, 0, (c - 2 + BOARD.length) % BOARD.length, 4);
    expect(g.s.prompt?.kind).not.toBe('huobing');
    const t = BOARD.findIndex((x) => x.kind === 'town');
    g.s.owner[t] = 0;
    expect(g.rent(t)).toBe(g.baseRent(t, 0, 7));
  });
});

describe('柴进花钱结交', () => {
  it('路过梁山泊换绿林、停在课税换官府', () => {
    const g = new Fuweng({ seats: seats(['chaijin', 'wuyong']), rounds: 0, seed: 3 });
    const p = g.s.players[0];
    p.cash = 2000;
    const lulin = p.rep.lulin;
    g.passPath = [BOARD.length - 1, 0, 1];
    p.pos = 2;
    expect(g.offerChai(0)).toBe('ask');
    const cost = g.chaiCost(0, 'lulin');
    g.s.phase = 'choice';
    g.choose(0);
    expect(p.rep.lulin).toBe(lulin + 1);
    expect(p.cash).toBe(2000 - cost);
    g.passPath = [];
    p.pos = BOARD.findIndex((t) => t.kind === 'tax');
    const gov = p.rep.gov;
    expect(g.offerChai(0)).toBe('ask');
    g.s.phase = 'choice';
    g.choose(0);
    expect(p.rep.gov).toBe(gov + 1);
  });
  it('别的好汉没有', () => {
    const g = new Fuweng({ seats: seats(['wuyong', 'chaijin']), rounds: 0, seed: 3 });
    g.passPath = [0];
    expect(g.offerChai(0)).toBe('go');
  });
});

describe('柴进买地当回合就能盖楼（负责人 2026-12-23）', () => {
  it('买下空地后接着问盖不盖', () => {
    const g = new Fuweng({ seats: seats(['chaijin', 'songjiang']), rounds: 0, seed: 3 });
    const i = BOARD.findIndex((t) => t.kind === 'town');
    g.s.turn = 0;
    g.s.players[0].pos = i;
    g.s.players[0].cash = 5000;
    g.s.phase = 'buy';
    g.buy(true);
    expect(g.s.owner[i]).toBe(0);
    expect(g.s.phase).toBe('buy');
    expect(g.offer).toBe('build');
    g.buy(true);
    expect(g.s.level[i]).toBe(1);
  });
});

describe('电脑给声望按台阶表定价（负责人 2026-12-23）', () => {
  it('跨过解锁的那一级更值钱，后期便宜，满江红打折', async () => {
    const { repStepValue } = await import('../src/rules/fuweng/rep-value.ts');
    const g = new Fuweng({ seats: seats(['wuyong', 'songjiang']), rounds: 96, seed: 3 });
    const s = g.s;
    s.round = 1;
    const v12 = repStepValue(s, 'wuyong', 'gov', 1, 2), v56 = repStepValue(s, 'wuyong', 'gov', 5, 6);
    expect(v12).toBeGreaterThan(v56 * 3);
    expect(repStepValue(s, 'wuyong', 'gov', 2, 1)).toBe(-v12);
    expect(repStepValue(s, 'songjiang', 'gov', 1, 2)).toBeLessThan(v12);
    expect(repStepValue(s, 'wuyong', 'jin', 1, 2)).toBe(0);
    s.round = 90;
    expect(repStepValue(s, 'wuyong', 'gov', 1, 2)).toBeLessThan(v12);
  });
});
