// 水浒大富翁·靖康以后（§15.43）
import { describe, expect, it } from 'vitest';
import { CHAIJIN_WAR, JIN_CONVOY_PTS, STALE_GIVE, JIN_LURE_REP, depotsOf, lotZone, JIN_LURE_PTS, AID_PAY, CARDS, BOARD, STALE_DOUBLE_BAR, WAR_GRAIN, WAR_GUIDE, SINK_PAY, DRILL_PAY, DRILL_PTS, SONGJIANG_POT, BAR_MAX, BAR_PER_PT, warPace, BIG_BOARD, dateOf, FALL_ORDER, fallOrder, HP_PER_PT, Fuweng, JK_CASH_BONUS, JK_HERO_START, ALMS_GAP, ZHAOFU_COST, WAR_DONATE, SPY_PAY, BOUNTY_PER_STAR, JK_END, JK_STALE, JK_START, MISSIONS, missionOpen, convoyRep, EVENTS, ZONE_START, zoneOf } from '../src/rules/fuweng/index.ts';

const seats = (n: number) => (['songjiang', 'wusong', 'linchong', 'luzhishen', 'wuyong', 'daizong', 'shiqian', 'chaijin'] as const).slice(0, n).map((hero) => ({ hero, human: false }));

describe('水浒大富翁 · 靖康以后', () => {
  it('年号：靖康二年四月以前、五月改元建炎，第 192 轮是绍兴四年腊月', () => {
    expect(dateOf(JK_START)).toBe('靖康二年 正月');
    expect(dateOf(JK_START + 4)).toBe('建炎元年 五月');
    expect(dateOf(121)).toBe('建炎三年 正月');
    expect(dateOf(JK_END)).toBe('绍兴四年 腊月');
  });

  it('沦陷表的地名都在大棋盘上；每局先后略有不同，同一块地先无主再归金', () => {
    const names = new Set(BIG_BOARD.map((t) => t.name));
    for (const n of Object.keys(ZONE_START)) expect(names.has(n), n).toBe(true);
    for (const o of FALL_ORDER) for (const n of o.names) expect(names.has(n), n).toBe(true);
    let r = 1;
    const rand = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    const seen = new Set<string>();
    for (let k = 0; k < 30; k++) {
      const o = fallOrder(rand);
      expect([...o].sort((a, b) => a - b)).toEqual(FALL_ORDER.map((_, i) => i));
      FALL_ORDER.forEach((f, i) => { if (f.after !== undefined) expect(o.indexOf(i)).toBeGreaterThan(o.indexOf(f.after)); });
      seen.add(o.join(','));
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('只有大棋盘才有：小棋盘照旧打到第 96 轮', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 3, jk: 'full' });
    expect(g.s.jk).toBeUndefined();
  });

  it('打到绍兴四年：第 97 轮起有归属、宋廷，打完第 192 轮结束', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 5, board: 'big', jk: 'full' });
    const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
    expect(zoneOf(g.s, at('东京'))).toBeUndefined();
    let k = 0, sawJk = false;
    while (g.s.phase !== 'over' && k++ < 200000) {
      g.aiStep();
      if (g.s.round === JK_START && !sawJk) {
        sawJk = true;
        expect(zoneOf(g.s, at('蓟州'))).toBe('song');
        expect(zoneOf(g.s, at('东京'))).toBe('song');
        expect(zoneOf(g.s, at('梁山泊'))).toBeDefined();
      }
    }
    expect(g.s.phase).toBe('over');
    if (g.s.players.filter((p) => !p.out).length > 1) {
      expect(sawJk).toBe(true);
      expect(g.s.round).toBe(JK_END);
    }
  });

  it('靖康以后开局：从第 97 轮开始，物价照样每两年重算', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 7, board: 'big', jk: 'late' });
    expect(g.s.round).toBe(JK_START);
    expect(g.elapsed).toBe(1);
    let k = 0;
    let repriced = 0;
    while (g.s.phase !== 'over' && k++ < 200000) {
      g.aiStep();
      for (const b of g.beats.splice(0)) if (b.t === 'log' && b.text.includes('按各家身家重算物价')) repriced++;
    }
    expect(repriced).toBeGreaterThan(2);
  });
});

describe('水浒大富翁 · 靖康以后各区声望', () => {
  const at0 = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
  const mk = () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 9, board: 'big', jk: 'late' });
    g.s.fronts = [];
    g.s.zone = { [at0('蓟州')]: 'jin' };
    return g;
  };
  const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);

  it('谁来拿：宋区看宋廷和金国细作，金区看金国和宋朝细作，无主区没人拿', () => {
    const g = mk(), r = g.s.players[0].rep;
    Object.assign(r, { gov: -2, jin: 0 });
    expect(g.lawAt(0, at('江州'))).toEqual({ stars: 2, by: 'song', spy: false });
    expect(g.lawAt(0, at('蓟州')).stars).toBe(0);
    Object.assign(r, { gov: 0, jin: 3 });
    expect(g.lawAt(0, at('江州'))).toEqual({ stars: 2, by: 'song', spy: true });
    Object.assign(r, { gov: 4, jin: -1 });
    expect(g.lawAt(0, at('蓟州'))).toEqual({ stars: 2, by: 'jin', spy: true });
    Object.assign(r, { gov: -5, jin: -5 });
    expect(g.lawAt(0, at('石碣村')).stars).toBe(0);
  });

  it('金区金国 +2 过路银九折；无主区被乱兵劫、钱不归地主，绿林高劫得少；商帮全图一样', () => {
    const g = mk(), p = g.s.players[0];
    const ji = at('蓟州'), sj = at('石碣村'), jz = at('江州');
    for (const i of [ji, sj, jz]) g.s.owner[i] = 1;
    g.s.dice = [3, 4];
    const base = (i: number) => g.rent(i, 7);
    p.rep.jin = 2;
    expect(g.rentDue(0, ji)).toBe(Math.ceil(base(ji) * 0.9));
    expect(g.rentDue(0, jz)).toBe(base(jz));
    p.rep.lulin = 0;
    expect(g.rentDue(0, sj)).toBe(base(sj));
    p.rep.lulin = 2;
    expect(g.rentDue(0, sj)).toBe(Math.ceil(base(sj) * 0.7));
    p.rep.lulin = 5;
    expect(g.rentDue(0, sj)).toBe(Math.ceil(base(sj) * 0.25));
    p.hero = 'songjiang';
    const c0 = p.cash, c1 = g.s.players[1].cash;
    g.payRent(0, sj);
    expect(p.cash).toBe(c0 - Math.ceil(base(sj) * 0.25));
    expect(g.s.players[1].cash).toBe(c1);
    // 地主绿林每 +1 分到过路银一成
    g.s.players[1].rep.lulin = 2;
    const c2 = p.cash, c3 = g.s.players[1].cash;
    g.payRent(0, sj);
    expect(p.cash).toBe(c2 - Math.ceil(base(sj) * 0.25));
    expect(g.s.players[1].cash).toBe(c3 + Math.min(Math.ceil(base(sj) * 0.25), Math.ceil(base(sj) * 0.2)));
    p.rep.shang = 5;
    expect(g.shangAt(0, jz)).toBe(5);
    // 负责人 2026-12-14（简化）：商帮全图一样
    expect(g.shangAt(0, ji)).toBe(5);
    expect(g.shangAt(0, sj)).toBe(5);
  });
});

describe('水浒大富翁 · 靖康以后战役', () => {
  const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
  const mk = () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.fronts = [];
    g.s.fallQ = [];
    g.s.players.forEach((p) => Object.assign(p.rep, { gov: 0, jin: 0, lulin: 0 }));
    return g;
  };
  const front = (g: Fuweng, tiles: number[], left: number, att: 'jin' | 'song' = 'jin') => {
    const f = g.newFront(tiles, att, att === 'jin' ? 'jin' : 'song', '测试');
    f.left = left;
    g.s.fronts!.push(f);
    return f;
  };

  it('正在打仗的地不能买、不能盖', () => {
    const g = mk(), zt = at('曾头市'), gt = at('高唐州');
    g.s.owner[zt] = null; g.s.level[zt] = 0;
    g.s.owner[gt] = 0; g.s.level[gt] = 1;
    front(g, [zt, gt], 4);
    const p = g.s.players[0];
    p.cash = 99999; g.s.turn = 0; g.s.phase = 'start';
    p.pos = zt; g.settle(0, false);
    expect(g.s.phase).not.toBe('buy');
    g.s.phase = 'start';
    p.pos = gt; g.settle(0, false);
    expect(g.s.phase).not.toBe('buy');
    g.s.fronts = [];
    g.s.phase = 'start';
    g.settle(0, false);
    expect(g.s.phase).toBe('buy');
  });

  it('正在打仗的地不收过路银；金宋都不帮强征身家 2% 军费，不给地主', () => {
    const g = mk(), gt = at('高唐州');
    g.s.owner[gt] = 1; g.s.level[gt] = 2;
    front(g, [gt], 4);
    const p = g.s.players[0], o = g.s.players[1];
    p.pos = gt; g.s.turn = 0; g.s.phase = 'start';
    expect(g.rentDue(0, gt)).toBe(0);
    const c0 = p.cash, c1 = o.cash;
    g.settle(0, false);
    expect(p.cash).toBe(c0);
    expect(o.cash).toBe(c1);
    const tax = g.warTax(0);
    expect(tax).toBe(Math.round((g.worth(0) * 0.02) / 5) * 5);
    g.offerWar(0);
    (g.s.phase = 'choice') && g.choose(g.s.prompt!.options.findIndex((x) => x.key === 'no'));
    expect(p.cash).toBe(c0 - tax);
    expect(o.cash).toBe(c1);
    o.pos = gt;
    expect(g.warTax(1)).toBe(0);
  });

  it('一开局就有战役；金战功多的月份楼塌一级；沦陷自动贱卖拿回一半', () => {
    const g0 = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    expect(g0.s.fronts!.length).toBeGreaterThan(0);
    const g = mk(), zt = at('曾头市');
    g.s.owner[zt] = 0; g.s.level[zt] = 3;
    g.s.bar = -6;
    front(g, [zt], 2);
    g.s.round = 100;
    g.frontMonth();
    expect(g.s.level[zt]).toBe(2);
    const cash = g.s.players[0].cash, back = g.warSellValue(zt);
    g.frontMonth();
    expect(g.s.owner[zt]).toBeNull();
    expect(g.s.ruin?.[zt]).toBe(true);
    expect(zoneOf(g.s, zt)).toBe('jin');
    // 剩一级楼：拿回地价加一级楼钱的一半，比全塌了多、比没塌少
    const got = g.s.players[0].cash - cash;
    expect(got).toBeGreaterThan(BIG_BOARD[zt].price! / 2);
    expect(got).toBeLessThan(back);
    expect(g.s.fronts!.length).toBe(0);
  });

  it('前期战区是一条血：金每月按战力条砍，砍完就沦陷；战功领先也拖不住；真去打的补血', () => {
    const g = mk(), zt = at('曾头市');
    const f = front(g, [zt], 2);
    f.len = 4;
    f.song = 5;
    g.s.round = 100;
    g.s.bar = -10;
    g.frontMonth();
    expect(g.s.fronts!.length).toBe(0);
    expect(zoneOf(g.s, zt)).toBe('jin');
    const g2 = mk(), f2 = front(g2, [zt], 2);
    f2.len = 4;
    g2.s.bar = 0;
    g2.heroWar('song', 2, 1, f2);
    expect(f2.left).toBeCloseTo(2 + 2 * HP_PER_PT);
    g2.heroWar('song', 40, 1, f2);
    expect(f2.left).toBe(4);
  });

  it('献地保产：地主金国 +2 以上保住所有权，塌了的楼不回来；宋廷 +2 以上得抚恤', () => {
    const g = mk(), zt = at('曾头市'), gt = at('高唐州');
    g.s.owner[zt] = 0; g.s.level[zt] = 2;
    g.s.owner[gt] = 1; g.s.level[gt] = 3;
    g.s.players[1].rep.jin = 2;
    g.s.players[0].rep.gov = 2;
    g.s.bar = -6;
    front(g, [zt, gt], 1);
    g.s.round = 100;
    const c0 = g.s.players[0].cash;
    g.frontMonth();
    expect(zoneOf(g.s, gt)).toBe('jin');
    expect(g.s.owner[gt]).toBe(1);
    expect(g.s.level[gt]).toBe(2);
    expect(g.s.owner[zt]).toBeNull();
    expect(g.s.players[0].cash).toBeGreaterThan(c0);
  });

  it('拉锯：打完谁战功多谁赢；赢的一方出力最多的立功、半价买废墟', () => {
    const g = mk(), i = at('江州'), j = at('无为军');
    const f = front(g, [i], 1);
    f.song = 50;
    g.s.round = JK_STALE + 1;
    g.s.stale = true;
    g.frontMonth();
    expect(zoneOf(g.s, i)).toBe('song');
    const f2 = front(g, [j], 1);
    g.warAdd(f2, 'jin', 30, 2);
    const c2 = g.s.players[2].cash;
    g.frontMonth();
    expect(zoneOf(g.s, j)).toBe('jin');
    // 每点战功 30 两 + 首功 150；赢 4 点以上算大胜，各人金国 +1、战力条往金走 1
    expect(g.s.players[2].cash).toBe(c2 + g.inf(30 * 30) + g.inf(150));
    expect(g.s.merit?.[j]).toBe(2);
    expect(g.priceFor(j, 2)).toBeLessThan(g.priceFor(j, 3));
  });

  it('沦陷战分档：宋领先虽败犹荣，宋方按战功领赏、宋廷 +2 以上抚恤一半；金大胜没有抚恤', () => {
    const g = mk(), zt = at('曾头市');
    g.s.owner[zt] = 0; g.s.level[zt] = 0;
    g.s.players[0].rep.gov = 2; g.s.players[0].rep.jin = 0;
    const f = front(g, [zt], 1);
    g.warAdd(f, 'song', 6, 1);
    const c0 = g.s.players[0].cash, c1 = g.s.players[1].cash, gov1 = g.s.players[1].rep.gov;
    g.s.bar = 0;
    g.frontMonth();
    expect(zoneOf(g.s, zt)).toBe('jin');
    expect(g.s.players[1].cash).toBe(c1 + g.inf(180) + g.inf(150));
    expect(g.s.players[1].rep.gov).toBe(gov1 + 1);
    expect(g.s.bar).toBeCloseTo(0.5);
    // 宋首功不能半价买归金的废墟
    expect(g.s.merit?.[zt]).toBeUndefined();
    const back = g.warSellValue(zt);
    expect(g.s.players[0].cash).toBeGreaterThan(c0 + back);
    const g2 = mk(), f2 = front(g2, [zt], 1);
    g2.s.owner[zt] = 0; g2.s.level[zt] = 0;
    g2.s.players[0].rep.gov = 5; g2.s.players[0].rep.jin = 0;
    g2.warAdd(f2, 'jin', 20, 3);
    const d0 = g2.s.players[0].cash;
    g2.frontMonth();
    expect(g2.s.players[0].cash).toBeGreaterThanOrEqual(d0);
    // 金大胜：废墟直接赏给金这边的首功
    expect(g2.s.owner[zt]).toBe(3);
  });

  it('沦陷战打平算宋（虽败犹荣）；金小胜没有抚恤', () => {
    const g = mk(), zt = at('曾头市');
    g.s.owner[zt] = 0; g.s.level[zt] = 0;
    g.s.players[0].rep.gov = 3; g.s.players[0].rep.jin = 0;
    const f = front(g, [zt], 1);
    g.warAdd(f, 'song', 2, 1);
    f.jin = f.song;
    g.s.bar = 0;
    g.frontMonth();
    expect(g.s.bar).toBeCloseTo(0.5);
    const g2 = mk(), f2 = front(g2, [zt], 1);
    g2.s.owner[zt] = 0; g2.s.level[zt] = 0;
    g2.s.players[0].rep.gov = 3; g2.s.players[0].rep.jin = 0;
    g2.warAdd(f2, 'jin', 2, 3);
    f2.song = f2.jin - 1;
    const c0 = g2.s.players[0].cash, back = g2.warSellValue(zt);
    g2.frontMonth();
    expect(g2.s.players[0].cash).toBe(c0 + back);
  });

  it('金大胜时献地保产的地主给首功送地价四分之一的献礼', () => {
    const g = mk(), zt = at('曾头市'), f = front(g, [zt], 1);
    g.s.owner[zt] = 0;
    g.s.players[0].rep.jin = 3;
    g.warAdd(f, 'jin', 20, 3);
    const c0 = g.s.players[0].cash, c3 = g.s.players[3].cash;
    g.frontMonth();
    expect(g.s.owner[zt]).toBe(0);
    const t = Math.round(g.inf(BIG_BOARD[zt].price! * 0.25) / 5) * 5;
    expect(g.s.players[0].cash).toBeLessThanOrEqual(c0 - t);
    expect(g.s.players[3].cash).toBeGreaterThanOrEqual(c3 + t);
  });

  it('沦陷战金兵赢了：两边紧挨着的地变无主，地主照旧', () => {
    const g = mk(), zt = at('曾头市');
    g.s.fronts = [];
    const f = front(g, [zt], 1);
    const near = g.fallNeighbors(f);
    expect(near.length).toBeGreaterThan(0);
    const o = g.s.owner[near[0]];
    g.warAdd(f, 'jin', 10, 1);
    g.frontMonth();
    expect(zoneOf(g.s, zt)).toBe('jin');
    for (const i of near) expect(zoneOf(g.s, i)).toBe('free');
    expect(g.s.owner[near[0]]).toBe(o);
  });

  it('金大胜：旁边那块地的地主金国 +2 以上，不陷入无主', () => {
    const g = mk(), zt = at('曾头市');
    g.s.fronts = [];
    const f = front(g, [zt], 1);
    const near = g.fallNeighbors(f);
    expect(near.length).toBeGreaterThan(0);
    g.s.owner[near[0]] = 2;
    g.s.players[2].rep.jin = 2;
    g.warAdd(f, 'jin', 10, 1);
    g.frontMonth();
    expect(zoneOf(g.s, zt)).toBe('jin');
    expect(zoneOf(g.s, near[0])).toBe('song');
  });

  it('改帮另一边：新的一边每加 1，原来那边记在他名下的扣 1', () => {
    const g = mk(), zt = at('曾头市');
    g.s.fronts = [];
    const f = front(g, [zt], 5);
    g.warAdd(f, 'jin', 2, 1);
    const jin0 = f.jin;
    g.warAdd(f, 'song', 3, 1);
    expect(f.credit[1]).toEqual([3, 0]);
    expect(f.jin).toBe(jin0 - 2);
  });

  it('沦陷战宋领先：两边的地不变', () => {
    const g = mk(), zt = at('曾头市');
    g.s.fronts = [];
    const f = front(g, [zt], 1);
    const near = g.fallNeighbors(f);
    g.warAdd(f, 'song', 3, 1);
    g.frontMonth();
    for (const i of near) expect(zoneOf(g.s, i)).toBe('song');
  });

  it('沦陷战宋领先很多：金兵占不住，成了无主之地', () => {
    const g = mk(), zt = at('曾头市');
    const f = front(g, [zt], 1);
    g.warAdd(f, 'song', 30, 1);
    g.frontMonth();
    expect(zoneOf(g.s, zt)).toBe('free');
  });

  it('废墟：比空地低一级，半价买、不收过路银，地主停下先清理成空地；别家可能碰上溃兵，钱分给地主', () => {
    const g = mk(), zt = at('曾头市');
    g.s.fronts = [];
    g.s.owner[zt] = null; g.s.level[zt] = 0;
    g.s.ruin = { [zt]: true };
    expect(g.priceFor(zt, 1)).toBeLessThanOrEqual(Math.round(BIG_BOARD[zt].price! * 0.55));
    g.s.owner[zt] = 0;
    expect(g.rent(zt)).toBe(0);
    g.s.turn = 0;
    g.s.players[0].cash = 5000;
    expect(g.canBuild(zt)).toBe(true);
    g.build(zt);
    expect(g.s.ruin[zt]).toBeUndefined();
    expect(g.s.level[zt]).toBe(0);
    expect(g.rent(zt)).toBeGreaterThan(0);
    // 别家停在废墟上
    g.s.ruin = { [zt]: true };
    const p = g.s.players[1];
    p.pos = zt; p.cash = 1000;
    const c0 = g.s.players[0].cash;
    let hit = false;
    for (let k = 0; k < 40 && !hit; k++) { g.ruinVisit(1); hit = p.cash < 1000; }
    expect(hit).toBe(true);
    expect(g.s.players[0].cash).toBeGreaterThan(c0);
    // 地主自己不会碰上
    const q = g.s.players[0]; q.pos = zt;
    const c1 = q.cash;
    for (let k = 0; k < 40; k++) g.ruinVisit(0);
    expect(q.cash).toBe(c1);
  });

  it('声望高不自动加战功；战力条有上下限', () => {
    const g = mk(), zt = at('曾头市');
    const f = front(g, [zt], 5);
    g.s.players[0].rep.gov = 5;
    g.s.players[1].rep.jin = 5;
    g.s.round = 100;
    g.frontMonth();
    expect(f.credit[0]).toBeUndefined();
    expect(f.credit[1]).toBeUndefined();
    g.barShift(100, '测试');
    expect(g.s.bar).toBe(BAR_MAX);
    g.barShift(-100, '测试');
    expect(g.s.bar).toBe(-BAR_MAX);
  });

  it('捐钱平分给所有战役，真去打的全归这一场；都推战力条；战力条越偏金倒数越快', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 35, board: 'big', jk: 'late' });
    g.s.fronts = [];
    const a = g.newFront([BIG_BOARD.findIndex((t) => t.name === '青州')], 'jin', 'jin', '测试'), b = g.newFront([BIG_BOARD.findIndex((t) => t.name === '登州')], 'jin', 'jin', '测试');
    g.s.fronts.push(a, b);
    g.s.bar = 0;
    g.heroWar('song', 1, 1);
    expect(a.song).toBeCloseTo(0.5);
    expect(b.song).toBeCloseTo(0.5);
    expect(a.credit[1][0]).toBeCloseTo(0.5);
    // 沦陷战里宋的战功不推战力条（负责人 2026-12-13）；拉锯战照推
    expect(g.s.bar).toBe(0);
    g.s.stale = true;
    g.heroWar('song', 1, 1);
    expect(g.s.bar).toBeCloseTo(BAR_PER_PT);
    g.s.stale = false;
    g.s.bar = BAR_PER_PT;
    g.heroWar('jin', 2, 2, a);
    expect(a.jin).toBe(2);
    expect(b.jin).toBe(0);
    expect(warPace(-10)).toBe(2);
    expect(warPace(0)).toBe(1);
    expect(warPace(10)).toBe(0.5);
  });

  it('前 48 轮同时打两场：头一场打到一半才开第二场', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 33, board: 'big', jk: 'late' });
    g.s.fronts = [];
    g.s.fallQ = FALL_ORDER.map((_, k) => k);
    g.openFronts();
    expect(g.s.fronts.length).toBe(1);
    const f = g.s.fronts[0];
    f.left = Math.floor((f.len ?? 4) / 2);
    g.openFronts();
    expect(g.s.fronts.length).toBe(2);
  });

  it('打仗的地块上商帮不管用', () => {
    const g = mk(), zt = at('曾头市');
    g.s.players[0].rep.shang = 4;
    expect(g.shangAt(0, zt)).toBe(4);
    front(g, [zt], 3);
    expect(g.shangAt(0, zt)).toBe(0);
  });

  it('电脑对打：沦陷表打完马上进入拉锯，弹「宋金对峙」', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 17, board: 'big', jk: 'full' });
    let k = 0;
    while (g.s.phase !== 'over' && !g.s.stale && k++ < 200000) g.aiStep();
    expect(g.s.stale).toBe(true);
    expect(g.s.round).toBeLessThan(JK_STALE + 24);
    expect(g.s.fallQ?.length).toBe(0);
  });
});

describe('水浒大富翁 · 满江红坐牢看是谁关的', () => {
  const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
  it('金区被拿归金兵关：星数、打点、降星都看金国；宋区被拿看宋廷', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 31, board: 'big', jk: 'late' });
    const i = at('蓟州'), p = g.s.players[0];
    g.s.fronts = [];
    g.s.zone = { [i]: 'jin' };
    p.rep.gov = 3;
    p.rep.jin = -3;
    p.pos = i;
    g.sendToJail(0);
    expect(p.jailBy).toBe('jin');
    expect(g.jailStars(0)).toBe(3);
    expect(g.stars(0)).toBe(3);
    const bailJin = g.bailCost(0);
    g.jailEase(0);
    expect(p.rep.jin).toBe(-2);
    expect(p.rep.gov).toBe(3);
    // 同样的声望，在宋区被拿：宋廷 +3 不算通缉，金国 -3 也不算细作，零星
    const q = g.s.players[1];
    q.rep.gov = 3;
    q.rep.jin = -3;
    q.pos = at('江州');
    g.sendToJail(1);
    expect(q.jailBy).toBe('song');
    expect(g.jailStars(1)).toBe(0);
    expect(g.bailCost(1)).toBeLessThan(bailJin);
  });

  it('通缉分宋廷、金兵两份：押纲、送官、花钱消灾各看各的', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 33, board: 'big', jk: 'late' });
    const p = g.s.players[0];
    g.s.fronts = [];
    p.rep.gov = 1;
    p.rep.jin = -2;
    expect(g.sideCharge(0, 'song').stars).toBe(0);
    expect(g.sideCharge(0, 'jin').stars).toBe(2);
    g.sideEase(0, 'jin', 2);
    expect(p.rep.jin).toBe(0);
    expect(p.rep.gov).toBe(1);
    p.rep.gov = 4;
    expect(g.sideCharge(0, 'jin')).toEqual({ stars: 2, spy: true });
    g.sideEase(0, 'jin');
    expect(p.rep.gov).toBe(3);
    expect(g.sideAt(at('江州'))).toBe('song');
  });

  it('鲁智深坐金牢能砸牢，坐宋牢不能', () => {
    const g = new Fuweng({ seats: [{ hero: 'luzhishen', human: false }, ...seats(7).slice(1)] as any, rounds: 0, seed: 34, board: 'big', jk: 'late' });
    const i = at('蓟州'), p = g.s.players[0];
    g.s.fronts = [];
    g.s.zone = { [i]: 'jin' };
    g.s.turn = 0;
    g.s.phase = 'start';
    p.rep.jin = -2;
    p.pos = at('江州');
    p.rep.gov = -2;
    g.sendToJail(0);
    expect(g.canBreakOut()).toBe(false);
    p.jail = 0;
    p.pos = i;
    g.sendToJail(0);
    expect(g.canBreakOut()).toBe(true);
    const jin = p.rep.jin;
    for (let k = 0; k < 40 && p.jail; k++) {
      g.s.phase = 'start';
      g.breakOut();
    }
    expect(p.jail).toBe(0);
    expect(p.rep.jin).toBe(jin - 1);
  });

  it('宋区关押的金国细作：降星扣金国', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 32, board: 'big', jk: 'late' });
    const p = g.s.players[0];
    g.s.fronts = [];
    p.rep.gov = 0;
    p.rep.jin = 4;
    p.pos = at('江州');
    g.sendToJail(0);
    expect(g.jailStars(0)).toBe(3);
    g.jailEase(0);
    expect(p.rep.jin).toBe(3);
    expect(p.rep.gov).toBe(0);
  });
});

describe('水浒大富翁 · 靖康以后由盛转衰', () => {
  const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
  it('括钱按金区地产收、金国 +2 减半；花石纲停了、开前线军饷', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 21, board: 'big', jk: 'late' });
    const i = at('蓟州');
    g.s.fronts = [];
    g.s.zone = { [i]: 'jin' };
    g.s.owner[i] = 0;
    g.s.owner[at('江州')] = 1;
    const c0 = g.s.players[0].cash, c1 = g.s.players[1].cash;
    g.kuoqian();
    expect(g.s.players[0].cash).toBeLessThan(c0);
    expect(g.s.players[1].cash).toBe(c1);
    const paid = c0 - g.s.players[0].cash;
    g.s.players[0].rep.jin = 2;
    const c2 = g.s.players[0].cash;
    g.kuoqian();
    expect(c2 - g.s.players[0].cash).toBeLessThan(paid);
    const open = MISSIONS.filter((m) => missionOpen(m, JK_START)).map((m) => m.name);
    expect(open).not.toContain('花石纲');
    expect(open).not.toContain('生辰纲');
    expect(open).toContain('前线军饷');
  });

  it('靖康以前的事（高俅、招安、征方腊、方田均税……）满江红里不再碰上', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 3;
    const p = g.s.players[0];
    p.pos = BIG_BOARD.findIndex((t) => t.name === '东京');
    const ev = EVENTS.find((e) => e.title === '太尉府')!;
    expect(g.eventOk(ev, 0)).toBe(false);
    g.s.round = 50;
    expect(g.eventOk(ev, 0)).toBe(true);
    g.s.round = JK_START + 3;
    const seen = new Set<string>();
    for (let k = 0; k < 60; k++) {
      g.beats = [];
      g.drawCard(0, 'chuanwen');
      for (const b of g.beats) if (b.t === 'card') seen.add(b.card.title);
    }
    for (const t of ['方腊起事', '征辽括钱', '方田均税', '蔡京改钞法', '西夏用兵']) expect(seen.has(t)).toBe(false);
    expect(seen.has('劫富济贫')).toBe(true);
  });

  it('通缉星看所在区，拿人要该区声望不为负', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 3;
    const song = BIG_BOARD.findIndex((t, i) => t.kind === 'town' && zoneOf(g.s, i) === 'song');
    const jin = BIG_BOARD.findIndex((t, i) => t.kind === 'town' && i !== song && zoneOf(g.s, i) === 'song');
    g.s.zone = { ...(g.s.zone ?? {}), [jin]: 'jin' };
    const free = BIG_BOARD.findIndex((t, i) => t.kind === 'town' && zoneOf(g.s, i) === 'free');
    const p = g.s.players[1];
    p.rep.gov = -3;
    p.rep.jin = -1;
    expect(g.wanted(1, song)).toBe(3);
    expect(g.wanted(1, jin)).toBe(1);
    if (free >= 0) expect(g.wanted(1, free)).toBe(0);
    const h = g.s.players[0];
    h.rep.gov = -1;
    h.rep.jin = 0;
    expect(g.canHunt(0, song)).toBe(false);
    expect(g.canHunt(0, jin)).toBe(true);
    h.rep.gov = 0;
    expect(g.canHunt(0, song)).toBe(true);
    if (free >= 0) expect(g.canHunt(0, free)).toBe(false);
  });

  it('江湖奇遇：落后很多才抽到，战功给落后的一边，赏银给帮过那边的好汉（负责人 2026-12-14）', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 3;
    g.s.bar = 0;
    expect(g.behindSide('song')).toBe(g.mapBehind('song') > 0);
    g.s.bar = -5;
    expect(g.behindSide('song')).toBe(g.mapBehind('song') > 0);
    g.s.stale = true;
    expect(g.behindSide('song')).toBe(true);
    const k = CARDS.chuanwen.findIndex((c) => c.behind === 'song');
    g.s.fronts = g.s.fronts?.length ? g.s.fronts : [];
    if (!g.s.fronts.length) return;
    const f = g.s.fronts[0];
    for (const q of g.s.players) q.out = false;
    f.credit = { 1: [1, 0], 2: [0, 1] };
    const c1 = g.s.players[1].cash, c2 = g.s.players[2].cash, c0 = g.s.players[0].cash, song = f.song;
    g.s.decks.chuanwen = [k, ...g.s.decks.chuanwen.filter((x) => x !== k)];
    g.drawCard(0, 'chuanwen');
    expect(g.s.players[1].cash - c1).toBe(g.inf(AID_PAY));
    expect(g.s.players[2].cash).toBe(c2);
    expect(g.s.players[0].cash).toBe(c0);
    expect(f.song - song).toBeCloseTo(2 / g.s.fronts.length);
  });

  it('拿人不看自己停的格子：自己在宋区被通缉，也能拿金区的金兵通缉犯（负责人 2026-12-14）', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 3;
    const song = BIG_BOARD.findIndex((t, i) => t.kind === 'town' && zoneOf(g.s, i) === 'song');
    const jin = (song + 1) % BIG_BOARD.length;
    g.s.zone = { ...(g.s.zone ?? {}), [jin]: 'jin', [song]: 'song' };
    g.s.players.forEach((q, k) => { if (k > 1) q.out = true; });
    const h = g.s.players[0], t = g.s.players[1];
    h.hero = 'wusong'; h.rep.gov = -2; h.rep.jin = 0; h.pos = song; h.jail = 0;
    t.rep.jin = -2; t.rep.gov = 0; t.pos = jin; t.jail = 0;
    expect(g.stars(0)).toBeGreaterThan(0);
    g.lastPath = [jin, song];
    expect(g.encounter(0)).toBe('ask');
    expect(g.s.prompt?.kind).toBe('bounty');
    h.rep.jin = -1;
    g.s.prompt = undefined as any;
    g.lastPath = [jin, song];
    expect(g.encounter(0)).toBe('go');
  });

  it('拉锯战宋军袭扰：花 1 点宋廷，拆别家金区的一级楼拿一半楼钱', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 60;
    g.s.fronts = [];
    g.s.stale = true;
    const i = BIG_BOARD.findIndex((t) => t.name === '大名府');
    g.s.zone = { ...(g.s.zone ?? {}), [i]: 'jin' };
    g.s.owner[i] = 2; g.s.level[i] = 2;
    delete g.s.ruin?.[i];
    const p = g.s.players[0];
    p.pos = i; p.rep.gov = 2; p.rep.jin = 0;
    g.s.turn = 0;
    const c = p.cash, pay = g.lootPay(i);
    expect(g.offerRaid(0)).toBe('ask');
    g.s.phase = 'choice';
    g.choose(g.s.prompt!.options.findIndex((x) => x.key === 'sloot'));
    expect(g.s.level[i]).toBe(1);
    expect(p.rep.gov).toBe(1);
    expect(p.cash).toBe(c + pay);
    expect(p.rep.jin).toBe(-1);
    g.s.stale = false;
    p.rep.gov = 3;
    expect(g.offerRaid(0)).toBe('go');
  });

  it('告急：一场落后 4 点、地少 5 块、拉锯战战力条偏 5，任一条都算；八折、比武 +1、战功多 1（负责人 2026-12-14）', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 5;
    g.s.stale = false; g.s.bar = 0;
    const f = g.s.fronts![0];
    const ms = g.mapBehind('song') > 0, mj = g.mapBehind('jin') > 0;
    f.song = 0; f.jin = 3;
    expect(g.urgent('song', f)).toBe(ms);
    if (!ms) expect(g.warCost(f, 'donate')).toBe(g.inf(WAR_DONATE));
    f.jin = 4;
    expect(g.urgent('song', f)).toBe(true);
    expect(g.warCost(f, 'donate')).toBe(Math.round(g.inf(WAR_DONATE) * 0.8 / 5) * 5);
    g.s.players[0].pos = f.tiles[0];
    expect(g.warBonus(0).parts).toContain('宋军告急 +1');
    f.song = 5; f.jin = 1;
    expect(g.urgent('jin', f)).toBe(true);
    expect(g.guidePts(f)).toBe(3);
    expect(g.guideRep(f)).toBe(3);
    expect(g.guidePay(f)).toBe(Math.round(g.inf(WAR_GUIDE) * 1.3 / 5) * 5);
    expect(g.warCost(f, 'grain')).toBe(Math.round(g.inf(WAR_GRAIN) * 0.8 / 5) * 5);
    f.song = 0; f.jin = 0;
    if (!mj) { expect(g.guidePts(f)).toBe(2); expect(g.guidePay(f)).toBe(g.inf(WAR_GUIDE)); }
    // 战力条只在拉锯战里算
    g.s.bar = -8;
    expect(g.urgent('song')).toBe(ms);
    g.s.stale = true;
    expect(g.urgent('song')).toBe(true);
    g.s.bar = -4;
    expect(g.urgent('song')).toBe(ms);
    g.s.bar = 5;
    expect(g.urgent('jin')).toBe(true);
    expect(g.jinBonus(0).parts.join()).toContain('金兵告急');
    g.s.bar = 4;
    expect(g.urgent('jin')).toBe(mj);
  });

  it('精忠报国：没帮过金、宋战功 4 点以上，捐钱七折、比武 +1', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 5;
    const f = g.s.fronts![0];
    f.song = 10; f.jin = 10;
    const full = g.warCost(f, 'donate', 0);
    g.warAdd(f, 'song', 3, 0);
    expect(g.loyal(0)).toBe(false);
    g.warAdd(f, 'song', 1, 0);
    expect(g.loyal(0)).toBe(true);
    f.song = 10; f.jin = 10;
    expect(g.warCost(f, 'donate', 0)).toBe(Math.round(full * 0.7 / 5) * 5);
    expect(g.warBonus(0).parts).toContain('精忠报国 +1');
    g.warAdd(f, 'jin', 1, 0);
    expect(g.loyal(0)).toBe(false);
  });

  it('细作也算通缉星，精忠报国的人锄奸 +1', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 5;
    const song = BIG_BOARD.findIndex((t, i) => t.kind === 'town' && zoneOf(g.s, i) === 'song');
    expect(song).toBeGreaterThanOrEqual(0);
    const q = g.s.players[1];
    q.pos = song; q.rep.gov = 0; q.rep.jin = 3;
    expect(g.wanted(1)).toBe(0);
    expect(g.stars(1)).toBe(2);
    q.rep.jin = 1;
    expect(g.stars(1)).toBe(0);
    q.rep.jin = 2;
    g.s.players[0].hero = 'linchong';
    const fb = { kind: 'bounty', def: 1, atk: 0, defs: [], atks: [], resume: 0, at: 0 } as any;
    g.s.players[0].warPts = [0, 0];
    expect(g.fightPower(fb).aParts).not.toContain('锄奸 +1');
    g.s.players[0].hero = 'shiqian';
    g.s.players[0].warPts = [4, 0];
    expect(g.fightPower(fb).aParts).toContain('锄奸 +1');
  });

  it('拿住细作（对方声望 +3 以上）：额外赏钱、战功 +1、细作那边 -1', () => {
    let won = 0;
    for (let seed = 1; seed <= 30 && won < 2; seed++) {
      const g = new Fuweng({ seats: seats(8), rounds: 0, seed, board: 'big', jk: 'late' });
      g.s.round = JK_START + 5;
      const song = BIG_BOARD.findIndex((t, i) => t.kind === 'town' && zoneOf(g.s, i) === 'song');
      const q = g.s.players[1], a = g.s.players[0];
      q.pos = song; q.rep.gov = 0; q.rep.jin = 3; q.rep.lulin = -5; q.jail = 0;
      a.rep.gov = 0; a.jail = 0;
      a.hero = 'linchong'; // 宋江添宋战功还有呼保义的赏银，这里只看拿细作的钱
      const f0 = g.s.fronts![0], sp = f0.song, c = a.cash;
      g.s.fight = { kind: 'bounty', def: 1, atk: 0, defs: [], atks: [], resume: 0, at: 0 } as any;
      g.resolveFight();
      if (!q.jail) continue;
      won++;
      expect(q.rep.jin).toBe(2);
      expect(a.cash).toBe(c + g.starPay(BOUNTY_PER_STAR, 2) + g.inf(SPY_PAY));
      expect(f0.song).toBeGreaterThan(sp);
    }
    expect(won).toBeGreaterThan(0);
  });

  it('满江红里不能花钱买宋廷声望：高唐州不收礼、衙门打点停了', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 3, board: 'big', jk: 'late' });
    expect(g.donateRep('高唐州')).toBe(null);
    expect(g.donateRep('江州')).toBe('shang');
    expect(EVENTS.find((e) => e.title === '衙门打点')!.until).toBeLessThan(JK_START);
  });

  it('满江红里事件、日志不说官府，说宋廷', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 3, board: 'big', jk: 'late' });
    g.beats = [];
    g.event(0, '官府拿人', '官府 -1。');
    expect(g.beats.some((b) => b.t === 'event' && b.title === '宋廷拿人' && b.text === '宋廷 -1。')).toBe(true);
    const h = new Fuweng({ seats: seats(4), rounds: 0, seed: 3 });
    expect(h.era('官府 -1')).toBe('官府 -1');
  });

  it('花荣抗金比武也百发百中', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 5;
    g.s.players[0].hero = 'huarong';
    g.s.players[1].hero = 'wuyong';
    for (const p of g.s.players.slice(0, 2)) { p.rep.lulin = 0; p.drunk = undefined; p.warPts = undefined; p.pos = 0; }
    expect(g.warOdds(0)).toBeGreaterThan(g.warOdds(1));
  });

  it('花荣抗金比武输了不丢钱；阮氏水边凿船劫粮', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 5;
    g.s.players[0].hero = 'huarong';
    g.s.players[1].hero = 'wuyong';
    expect(g.fightLoss(0)).toBe(0);
    expect(g.fightLoss(1)).toBe(g.inf(150));
    g.s.players[2].hero = 'ruan';
    const r = g.s.players[2];
    r.pos = BIG_BOARD.findIndex((t) => t.name === '江州');
    r.rep.jin = 0;
    g.s.turn = 2;
    expect(g.offerJin(2)).toBe('ask');
    g.s.phase = 'choice';
    const c = r.cash, f = g.s.fronts![0], before = f.song;
    g.choose(g.s.prompt!.options.findIndex((x) => x.key === 'sink'));
    expect(r.cash).toBe(c + g.inf(SINK_PAY));
    expect(f.song).toBeGreaterThan(before);
    r.rep.jin = 2;
    expect(g.s.prompt?.options.some((x) => x.key === 'sink') ?? false).toBe(false);
  });

  it('全图地少 5 块以上的那边告急，出手战功多 1 点', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 5;
    const lots = BIG_BOARD.map((t, i) => i).filter((i) => BIG_BOARD[i].price && BIG_BOARD[i].kind !== 'camp');
    const z: Record<number, 'song' | 'jin' | 'free'> = {};
    lots.forEach((i, k) => { z[i] = k < 2 ? 'song' : k < 8 ? 'jin' : 'free'; });
    g.s.zone = z;
    expect(g.mapBehind('song')).toBe(0);
    lots.forEach((i, k) => { if (k === 8) z[i] = 'jin'; });
    expect(g.zoneLots()).toEqual({ song: 2, jin: 7 });
    expect(g.mapBehind('song')).toBe(1);
    expect(g.mapBehind('jin')).toBe(0);
    const f = g.s.fronts![0];
    f.song = 0; f.jin = 0;
    expect(g.guidePts(f)).toBe(2);
    const p = g.s.players[0];
    p.pos = lots[0];
    const before = f.song;
    g.s.turn = 0;
    g.heroWar('song', 1 + g.mapBehind('song'), 0);
    expect(f.song - before).toBeGreaterThan(0);
  });

  it('拉锯战宋这边：朝廷帮盖楼、宋廷封官、请宋军北伐', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 60;
    g.s.fronts = [];
    g.s.stale = true;
    const n = BIG_BOARD.length;
    const i = BIG_BOARD.findIndex((t) => t.name === '东京');
    const k = BIG_BOARD.findIndex((t, j) => j !== i && t.kind === 'town' && Math.abs(j - i) <= 3);
    const z: Record<number, 'song' | 'jin' | 'free'> = {};
    for (let j = 0; j < n; j++) if (BIG_BOARD[j].price) z[j] = 'free';
    z[i] = 'song'; z[k] = 'jin';
    g.s.zone = z;
    g.s.ruin = {};
    g.s.owner[i] = 0; g.s.level[i] = 1;
    g.s.owner[k] = 2; g.s.level[k] = 1;
    const p = g.s.players[0];
    p.pos = i; p.rep.gov = 5; p.rep.jin = 0;
    g.s.turn = 0;
    const pick = (key: string) => {
      expect(g.offerJin(0)).toBe('ask');
      g.s.phase = 'choice';
      const at = g.s.prompt!.options.findIndex((x) => x.key === key);
      expect(at).toBeGreaterThanOrEqual(0);
      g.choose(at);
    };
    pick('sbuild');
    expect(g.s.level[i]).toBe(2);
    expect(p.rep.gov).toBe(4);
    pick('sofficial');
    expect(g.s.songOfficial?.who).toBe(0);
    expect(g.officialNow('song')).toBe(0);
    expect(p.rep.gov).toBe(2);
    p.rep.gov = 5;
    p.pos = k;
    pick(`slure:${k}`);
    expect(p.rep.gov).toBe(2);
    expect(p.rep.jin).toBe(-2);
    const f = g.s.fronts!.find((x) => x.tiles.includes(k))!;
    expect(f.att).toBe('song');
    expect(f.credit[0][0]).toBeGreaterThan(0);
  });

  it('金区自家州县花 1 点金国白盖一级楼', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 10;
    g.s.fronts = [];
    const i = BIG_BOARD.findIndex((t) => t.name === '大名府');
    g.s.zone = { ...(g.s.zone ?? {}), [i]: 'jin' };
    g.s.owner[i] = 0; g.s.level[i] = 1;
    delete g.s.ruin?.[i];
    const p = g.s.players[0];
    p.pos = i; p.rep.jin = 2;
    const c = p.cash;
    g.s.turn = 0;
    expect(g.offerJin(0)).toBe('ask');
    g.s.phase = 'choice';
    g.choose(g.s.prompt!.options.findIndex((x) => x.key === 'build'));
    expect(g.s.level[i]).toBe(2);
    expect(p.rep.jin).toBe(1);
    expect(p.cash).toBe(c);
  });

  it('金纲要金国声望不为负才接得到', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START + 10;
    const ji = BIG_BOARD.findIndex((t) => t.name === '蓟州'), zt = BIG_BOARD.findIndex((t) => t.name === '曾头市');
    g.s.zone = { ...(g.s.zone ?? {}), [ji]: 'jin', [zt]: 'jin' };
    const p = g.s.players[0];
    p.pos = ji;
    p.rep.jin = -1;
    let asked = 0;
    for (let k = 0; k < 40; k++) if (g.offerMission(0) === 'ask') { asked++; g.s.prompt = undefined; g.s.phase = 'start'; }
    expect(asked).toBe(0);
    p.rep.jin = 0;
    for (let k = 0; k < 40; k++) if (g.offerMission(0) === 'ask') { asked++; g.s.prompt = undefined; g.s.phase = 'start'; }
    expect(asked).toBeGreaterThan(0);
  });

  it('盐引 24 个月贬到 0，然后作废、退出', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START;
    const p0 = g.saltPrice;
    expect(p0).toBeGreaterThan(0);
    g.s.round = JK_START + 12;
    expect(g.saltPrice).toBeLessThan(p0);
    expect(g.open('salt')).toBe(true);
    g.s.players[0].yin = 3;
    g.s.round = JK_START + 24;
    g.saltEnd();
    expect(g.saltPrice).toBe(0);
    expect(g.open('salt')).toBe(false);
    expect(g.s.players[0].yin).toBe(0);
    expect(MISSIONS.filter((m) => missionOpen(m, g.s.round, g.s)).map((m) => m.name)).not.toContain('盐纲');
  });

  it('满江红的纲看归属：宋纲起止不在金区，金纲送到金区', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.round = JK_START;
    const name = (n: string) => MISSIONS.find((m) => m.name === n)!;
    const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
    g.s.zone = { ...g.s.zone, [at('东京')]: 'song', [at('沧州')]: 'song', [at('大名府')]: 'song', [at('蓟州')]: 'song' };
    expect(missionOpen(name('南渡辎重'), g.s.round, g.s)).toBe(true);
    expect(missionOpen(name('岁币纲'), g.s.round, g.s)).toBe(false);
    expect(missionOpen(name('北运金帛'), g.s.round, g.s)).toBe(false);
    g.s.zone = { ...g.s.zone, [at('沧州')]: 'jin', [at('大名府')]: 'jin', [at('蓟州')]: 'jin' };
    expect(missionOpen(name('岁币纲'), g.s.round, g.s)).toBe(true);
    expect(missionOpen(name('北运金帛'), g.s.round, g.s)).toBe(true);
    g.s.zone = { ...g.s.zone, [at('东京')]: 'jin' };
    expect(missionOpen(name('南渡辎重'), g.s.round, g.s)).toBe(false);
    expect(missionOpen(name('前线军饷'), g.s.round, g.s)).toBe(false);
    expect(missionOpen(name('江防军需'), g.s.round, g.s)).toBe(true);
  });
});

describe('水浒大富翁 · 抗金降金', () => {
  const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
  const keys = (g: Fuweng, who: number) => g.warOptions(who).map((o) => o.key);
  const pick = (g: Fuweng, key: string) => (g.s.phase = 'choice') && g.choose(g.s.prompt!.options.findIndex((o) => o.key === key));

  const jinGame = () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 41, board: 'big', jk: 'late' });
    g.s.fronts = [];
    g.s.stale = true;
    g.s.fallQ = [];
    const ji = BIG_BOARD.findIndex((t) => t.name === '蓟州'), gt = BIG_BOARD.findIndex((t) => t.name === '高唐州');
    g.s.zone = { ...g.s.zone, [ji]: 'jin', [gt]: 'jin' };
    g.s.turn = 1;
    const p = g.s.players[1];
    p.pos = ji; p.jail = 0;
    return { g, p, ji, gt };
  };

  it('金兵掳掠：花 1 点金国，拆别家宋区的一级楼拿一半楼钱，不交过路银（沦陷战也能用）', () => {
    const { g, p, gt } = jinGame();
    g.s.stale = false;
    g.s.zone = { ...g.s.zone, [gt]: 'song' };
    g.s.owner[gt] = 2; g.s.level[gt] = 2;
    p.pos = gt;
    p.rep.jin = 1;
    g.s.dice = [3, 4];
    expect(g.arrive(1, 7)).toBe(true);
    const pay = g.lootPay(gt), c = p.cash, c2 = g.s.players[2].cash;
    pick(g, 'loot');
    expect(p.rep.jin).toBe(0);
    expect(g.s.level[gt]).toBe(1);
    expect(p.cash - c).toBe(pay);
    expect(g.s.players[2].cash).toBe(c2);
  });

  it('能免过路银的几样放在同一个选单里：劫寨、查封、掳掠一起问，选一样', () => {
    const { g, p, gt } = jinGame();
    g.s.stale = false;
    g.s.zone = { ...g.s.zone, [gt]: 'song' };
    g.s.owner[gt] = 2; g.s.level[gt] = 3;
    p.pos = gt; p.rep.jin = 1; p.rep.lulin = 4; p.rep.gov = 4;
    g.s.dice = [3, 4];
    expect(g.arrive(1, 7)).toBe(true);
    const keys = g.s.prompt!.options.map((o) => o.key);
    expect(keys).toContain('loot');
    expect(keys).toContain('raid');
    expect(keys).toContain('seal');
    expect(keys).toContain('pay');
    expect(g.offerJin(1)).not.toBe('ask');
  });

  it('掳掠时有战役在打，算金战功 +1 平分', () => {
    const { g, p, gt } = jinGame();
    g.s.stale = false;
    g.s.zone = { ...g.s.zone, [gt]: 'song' };
    g.s.owner[gt] = 2; g.s.level[gt] = 2;
    const a = g.newFront([BIG_BOARD.findIndex((t) => t.name === '青州')], 'jin', 'jin', '测试'), b = g.newFront([BIG_BOARD.findIndex((t) => t.name === '登州')], 'jin', 'jin', '测试');
    g.s.fronts = [a, b];
    const j0 = a.jin + b.jin, bar0 = g.s.bar!;
    p.pos = gt; p.rep.jin = 1;
    g.arrive(1, 7);
    pick(g, 'loot');
    expect(a.jin + b.jin - j0).toBeCloseTo(1);
    expect(g.s.bar!).toBeLessThan(bar0);
  });

  it('沦陷战期间逃狱翻倍：没掷出对子也可能趁乱逃出', () => {
    const { g, p } = jinGame();
    g.s.stale = false;
    expect(g.fallWar()).toBe(true);
    p.jail = 1; p.rep.gov = 0;
    g.s.turn = 1; g.s.phase = 'start';
    let k = 0;
    (g as any).die = () => (k++ % 2 ? 2 : 1);
    (g as any).rand = () => 0;
    g.roll();
    expect(p.jail).toBe(0);
    g.s.stale = true;
    expect(g.fallWar()).toBe(false);
  });

  it('在某地犯事、立功按所在区：宋区宋廷、金区金国、无主区不动', () => {
    const { g, p, ji, gt } = jinGame();
    const song = BIG_BOARD.findIndex((t) => t.name === '江州'), free = BIG_BOARD.findIndex((t) => t.name === '石碣村');
    g.s.zone = { ...g.s.zone, [song]: 'song', [free]: 'free' };
    expect(g.localRep(ji)).toBe('jin');
    expect(g.localRep(song)).toBe('gov');
    expect(g.localRep(free)).toBe(null);
    Object.assign(p.rep, { gov: 0, jin: 0 });
    p.pos = ji; g.applyFx(1, { t: 'rep', f: 'gov', n: -1 });
    expect(p.rep).toMatchObject({ gov: 0, jin: -1 });
    p.pos = free; g.applyFx(1, { t: 'rep', f: 'gov', n: -1 });
    expect(p.rep).toMatchObject({ gov: 0, jin: -1 });
    p.pos = song; g.localFx(1, -1);
    expect(p.rep).toMatchObject({ gov: -1, jin: -1 });
    g.repFx(1, 'gov', 1);
    expect(p.rep.gov).toBe(0);
    void gt;
    const pre = new Fuweng({ seats: seats(4), rounds: 0, seed: 1 });
    expect(pre.localRep(3)).toBe('gov');
  });

  it('岁币纲是金纲：误期、劫纲动金国声望，宋纲照旧动宋廷', () => {
    const { g, p } = jinGame();
    const sui = MISSIONS.findIndex((m) => m.name === '岁币纲'), yan = MISSIONS.findIndex((m) => m.name === '盐纲');
    expect(convoyRep(g.s, MISSIONS[sui])).toBe('jin');
    expect(convoyRep(g.s, MISSIONS[yan])).toBe('gov');
    const pre = new Fuweng({ seats: seats(4), rounds: 0, seed: 1 });
    expect(convoyRep(pre.s, MISSIONS[sui])).toBe('gov');
    Object.assign(p.rep, { gov: 0, jin: 0 });
    p.convoy = { m: sui, left: 1, via: true, guard: false };
    g.s.turn = 1;
    g.finishTurn();
    expect(p.rep.jin).toBe(-1);
    expect(p.rep.gov).toBe(0);
  });

  it('拉锯战金营封官：别家在金区交的过路银抽一成', () => {
    const { g, p, ji } = jinGame();
    g.s.owner[ji] = null;
    p.rep.jin = 3;
    g.arrive(1, 19);
    pick(g, 'official');
    expect(g.officialNow()).toBe(1);
    expect(p.rep.jin).toBe(1);
    g.s.owner[ji] = 2; g.s.level[ji] = 2;
    const q = g.s.players[3]; q.pos = ji;
    const c1 = p.cash, c2 = g.s.players[2].cash;
    g.s.dice = [3, 4];
    const n = g.rentDue(3, ji);
    g.payRent(3, ji);
    expect(p.cash - c1).toBe(Math.round(n * 0.1));
    expect(g.s.players[2].cash - c2).toBe(n - Math.round(n * 0.1));
  });

  it('拉锯战引金兵：花 3 点金国，金兵来打别家挨着金区的宋区地', () => {
    const { g, p } = jinGame();
    p.rep.jin = 4;
    const targets = g.lureTargets(1);
    expect(targets.length).toBeGreaterThan(0);
    // 负责人 2026-12-14：要停在那块地上或前后两格内才能引金兵
    const far = (targets[0] + Math.floor(BOARD.length / 2)) % BOARD.length;
    expect(g.lureTargets(1, 'jin', far)).not.toContain(targets[0]);
    g.s.players[1].pos = targets[0];
    g.arrive(1, 19);
    const key = `lure:${targets[0]}`;
    pick(g, key);
    expect(p.rep.jin).toBe(1);
    const f = g.s.fronts!.find((x) => x.tiles.includes(targets[0]))!;
    expect(f.att).toBe('jin');
    expect(f.credit[1]).toEqual([0, JIN_LURE_PTS]);
  });

  it('鲁智深、武松抗金比武额外 +1', () => {
    const { g } = jinGame();
    const lu = g.s.players.findIndex((p) => p.hero === 'luzhishen'), lin = g.s.players.findIndex((p) => p.hero === 'linchong');
    g.s.players[lu].rep.lulin = 0; g.s.players[lin].rep.lulin = 0;
    expect(g.warBonus(lu).add).toBe(g.warBonus(lin).add + 1);
    expect(g.warBonus(lu).parts).toContain('花和尚抗金 +1');
    const ws = g.s.players.findIndex((p) => p.hero === 'wusong');
    g.s.players[ws].rep.lulin = 0;
    expect(g.warBonus(ws).parts).toContain('行者抗金 +1');
  });

  it('沦陷战里不能封官、引金兵', () => {
    const { g, p } = jinGame();
    g.s.stale = false;
    p.rep.jin = 5;
    expect(g.arrive(1, 19)).toBe(false);
  });

  it('两边都至少一个军需所：五城归谁算谁的，没有就用那一区最值钱的州县', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 31, board: 'big', jk: 'late' });
    const five = ['大名府', '东京', '江州', '蓟州', '沧州'].map(at);
    const z: Record<number, 'song' | 'jin'> = {};
    for (const i of five) z[i] = 'song';
    g.s.zone = { ...g.s.zone, ...z };
    expect(depotsOf(g.s, 'song').sort()).toEqual([...five].sort());
    // 金一座都没有：满江红前 12 个回合不补，第 13 个回合起用金区最值钱的州县（负责人 2026-12-14）
    g.s.round = 108;
    expect(depotsOf(g.s, 'jin')).toEqual([]);
    g.s.round = 109;
    const jinTowns = BOARD.map((_, i) => i).filter((i) => BOARD[i].kind === 'town' && lotZone(g.s, i) === 'jin');
    if (jinTowns.length) {
      const d = depotsOf(g.s, 'jin');
      expect(d.length).toBe(1);
      expect(Math.max(...jinTowns.map((i) => BOARD[i].price ?? 0))).toBe(BOARD[d[0]].price);
    }
    // 东京被金打下来，就换手当金的军需所
    g.s.zone = { ...g.s.zone, [at('东京')]: 'jin' };
    expect(depotsOf(g.s, 'jin')).toEqual([at('东京')]);
    expect(depotsOf(g.s, 'song')).not.toContain(at('东京'));
  });

  it('停在战区附近才能出手：捐钱宋 +1，带路金 +2，记下各家出的力', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 31, board: 'big', jk: 'late' });
    g.s.fronts = [];
    const gt = at('高唐州');
    const f = g.newFront([gt], 'jin', 'jin', '测试');
    g.s.fronts.push(f);
    const p = g.s.players[1];
    p.jail = 0; p.cash = 2000;
    g.s.turn = 1;
    // 离得远：只有路过或停在军需所才能出手，宋区的捐钱、金区的献粮；别的宋区州县不问（负责人 2026-12-12）
    p.pos = at('江州');
    expect(keys(g, 1)).toEqual([]);
    g.passedDepots = [at('江州')];
    expect(keys(g, 1)).toEqual(['donate']);
    g.s.zone = { ...g.s.zone, [at('蓟州')]: 'jin' };
    g.passedDepots = [at('蓟州')];
    p.pos = at('揭阳镇');
    // 金告急时献粮直接加倍（grain2），不再另列一项（负责人 2026-12-14）
    const gk = keys(g, 1);
    expect(gk.length).toBe(1);
    expect(['grain', 'grain2']).toContain(gk[0]);
    // 献粮也扣宋廷（负责人 2026-12-14）
    g.offerWar(1);
    const gv0 = p.rep.gov, jv0 = p.rep.jin, mul = gk[0] === 'grain2' ? 2 : 1;
    pick(g, gk[0]);
    expect([p.rep.gov - gv0, p.rep.jin - jv0]).toEqual([-mul, mul]);
    g.passedDepots = [];
    p.pos = gt;
    // 战区附近只能真去打：比武、带路（负责人 2026-12-11）
    expect(keys(g, 1)).toEqual(['fight', 'guide']);
    p.pos = at('江州');
    g.passedDepots = [at('江州')];
    // 上面献粮记的点清掉，免得宋这边告急、捐钱变成加倍
    f.song = 0; f.jin = 0; f.credit = {};
    g.offerWar(1);
    const gov = p.rep.gov, c = p.cash;
    const ms = g.mapBehind('song'), mj = g.mapBehind('jin');
    pick(g, 'donate');
    expect(f.song).toBe(1 + ms);
    expect(p.rep.gov).toBe(gov + 1);
    expect(p.cash).toBe(c - g.inf(WAR_DONATE));
    p.pos = gt;
    g.offerWar(1);
    pick(g, 'guide');
    // 改帮金：原来帮宋的点扣掉
    expect(f.song).toBe(Math.max(0, 1 + ms - 2 - mj));
    expect(f.credit[1][1]).toBeGreaterThan(0);
  });

  it('宋江只能帮宋', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 31, board: 'big', jk: 'late' });
    const gt = at('高唐州');
    g.s.fronts = [g.newFront([gt], 'jin', 'jin', '测试')];
    const k = g.s.players.findIndex((p) => p.hero === 'songjiang'), p = g.s.players[k];
    p.jail = 0; p.cash = 2000; p.pos = gt;
    expect(keys(g, k)).toEqual(['fight']);
  });

  it('靖康以后开局：大部分州县分给各家，块数和楼层一样、地产补齐，没人凑齐一组', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 41, board: 'big', jk: 'late' });
    const towns = BIG_BOARD.map((t, i) => ({ t, i })).filter(({ t }) => t.kind === 'town');
    const owned = towns.filter(({ i }) => g.s.owner[i] !== null);
    expect(owned.length).toBeGreaterThan(0);
    expect(owned.length).toBeGreaterThanOrEqual(towns.length * 0.75);
    const cnt = g.s.players.map((_, k) => owned.filter(({ i }) => g.s.owner[i] === k).length);
    expect(new Set(cnt).size).toBe(1);
    // 楼有高有低，每家的层数是同一组
    const lvs = g.s.players.map((_, k) => owned.filter(({ i }) => g.s.owner[i] === k).map(({ i }) => g.s.level[i]).sort().join());
    expect(new Set(lvs).size).toBe(1);
    expect(new Set(owned.map(({ i }) => g.s.level[i])).size).toBeGreaterThan(1);
    // 地价少的给现银补齐（柴进本来多带 300 两）
    const tot = g.s.players.map((p, k) => g.estateOf(k) + p.cash - (p.hero === 'chaijin' ? 300 : 0) - (JK_HERO_START[p.hero]?.cash ?? 0));
    expect(new Set(tot).size).toBe(1);
    for (const { t } of towns) for (let k = 0; k < 8; k++) expect(g.groupTiles(t.group!).every((j) => g.s.owner[j] === k)).toBe(false);
  });

  it('开局头一场要打的地空着', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const g = new Fuweng({ seats: seats(4), rounds: 0, seed, board: 'big', jk: 'late' });
      for (const f of g.s.fronts ?? []) for (const i of f.tiles) expect(g.s.owner[i]).toBe(null);
    }
  });

  it('招抚无主地：花 4 点归宋 / 归金，别家的地还能强买；山寨也行', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 9, board: 'big', jk: 'late' });
    const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
    const cz = at('祝家庄'), camp = BIG_BOARD.findIndex((t) => t.kind === 'camp');
    const p = g.s.players[0];
    g.s.fronts = [];
    p.pos = cz; p.rep.gov = 4; p.rep.jin = 4; p.cash = 9000;
    g.s.owner[cz] = 1; g.s.level[cz] = 2;
    expect(zoneOf(g.s, cz)).toBe('free');
    expect(g.offerJin(0)).toBe('ask');
    const keys = g.s.prompt!.options.map((o: { key: string }) => o.key);
    expect(keys).toEqual(expect.arrayContaining(['zsong', 'zsong:buy', 'zjin', 'zjin:buy']));
    const cost = g.zhaofuCost(cz), c1 = g.s.players[1].cash;
    g.s.phase = 'choice';
    g.choose(keys.indexOf('zjin:buy'));
    expect(zoneOf(g.s, cz)).toBe('jin');
    expect(g.s.owner[cz]).toBe(0);
    expect(p.rep.jin).toBe(4 - ZHAOFU_COST);
    expect(g.s.players[1].cash).toBe(c1 + cost);
    // 山寨也能招抚
    g.s.phase = 'start'; g.s.prompt = null;
    p.pos = camp;
    expect(g.offerJin(0)).toBe('ask');
    g.s.phase = 'choice';
    g.choose(g.s.prompt!.options.findIndex((o: { key: string }) => o.key === 'zsong'));
    expect(zoneOf(g.s, camp)).toBe('song');
  });

  it('宋江招安：花 2 点绿林招抚归宋；坐金牢花 2 点绿林出狱', () => {
    const g = new Fuweng({ seats: [{ hero: 'songjiang', human: false }, ...seats(8).filter((x: { hero: string }) => x.hero !== 'songjiang').slice(0, 7)] as any, rounds: 0, seed: 9, board: 'big', jk: 'late' });
    const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
    const cz = at('祝家庄'), p = g.s.players[0];
    g.s.fronts = [];
    p.pos = cz; p.rep.gov = 0; p.rep.jin = 0; p.rep.lulin = 2;
    g.s.owner[cz] = null;
    expect(g.offerJin(0)).toBe('ask');
    const keys = g.s.prompt!.options.map((o: { key: string }) => o.key);
    expect(keys).toContain('zsongL');
    expect(keys).not.toContain('zsong');
    g.s.phase = 'choice';
    g.choose(keys.indexOf('zsongL'));
    expect(zoneOf(g.s, cz)).toBe('song');
    expect(p.rep.lulin).toBe(0);
    // 坐金牢
    const jz = at('蓟州');
    g.s.zone = { ...g.s.zone, [jz]: 'jin' };
    g.s.prompt = null; g.s.turn = 0; g.s.phase = 'start';
    p.rep.jin = -2; p.pos = jz;
    g.sendToJail(0);
    expect(g.jailSide(0)).toBe('jin');
    expect(g.canLulinOut()).toBe(false);
    p.rep.lulin = 3;
    expect(g.canLulinOut()).toBe(true);
    expect(g.lulinOut()).toBe(true);
    expect(p.jail).toBe(0);
    expect(p.rep.lulin).toBe(1);
  });

  it('请对家劫牢：坐宋牢花 2 点金国、坐金牢花 2 点宋廷', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 3, board: 'big', jk: 'late' });
    const p = g.s.players[0];
    p.hero = 'wusong';
    g.s.prompt = null; g.s.turn = 0; g.s.phase = 'start';
    const jz = at('蓟州');
    g.s.zone = { ...g.s.zone, [jz]: 'jin' };
    p.pos = jz; p.rep.jin = -2; p.rep.gov = 1;
    g.sendToJail(0);
    expect(g.jailSide(0)).toBe('jin');
    expect(g.canRivalOut()).toBe(false);
    p.rep.gov = 2;
    expect(g.rivalOut()).toBe(true);
    expect([p.jail, p.rep.gov]).toEqual([0, 0]);
    // 坐宋牢：花 2 点金国
    const dm = at('大名府');
    g.s.zone = { ...g.s.zone, [dm]: 'song' };
    p.pos = dm; p.rep.gov = -2; p.rep.jin = 2;
    g.s.phase = 'start';
    g.sendToJail(0);
    expect(g.jailSide(0)).toBe('song');
    expect(g.rivalOut()).toBe(true);
    expect([p.jail, p.rep.jin]).toEqual([0, 0]);
  });

  it('劫纲里帮金（接金纲、劫宋纲）就不能精忠报国', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 3, board: 'big', jk: 'late' });
    const p = g.s.players[0];
    p.warPts = [5, 0];
    expect(g.loyal(0)).toBe(true);
    const k = MISSIONS.findIndex((m) => m.jin);
    g.takeMission(0, k, false);
    expect(p.jinAid).toBe(true);
    expect(g.loyal(0)).toBe(false);
  });

  it('满江红里纲名标明宋纲、金纲', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 3, board: 'big', jk: 'late' });
    const sui = MISSIONS.find((m) => m.jin)!, song = MISSIONS.find((m) => !m.jin)!;
    expect(g.mName(sui)).toBe(`${sui.name}（金纲）`);
    expect(g.mName(song)).toBe(`${song.name}（宋纲）`);
    const g0 = new Fuweng({ seats: seats(4), rounds: 30, seed: 3, board: 'big' });
    expect(g0.mName(song)).toBe(song.name);
  });

  it('鲁智深募化：同一家一年只化一次', () => {
    const g = new Fuweng({ seats: [{ hero: 'luzhishen', human: false }, { hero: 'chaijin', human: false }, { hero: 'wusong', human: false }], rounds: 0, seed: 5, board: 'big', jk: 'late' });
    g.s.players[1].cash = 9000;
    g.s.players[2].cash = 5000;
    expect(g.almsFrom(0, 100)).toBe(1);
    g.s.players[1].almsAt = g.s.round;
    expect(g.almsFrom(0, 100)).toBe(2);
    g.s.round += ALMS_GAP;
    expect(g.almsFrom(0, 100)).toBe(1);
  });

  it('拉锯战宋金轮流进攻，战力条偏一边 6 以上那边连攻两回', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 7, board: 'big', jk: 'late' });
    g.s.stale = true; g.s.fronts = [];
    // 一半地归宋、一半归金，交界处两边都有地可打
    const lots = BIG_BOARD.map((t, i) => i).filter((i) => BIG_BOARD[i].price);
    g.s.zone = {};
    lots.forEach((i, k) => { g.s.zone![i] = k % 2 ? 'song' : 'jin'; });
    const run = (bar: number) => {
      g.s.bar = bar; g.s.borderLast = undefined;
      const out: string[] = [];
      for (let k = 0; k < 6; k++) { const f = g.borderFront(); if (f) out.push(f.att); }
      return out.join(',');
    };
    const even = run(0).split(',');
    for (let k = 1; k < even.length; k++) expect(even[k]).not.toBe(even[k - 1]);
    expect(run(-STALE_DOUBLE_BAR)).toBe('jin,jin,song,jin,jin,song');
    expect(run(STALE_DOUBLE_BAR)).toBe('song,song,jin,song,song,jin');
  });

  it('地主那边声望 -4 以下、过路的 +4 以上，过路银减半', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 5, board: 'big', jk: 'late' });
    const i = BIG_BOARD.findIndex((t) => t.name === '青州');
    g.s.owner[i] = 1;
    g.s.zone = { ...(g.s.zone ?? {}), [i]: 'jin' };
    const [a, b] = [g.s.players[0], g.s.players[1]];
    a.rep.jin = 4; b.rep.jin = -4;
    expect(g.favorRent(0, i)).not.toBe('');
    a.rep.jin = 3;
    expect(g.favorRent(0, i)).toBe('');
    g.s.zone[i] = 'song';
    a.rep.gov = 4; b.rep.gov = -4;
    expect(g.favorRent(0, i)).not.toBe('');
    g.s.zone[i] = 'free';
    expect(g.favorRent(0, i)).toBe('');
  });

  it('精忠报国在金区被官差拿人的机会减半', () => {
    const g = new Fuweng({ seats: [{ hero: 'huarong', human: false }, { hero: 'wusong', human: false }], rounds: 0, seed: 9, board: 'big', jk: 'late' });
    const i = BIG_BOARD.findIndex((t) => t.name === '青州');
    g.s.owner[i] = 1;
    g.s.zone = { ...(g.s.zone ?? {}), [i]: 'jin' };
    const p = g.s.players[0];
    p.pos = i; p.rep.jin = -3;
    const rate = (loyal: boolean) => {
      p.warPts = loyal ? [5, 0] : [0, 0];
      let n = 0;
      const ev = g.event.bind(g);
      g.event = (w: number, t: string, x: string) => { if (t === '金兵拿人') n++; return ev(w, t, x); };
      const r = g.rand.bind(g);
      for (let k = 0; k < 4000; k++) {
        p.jail = 0; p.pos = i;
        let first = true;
        g.rand = () => (first ? ((first = false), (k + 0.5) / 4000) : r());
        g.arrestRoll(0);
      }
      g.rand = r; g.event = ev;
      return n / 4000;
    };
    expect(rate(false)).toBeCloseTo(0.18, 2);
    expect(rate(true)).toBeCloseTo(0.09, 2);
  });

  it('满江红里盐引只能卖：交引铺不卖，阮氏水边只能兑出', () => {
    const g = new Fuweng({ seats: [{ hero: 'ruan', human: false }, { hero: 'wusong', human: false }], rounds: 0, seed: 9, board: 'big', jk: 'late' });
    g.s.round = JK_START + 3;
    const p = g.s.players[1];
    p.pos = BIG_BOARD.findIndex((t) => t.name === '东京'); p.yin = 0; p.cash = 5000;
    expect(g.offerSalt(1)).toBe('go');
    const r = g.s.players[0];
    r.yin = 2;
    r.pos = BIG_BOARD.findIndex((t, i) => g.waterZone(i) && !['沧州', '无为军', '东京', '大名府', '江州'].includes(t.name));
    expect(g.offerSalt(0)).toBe('ask');
    expect(g.s.prompt!.options.map((o) => o.key)).toEqual(['sell', 'keep']);
  });

  it('过路银折扣只算最划算的一样；宋区宋廷 +2 也九折（负责人 2026-12-14）', () => {
    const g = new Fuweng({ seats: [{ hero: 'wusong', human: false }, { hero: 'likui', human: false }], rounds: 0, seed: 9, board: 'big', jk: 'late' });
    const i = BIG_BOARD.findIndex((t, k) => t.kind === 'town' && g.s.owner[k] === null);
    g.s.zone = { ...g.s.zone, [i]: 'song' };
    g.s.owner[i] = 1; g.s.level[i] = 1; delete g.s.ruin?.[i];
    const p = g.s.players[0];
    p.rep.gov = 2;
    expect(g.rentCut(0, i)!.rate).toBe(0.9);
    g.s.players[1].jail = 2;
    const c = g.rentCut(0, i)!;
    expect(c.rate).toBe(0.5);
    expect(c.more).toBe(true);
    g.s.dice = [];
    expect(g.rentDue(0, i)).toBe(Math.ceil(g.rent(i) * 0.5));
  });

  it('背水一战：拉锯战里一边只剩 3 块以下，给那边涨声望翻倍（负责人 2026-12-14）', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 5, board: 'big', jk: 'late' });
    const p = g.s.players[0];
    const lots = BIG_BOARD.map((t, i) => i).filter((i) => BIG_BOARD[i].price);
    const zone: Record<number, 'song' | 'jin' | 'free'> = {};
    lots.forEach((i, k) => (zone[i] = k < 3 ? 'song' : 'jin'));
    g.s.zone = zone;
    expect(g.sideLots('song')).toBe(3);
    p.rep.gov = 0; p.rep.jin = 0;
    // 沦陷战里不算
    g.s.stale = false;
    g.repFx(0, 'gov', 1);
    expect(p.rep.gov).toBe(1);
    g.s.stale = true;
    g.repFx(0, 'gov', 1);
    expect(p.rep.gov).toBe(3);
    // 金那边地多，不翻倍；扣声望也不翻倍
    g.repFx(0, 'jin', 1);
    expect(p.rep.jin).toBe(1);
    g.repFx(0, 'gov', -1);
    expect(p.rep.gov).toBe(2);
  });

  it('帮宋帮金和花声望并成一个选单，第 19 步不再问（负责人 2026-12-14）', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 31, board: 'big', jk: 'late' });
    g.s.fronts = [];
    const f = g.newFront([at('高唐州')], 'jin', 'jin', '测试');
    g.s.fronts.push(f);
    g.s.stale = true;
    const p = g.s.players[1];
    p.jail = 0; p.cash = 5000; p.rep.gov = 4; g.s.turn = 1;
    p.pos = at('江州');
    g.s.zone = { ...g.s.zone, [at('江州')]: 'song' };
    g.passedDepots = [at('江州')];
    f.song = 0; f.jin = 0;
    expect(g.offerWar(1)).toBe('ask');
    const ks = g.s.prompt!.options.map((o) => o.key);
    expect(ks).toContain('donate');
    expect(ks).toContain('sofficial');
    expect(g.offerJin(1)).toBe('go');
    // 选封官照样生效
    g.s.phase = 'choice';
    g.choose(ks.indexOf('sofficial'));
    expect(g.officialNow('song')).toBe(1);
  });

  it('告急的一边才能倾囊加倍，八折价的两倍（负责人 2026-12-14）', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 31, board: 'big', jk: 'late' });
    g.s.fronts = [];
    const f = g.newFront([at('高唐州')], 'jin', 'jin', '测试');
    g.s.fronts.push(f);
    const p = g.s.players[1];
    p.jail = 0; p.cash = 5000; g.s.turn = 1;
    p.pos = at('江州');
    g.passedDepots = [at('江州')];
    f.song = 0; f.jin = 0;
    expect(keys(g, 1)).toEqual(['donate']);
    f.jin = 4;
    // 告急：捐钱直接加倍，不再另列（负责人 2026-12-14）
    expect(keys(g, 1)).toEqual(['donate2']);
    const label = g.warOptions(1).find((o) => o.key === 'donate2')!.label;
    expect(label).toContain(`${2 * g.warCost(f, 'donate', 1)} 两`);
    expect(g.warCost(f, 'donate', 1)).toBe(Math.round(g.inf(WAR_DONATE) * 0.8 / 5) * 5);
    g.passedDepots = [];
  });

  it('阮氏凿船两边都能用', () => {
    const g = new Fuweng({ seats: [{ hero: 'ruan', human: false }, { hero: 'wusong', human: false }], rounds: 0, seed: 9, board: 'big', jk: 'late' });
    const w = BIG_BOARD.findIndex((t, i) => g.waterZone(i) && t.price);
    g.s.fronts = [g.newFront([BIG_BOARD.findIndex((t) => t.name === '青州')], 'jin', 'jin', '测试')];
    g.s.players[0].pos = w;
    g.s.players[0].rep.jin = 3;
    g.offerJin(0);
    const keys = g.s.prompt?.options.map((o) => o.key) ?? [];
    expect(keys).toContain('sink');
    expect(keys).toContain('jsink');
    const j0 = g.s.fronts[0].jin;
    g.s.phase = 'choice';
    g.choose(keys.indexOf('jsink'));
    expect(g.s.fronts[0].jin).toBeCloseTo(j0 + 1);
  });

  it('拉锯战没有带路，改成助金比武', () => {
    const g = new Fuweng({ seats: [{ hero: 'shiqian', human: false }, { hero: 'wusong', human: false }], rounds: 0, seed: 9, board: 'big', jk: 'late' });
    const i = BIG_BOARD.findIndex((t) => t.name === '青州');
    g.s.fronts = [g.newFront([i], 'jin', 'jin', '测试')];
    g.s.players[0].pos = i;
    let keys = g.warOptions(0).map((o) => o.key);
    expect(keys).toContain('guide');
    g.s.stale = true;
    keys = g.warOptions(0).map((o) => o.key);
    expect(keys).not.toContain('guide');
    expect(keys).toContain('jfight');
    expect(keys).toContain('fight');
    expect(g.warOdds(0, 'jin')).toBeGreaterThan(0);
  });

  it('宋江捐钱三成由身家前一半的别家平摊', () => {
    const g = new Fuweng({ seats: [{ hero: 'songjiang', human: false }, { hero: 'chaijin', human: false }, { hero: 'wusong', human: false }, { hero: 'linchong', human: false }, { hero: 'likui', human: false }], rounds: 0, seed: 5, board: 'big', jk: 'late' });
    g.s.players[1].cash = 90000;
    g.s.players[3].cash = 50000;
    const [own, top, each] = g.sjDonate(0, 200);
    expect(top.sort()).toEqual([1, 3]);
    expect(each).toBe(30);
    expect(own).toBe(140);
    expect(g.sjDonate(2, 200)).toEqual([200, [], 0]);
  });

  it('沦陷战金纲有金兵押运 +1', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 5, board: 'big', jk: 'late' });
    g.s.stale = false;
    const m = MISSIONS.findIndex((x) => x.jin);
    g.s.players[1].convoy = { m, left: 3 } as never;
    const f = { kind: 'convoy', atk: 0, def: 1, atks: [0], defs: [1] } as never;
    expect(g.fightPower(f).dParts.join(' ')).toContain('金兵押运');
    g.s.stale = true;
    expect(g.fightPower(f).dParts.join(' ')).not.toContain('金兵押运');
  });

  it('金纲送到记金战功（跟前线军饷一样 3 点）', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 5, board: 'big', jk: 'late' });
    g.s.round = JK_START + 5;
    expect(g.s.fronts!.length).toBeGreaterThan(0);
    const sum = () => g.s.fronts!.reduce((a, f) => a + f.jin, 0);
    const j0 = sum();
    g.s.players[1].convoy = { m: MISSIONS.findIndex((x) => x.jin), left: 3 } as never;
    g.deliver(1);
    expect(sum()).toBeCloseTo(j0 + JIN_CONVOY_PTS);
  });

  it('劫纲得手：主犯记帮的那边战功和声望', () => {
    let won = 0;
    for (let seed = 1; seed <= 30 && won < 3; seed++) {
      const g = new Fuweng({ seats: seats(4), rounds: 0, seed, board: 'big', jk: 'late' });
      g.s.round = JK_START + 5;
      const a = g.s.players[0], d = g.s.players[1];
      a.hero = 'linchong';
      Object.assign(a.rep, { gov: 0, jin: 0, lulin: 0, shang: 0 });
      const m = MISSIONS.findIndex((x) => x.name === '南渡辎重');
      d.convoy = { m, left: 3, via: true, guard: false };
      const sum = () => g.s.fronts!.reduce((k, f) => k + f.jin, 0), j0 = sum();
      g.s.fight = { kind: 'convoy', def: 1, atk: 0, atks: [], defs: [], resume: 0, at: 0 } as any;
      g.resolveFight();
      if (d.convoy) continue;
      won++;
      expect(a.rep.jin).toBe(1);
      expect(a.rep.gov).toBe(-1);
      expect(sum()).toBeCloseTo(j0 + 1);
    }
    expect(won).toBeGreaterThan(0);
  });

  it('过关钱：上回合宋区、这回合金区要交，金国 +2 减半', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 5, board: 'big', jk: 'late' });
    const song = BIG_BOARD.findIndex((t, i) => zoneOf(g.s, i) === 'song'), jin = BIG_BOARD.findIndex((t) => t.name === '蓟州');
    g.s.zone = { ...g.s.zone, [jin]: 'jin' };
    expect(zoneOf(g.s, jin)).toBe('jin');
    const p = g.s.players[0];
    p.rep.jin = 0; p.pos = jin;
    const c = p.cash, full = g.inf(50), half = Math.round(full / 2 / 5) * 5;
    g.borderToll(0, song);
    expect(p.cash).toBe(c - full);
    p.rep.jin = 2;
    g.borderToll(0, song);
    expect(p.cash).toBe(c - full - half);
    g.borderToll(0, jin);
    expect(p.cash).toBe(c - full - half);
    // 从无主区进宋区也交，进无主区不交
    const free = BIG_BOARD.findIndex((t, i) => zoneOf(g.s, i) === 'free');
    p.rep.gov = 0; p.pos = song;
    g.borderToll(0, free);
    expect(p.cash).toBe(c - 2 * full - half);
    p.pos = free;
    g.borderToll(0, song);
    expect(p.cash).toBe(c - 2 * full - half);
  });

  it('逃难盘缠：沦陷战新开战役，战区旁的人花钱逃难，绿林 +3 减半', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 5, board: 'big', jk: 'late' });
    const f = g.s.fronts![0], p = g.s.players[0], q = g.s.players[1];
    p.pos = f.tiles[0]; p.cash = 50000; p.rep.lulin = 0; p.jail = 0;
    q.pos = f.tiles[0]; q.cash = 50000; q.rep.lulin = 3; q.jail = 0;
    g.refugees(f);
    expect(p.cash).toBe(50000 - g.inf(150));
    expect(q.cash).toBe(50000 - Math.round(g.inf(150) / 2 / 5) * 5);
  });

  it('柴进金兵通缉也最多两星，金国最低 -2（负责人 2026-12-14）', () => {
    const g = new Fuweng({ seats: [{ hero: 'chaijin', human: false }, { hero: 'wusong', human: false }], rounds: 0, seed: 5, board: 'big', jk: 'late' });
    const p = g.s.players[0];
    p.rep.jin = 0;
    g.repFx(0, 'jin', -5);
    expect(p.rep.jin).toBe(-2);
    expect(g.sideCharge(0, 'jin').stars).toBe(2);
    p.rep.jin = 0; p.rep.gov = 5;
    expect(g.sideCharge(0, 'jin').stars).toBe(2);
    g.s.players[1].rep.jin = 0;
    g.repFx(1, 'jin', -5);
    expect(g.s.players[1].rep.jin).toBe(-5);
  });

  it('柴大官人：捐钱、献粮都五折', () => {
    const g = new Fuweng({ seats: [{ hero: 'chaijin', human: false }, { hero: 'wusong', human: false }], rounds: 0, seed: 5, board: 'big', jk: 'late' });
    g.s.round = JK_START + 5;
    const f = g.s.fronts![0];
    f.song = 0; f.jin = 0;
    g.s.players[0].rep.shang = 0; g.s.players[1].rep.shang = 0;
    const ks = g.urgent('song', f) ? 0.8 : 1, kj = g.urgent('jin', f) ? 0.8 : 1;
    expect(g.warCost(f, 'donate', 0)).toBe(Math.round(g.inf(WAR_DONATE) * CHAIJIN_WAR * ks / 5) * 5);
    expect(g.warCost(f, 'donate', 1)).toBe(Math.round(g.inf(WAR_DONATE) * ks / 5) * 5);
    expect(g.warCost(f, 'grain', 0)).toBe(Math.round(g.inf(WAR_GRAIN) * CHAIJIN_WAR * kj / 5) * 5);
    // 商帮 +2 以上八折（负责人 2026-12-14）
    g.s.players[1].rep.shang = 2;
    expect(g.warCost(f, 'donate', 1)).toBe(Math.round(g.inf(WAR_DONATE) * 0.8 * ks / 5) * 5);
  });

  it('酒店山寨也分，每家一样多；现银多给', () => {
    for (const n of [4, 8]) {
      const g = new Fuweng({ seats: seats(n), rounds: 0, seed: 45, board: 'big', jk: 'late' });
      const spots = BIG_BOARD.map((t, i) => ({ t, i })).filter(({ t }) => t.kind === 'inn' || t.kind === 'camp');
      const cnt = g.s.players.map((_, k) => spots.filter(({ i }) => g.s.owner[i] === k).length);
      expect(new Set(cnt).size).toBe(1);
      expect(cnt[0]).toBe(Math.floor(9 / n));
      const tot = g.s.players.map((p, k) => g.estateOf(k) + p.cash - (p.hero === 'chaijin' ? 300 : 0) - (JK_HERO_START[p.hero]?.cash ?? 0));
      expect(new Set(tot).size).toBe(1);
      expect(Math.min(...g.s.players.map((p) => p.cash - (JK_HERO_START[p.hero]?.cash ?? 0)))).toBeGreaterThanOrEqual(1500 + JK_CASH_BONUS);
      const cj = g.s.players.find((p) => p.hero === 'chaijin');
      if (cj) expect(cj.rep.shang).toBe(1);
    }
  });

  it('四家开局也是块数和楼层一样', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 43, board: 'big', jk: 'late' });
    const towns = BIG_BOARD.map((t, i) => ({ t, i })).filter(({ t }) => t.kind === 'town');
    const lvs = g.s.players.map((_, k) => towns.filter(({ i }) => g.s.owner[i] === k).map(({ i }) => g.s.level[i]).sort().join());
    expect(new Set(lvs).size).toBe(1);
    expect(lvs[0].split(',').length).toBeGreaterThanOrEqual(4);
    for (const { t } of towns) for (let k = 0; k < 4; k++) expect(g.groupTiles(t.group!).every((j) => g.s.owner[j] === k)).toBe(false);
  });

  it('帮宋好汉的实利：花荣城头放箭、林冲操练禁军、鲁智深募化、宋江呼保义', () => {
    const hs = ['huarong', 'linchong', 'luzhishen', 'songjiang', 'wuyong', 'shiqian', 'chaijin', 'daizong'] as const;
    const g = new Fuweng({ seats: hs.map((hero) => ({ hero, human: false })) as any, rounds: 0, seed: 51, board: 'big', jk: 'late' });
    g.s.fronts = [];
    const gt = at('高唐州'), n = BIG_BOARD.length;
    const f = g.newFront([gt], 'jin', 'jin', '测试');
    g.s.fronts.push(f);
    for (const p of g.s.players) { p.jail = 0; p.cash = 2000; }
    // 花荣：4 格外也能比武，不能带路
    const far = (gt + 4) % n;
    g.s.players[0].pos = far;
    g.s.players[4].pos = far;
    expect(keys(g, 4)).not.toContain('fight');
    expect(keys(g, 0)).toEqual(['fight']);
    // 林冲：路过军需所能操练禁军，每场一次
    g.s.turn = 1;
    g.s.players[1].pos = at('江州');
    g.passedDepots = [at('江州')];
    expect(keys(g, 1)).toContain('drill');
    g.offerWar(1);
    const c1 = g.s.players[1].cash;
    pick(g, 'drill');
    expect(g.s.players[1].cash).toBe(c1 + g.inf(DRILL_PAY));
    expect(f.credit[1][0]).toBe(DRILL_PTS);
    g.passedDepots = [at('江州')];
    expect(keys(g, 1)).not.toContain('drill');
    // 鲁智深：钱由最有钱的那家出
    g.s.turn = 2;
    g.s.players[5].cash = 5000;
    const lu = g.s.players[2], rich = g.s.players[5], shang = rich.rep.shang;
    lu.pos = at('江州');
    g.passedDepots = [at('江州')];
    g.offerWar(2);
    const c2 = lu.cash;
    pick(g, 'donate');
    expect(lu.cash).toBe(c2);
    expect(rich.cash).toBe(5000 - g.warCost(f, 'donate', 2));
    expect(rich.rep.shang).toBe(shang + 1);
    // 宋江：添宋战功时一笔宋廷赏银，宋江拿两份、同场帮过宋的别家各一份；宋江宋廷 +1
    const c0 = g.s.players[1].cash, c3 = g.s.players[3].cash, gov = g.s.players[3].rep.gov;
    const others = Object.entries(f.credit).filter(([k, c]) => +k !== 3 && c[0] > 0).length;
    const share = Math.round(g.inf(SONGJIANG_POT) / (others + 2) / 5) * 5;
    g.heroWar('song', 1, 3, f);
    expect(g.s.players[1].cash).toBe(c0 + share);
    expect(g.s.players[3].cash).toBe(c3 + 2 * share);
    expect(g.s.players[3].rep.gov).toBe(gov + 1);
  });
});

describe('满江红拿人领赏', () => {
  it('普通通缉犯赏银减半，细作照原价', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 7, board: 'big', jk: 'late' });
    const song = BIG_BOARD.findIndex((t) => t.name === '东京');
    g.s.zone = { ...(g.s.zone ?? {}), [song]: 'song' };
    const p = g.s.players[1];
    p.rep.gov = -2; p.rep.jin = 0;
    const full = g.starPay(BOUNTY_PER_STAR, 2);
    expect(g.bountyPay(1, song, 2)).toBe(Math.round(full * 0.5 / 5) * 5);
    p.rep.gov = 0; p.rep.jin = 3;
    const st = g.lawAt(1, song).stars;
    expect(g.lawAt(1, song).spy).toBe(true);
    expect(g.bountyPay(1, song, st)).toBe(g.starPay(BOUNTY_PER_STAR, st));
  });
});

describe('花荣远程比武宋金都可用', () => {
  it('拉锯战里 5 格内既能抗金比武也能助金比武', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 11, board: 'big', jk: 'late' });
    const i = g.s.players.findIndex((p) => p.hero === 'songjiang');
    g.s.players[i].hero = 'huarong';
    const f = g.newFront([BIG_BOARD.findIndex((t) => t.name === '东京')], 'jin', 'jin', '测试');
    g.s.fronts = [f];
    g.s.stale = true;
    g.s.players[i].pos = (f.tiles[0] + 4) % BIG_BOARD.length;
    const keys = g.warOptions(i).map((o) => o.key);
    expect(keys).toContain('fight');
    expect(keys).toContain('jfight');
    expect(keys).not.toContain('guide');
    g.s.stale = false;
    expect(g.warOptions(i).map((o) => o.key)).not.toContain('jfight');
  });
});
describe('拉锯战两边一样（负责人 2026-12-14）', () => {
  it('捐钱献粮同价、引兵门槛一样、绿林两边比武都加、收复时宋廷 +2 保住其余贱卖', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 31, board: 'big', jk: 'late' });
    g.s.stale = true;
    g.s.fronts = [];
    const gt = BIG_BOARD.findIndex((t) => t.name === '高唐州');
    const f = g.newFront([gt], 'song', 'song', '测试');
    g.s.fronts.push(f);
    const price = (side: 'song' | 'jin') => (g.urgent(side, f) ? Math.round((g.inf(STALE_GIVE) * 0.8) / 5) * 5 : g.inf(STALE_GIVE));
    expect(g.warCost(f, 'donate')).toBe(price('song'));
    expect(g.warCost(f, 'grain')).toBe(price('jin'));
    expect(JIN_LURE_REP).toBe(3);
    const p = g.s.players[1];
    p.hero = 'linchong'; p.rep.lulin = 4; p.drunk = undefined;
    expect(g.warBonus(1).parts.join()).toContain('义军接应');
    expect(g.jinBonus(1).parts.join()).toContain('绿林助阵');
    g.s.owner[gt] = 1;
    p.rep.gov = 2; p.rep.jin = 0;
    expect(g.keepsLot(f, gt)).toBe(true);
    p.rep.gov = 1; p.rep.jin = 3;
    expect(g.keepsLot(f, gt)).toBe(false);
    const c = p.cash, back = g.warSellValue(gt);
    g.settleFront(f, true);
    expect(p.cash - c).toBe(back);
    expect(g.s.owner[gt]).toBe(null);
  });
});
describe('一边的地全丢了（负责人 2026-12-14）', () => {
  it('丢光的那边能打对方任何一块；占全的那边进攻打无主区', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 7, board: 'big', jk: 'late' });
    g.s.stale = true; g.s.fronts = [];
    const lots = BIG_BOARD.map((t, i) => i).filter((i) => BIG_BOARD[i].price);
    const z: Record<number, 'song' | 'jin' | 'free'> = {};
    for (const i of lots) z[i] = 'jin';
    z[lots[0]] = 'free';
    g.s.zone = { ...g.s.zone, ...z };
    // 宋一块都没有：轮到宋攻，任何一块金区都能打
    g.s.borderLast = { att: 'jin', n: 1 };
    g.s.bar = 0;
    const f = g.borderFront()!;
    expect(f.att).toBe('song');
    expect(lotZone(g.s, f.tiles[0])).toBe('jin');
    // 金占全（宋 0 块）：轮到金攻，打无主区
    g.s.fronts = [];
    g.s.borderLast = { att: 'song', n: 1 };
    const f2 = g.borderFront()!;
    expect(f2.att).toBe('jin');
    expect(f2.tiles).toEqual([lots[0]]);
    expect(f2.to).toBe('jin');
  });
});


