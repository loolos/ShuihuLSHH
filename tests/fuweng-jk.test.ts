// 水浒大富翁·靖康以后（§15.43）
import { describe, expect, it } from 'vitest';
import { BIG_BOARD, dateOf, Fuweng, JK_DELAY_MAX, JK_DELAY_MIN, JK_END, JK_START, MISSIONS, missionOpen, tableZone, ZONE_TIMELINE, zoneOf } from '../src/rules/fuweng/index.ts';

const seats = (n: number) => (['songjiang', 'wusong', 'linchong', 'luzhishen', 'wuyong', 'daizong', 'shiqian', 'chaijin'] as const).slice(0, n).map((hero) => ({ hero, human: false }));

describe('水浒大富翁 · 靖康以后', () => {
  it('年号：靖康二年四月以前、五月改元建炎，第 192 轮是绍兴四年腊月', () => {
    expect(dateOf(JK_START)).toBe('靖康二年 正月');
    expect(dateOf(JK_START + 4)).toBe('建炎元年 五月');
    expect(dateOf(121)).toBe('建炎三年 正月');
    expect(dateOf(JK_END)).toBe('绍兴四年 腊月');
  });

  it('归属表的地名都在大棋盘上，金区只往外扩', () => {
    const names = new Set(BIG_BOARD.map((t) => t.name));
    for (const n of Object.keys(ZONE_TIMELINE)) expect(names.has(n), n).toBe(true);
    const jinAt = (r: number) => Object.keys(ZONE_TIMELINE).filter((n) => tableZone(n, r) === 'jin').length;
    let last = jinAt(JK_START);
    expect(last).toBeLessThanOrEqual(3);
    for (let r = JK_START + 1; r <= JK_END; r++) {
      expect(jinAt(r)).toBeGreaterThanOrEqual(last);
      last = jinAt(r);
    }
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
        expect(zoneOf(g.s, at('蓟州'))).toBe('jin');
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

  it('靖康以后开局：从第 97 轮开始，物价不再涨，宋江经过梁山泊不按第 97 轮多领', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 7, board: 'big', jk: 'late' });
    expect(g.s.round).toBe(JK_START);
    expect(g.elapsed).toBe(1);
    let k = 0;
    while (g.s.phase !== 'over' && k++ < 200000) g.aiStep();
    expect(g.s.price).toBe(1);
  });
});

describe('水浒大富翁 · 靖康以后各区声望', () => {
  const mk = () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 9, board: 'big', jk: 'late' });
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

  it('金区金国 +2、无主区绿林 +2 过路银九折；出了宋区商帮减半', () => {
    const g = mk(), p = g.s.players[0];
    const ji = at('蓟州'), sj = at('石碣村'), jz = at('江州');
    for (const i of [ji, sj, jz]) g.s.owner[i] = 1;
    g.s.dice = [3, 4];
    const base = (i: number) => g.rent(i, 7);
    p.rep.jin = 2;
    expect(g.rentDue(0, ji)).toBe(Math.ceil(base(ji) * 0.9));
    expect(g.rentDue(0, jz)).toBe(base(jz));
    p.rep.lulin = 2;
    expect(g.rentDue(0, sj)).toBe(Math.ceil(base(sj) * 0.9));
    p.rep.shang = 5;
    expect(g.shangAt(0, jz)).toBe(5);
    expect(g.shangAt(0, ji)).toBe(2);
    expect(g.shangAt(0, sj)).toBe(2);
  });
});

describe('水浒大富翁 · 靖康以后战火', () => {
  const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
  it('战火将至可以变卖拿回一半；到月沦为无主废墟，楼拆光', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    const zt = at('曾头市'), gt = at('高唐州');
    g.s.owner[zt] = 0; g.s.level[zt] = 2;
    g.s.owner[gt] = 0; g.s.level[gt] = 3;
    expect(g.warIn(zt)).toBe(3);
    expect(g.warSoon(zt)).toBe(true);
    expect(g.warSoon(gt)).toBe(false);
    g.s.turn = 0; g.s.phase = 'start';
    const cash = g.s.players[0].cash, v = g.warSellValue(zt);
    expect(g.warSell(zt)).toBe(true);
    expect(g.s.players[0].cash).toBe(cash + v);
    expect(g.s.owner[zt]).toBeNull();
    g.s.round = 104;
    g.jkZoneNews();
    expect(g.s.owner[gt]).toBeNull();
    expect(g.s.level[gt]).toBe(0);
    expect(g.s.ruin?.[gt]).toBe(true);
    expect(zoneOf(g.s, gt)).toBe('jin');
  });

  it('战局推迟，沦陷也跟着推迟', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 13, board: 'big', jk: 'late' });
    g.s.jkDelay = 5;
    g.s.round = 100;
    g.jkZoneNews();
    expect(zoneOf(g.s, at('曾头市'))).toBe('song');
    g.s.round = 105;
    g.jkZoneNews();
    expect(zoneOf(g.s, at('曾头市'))).toBe('jin');
  });
});

describe('水浒大富翁 · 靖康以后由盛转衰', () => {
  const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
  it('括钱按金区地产收、金国 +2 减半；花石纲停了、开前线军饷', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 21, board: 'big', jk: 'late' });
    const i = at('蓟州');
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

  it('战局时钟有上下限', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 21, board: 'big', jk: 'late' });
    g.shiftWar(100, '测试');
    expect(g.s.jkDelay).toBe(JK_DELAY_MAX);
    g.shiftWar(-100, '测试');
    expect(g.s.jkDelay).toBe(JK_DELAY_MIN);
  });
});

describe('水浒大富翁 · 抗金降金', () => {
  const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
  const keys = (g: Fuweng, who: number) => g.warOptions(who).map((o) => o.key);
  const pick = (g: Fuweng, key: string) => (g.s.phase = 'choice') && g.choose(g.s.prompt!.options.findIndex((o) => o.key === key));

  it('宋区能捐钱抗金，挨着宋区的金区能带路、抗金；分别推迟、提前战局', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 31, board: 'big', jk: 'late' });
    const p = g.s.players[0];
    p.jail = 0; p.cash = 2000;
    p.pos = at('江州');
    expect(keys(g, 0)).toEqual(['donate']);
    g.s.turn = 0;
    expect(g.offerWar(0)).not.toBe('go');
    const gov = p.rep.gov, c = p.cash;
    pick(g, 'donate');
    expect(g.s.jkDelay).toBe(1);
    expect(p.rep.gov).toBe(gov + 1);
    expect(p.rep.jin).toBe(-1);
    expect(p.cash).toBe(c - g.inf(150));
    p.pos = at('沧州');
    const ks = keys(g, 0);
    expect(ks).toContain('fight');
    g.offerWar(0);
    if (ks.includes('guide')) {
      pick(g, 'guide');
      expect(g.s.jkDelay).toBe(0);
      expect(p.rep.jin).toBe(1);
    }
  });

  it('第 157 轮起收复攒够 3 点翻一级，地成废墟；全场最多翻 3 格', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 31, board: 'big', jk: 'late' });
    g.s.round = 160;
    const i = at('东京');
    g.s.zoneStep = undefined;
    g.jkZoneNews();
    expect(zoneOf(g.s, i)).toBe('jin');
    g.s.owner[i] = 2; g.s.level[i] = 2;
    g.warPoint(i, 1); g.warPoint(i, 1);
    expect(zoneOf(g.s, i)).toBe('jin');
    g.warPoint(i, 1);
    expect(zoneOf(g.s, i)).toBe('free');
    expect(g.s.owner[i]).toBeNull();
    expect(g.s.ruin?.[i]).toBe(true);
    expect(g.s.jkFlips).toBe(1);
    g.s.jkFlips = 3;
    const j = at('江州');
    for (let k = 0; k < 3; k++) g.warPoint(j, -1);
    expect(zoneOf(g.s, j)).toBe('song');
  });

  it('靖康以后开局：大约一半州县分给各家，块数一样、地产补齐，没人凑齐一组', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 41, board: 'big', jk: 'late' });
    const towns = BIG_BOARD.map((t, i) => ({ t, i })).filter(({ t }) => t.kind === 'town');
    const owned = towns.filter(({ i }) => g.s.owner[i] !== null);
    expect(owned.length).toBeGreaterThan(0);
    expect(owned.length).toBeLessThanOrEqual(towns.length / 2);
    const cnt = g.s.players.map((_, k) => owned.filter(({ i }) => g.s.owner[i] === k).length);
    expect(new Set(cnt).size).toBe(1);
    // 地价少的给现银补齐（柴进本来多带 300 两）
    const tot = g.s.players.map((p, k) => g.estateOf(k) + p.cash - (p.hero === 'chaijin' ? 300 : 0));
    expect(new Set(tot).size).toBe(1);
    for (const { t } of towns) for (let k = 0; k < 8; k++) expect(g.groupTiles(t.group!).every((j) => g.s.owner[j] === k)).toBe(false);
  });
});
