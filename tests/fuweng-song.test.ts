import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BIG_BOARD_V1, BIG_BOARD_V2, BOARD, BOUNTY_PER_STAR, BRIBE_COST, BUILD_COST, CARDS, CHARGES, dateOf, EVENTS, Fuweng, HERO_REP, HEROES, JAIL, leaderLulin, MISSIONS, missionTurns, SALT_PROFIT, UNLOCK, useBoard, type HeroId } from '../src/rules/fuweng/index.ts';
import { declineAll, neutralRep, openAll, realHeroRep, realUnlock, seats, setupFuweng, tile, walk } from './fuweng-helpers.ts';

setupFuweng();

describe('水浒大富翁 · 宋代玩法', () => {
  it('一轮一个月，宣和元年正月起', () => {
    expect(dateOf(1)).toBe('宣和元年 正月');
    expect(dateOf(12)).toBe('宣和元年 腊月');
    expect(dateOf(13)).toBe('宣和二年 正月');
    expect(dateOf(85)).toBe('靖康元年 正月');
  });

  it('节令：元宵酒店过路银翻倍，清明买地九折', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const inn = tile('十字坡酒店');
    g.s.owner[inn] = 0;
    expect(g.festival?.name).toBe('元宵');
    expect(g.rent(inn, 7)).toBe(70);
    g.s.round = 2;
    expect(g.rent(inn, 7)).toBe(35);
    g.s.round = 3;
    expect(g.priceFor(tile('东京'), 1)).toBe(360);
  });

  it('年关辞旧迎新：负数的声望各 +1，正的不变，不动钱', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const p = g.s.players[0];
    g.s.owner[tile('东京')] = 0;
    p.rep = { ...p.rep, gov: -3, lulin: 2, shang: -1 };
    const cash = p.cash;
    g.s.round = 12;
    g.newMonth();
    expect(g.festival?.name).toBe('年关');
    expect(p.rep.gov).toBe(-2);
    expect(p.rep.lulin).toBe(2);
    expect(p.rep.shang).toBe(0);
    expect(p.cash).toBe(cash);
  });

  it('押运送到领赏、官府 +1；误了期限罚银', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 2 });
    const p = g.s.players[0];
    p.convoy = { m: 0, left: 3, via: false, guard: false }; // 花石纲 无为军 → 东京
    const cash = p.cash;
    walk(g, 0, tile('东京') - 7, 7);
    expect(p.convoy).toBeNull();
    expect(p.rep.gov).toBe(1);
    expect(p.rep.shang).toBeGreaterThanOrEqual(1); // 送到了商帮也 +1（负责人 2026-12-06）
    expect(p.cash).toBeGreaterThanOrEqual(cash + MISSIONS[0].reward - 400); // 落在东京可能还有别的事
    // 误期
    const q = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 2 });
    q.s.players[0].convoy = { m: 1, left: 1, via: false, guard: false };
    q.s.phase = 'done';
    const c0 = q.s.players[0].cash;
    q.next();
    expect(q.s.players[0].convoy).toBeNull();
    expect(q.s.players[0].cash).toBe(c0 - 150);
    expect(q.s.players[0].rep.gov).toBe(-1);
  });

  it('路过押运队问劫不劫，劫了以后其他家选边；真人被问时电脑停下等', () => {
    const g = new Fuweng({ seats: [{ hero: 'songjiang', human: false }, { hero: 'wusong', human: false }, { hero: 'linchong', human: true }], rounds: 0, seed: 4 });
    const carrier = g.s.players[0], robber = g.s.players[1];
    carrier.convoy = { m: 3, left: 4, via: false, guard: false };
    carrier.pos = tile('快活林');
    g.s.players[2].pos = 1;
    walk(g, 1, tile('孟州') - 1, 3); // 从牢城营走过快活林
    expect(g.s.phase).toBe('choice');
    expect(g.s.prompt!.kind).toBe('convoy');
    expect(g.s.prompt!.who).toBe(1);
    const before = [carrier.cash, robber.cash];
    g.choose(0); // 劫纲
    expect(g.s.prompt!.kind).toBe('join');
    expect(g.s.prompt!.who).toBe(2);
    expect(g.aiStep()).toBe(false); // 等真人
    g.choose(2); // 袖手旁观
    if (carrier.convoy) expect(robber.cash).toBeLessThan(before[1]); // 没劫成要赔
    else expect(robber.rep.lulin).toBe(2); // 主犯绿林 +2
    expect(robber.rep.gov).toBe(-1);
  });

  it('悬赏拿人的、押运的商帮 +4 以上比武 +1（负责人 2026-12-06）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'chaijin']), rounds: 0, seed: 1 });
    const f = { kind: 'bounty' as const, def: 1, atk: 0, defs: [], atks: [], resume: 0, at: 0 };
    g.s.players[0].rep.shang = 3;
    expect((g as any).fightPower(f).a).toBe(0);
    g.s.players[0].rep.shang = 4;
    expect((g as any).fightPower(f).aParts).toContain('商帮出资悬赏 +1');
    // 押运的一方也加
    g.s.players[1].rep.shang = 4;
    g.s.players[1].convoy = { m: 0, left: 3, via: false, guard: false };
    expect((g as any).fightPower({ ...f, kind: 'convoy', def: 1, atk: 0 }).dParts).toContain('商帮雇人护纲 +1');
  });

  it('停在牢城营探监：使钱给牢里的别家罪加一等（负责人 2026-12-06）', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const g = new Fuweng({ seats: seats(['songjiang', 'wusong', 'chaijin']), rounds: 0, seed });
      const me = g.s.players[0], q = g.s.players[2];
      q.jail = 2;
      q.pos = JAIL;
      q.rep.gov = 0;
      walk(g, 0, JAIL - 4, 4);
      while ((g.s.phase as string) === 'choice' && g.s.prompt!.kind !== 'bribe') g.choose(g.s.prompt!.options.length - 1);
      expect(g.s.prompt?.kind).toBe('bribe');
      expect(g.s.prompt!.options.map((o) => o.key)).toEqual(['2', 'no']);
      const cash = me.cash;
      g.choose(0);
      expect(q.rep.gov).toBe(-1);
      expect(g.wanted(2)).toBe(1);
      expect(me.cash).toBe(cash - BRIBE_COST);
    }
  });

  it('西门庆开赌：本钱 100，掷 1 输光，每多一点多拿 100（负责人 2026-12-06）', () => {
    for (let d = 1; d <= 6; d++) {
      const g = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 1 });
      const me = g.s.players[0], cash = me.cash, shang = me.rep.shang;
      (g as any).die = () => d;
      (g as any).applyFx(0, { t: 'gamble', n: 100, step: 100 });
      expect(me.cash).toBe(cash - 100 + 100 * (d - 1));
      expect(me.rep.shang).toBe(shang);
    }
  });

  it('追赶：第二年起梁山泊第一名少领两成、最后一名多领五成；劫富济贫取第一名一成现银分给最少的两家（负责人 2026-12-06）', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'linchong', 'daizong']), rounds: 0, seed: 1 });
    const P = g.s.players;
    P[0].cash = 3000; P[1].cash = 1000; P[2].cash = 500;
    const before = P.map((p) => p.cash);
    g.s.round = 12;
    (g as any).passGo(0);
    expect(P[0].cash).toBe(before[0] + 150);
    g.s.round = 13;
    (g as any).passGo(0);
    (g as any).passGo(1);
    (g as any).passGo(2);
    expect(P[0].cash).toBe(before[0] + 150 + 120);
    expect(P[1].cash).toBe(before[1] + 150);
    expect(P[2].cash).toBe(before[2] + 225);
    const c = P.map((p) => p.cash), take = Math.round((c[0] * 0.1) / 2 / 5) * 5 * 2;
    (g as any).applyFx(1, { t: 'robin' });
    expect(P[0].cash).toBe(c[0] - take);
    expect(P[1].cash).toBe(c[1] + take / 2);
    expect(P[2].cash).toBe(c[2] + take / 2);
  });

  it('贩私盐：停在这格的人一起卖（盐引跌 20）或者告官举报（盐引涨 20），不问别家（负责人 2026-12-06）', () => {
    const ev = EVENTS.findIndex((e) => e.title === '贩私盐');
    for (const [k, d, gov, lulin, shang] of [[0, -20, -1, 1, -1], [1, 20, 1, -2, 1]]) {
      const g = new Fuweng({ seats: [{ hero: 'songjiang', human: true }, { hero: 'wusong', human: true }], rounds: 0, seed: 1 });
      const me = g.s.players[0];
      g.s.salt = 120;
      g.s.phase = 'choice';
      g.s.prompt = { kind: 'event', who: 0, ref: ev, title: '', text: '', options: [{ key: '0', label: '卖' }, { key: '1', label: '告' }, { key: '2', label: '不' }], resume: 9, at: -1 };
      g.choose(k);
      expect(g.s.salt).toBe(120 + d);
      expect(me.rep.gov).toBe(gov);
      expect(me.rep.lulin).toBe(lulin);
      expect(me.rep.shang).toBe(shang);
      expect(g.s.prompt).toBeNull();
    }
  });

  it('好汉特殊事件可以限定轮数：柴进第四年起「庄上养客」，之前是「回到自家庄院」（负责人 2026-12-06）', () => {
    const g = new Fuweng({ seats: seats(['chaijin', 'wusong']), rounds: 0, seed: 1 });
    const ok = (title: string) => (g as any).eventOk(EVENTS.find((e) => e.title === title)!, 0);
    g.s.players[0].pos = tile('沧州');
    g.s.round = 36;
    expect(ok('回到自家庄院')).toBe(true);
    expect(ok('庄上养客')).toBe(false);
    g.s.round = 37;
    expect(ok('回到自家庄院')).toBe(false);
    expect(ok('庄上养客')).toBe(true);
  });

  it('花钱结交：高唐州官府、十字坡绿林（钱归店主）、江州商帮，关系越高越贵（负责人 2026-12-06）', () => {
    const run = (place: string, f: 'gov' | 'lulin' | 'shang', rep: number, owner: number | null = null) => {
      const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 2 });
      const me = g.s.players[0], i = tile(place);
      me.rep[f] = rep;
      if (owner !== null) g.s.owner[i] = owner;
      walk(g, 0, i - 4, 4);
      while ((g.s.phase as string) === 'choice' && g.s.prompt!.kind !== 'donate') g.choose(g.s.prompt!.options.length - 1);
      me.rep[f] = rep; // 路上的卡可能改了关系
      return { g, me };
    };
    const { g, me } = run('江州', 'shang', 0);
    expect(g.s.prompt?.kind).toBe('donate');
    const cost = g.donateCost(0, '江州');
    expect(cost).toBe(180);
    g.take();
    g.choose(0);
    expect(me.rep.shang).toBe(1);
    expect(g.take().some((b) => b.t === 'log' && b.text.includes('花了 180 两'))).toBe(true);
    expect(run('江州', 'shang', 4).g.donateCost(0, '江州')).toBe(540);
    expect(run('江州', 'shang', 6).g.s.prompt?.kind === 'donate').toBe(false);
    // 十字坡有主：钱归店主
    const r = run('十字坡酒店', 'lulin', 0, 1);
    if (r.g.s.prompt?.kind === 'donate') {
      r.g.take();
      r.g.choose(0);
      expect(r.g.take().some((b) => b.t === 'log' && b.text.includes('花了 100 两（进了'))).toBe(true);
      expect(r.me.rep.lulin).toBe(1);
    }
    // 高唐州：被通缉的送礼，下回官差放过一次
    const h = run('高唐州', 'gov', -2);
    expect(h.g.s.prompt?.kind).toBe('donate');
    h.g.choose(0);
    expect(h.me.rep.gov).toBe(-1);
    expect(h.me.shield).toBe(1);
  });

  it('劫囚车：掷骰小于绿林才劫成，劫一次绿林 -1（负责人 2026-12-07）', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 1 });
    const me = g.s.players[0];
    const rate = (lulin: number) => {
      me.rep.lulin = lulin;
      let n = 0;
      for (let i = 0; i < 2000; i++) {
        me.rep.lulin = lulin;
        if ((g as any).rescued(0)) {
          n++;
          expect(me.rep.lulin).toBe(lulin - 1); // 劫一次用掉 1 点
        }
      }
      return n / 2000;
    };
    expect(rate(0)).toBe(0);
    expect(rate(-3)).toBe(0);
    expect(rate(1)).toBe(0);
    expect(rate(2)).toBeGreaterThan(0.12);
    expect(rate(2)).toBeLessThan(0.22);
    expect(rate(5)).toBeGreaterThan(0.6);
    expect(rate(5)).toBeLessThan(0.73);
    expect(rate(3)).toBeGreaterThan(rate(2));
  });

  it('劫纲分赃：主犯另拿两成、绿林 +2；帮护送守住拿谢银、官府或商帮随机 +1（负责人 2026-12-06）', () => {
    for (const robbed of [true, false]) {
      const g = new Fuweng({ seats: seats(['songjiang', 'wusong', 'linchong', 'wuyong']), rounds: 0, seed: 1 });
      const P = g.s.players;
      P[0].convoy = { m: 2, left: 4, via: false, guard: false }; // 生辰纲 700
      const cash = P.map((p) => p.cash), rep = P.map((p) => ({ ...p.rep }));
      g.s.fight = { kind: 'convoy', def: 0, atk: 1, atks: robbed ? [2] : [], defs: robbed ? [] : [3], resume: 0, at: 0 };
      (g as any).die = robbed ? (() => { let n = 0; return () => (n++ ? 1 : 6); })() : (() => { let n = 0; return () => (n++ ? 6 : 1); })();
      (g as any).resolveFight();
      if (robbed) {
        expect(P[1].cash).toBe(cash[1] + 210 + 140); // 六成 420 两两人平分，主犯另拿 140
        expect(P[2].cash).toBe(cash[2] + 210);
        expect(P[1].rep.lulin).toBe(rep[1].lulin + 3); // 生辰纲是大纲，主犯绿林 +3
        expect(P[2].rep.lulin).toBe(rep[2].lulin + 1);
        expect(P[2].rep.gov).toBe(rep[2].gov);
        expect(P[2].rep.shang).toBe(rep[2].shang);
      } else {
        // 主犯失手官府 0 → -1 成了 1 星通缉，被拿住送官：押运的和帮手平分 1 星悬赏，只有押运的加官府 +1
        const each = Math.round((g as any).starPay(BOUNTY_PER_STAR, 1) / 2);
        expect(P[3].cash).toBe(cash[3] + 50 + 60 + each);
        const d = P[3].rep.gov - rep[3].gov + P[3].rep.shang - rep[3].shang;
        expect(d).toBe(1); // 帮手只有谢银的随机 +1，送官的官府 +1 只给押运的
        expect(P[3].rep.lulin).toBe(rep[3].lulin);
        expect(P[1].jail).toBeGreaterThan(0); // 输了 3 点以上，主犯当场坐牢
      }
    }
  });

  it('劫纲站边同时选：选了先不进帮手名单，开打时才揭晓；护纲谢银和官府赏帮手平分（负责人 2026-12-11）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong', 'linchong', 'wuyong']), rounds: 0, seed: 1 });
    const P = g.s.players;
    P[0].convoy = { m: 2, left: 4, via: false, guard: false };
    g.s.fight = { kind: 'convoy', def: 0, atk: 1, atks: [], defs: [], resume: 0, at: 0 };
    g.s.fight.joinDefs = [2, 3];
    expect(g.s.fight.defs).toEqual([]);
    const cash = P.map((p) => p.cash);
    (g as any).die = (() => { let n = 0; return () => (n++ ? 6 : 1); })();
    (g as any).resolveFight();
    expect(P[2].cash - cash[2]).toBeGreaterThanOrEqual(25 + 30); // 两个帮手各分谢银 25、官府赏 30（另有悬赏分成）
    expect(P[3].cash - cash[3]).toBe(P[2].cash - cash[2]);
  });

  it('劫纲输 3 点以上被拿住送官：主犯有通缉，押运的和帮手平分悬赏（负责人 2026-12-06）', () => {
    for (const gov of [1, -1]) {
      const g = new Fuweng({ seats: seats(['songjiang', 'wusong', 'linchong', 'wuyong']), rounds: 0, seed: 1 });
      const P = g.s.players;
      P[0].convoy = { m: 2, left: 4, via: false, guard: false };
      P[1].rep.gov = gov;
      const cash = P.map((p) => p.cash);
      g.s.fight = { kind: 'convoy', def: 0, atk: 1, atks: [], defs: [3], resume: 0, at: 0 };
      (g as any).die = (() => { let n = 0; return () => (n++ ? 6 : 1); })();
      (g as any).resolveFight();
      expect(P[1].jail).toBeGreaterThan(0);
      const stars = g.wanted(1); // 劫纲失手官府 -1 之后
      const each = gov < 0 ? Math.round((g as any).starPay(BOUNTY_PER_STAR, stars) / 2) : 0;
      if (gov < 0) expect(stars).toBeGreaterThan(0);
      expect(P[3].cash).toBe(cash[3] + 50 + 60 + each); // 一个帮手独拿谢银 50 和官府赏 60（负责人 2026-12-11）
      expect(P[0].cash).toBe(cash[0] + 80 - 50 + each);
      expect(P[0].rep.gov).toBe(gov < 0 ? 1 : 0);
    }
  });

  it('花石纲是超大纲，第四年起才有人托；劫成主犯绿林 +4（负责人 2026-12-06）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const p = g.s.players[0];
    p.pos = tile('无为军');
    (g as any).rand = () => 0;
    g.s.round = 36;
    expect((g as any).offerMission(0)).toBe('go');
    g.s.round = 37;
    expect((g as any).offerMission(0)).toBe('ask');
    expect(g.s.prompt?.title).toBe('押运花石纲');
    expect(leaderLulin(1100)).toBe(4);
    expect(leaderLulin(700)).toBe(3);
  });

  it('劫纲要劫的人走过押运的才算，反过来不问（负责人 2026-12-06）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const [a, b] = g.s.players;
    a.convoy = { m: 1, left: 2, via: false, guard: false };
    a.pos = 5; b.pos = 3;
    (g as any).lastPath = [3, 4, 5];
    expect((g as any).encounter(0)).toBe('go');
    (g as any).lastPath = [4, 5];
    expect((g as any).encounter(1)).toBe('ask');
    expect(g.s.prompt?.kind).toBe('convoy');
  });

  it('时迁停在有别家好汉的格子上可以偷钱，每点偷对方现银的 2%（负责人 2026-12-06）', () => {
    const g = new Fuweng({ seats: seats(['shiqian', 'songjiang']), rounds: 0, seed: 1 });
    const [a, b] = g.s.players;
    a.pos = b.pos = 5;
    expect((g as any).offerSteal(0)).toBe('ask');
    expect((g as any).offerSteal(1)).toBe('go'); // 只有时迁会
    (g as any).die = () => 4;
    const cash = [a.cash, b.cash];
    (g as any).offerSteal(0);
    g.s.phase = 'choice';
    g.choose(0); // 偷宋江的
    const n = Math.round(cash[1] * 0.08);
    expect(a.cash).toBe(cash[0] + n);
    expect(b.cash).toBe(cash[1] - n);
    b.pos = 7;
    expect((g as any).offerSteal(0)).toBe('go');
    // 负责人 2026-12-10：前一格的也能偷，每点 1%，不扣官府
    b.pos = 6;
    const gov = a.rep.gov, c2 = [a.cash, b.cash];
    expect((g as any).offerSteal(0)).toBe('ask');
    g.s.phase = 'choice';
    g.choose(0);
    const m = Math.round(c2[1] * 0.04);
    expect(a.cash).toBe(c2[0] + m);
    expect(b.cash).toBe(c2[1] - m);
    expect(a.rep.gov).toBe(gov);
  });

  it('武松有仇必报：交了过路银记仇，三回合内武松走过仇家能寻仇，赢了讨回一倍半（负责人 2026-12-06）', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 1 });
    const [w, q] = g.s.players;
    (g as any).grudge(0, 1, 100, '收了他的过路银');
    expect(w.grudges?.[1]).toMatchObject({ amt: 100 });
    // 宋江走过武松身边不算，武松走过宋江才算（负责人 2026-12-06 改）
    w.pos = 5; q.pos = 6;
    (g as any).lastPath = [4, 5, 6];
    expect((g as any).encounter(1)).toBe('go');
    (g as any).lastPath = [6, 5];
    expect((g as any).encounter(0)).toBe('ask');
    expect(g.s.prompt?.kind).toBe('revenge');
    expect(g.s.prompt?.who).toBe(0);
    const pr = g.s.prompt!;
    g.s.phase = 'choice';
    (g as any).die = (() => { let n = 0; return () => (n++ ? 1 : 6); })();
    const cash = [w.cash, q.cash], gov = w.rep.gov;
    pr.at = -1;
    g.choose(0);
    expect(w.cash).toBe(cash[0] + 150);
    expect(q.cash).toBe(cash[1] - 150);
    expect(w.rep.gov).toBe(gov - 1);
    expect(w.grudges?.[1]).toBeUndefined();
    // 过了三回合就不算了
    (g as any).grudge(0, 1, 100, '收了他的过路银');
    g.s.round += 4;
    (g as any).lastPath = [5, 6];
    expect((g as any).encounter(0)).toBe('go');
  });

  it('武松最多记金额最大的两笔仇，碰上哪个都能寻仇（负责人 2026-12-10）', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang', 'linchong', 'wuyong']), rounds: 0, seed: 1 });
    const w = g.s.players[0];
    (g as any).grudge(0, 1, 100, '收了他的过路银');
    (g as any).grudge(0, 2, 300, '收了他的过路银');
    expect(Object.keys(w.grudges!).sort()).toEqual(['1', '2']);
    (g as any).grudge(0, 3, 50, '偷了他的钱');
    expect(Object.keys(w.grudges!).sort()).toEqual(['1', '2']);
    (g as any).grudge(0, 3, 150, '偷了他的钱');
    expect(Object.keys(w.grudges!).sort()).toEqual(['2', '3']);
    expect(w.grudges![3].amt).toBe(150);
    expect(g.grudgeOn(0, 2) && g.grudgeOn(0, 3)).toBe(true);
    // 同一个仇家又欠一笔就加上去
    (g as any).grudge(0, 2, 20, '收了他的过路银');
    expect(w.grudges![2].amt).toBe(320);
  });

  it('武松三碗不过冈：每碗比武 +1，打一架就用完（负责人 2026-12-06）', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 1 });
    const w = g.s.players[0];
    w.pos = tile('十字坡酒店');
    expect((g as any).offerDrink(0)).toBe('ask');
    expect((g as any).offerDrink(1)).toBe('go');
    g.s.phase = 'choice';
    (g as any).die = () => 6;
    const cash = w.cash;
    g.choose(1); // 喝 2 碗
    expect(w.drunk).toEqual({ n: 2 });
    expect(w.cash).toBe(cash - 20);
    expect(w.skip).toBe(false);
    const f = { kind: 'revenge', def: 1, atk: 0, defs: [], atks: [], resume: 0, at: 0, amt: 50 };
    expect((g as any).fightPower(f).a).toBe(1 + 2);
    // 打一架就用完
    g.s.fight = f as any;
    (g as any).resolveFight();
    expect(w.drunk).toBeUndefined();
  });

  it('柴进有丹书铁券，通缉最多 2 星（负责人 2026-12-06）', () => {
    const g = new Fuweng({ seats: seats(['chaijin', 'songjiang']), rounds: 0, seed: 1 });
    const [c, q] = g.s.players;
    c.rep.gov = 0; q.rep.gov = 0;
    (g as any).repFx(0, 'gov', -5);
    (g as any).repFx(1, 'gov', -5);
    expect(c.rep.gov).toBe(-2);
    expect(q.rep.gov).toBe(-5);
    (g as any).repFx(0, 'gov', 1);
    expect(c.rep.gov).toBe(-1);
  });

  it('劫小纲主犯绿林 +2；劫纲输得不多主犯不坐牢（负责人 2026-12-06）', () => {
    for (const robbed of [true, false]) {
      const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
      const P = g.s.players;
      P[0].convoy = { m: 1, left: 2, via: false, guard: false }; // 茶纲 250
      const rep = P.map((p) => ({ ...p.rep }));
      g.s.fight = { kind: 'convoy', def: 0, atk: 1, atks: [], defs: [], resume: 0, at: 0 };
      // 劫成：6 比 1；没劫成：只输 2 点
      const { a, d } = (g as any).fightPower(g.s.fight);
      const [x, y] = robbed ? [6, 1] : [3, 3 + a - d + 2];
      (g as any).die = (() => { let n = 0; return () => (n++ ? y : x); })();
      (g as any).resolveFight();
      if (robbed) expect(P[1].rep.lulin).toBe(rep[1].lulin + 2);
      else expect(P[1].jail).toBe(0);
    }
  });

  it('官差只在别人买下的州县拿人，地主领举报赏，被拿的照交过路银（负责人 2026-12-06）', () => {
    for (const owned of [false, true]) {
      const g = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 3 });
      g.s.round = 2; // 不是元宵
      const me = g.s.players[0], owner = g.s.players[1];
      me.rep.gov = -2;
      owner.pos = tile('梁山泊');
      const at = tile('阳谷县');
      if (owned) g.s.owner[at] = 1;
      (g as any).rand = () => 0; // 一定被认出来
      const cash = owner.cash;
      walk(g, 0, at - 4, 4);
      declineAll(g);
      if (owned) {
        expect(me.jail).toBeGreaterThan(0);
        expect(owner.cash).toBe(cash + 125 + g.rent(at)); // 两颗星的举报赏（50 × 2.5）+ 过路银
      } else expect(me.jail).toBe(0);
    }
  });

  it('被通缉的自己走过别人身边，不会被拿', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 6 });
    g.s.players[0].rep.gov = -2;
    g.s.players[1].pos = tile('阳谷县');
    walk(g, 0, tile('阳谷县') - 2, 4);
    expect(g.s.prompt?.kind).not.toBe('bounty');
  });

  it('牢城营：被通缉的对子点数要不小于星数；出狱降一星，坐满两回合降一星（负责人 2026-12-05）', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 1 });
    const me = g.s.players[0];
    const jailed = (gov: number) => {
      me.rep.gov = gov;
      me.jail = 1;
      me.pos = JAIL;
      g.s.turn = 0;
      g.s.phase = 'start';
    };
    // 对子 2-2，通缉 3 星：出不去，第二回合起罪减一等
    jailed(-3);
    let tries = 0;
    for (let seed = 1; tries === 0 && seed < 500; seed++) {
      const h = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed });
      const p = h.s.players[0];
      p.rep.gov = -3;
      p.jail = 1;
      p.pos = JAIL;
      h.s.turn = 0;
      h.s.phase = 'start';
      h.roll(2);
      const [a, b] = h.s.dice;
      if (a !== b) continue;
      tries++;
      if (a >= 3) expect(p.jail).toBe(0), expect(p.rep.gov).toBe(-2);
      else expect(p.jail).toBe(2), expect(p.rep.gov).toBe(-3);
    }
    // 打点出狱降一星
    jailed(-2);
    me.cash = 9000;
    expect(g.bail()).toBe(true);
    expect(me.rep.gov).toBe(-1);
    // 坐满两回合降一星，最多降到一星
    jailed(-2);
    me.jail = 2;
    g.s.dice = [1, 2];
    (g as unknown as { die: () => number }).die = (() => { let k = 0; return () => (k++ % 2) + 1; })();
    g.roll(2);
    expect(me.jail).toBe(3);
    expect(me.rep.gov).toBe(-1);
    jailed(-1);
    me.jail = 2;
    g.roll(2);
    expect(me.rep.gov).toBe(-1);
  });

  it('劫牢：绿林 +3 以上坐牢时每回合开头有机会被劫出来，官府 -1（负责人 2026-12-05）', () => {
    let broke = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed });
      const p = g.s.players[1];
      p.rep.lulin = 5;
      p.rep.gov = 0;
      p.jail = 1;
      p.pos = JAIL;
      g.s.turn = 0;
      g.s.phase = 'done';
      g.next();
      expect(g.s.turn).toBe(1);
      if (!p.jail) {
        broke++;
        expect(p.rep.gov).toBe(-1);
        expect(g.s.phase).toBe('start');
      }
    }
    expect(broke).toBeGreaterThan(10);
    expect(broke).toBeLessThan(60);
    // 绿林 +2 不会被劫
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 1 });
    const p = g.s.players[1];
    for (let k = 0; k < 50; k++) {
      p.rep.lulin = 2;
      p.jail = 1;
      g.s.turn = 0;
      g.s.phase = 'done';
      g.next();
      expect(p.jail).toBe(1);
    }
  });

  it('吴用重掷：开局 2 次，每经过梁山泊补 1 次，最多 3 次（负责人 2026-12-06）', () => {
    const g = new Fuweng({ seats: seats(['wuyong', 'songjiang']), rounds: 0, seed: 1 });
    const me = g.s.players[0];
    expect(me.rerolls).toBe(2);
    me.rerolls = 0;
    walk(g, 0, BOARD.length - 2, 4);
    declineAll(g);
    expect(me.rerolls).toBe(1);
    me.rerolls = 3;
    walk(g, 0, BOARD.length - 2, 4);
    declineAll(g);
    expect(me.rerolls).toBe(3);
  });

  it('碰上被通缉的人能拿人领赏', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 6 });
    const target = g.s.players[1];
    target.rep.gov = -2;
    target.pos = tile('阳谷县');
    walk(g, 0, tile('阳谷县') - 2, 4);
    expect(g.s.prompt?.kind).toBe('bounty');
    const cash = g.s.players[0].cash;
    g.choose(0);
    if (target.jail) {
      expect(target.rep.gov).toBe(-2); // 进牢不降星（负责人 2026-12-05）
      expect(g.s.players[0].rep.gov).toBe(1);
    } else expect(g.s.players[0].cash).toBeLessThan(cash + 1);
  });

  it('宋江及时雨：身家后一半在宋江地上过路银少收三成，宋江义气 +1（负责人 2026-12-15）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong', 'linchong', 'wusong']), rounds: 0, seed: 1 });
    const P = g.s.players, i = tile('阳谷县');
    g.s.owner[i] = 0;
    g.s.dice = [3, 4];
    P[0].cash = 5000; P[1].cash = 3000; P[2].cash = 2000; P[3].cash = 100;
    const full = (g as any).rent(i, 7);
    (g as any).payRent(3, i);
    expect(P[3].cash).toBe(100 - Math.ceil(full * 0.7));
    expect(P[0].favor).toBe(1);
    (g as any).payRent(2, i); // 第三名也在后一半
    expect(P[2].cash).toBe(2000 - Math.ceil(full * 0.7));
    expect(P[0].favor).toBe(2);
    (g as any).payRent(1, i); // 第二名照常交
    expect(P[1].cash).toBe(3000 - full);
  });

  it('柴进仗义疏财：第二年起过梁山泊，第一名给其他每家一份，第二名只给最后一名（负责人 2026-12-10）', () => {
    const g = new Fuweng({ seats: seats(['chaijin', 'wuyong', 'linchong', 'wusong']), rounds: 0, seed: 1 });
    const P = g.s.players;
    P[0].cash = 9000; P[1].cash = 3000; P[2].cash = 2000; P[3].cash = 100;
    const before = P.map((p) => p.cash);
    g.s.round = 5;
    g.passGo(0);
    expect(P[3].cash).toBe(before[3]); // 第一年不发
    g.s.round = 13;
    const c = P.map((p) => p.cash), rep = { ...P[0].rep };
    g.passGo(0);
    for (const k of [1, 2, 3]) expect(P[k].cash).toBe(c[k] + 50);
    expect(P[0].rep.lulin).toBe(Math.min(5, rep.lulin + 1));
    expect(P[0].rep.shang).toBe(Math.min(5, rep.shang + 1));
    P[0].cash = 2500;
    const d = P.map((p) => p.cash), rep2 = { ...P[0].rep };
    g.passGo(0); // 第二名：只给最后一名，声望不变
    expect(P[3].cash).toBe(d[3] + 50);
    expect(P[2].cash).toBe(d[2]);
    expect(P[0].rep).toEqual(rep2);
  });

  it('鲁智深倒拔垂杨柳：停在别家盖了楼的州县上，4 点以上拆一级、官府 -1；用掉后过梁山泊补上（负责人 2026-12-11）', () => {
    const g = new Fuweng({ seats: seats(['luzhishen', 'wuyong']), rounds: 0, seed: 1 });
    const [l] = g.s.players, i = tile('阳谷县');
    g.s.owner[i] = 1; g.s.level[i] = 2;
    l.pos = i;
    expect(l.willow).toBe(1);
    expect((g as any).offerWillow(0)).toBe('ask');
    expect(g.s.prompt?.kind).toBe('willow');
    (g as any).die = () => 5;
    const gov = l.rep.gov;
    g.s.phase = 'choice';
    g.choose(0);
    expect(g.s.level[i]).toBe(1);
    expect(l.rep.gov).toBe(gov - 1);
    expect(l.willow).toBe(0);
    expect((g as any).offerWillow(0)).toBe('go');
    g.passGo(0);
    expect(l.willow).toBe(1);
    g.s.owner[i] = 0; // 自己的地不拔
    expect((g as any).offerWillow(0)).toBe('go');
  });

  it('一路上碰到好几个通缉犯，拿通缉星最多的那个（负责人 2026-12-10）', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang', 'wuyong', 'linchong']), rounds: 0, seed: 6 });
    const [, a, b, c] = g.s.players;
    a.rep.gov = -1; b.rep.gov = -3; c.rep.gov = -2;
    a.pos = tile('阳谷县') - 1; b.pos = tile('阳谷县'); c.pos = tile('阳谷县') + 1;
    walk(g, 0, tile('阳谷县') - 2, 4);
    expect(g.s.prompt?.kind).toBe('bounty');
    expect(g.s.prompt?.other).toBe(2);
  });

  it('盐引跟着物价涨，物价越高涨得越多（负责人 2026-12-10）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    g.s.salt = 100;
    expect(g.saltPrice).toBe(100);
    g.s.price = 2;
    expect(g.saltPrice).toBe(300);
    g.s.price = 1.5;
    expect(g.saltPrice).toBe(188);
  });

  it('盐引在盐场兑出：行价 + 40', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const p = g.s.players[0];
    p.yin = 3;
    walk(g, 0, tile('沧州') - 2, 2);
    expect(g.s.prompt?.kind).toBe('sellSalt');
    const cash = p.cash;
    g.choose(0);
    expect(p.yin).toBe(0);
    expect(p.cash).toBe(cash + 3 * (g.s.salt + SALT_PROFIT));
  });
});

describe('锦囊新好事', () => {
  it('相扑、灯会、监造、大赦', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const p = g.s.players[0];
    g.applyFx(0, { t: 'fist', n: 2 });
    expect(p.fist).toBe(2);
    g.applyFx(0, { t: 'shield' });
    expect(p.shield).toBe(1);
    const i = tile('东京');
    g.s.owner[i] = 0;
    g.applyFx(0, { t: 'freeBuild' });
    expect(g.s.level[i]).toBe(1);
    p.rep.gov = -2;
    g.applyFx(0, { t: 'amnesty' });
    expect(p.rep.gov).toBe(-1);
    p.rep.gov = 1;
    const pd = p.pardons;
    g.applyFx(0, { t: 'amnesty' });
    expect(p.pardons).toBe(pd + 1);
  });
});
