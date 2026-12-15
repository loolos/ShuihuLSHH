import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BIG_BOARD_V1, BIG_BOARD_V2, BOARD, BOUNTY_PER_STAR, BRIBE_COST, BUILD_COST, CARDS, CHARGES, dateOf, EVENTS, Fuweng, HERO_REP, HEROES, JAIL, leaderLulin, MISSIONS, missionTurns, SALT_PROFIT, UNLOCK, useBoard, type HeroId } from '../src/rules/fuweng/index.ts';

const tile = (name: string) => BOARD.findIndex((t) => t.name === name);
/** 有选择就选最后一项（多半是「不」） */
const declineAll = (g: Fuweng) => {
  while ((g.s.phase as string) === 'choice') g.choose(g.s.prompt!.options.length - 1);
};
/** 让第 who 家从 from 走 n 步（两颗骰子凑出 n） */
const walk = (g: Fuweng, who: number, from: number, n: number) => {
  g.s.turn = who;
  g.s.players[who].pos = from;
  g.s.phase = 'rolled';
  g.s.dice = [Math.ceil(n / 2), Math.floor(n / 2)];
  g.go(false);
};

const seats = (ids: HeroId[]) => ids.map((hero) => ({ hero, human: false }));

// 各机制的测试不管第几轮：先全部开放，分批开放另有一条测试用真的轮数
const REAL_UNLOCK = { ...UNLOCK };
const openAll = () => Object.assign(UNLOCK, Object.fromEntries(Object.keys(UNLOCK).map((k) => [k, 1])));
const realUnlock = () => Object.assign(UNLOCK, REAL_UNLOCK);
beforeAll(openAll);
afterAll(realUnlock);
// 同理：各机制的测试从关系 0 起算，好汉开局关系另有一条测试
const REAL_HERO_REP = { ...HERO_REP };
const neutralRep = () => { for (const k of Object.keys(HERO_REP)) delete (HERO_REP as any)[k]; };
const realHeroRep = () => Object.assign(HERO_REP, REAL_HERO_REP);
beforeAll(neutralRep);
afterAll(realHeroRep);

describe('水浒大富翁 · 好汉开局关系（负责人 2026-12-07）', () => {
  it('宋江开局官府、绿林、商帮各 +1；每位好汉的开局关系都在 ±1 以内', () => {
    realHeroRep();
    try {
      const g = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 1 });
      expect(g.s.players[0].rep).toEqual({ gov: 1, lulin: 1, shang: 1, jin: 0 });
      expect(g.s.players[1].rep).toEqual({ gov: 0, lulin: 0, shang: 0, jin: 0 });
      for (const r of Object.values(HERO_REP)) for (const v of Object.values(r!)) expect(Math.abs(v!)).toBeLessThanOrEqual(1);
    } finally {
      neutralRep();
    }
  });
});

describe('水浒大富翁 · 盐池晒成（负责人 2026-12-06）', () => {
  it('六月月初手里每张盐引按行价分一成半，没有盐引的不分', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const [a, b] = g.s.players;
    a.yin = 4;
    b.yin = 0;
    const cash = [a.cash, b.cash];
    g.s.round = 17;
    g.s.turn = 1;
    g.s.phase = 'done';
    g.next();
    expect(g.s.round).toBe(18);
    expect(g.festival?.id).toBe('yanli');
    expect(a.cash).toBe(cash[0] + Math.round(g.s.salt * 0.15) * 4);
    expect(b.cash).toBe(cash[1]);
  });
});

describe('水浒大富翁 · 分批开放（负责人 2026-12-06）', () => {
  it('押运、拿人第 4 轮起，盐引、节令、各势力本事、花钱结交、买通差拨第 7 轮起，贩私盐第二年起', () => {
    realUnlock();
    try {
      const g = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 1 });
      const me = g.s.players[0];
      me.rep.gov = 5; me.rep.lulin = 5;
      g.s.round = 1;
      expect(g.open('convoy')).toBe(false);
      expect(g.festival).toBeUndefined();
      expect(g.canFrame()).toBe(false);
      expect(g.canFixRoll()).toBe(false);
      g.s.round = 4;
      expect(g.open('convoy') && g.open('law')).toBe(true);
      expect(g.open('salt')).toBe(false);
      g.s.round = 7;
      expect(g.open('salt') && g.open('fest')).toBe(true);
      expect(g.open('smuggle')).toBe(false);
      g.s.round = 8;
      expect(g.festival?.id).toBe('zhongqiu');
      expect(g.canFrame()).toBe(true);
      expect(g.canFixRoll()).toBe(true);
      g.s.round = 13;
      expect(g.open('smuggle')).toBe(true);
      // 悬赏、举报赏随星数非线性涨（负责人 2026-12-06）
      expect([1, 2, 3, 4, 5].map((n) => g.starPay(80, n))).toEqual([80, 200, 360, 560, 800]);
      // 盐引没开放时：东京不问买盐引
      g.s.round = 1;
      me.rep.gov = 0; me.rep.lulin = 0;
      const at = tile('东京');
      walk(g, 0, at - 4, 4);
      expect(g.s.prompt?.kind).not.toBe('buySalt');
    } finally {
      openAll();
    }
  });
});

describe('水浒大富翁', () => {
  it('棋盘 28 格，按真实方位排：四角是梁山泊、课税、牢城营（沧州）、吃官司，黄泥冈在梁山泊前一格', () => {
    expect(BOARD.length).toBe(28);
    expect([0, 7, 14, 21].map((i) => BOARD[i].kind)).toEqual(['start', 'tax', 'jail', 'gojail']);
    expect(JAIL).toBe(14);
    expect(BOARD[27].kind).toBe('pot');
    // 从梁山泊往东绕：江州一带 → 青州 → 河北 → 大名府 → 孟州 → 东京
    const route = ['江州', '青州', '沧州', '阳谷县', '大名府', '孟州', '东京'].map(tile);
    for (let i = 1; i < route.length; i++) expect(route[i]).toBeGreaterThan(route[i - 1]);
  });

  it('电脑对打能打完，银子守恒（只在梁山泊、卡、典当时进出）', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const g = new Fuweng({ seats: seats(HEROES.slice(0, 4).map((h) => h.id)), rounds: 30, seed });
      let steps = 0;
      while (g.s.phase !== 'over' && steps < 20000) {
        expect(g.aiStep()).toBe(true);
        g.take();
        for (const p of g.s.players) expect(p.cash).toBeGreaterThanOrEqual(0);
        steps++;
      }
      expect(g.s.phase).toBe('over');
      expect(g.s.winner).not.toBeNull();
      expect(g.s.players[g.s.winner!].out).toBe(false);
    }
  });

  it('每一笔银两变动都写进日志（负责人 2026-12-05）', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const g = new Fuweng({ seats: seats(HEROES.slice(seed % 5, (seed % 5) + 4).map((h) => h.id)), rounds: 30, seed });
      let steps = 0;
      while (g.s.phase !== 'over' && steps++ < 30000) {
        g.aiStep();
        const bs = g.take();
        const text = bs.map((b) => (b.t === 'log' ? b.text : b.t === 'event' ? b.title + b.text : b.t === 'card' ? b.card.text : '')).join('|');
        for (const b of bs) if (b.t === 'cash') expect(text).toContain(String(Math.abs(b.delta)));
      }
    }
  });

  it('十位好汉都能上场', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const from = [0, 4, 6][seed % 3];
      const g = new Fuweng({ seats: seats(HEROES.slice(from, from + 4).map((h) => h.id)), rounds: 0, seed });
      let steps = 0;
      while (g.s.phase !== 'over' && steps < 50000) {
        g.aiStep();
        steps++;
      }
      expect(g.s.phase).toBe('over');
    }
  });

  it('过路银：空地凑齐一组翻倍，盖了楼按倍数、不再翻倍，最多五级', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const [a, b] = [tile('石碣村'), tile('东溪村')]; // 100、120，同一组
    g.s.owner[a] = 0;
    expect(g.rent(a)).toBe(17);
    g.s.owner[b] = 0;
    expect(g.rent(a)).toBe(34);
    // 走到自己的地上才问盖不盖
    g.s.players[0].pos = a - 2;
    g.s.phase = 'rolled';
    g.s.dice = [1, 1];
    g.go();
    if ((g.s.phase as string) === 'choice') g.choose(1); // 停下碰上的选择事
    expect(g.offer).toBe('build');
    g.buy(true);
    expect(g.s.level[a]).toBe(1);
    expect(g.rent(a)).toBe(17 * 4);
    g.s.level[a] = 5;
    expect(g.rent(a)).toBe(17 * 40);
    g.s.turn = 0;
    expect(g.canBuild(a)).toBe(false);
  });

  it('付不起就变卖，再不够出局，债主拿到能凑出的银子', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 2 });
    const east = BOARD.findIndex((t) => t.name === '东京'), daming = BOARD.findIndex((t) => t.name === '大名府');
    g.s.owner[east] = 0;
    g.s.owner[daming] = 0;
    g.s.level[east] = 3;
    g.s.level[daming] = 3;
    const p = g.s.players[1];
    p.cash = 100;
    g.s.owner[1] = 1; // 石碣村，典当得 30
    g.s.turn = 1;
    p.pos = east - 2;
    g.s.phase = 'rolled';
    g.s.dice = [1, 1];
    const before = g.s.players[0].cash;
    g.go();
    declineAll(g); // 军饷、盐引、太尉府：都不要
    expect(p.out).toBe(true);
    expect(g.s.players[0].cash - before).toBe(100 + 30);
    expect(g.s.winner).toBe(0);
    expect(g.s.phase).toBe('over');
  });

  it('吃官司：随机罪名，没罪当堂开释，有罪扣官府 1–3 再发配，绿林照样劫囚车（负责人 2026-12-07）', () => {
    expect(CHARGES.some((c) => c.gov === 0)).toBe(true);
    expect(Math.max(...CHARGES.map((c) => c.gov))).toBe(3);
    for (const [k, c] of CHARGES.entries()) {
      const g = new Fuweng({ seats: seats(['wusong', 'wuyong']), rounds: 0, seed: 1 });
      const p = g.s.players[0];
      p.pos = tile('吃官司');
      (g as any).rand = () => (k + 0.5) / CHARGES.length;
      (g as any).chargeAt(0);
      expect(p.rep.gov).toBe(0 - c.gov || 0);
      expect(p.jail > 0).toBe(c.gov > 0);
      // 官府 +4 朝中有人：罪名不落下来
      const h = new Fuweng({ seats: seats(['wusong', 'wuyong']), rounds: 0, seed: 1 });
      h.s.players[0].rep.gov = 4;
      (h as any).rand = () => (k + 0.5) / CHARGES.length;
      (h as any).chargeAt(0);
      expect(h.s.players[0].rep.gov).toBe(4);
      expect(h.s.players[0].jail).toBe(0);
    }
    // 绿林 +5 掷 1：劫了囚车，不坐牢，绿林 -1
    const g = new Fuweng({ seats: seats(['wusong', 'wuyong']), rounds: 0, seed: 1 });
    const p = g.s.players[0];
    p.rep.lulin = 5;
    (g as any).rand = () => 0.99; // 最后一个罪名：官府 -3
    (g as any).die = () => 1;
    (g as any).chargeAt(0);
    expect(p.rep.gov).toBe(-CHARGES[CHARGES.length - 1].gov);
    expect(p.jail).toBe(0);
    expect(p.rep.lulin).toBe(4);
  });

  it('自家州县盖满了停上去收租（过路银的四分之一）；没盖满不收（负责人 2026-12-07）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const i = tile('阳谷县');
    g.s.owner[i] = 0;
    g.s.level[i] = 4;
    expect((g as any).ownRent(i)).toBe(0);
    g.s.level[i] = 5;
    const n = (g as any).ownRent(i);
    expect(n).toBe(Math.round(((g as any).rent(i) * 0.25) / 5) * 5);
    const p = g.s.players[0];
    p.pos = i - 2;
    const cash = p.cash;
    g.s.phase = 'rolled';
    g.s.dice = [1, 1];
    (g as any).rand = () => 0.99; // 不碰奇遇
    g.go(false);
    expect(p.cash).toBe(cash + n);
  });

  it('盐引买卖地归自己：买每张减 20（最低 10），兑每张加 20（负责人 2026-12-07）', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'wuyong']), rounds: 0, seed: 1 });
    const p = g.s.players[0];
    g.s.salt = 100;
    p.pos = tile('东京');
    expect((g as any).saltBuy(0)).toBe(100);
    g.s.owner[p.pos] = 0;
    expect((g as any).saltBuy(0)).toBe(80);
    g.s.salt = 25;
    expect((g as any).saltBuy(0)).toBe(10);
    g.s.salt = 100;
    p.pos = tile('沧州');
    expect((g as any).saltSell(0)).toBe(140);
    g.s.owner[p.pos] = 0;
    expect((g as any).saltSell(0)).toBe(160);
    g.s.owner[p.pos] = 1; // 别人的地不加
    expect((g as any).saltSell(0)).toBe(140);
  });

  it('林冲坐牢下回合直接出狱，自动交打点底价；钱不够就照常坐（负责人 2026-12-07）', () => {
    const g = new Fuweng({ seats: seats(['linchong', 'wuyong']), rounds: 0, seed: 3 });
    const p = g.s.players[0];
    g.s.turn = 1;
    p.jail = 1;
    p.pos = JAIL;
    p.rep.gov = -3; // 有通缉也只交底价
    const cash = p.cash;
    g.s.phase = 'done';
    g.next();
    expect(g.s.turn).toBe(0);
    expect(p.jail).toBe(0);
    expect(p.cash).toBe(cash - 80);
    // 钱不够：留在牢里
    g.s.turn = 1;
    p.jail = 1;
    p.cash = 50;
    g.s.phase = 'done';
    g.next();
    expect(g.s.turn).toBe(0);
    expect(p.jail).toBeGreaterThan(0);
    expect(p.cash).toBe(50);
  });
});

describe('水浒大富翁 · 江湖关系', () => {
  it('黄泥冈有生辰纲时问劫不劫；劫了得罪官府、绿林看重', () => {
    const g = new Fuweng({ seats: seats(['linchong', 'chaijin']), rounds: 0, seed: 5 });
    g.s.pot = 300;
    const p = g.s.players[0];
    p.pos = tile('黄泥冈') - 2;
    g.s.phase = 'rolled';
    g.s.dice = [1, 1];
    g.go();
    expect(g.s.phase).toBe('choice');
    const cash = p.cash;
    g.choose(0);
    expect(p.cash).toBe(cash + 300);
    expect(p.rep.gov).toBe(-1);
    expect(p.rep.lulin).toBe(1);
    expect(g.wanted(0)).toBe(1);
  });

  it('商帮 +4 能强买别人的地，用掉 4 点', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 1 });
    g.s.round = 2;
    const me = g.s.players[0], at = tile('大名府');
    me.rep.shang = 3;
    g.s.owner[at] = 1;
    g.s.level[at] = 1;
    walk(g, 0, at - 4, 4);
    while (g.s.phase === 'choice' && g.s.prompt?.kind !== 'raid') g.choose(g.s.prompt!.options.length - 1);
    expect(g.s.prompt?.options.some((o) => o.key === 'buy') ?? false).toBe(false);
    declineAll(g);
    me.rep.shang = 5;
    me.cash = 5000;
    g.s.level[at] = 1;
    const cost = g.takeoverCost(at), a = me.cash, b = g.s.players[1].cash;
    walk(g, 0, at - 4, 4);
    // 负责人 2026-12-14：强买跟劫寨、查封、掳掠放在同一个选单
    while (g.s.phase === 'choice' && g.s.prompt?.kind !== 'raid') g.choose(g.s.prompt!.options.length - 1);
    expect(g.s.prompt?.kind).toBe('raid');
    g.choose(g.s.prompt!.options.findIndex((o) => o.key === 'buy'));
    expect(g.s.owner[at]).toBe(0);
    expect(g.s.level[at]).toBe(1);
    expect(me.rep.shang).toBe(1);
    expect(g.s.players[1].cash).toBe(b + cost);
    expect(me.cash).toBeLessThanOrEqual(a - cost);
  });

  it('关系 ±6；±4 的额外效果（负责人 2026-12-05）', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 1 });
    const me = g.s.players[0];
    // 绿林 +4：用掉 1 点自己定点数，不算对子
    me.rep.lulin = 4;
    g.s.turn = 0;
    g.s.phase = 'start';
    expect(g.fixRoll(8)).toBe(true);
    expect(g.s.dice.reduce((a, b) => a + b, 0)).toBe(8);
    expect(g.s.dice[0]).not.toBe(g.s.dice[1]);
    expect(g.s.again).toBe(false);
    expect(me.rep.lulin).toBe(3);
    g.s.phase = 'start';
    expect(g.fixRoll(8)).toBe(false);
    // 官府 +4：不用坐牢
    me.rep.gov = 4;
    me.pos = tile('吃官司') - 2;
    g.s.phase = 'rolled';
    g.s.dice = [1, 1];
    g.go(false);
    expect(me.jail).toBe(0);
    // 打点出狱随通缉星数、官府、绿林浮动（负责人 2026-12-05）；官府 -4 不再另外翻倍（2026-12-06）
    me.rep.lulin = 0;
    me.rep.gov = 0;
    // 底价 80（负责人 2026-12-07 由 50 提高）
    expect(g.bailCost(0)).toBe(80);
    me.rep.gov = 3;
    me.rep.lulin = 2; // 绿林正数不算
    expect(g.bailCost(0)).toBe(55);
    me.rep.gov = -2;
    me.rep.lulin = 0;
    expect(g.bailCost(0)).toBe(240);
    me.rep.gov = -3;
    me.rep.lulin = -2;
    expect(g.bailCost(0)).toBe(575);
    me.rep.gov = -5;
    me.rep.lulin = 0;
    expect(g.bailCost(0)).toBe(1200);
    // 绿林 -4：停在别人的山寨被喽啰抢 100 两
    me.rep.lulin = -4;
    const camp = tile('二龙山');
    g.s.owner[camp] = 1;
    const a = me.cash, b = g.s.players[1].cash;
    g.s.turn = 0;
    me.pos = camp - 2;
    g.s.phase = 'rolled';
    g.s.dice = [1, 1];
    g.go(false);
    declineAll(g);
    expect(g.s.players[1].cash - b).toBeGreaterThanOrEqual(100);
    expect(a - me.cash).toBeGreaterThanOrEqual(100);
  });

  it('物价两年按场上总身家重算（0.4 次方，最低 1）；地主坐牢过路银减半；强买另付三次过路银（负责人 2026-12-05 / 12-06）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    expect(g.inf(100)).toBe(100);
    expect(g.s.worth0).toBe(3000);
    // 两家身家翻到 4 倍（12000）→ 物价 ×4^0.4 ≈ 1.7（负责人 2026-12-06 由 √ 调低）
    g.s.players[0].cash = 6000;
    g.s.players[1].cash = 6000;
    g.s.round = 24;
    g.s.turn = 1;
    g.s.phase = 'done';
    g.next();
    expect(g.s.round).toBe(25);
    expect(g.inf(100)).toBe(170);
    expect(g.infText('得 200 两')).toBe('得 340 两');
    // 课税、盖楼也跟着涨（地价、过路银不涨）
    const tx = BOARD.findIndex((t) => t.kind === 'tax');
    g.s.players[0].rep.gov = 0;
    expect(g.taxOf(tx, 0)).toBe(Math.round(BOARD[tx].tax! * 1.7));
    expect(g.buildCost(tile('石碣村'), 1)).toBe(85);
    // 身家缩回来，物价也会落，但不低于 1
    g.s.players[0].cash = 100;
    g.s.players[1].cash = 100;
    g.s.round = 48;
    g.s.turn = 1;
    g.s.phase = 'done';
    g.next();
    expect(g.inf(100)).toBe(100);
    // 旧档没有 price：照老算法两年一成
    g.s.price = undefined;
    g.s.round = 49;
    expect(g.inf(100)).toBe(120);
    const i = tile('阳谷县');
    g.s.owner[i] = 0;
    g.s.level[i] = 2;
    expect(g.takeoverCost(i)).toBe(BOARD[i].price! * 1.5 + 2 * g.inf(BUILD_COST[BOARD[i].group!]) + 3 * g.rent(i)); // 建筑花费跟着物价涨
    // 地主坐牢：该交的过路银减半（停下来还会碰上各地的事件，直接看该交多少）
    // 负责人 2026-12-14：几样折扣不叠加，只算最划算的一样（减半）
    g.s.dice = [];
    g.s.players[0].jail = 1;
    expect(g.rentDue(1, i)).toBe(Math.ceil(g.rent(i) / 2));
  });

  it('劫寨：绿林 +3 才能劫 3 级以上的州县，用掉 2 点；赢了拆楼抢钱不交过路银，输了赔汤药钱（负责人 2026-12-05）', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed });
      const me = g.s.players[0], i = tile('青州');
      g.s.owner[i] = 1;
      g.s.level[i] = 5;
      me.rep.lulin = 2;
      walk(g, 0, i - 4, 4);
      expect(g.s.prompt?.kind === 'raid').toBe(false);
      declineAll(g);
      me.rep.lulin = 5;
      me.cash = 9000;
      walk(g, 0, i - 4, 4);
      while ((g.s.phase as string) === 'choice' && g.s.prompt!.kind !== 'raid') g.choose(g.s.prompt!.options.length - 1);
      expect(g.s.prompt?.kind).toBe('raid');
      const a = me.cash, rent = g.rent(i);
      g.choose(0);
      declineAll(g);
      expect(me.rep.lulin).toBe(3);
      if (g.s.level[i] < 5) {
        expect(5 - g.s.level[i]).toBeLessThanOrEqual(3);
        expect(me.cash).toBeGreaterThan(a); // 抢到钱、没交过路银
      } else {
        expect(a - me.cash).toBeGreaterThanOrEqual(100);
        expect(a - me.cash).toBeGreaterThanOrEqual(rent + 100); // 送官也照交过路银
      }
    }
  });

  it('官府人情：查封免这回过路银、封几回合掷骰定、不拆楼；陷害对方官府 -2；调兵护纲比武 +2（负责人 2026-12-05）', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const g = new Fuweng({ seats: seats(['wusong', 'songjiang', 'linchong']), rounds: 0, seed });
      const me = g.s.players[0], i = tile('青州');
      g.s.owner[i] = 1;
      g.s.level[i] = 4;
      me.rep.gov = 2;
      me.rep.lulin = 0;
      walk(g, 0, i - 4, 4);
      expect(g.s.prompt?.kind === 'raid').toBe(false);
      declineAll(g);
      me.rep.gov = 3;
      walk(g, 0, i - 4, 4);
      while ((g.s.phase as string) === 'choice' && g.s.prompt!.kind !== 'raid') g.choose(g.s.prompt!.options.length - 1);
      expect(g.s.prompt?.options.map((o) => o.key)).toEqual(['seal', 'pay']);
      // 负责人 2026-12-06：询问里写明能免多少过路银
      expect(g.s.prompt!.options[0].label).toContain(`免 ${g.rentDue(0, i)} 两`);
      const a = me.cash;
      g.choose(0);
      declineAll(g);
      expect(me.rep.gov).toBe(2); // 查封用 1 点（负责人 2026-12-06）;
      expect(g.s.level[i]).toBe(4);
      expect(me.cash).toBeGreaterThanOrEqual(a);
      const left = g.s.sealed[i] - g.s.round;
      expect(left).toBeGreaterThanOrEqual(1);
      expect(left).toBeLessThanOrEqual(6);
      expect(g.rent(i)).toBe(0);
      // 别人来也不收；封期过了照收
      const q = g.s.players[2], b = q.cash;
      walk(g, 2, i - 4, 4);
      declineAll(g);
      expect(q.cash).toBeGreaterThanOrEqual(b);
      g.s.round += left + 1;
      expect(g.rent(i)).toBeGreaterThan(0);
    }
    // 陷害
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 1 });
    g.s.turn = 0;
    g.s.phase = 'start';
    g.s.players[0].rep.gov = 3;
    expect(g.canFrame()).toBe(false);
    g.s.players[0].rep.gov = 4;
    g.s.players[1].rep.gov = 1;
    expect(g.frame(1)).toBe(true);
    expect(g.s.players[0].rep.gov).toBe(2); // 陷害用 2 点（负责人 2026-12-06）;
    expect(g.s.players[1].rep.gov).toBe(-1);
    expect(g.s.phase).toBe('start');
    // 调兵护纲：押运的官府 ≥2 先被问
    const h = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 4 });
    const carrier = h.s.players[0];
    carrier.convoy = { m: 3, left: 4, via: false, guard: false };
    carrier.pos = tile('快活林');
    carrier.rep.gov = 2;
    walk(h, 1, tile('孟州') - 1, 3);
    expect(h.s.prompt!.kind).toBe('convoy');
    h.choose(0);
    expect(h.s.prompt!.kind).toBe('troops');
    expect(h.s.prompt!.who).toBe(0);
    expect(h.s.prompt!.text).toContain('比武 +2');
    const beats = (h.choose(0), h.take());
    const fight = beats.find((b) => b.t === 'fight');
    // 用掉 1 点；纲被劫走再 -1；劫匪输 3 点以上被拿住、身上有通缉，押运的送官有功 +1（负责人 2026-12-06）
    const caughtWanted = beats.some((b) => b.t === 'log' && b.text.includes('拿他送官'));
    expect(carrier.rep.gov).toBe(fight && 'atkWin' in fight && fight.atkWin ? 0 : caughtWanted ? 2 : 1);
    expect(fight && 'def' in fight && fight.def.parts.join()).toContain('调兵护纲 +2');
  });

  it('山寨、酒店：买下入伙 / 入行，能扩建一次过路银翻倍（负责人 2026-12-05）', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const me = g.s.players[0];
    me.cash = 5000;
    const buyAt = (name: string) => {
      g.s.turn = 0;
      me.pos = tile(name);
      g.s.phase = 'buy';
      expect(g.buy(true)).toBe(true);
    };
    buyAt('少华山');
    expect(me.rep.lulin).toBe(1);
    buyAt('浔阳楼');
    expect(me.rep.shang).toBe(1);
    const camp = tile('少华山'), base = g.rent(camp);
    // 停在自己的山寨上：绿林 +1，可以扩建
    g.s.turn = 0;
    me.pos = camp - 2;
    g.s.phase = 'rolled';
    g.s.dice = [1, 1];
    g.go(false);
    declineAll(g);
    expect(me.rep.lulin).toBe(2);
    expect(g.offer).toBe('build');
    g.buy(true);
    expect(g.s.level[camp]).toBe(1);
    expect(g.rent(camp)).toBe(base * 2);
    expect(g.s.phase).toBe('done'); // 一次停留只盖一级（第三级要下回再来）
  });

  it('商埠：头一回买下商埠商帮 +1，再买别的商埠不再加', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 1 });
    const me = g.s.players[0];
    me.cash = 5000;
    const buyAt = (name: string) => {
      g.s.turn = 0;
      me.pos = tile(name);
      g.s.phase = 'buy';
      expect(g.buy(true)).toBe(true);
    };
    buyAt('阳谷县');
    expect(me.rep.shang).toBe(0);
    buyAt('东京');
    expect(me.rep.shang).toBe(1);
    buyAt('江州');
    expect(me.rep.shang).toBe(1);
  });

  it('商帮：+2 买地九五折、兑盐引多 20 两，-2 买地贵一成；旧存档的柴家庄去掉', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 1 });
    g.s.round = 2;
    const i = tile('阳谷县'), base = g.priceFor(i, 0);
    g.s.players[0].rep.shang = 2;
    expect(g.priceFor(i, 0)).toBe(Math.round(base * 0.95));
    expect(g.saltSell(0)).toBe(g.s.salt + SALT_PROFIT + 20);
    g.s.players[0].rep.shang = -2;
    expect(g.priceFor(i, 0)).toBe(Math.round(base * 1.1));
    const old = structuredClone(g.s);
    (old.players[1].rep as Record<string, number>) = { gov: 0, lulin: 0, chai: 2 };
    const h = Fuweng.load(old);
    expect(h.s.players[1].rep).toEqual({ gov: 0, lulin: 0, shang: 0, jin: 0 });
  });
});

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

  it('宋江及时雨：身家后一半在宋江地上过路银少收三成，宋江人情 +1（负责人 2026-12-15）', () => {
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

describe('水浒大富翁 · 八人大棋盘（负责人 2026-12-06）', () => {
  afterAll(() => useBoard('small'));

  it('大棋盘 40 格，牢城营、黄泥冈、吃官司、课税各一格，八组州县各有颜色和盖楼价', () => {
    const g = new Fuweng({ seats: seats(HEROES.slice(0, 8).map((h) => h.id)), rounds: 30, seed: 1, board: 'big' });
    expect(BOARD.length).toBe(40);
    expect(BOARD[0].kind).toBe('start');
    for (const k of ['jail', 'pot', 'gojail', 'tax'] as const) expect(BOARD.filter((t) => t.kind === k).length).toBe(1);
    expect(BOARD[JAIL].name).toBe('牢城营');
    expect(g.s.board).toBe('big');
    const groups = new Set(BOARD.filter((t) => t.group !== undefined).map((t) => t.group));
    expect(groups.size).toBe(8);
    // 小棋盘再开一局就换回来
    new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 30, seed: 1 });
    expect(BOARD.length).toBe(28);
    expect(JAIL).toBe(14);
  });

  it('大棋盘照真实地理走一圈：梁山→青州→登州→蓟州→河北→大名府→华州→孟州→东京→江州→黄泥冈→梁山；每组 2–3 处同一片地方', () => {
    new Fuweng({ seats: seats(HEROES.slice(0, 8).map((h) => h.id)), rounds: 30, seed: 1, board: 'big' });
    const route = ['梁山泊', '青州', '登州', '蓟州', '沧州', '高唐州', '大名府', '华州', '孟州', '东京', '江州', '无为军', '黄泥冈', '东溪村'].map(tile);
    for (let i = 1; i < route.length; i++) expect(route[i]).toBeGreaterThan(route[i - 1]);
    const towns = BOARD.filter((t) => t.kind === 'town');
    expect(towns.length).toBe(19);
    for (let g = 0; g < 8; g++) expect([2, 3]).toContain(towns.filter((t) => t.group === g).length);
    // 押运限期按路程算（每 7 格 1 回合再宽限 1 回合）；旧小棋盘这样算正好是原来的限期
    expect(MISSIONS.map(missionTurns)).toEqual([6, 5, 8, 4, 5, 4, 6, 2, 1, 1, 6]);
    useBoard('small');
    expect(MISSIONS.map(missionTurns)).toEqual([4, 4, 6, 3, 4, 3, 4, 2, 2, 1, 2]);
    useBoard('small1');
    expect(MISSIONS.map(missionTurns)).toEqual(MISSIONS.map((m) => m.turns));
  });

  it('重排以前的大棋盘存档照旧排法读回来', () => {
    const g = new Fuweng({ seats: seats(HEROES.slice(0, 8).map((h) => h.id)), rounds: 30, seed: 1, board: 'big' });
    expect(g.s.geo).toBe(2);
    const v2 = JSON.parse(JSON.stringify(g.s));
    v2.geo = true;
    expect(Fuweng.load(v2).s.board).toBe('big2');
    expect(BOARD).toBe(BIG_BOARD_V2);
    expect(BOARD[4].name).toBe('江州');
    const old = JSON.parse(JSON.stringify(g.s));
    delete old.geo;
    const back = Fuweng.load(old);
    expect(BOARD).toBe(BIG_BOARD_V1);
    expect(back.s.board).toBe('big1');
    expect(Fuweng.load(JSON.parse(JSON.stringify(back.s))).s.board).toBe('big1');
    expect(BOARD).toBe(BIG_BOARD_V1);
    const fresh = Fuweng.load(JSON.parse(JSON.stringify(g.s)));
    expect(fresh.s.board).toBe('big');
    expect(BOARD[1].name).toBe('石碣村');
  });

  it('八家电脑在大棋盘上能打完；存档读回来还是大棋盘', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const g = new Fuweng({ seats: seats(HEROES.slice(0, 8).map((h) => h.id)), rounds: 30, seed, board: 'big' });
      let steps = 0;
      while (g.s.phase !== 'over' && steps < 60000) {
        expect(g.aiStep()).toBe(true);
        g.take();
        for (const p of g.s.players) expect(Number.isFinite(p.cash) && p.cash >= 0).toBe(true);
        steps++;
        if (steps === 500) {
          useBoard('small');
          const back = Fuweng.load(JSON.parse(JSON.stringify(g.s)));
          expect(BOARD.length).toBe(40);
          expect(back.s.players.length).toBe(8);
        }
      }
      expect(g.s.phase).toBe('over');
    }
  });
});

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

describe('水浒大富翁 · 八人局劫纲只问最近的三家（负责人 2026-12-06）', () => {
  it('五家以上只问离押运的最近三家；四家全问', () => {
    const heroes = ['songjiang', 'wuyong', 'linchong', 'luzhishen', 'chaijin', 'wusong', 'daizong', 'shiqian'] as const;
    const g = new Fuweng({ seats: seats([...heroes]), rounds: 0, seed: 1, board: 'big' });
    const P = g.s.players;
    P[0].pos = 10; P[0].convoy = { m: 0, left: 5, via: true, guard: false };
    P[1].pos = 9; // 劫的
    [2, 3, 4, 5, 6, 7].forEach((k, n) => (P[k].pos = [30, 12, 8, 20, 11, 39][n]));
    g.s.fight = { kind: 'convoy', def: 0, atk: 1, defs: [], atks: [], resume: 0, at: 0 } as any;
    g.s.queue = [];
    (g as any).queueJoin();
    expect(g.s.queue!.filter((q: any) => q.kind === 'join').map((q: any) => q.who)).toEqual([3, 4, 6]);
    const g4 = new Fuweng({ seats: seats(['songjiang', 'wuyong', 'linchong', 'luzhishen']), rounds: 0, seed: 1 });
    g4.s.players[0].convoy = { m: 0, left: 5, via: true, guard: false };
    g4.s.fight = { kind: 'convoy', def: 0, atk: 1, defs: [], atks: [], resume: 0, at: 0 } as any;
    g4.s.queue = [];
    (g4 as any).queueJoin();
    expect(g4.s.queue!.filter((q: any) => q.kind === 'join').map((q: any) => q.who)).toEqual([2, 3]);
  });
});

describe('水浒大富翁 · 通胀收口（负责人 2026-12-11）', () => {
  it('第四年起东京不再托军饷，改托岁币纲', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const p = g.s.players[0];
    p.pos = BOARD.findIndex((t) => t.name === '东京');
    (g as any).rand = () => 0;
    g.s.round = 36;
    expect((g as any).offerMission(0)).toBe('ask');
    expect(MISSIONS[g.s.prompt!.ref!].name).toBe('军饷');
    g.s.prompt = null;
    g.s.round = 37;
    expect((g as any).offerMission(0)).toBe('ask');
    expect(MISSIONS[g.s.prompt!.ref!].name).toBe('岁币纲');
  });

  it('正月岁修：二级以上的楼交修缮钱，现银不够的塌一级', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const towns = BOARD.map((t, i) => (t.kind === 'town' ? i : -1)).filter((i) => i >= 0);
    const [a, b, c] = towns;
    g.s.owner[a] = 0; g.s.level[a] = 3;
    g.s.owner[b] = 0; g.s.level[b] = 1; // 一级不用修
    g.s.owner[c] = 1; g.s.level[c] = 4;
    g.s.players[1].cash = 0;
    const cash = g.s.players[0].cash, due = (g as any).suixiuOf(a);
    expect(due).toBeGreaterThan(0);
    (g as any).suixiu();
    expect(g.s.players[0].cash).toBe(cash - due);
    expect(g.s.level[a]).toBe(3);
    expect(g.s.level[b]).toBe(1);
    expect(g.s.level[c]).toBe(3);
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

describe('水浒大富翁 · 锦囊按地名去（大棋盘也落对格子）', () => {
  it('大棋盘上「神行千里」「东京献艺」去的是那个地名的格子', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong', 'linchong', 'likui', 'wusong']), rounds: 0, seed: 1, board: 'big' });
    for (const name of ['江州', '东京', '清风寨', '浔阳楼']) {
      const card = CARDS.jinnang.find((c) => c.fx.t === 'goto' && c.fx.name === name)!;
      g.s.players[0].pos = 1;
      g.s.phase = 'done';
      (g as any).applyFx(0, card.fx);
      expect(BOARD[g.s.players[0].pos].name).toBe(name);
    }
    useBoard('small');
  });
});

describe('水浒大富翁 · 封条跟着原主走', () => {
  it('被查封的地典当以后，封条揭掉，下一个买主照收过路银', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const i = BOARD.findIndex((t) => t.kind === 'town');
    g.s.owner[i] = 0;
    g.s.sealed[i] = g.s.round + 5;
    expect(g.isSealed(i)).toBe(true);
    g.s.players[0].cash = -10;
    (g as any).settleDebt(0);
    expect(g.s.owner[i]).toBe(null);
    g.s.owner[i] = 1;
    expect(g.isSealed(i)).toBe(false);
  });
});

describe('水浒大富翁 · 正好停在梁山泊绿林 +1（负责人 2026-12-15）', () => {
  it('停下 +1', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const p = g.s.players[1];
    p.rep.lulin = 0;
    p.pos = 0;
    g.settle(1, false);
    expect(p.rep.lulin).toBe(1);
  });
});

describe('水浒大富翁 · 缺银子先卖盐引（负责人 2026-12-15）', () => {
  it('按行价卖够就停，不拆房不卖地', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const i = BOARD.findIndex((t) => t.kind === 'town');
    g.s.owner[i] = 0;
    g.s.level[i] = 2;
    const p = g.s.players[0], each = g.saltPrice;
    p.yin = 5;
    p.cash = -(each + 1);
    (g as any).settleDebt(0);
    expect(p.yin).toBe(3);
    expect(p.cash).toBe(each - 1);
    expect(g.s.level[i]).toBe(2);
    expect(g.s.owner[i]).toBe(0);
  });
  it('盐引不够再拆房', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const i = BOARD.findIndex((t) => t.kind === 'town');
    g.s.owner[i] = 0;
    g.s.level[i] = 2;
    const p = g.s.players[0];
    p.yin = 1;
    p.cash = -(g.saltPrice + 10);
    (g as any).settleDebt(0);
    expect(p.yin).toBe(0);
    expect(g.s.level[i]).toBe(1);
  });
});

describe('水浒大富翁 · 挪人的锦囊带小插曲（负责人 2026-12-08）', () => {
  const card = (title: string) => CARDS.jinnang.find((c) => c.title === title)!;
  const draw = (g: Fuweng, who: number, title: string, roll: number) => {
    const c = card(title);
    g.s.players[who].pos = 1;
    g.s.phase = 'done';
    // 骰子固定掷 roll 点（rand 的值落到那一点）
    (g as any).rand = () => (roll - 0.5) / 6;
    for (const f of c.also ?? []) (g as any).applyFx(who, f);
    (g as any).applyFx(who, c.fx);
    for (const f of c.then ?? []) (g as any).applyFx(who, f);
  };

  it('神行千里：到了江州再走一次，日志不说对子', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 3 });
    draw(g, 0, '神行千里', 3);
    expect(g.s.again).toBe(true);
    g.s.phase = 'done';
    g.take();
    g.next();
    expect(g.s.phase).toBe('start');
    expect(g.take().some((b) => b.t === 'log' && b.text.includes('神行法') && !b.text.includes('对子'))).toBe(true);
  });

  it('清风寨赏灯：1 点被认出官府 -1，花荣不会；6 点绿林 +1', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'huarong']), rounds: 0, seed: 3 });
    draw(g, 0, '清风寨赏灯', 1);
    expect(g.s.players[0].rep.gov).toBe(-1);
    const hr = g.s.players[1].rep.gov;
    draw(g, 1, '清风寨赏灯', 1);
    expect(g.s.players[1].rep.gov).toBe(hr);
    const l = g.s.players[0].rep.lulin;
    draw(g, 0, '清风寨赏灯', 6);
    expect(g.s.players[0].rep.lulin).toBe(l + 1);
  });

  it('浪里白条：1 点歇一回合，李逵一定歇一回合再绿林 +1', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'likui']), rounds: 0, seed: 3 });
    draw(g, 0, '浪里白条', 2);
    expect(g.s.players[0].skip).toBe(true);
    const l = g.s.players[1].rep.lulin;
    draw(g, 1, '浪里白条', 6);
    expect(g.s.players[1].skip).toBe(true);
    expect(g.s.players[1].rep.lulin).toBe(l + 1);
  });

  it('雪夜上梁山 4 点以上绿林 +1；东京献艺补 30 两赏钱', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 3 });
    const l = g.s.players[0].rep.lulin;
    draw(g, 0, '雪夜上梁山', 4);
    expect(g.s.players[0].rep.lulin).toBe(l + 1);
    g.s.players[0].pos = 1;
    const c = g.s.players[0].cash;
    draw(g, 0, '东京献艺', 3);
    // 东京可能没主要买，现银只多了赏钱
    expect(g.s.players[0].cash).toBe(c + 30);
  });
});

describe('水浒大富翁 · 结交的地是自己的减半（负责人 2026-12-08）', () => {
  it('江州是自己的，商帮结交 180 → 90', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 3 });
    g.s.players[0].rep.shang = 0;
    expect(g.donateCost(0, '江州')).toBe(180);
    g.s.owner[tile('江州')] = 0;
    expect(g.donateCost(0, '江州')).toBe(90);
    expect(g.donateCost(1, '江州')).toBe(180 * (1 + Math.max(0, g.s.players[1].rep.shang) / 2));
  });
});

describe('水浒大富翁 · 关系 ±6、通缉 6 星（负责人 2026-12-08）', () => {
  it('官府能降到 -6，6 星有打点价和悬赏', () => {
    const g = new Fuweng({ seats: seats(['wusong', 'songjiang']), rounds: 0, seed: 1 });
    const me = g.s.players[0];
    me.rep.gov = -5;
    me.rep.lulin = 0;
    (g as any).applyFx(0, { t: 'rep', f: 'gov', n: -3 });
    expect(me.rep.gov).toBe(-6);
    expect(g.wanted(0)).toBe(6);
    expect(g.bailCost(0)).toBe(80 * 21);
    expect(g.starPay(50, 6)).toBe(675);
    (g as any).applyFx(0, { t: 'rep', f: 'shang', n: 9 });
    expect(me.rep.shang).toBe(6);
  });
});

describe('水浒大富翁 · 违法事：窝藏逃犯、瞒田漏税（负责人 2026-12-08）', () => {
  it('通缉 5 星停在别家州县：问逃犯求不求窝藏，交一倍半窝主钱，不交过路银、不被拿，地主绿林 +1 不扣官府', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 3 });
    g.s.round = 2;
    const me = g.s.players[0], owner = g.s.players[1];
    me.rep.gov = -5;
    me.cash = 5000;
    owner.pos = tile('梁山泊');
    const at = tile('阳谷县');
    g.s.owner[at] = 1;
    g.s.level[at] = 2;
    (g as any).rand = () => 0;
    walk(g, 0, at - 4, 4);
    expect(g.s.prompt?.kind).toBe('hide');
    expect(g.s.prompt?.who).toBe(0);
    const fee = g.hideFee(0, at), oc = owner.cash, gov = owner.rep.gov, lu = owner.rep.lulin;
    g.choose(0);
    declineAll(g);
    expect(me.jail).toBe(0);
    expect(owner.cash).toBe(oc + fee);
    expect(owner.rep.gov).toBe(gov);
    expect(owner.rep.lulin).toBe(lu + 1);
  });

  it('不窝藏就照常认人；4 星不问', () => {
    for (const stars of [5, 4]) {
      const g = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 3 });
      g.s.round = 2;
      const me = g.s.players[0];
      me.rep.gov = -stars;
      g.s.players[1].pos = tile('梁山泊');
      const at = tile('阳谷县');
      g.s.owner[at] = 1;
      (g as any).rand = () => 0;
      walk(g, 0, at - 4, 4);
      if (stars === 5) {
        expect(g.s.prompt?.kind).toBe('hide');
        g.choose(1);
      } else expect(g.s.prompt?.kind).not.toBe('hide');
      declineAll(g);
      expect(me.jail).toBeGreaterThan(0);
    }
  });

  it('课税格瞒报：混过去不交；被查出补交双倍、官府 -1', () => {
    for (const roll of [6, 1]) {
      const g = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 3 });
      g.s.round = 2;
      const me = g.s.players[0], at = BOARD.findIndex((t) => t.kind === 'tax');
      me.rep.gov = 0;
      const n = g.taxOf(at, 0);
      walk(g, 0, at - 4, 4);
      while ((g.s.phase as string) === 'choice' && g.s.prompt!.kind !== 'dodge') g.choose(g.s.prompt!.options.length - 1);
      expect(g.s.prompt?.kind).toBe('dodge');
      const cash = me.cash;
      (g as any).die = () => roll;
      g.choose(1);
      declineAll(g);
      if (roll === 6) expect(me.cash).toBe(cash);
      else {
        expect(me.cash).toBe(cash - n * 2);
        expect(me.rep.gov).toBe(-1);
      }
    }
  });
});

describe('水浒大富翁 · 酒店第三级：黑店或大酒楼（负责人 2026-12-08）', () => {
  const setup = (black: boolean) => {
    const g = new Fuweng({ seats: seats(['songjiang', 'linchong']), rounds: 0, seed: 3 });
    const i = tile('浔阳楼');
    g.s.owner[i] = 0;
    g.s.level[i] = 1;
    g.s.turn = 0;
    g.s.players[0].pos = i;
    g.s.players[0].cash = 5000;
    g.s.phase = 'buy';
    const r1 = g.rent(i, 7), gov = g.s.players[0].rep.gov;
    g.buy(true, black);
    return { g, i, r1, gov };
  };

  it('大酒楼过路银 ×4（客房 ×2），官府不变', () => {
    const { g, i, r1, gov } = setup(false);
    expect(g.s.level[i]).toBe(2);
    expect(g.isBlack(i)).toBe(false);
    expect(g.rent(i, 7)).toBe(r1 * 2);
    expect(g.s.players[0].rep.gov).toBe(gov);
  });

  it('黑店：过路银不变，来客歇一回合，每麻翻一人店主官府 -1', () => {
    const { g, i, r1, gov } = setup(true);
    expect(g.isBlack(i)).toBe(true);
    expect(g.rent(i, 7)).toBe(r1);
    expect(g.s.players[0].rep.gov).toBe(gov);
    (g as any).rand = () => 0.99;
    g.s.dice = [3, 4];
    (g as any).payRent(1, i);
    expect(g.s.players[1].skip).toBe(true);
    expect(g.s.players[0].rep.gov).toBe(gov - 1);
  });
});

describe('水浒大富翁 · 山寨第三级：剪径寨或投名状（负责人 2026-12-08）', () => {
  const setup = (oath: boolean) => {
    const g = new Fuweng({ seats: seats(['wuyong', 'linchong']), rounds: 0, seed: 3 });
    const i = BOARD.findIndex((t) => t.kind === 'camp');
    g.s.owner[i] = 0;
    g.s.level[i] = 1;
    g.s.turn = 0;
    g.s.players[0].pos = i;
    g.s.players[0].cash = 5000;
    g.s.phase = 'buy';
    const r1 = g.rent(i, 7);
    g.buy(true, oath);
    g.s.players[1].rep.lulin = 0;
    g.s.players[1].cash = 1000;
    (g as any).rand = () => 0.99;
    return { g, i, r1 };
  };

  it('剪径寨：过路银和水寨一样，另抢 5% 现银，寨主官府 -1', () => {
    const { g, i, r1 } = setup(false);
    expect(g.s.level[i]).toBe(2);
    expect(g.rent(i, 7)).toBe(r1);
    const gov = g.s.players[0].rep.gov, c0 = g.s.players[0].cash;
    (g as any).payRent(1, i);
    expect(g.s.players[1].cash).toBe(Math.round((1000 - r1) * 0.95));
    expect(g.s.players[0].cash).toBe(c0 + r1 + Math.round((1000 - r1) * 0.05));
    expect(g.s.players[0].rep.gov).toBe(gov - 1);
  });

  it('投名状：来者官府 -1，寨主绿林 +1，寨主不扣官府', () => {
    const { g, i } = setup(true);
    const gov = g.s.players[0].rep.gov, lu = g.s.players[0].rep.lulin, vg = g.s.players[1].rep.gov;
    (g as any).payRent(1, i);
    expect(g.s.players[1].rep.gov).toBe(vg - 1);
    expect(g.s.players[0].rep.lulin).toBe(lu + 1);
    expect(g.s.players[0].rep.gov).toBe(gov);
  });
});

describe('水浒大富翁 · 宋江回山、鲁智深帮手（负责人 2026-12-09）', () => {
  it('宋江经过梁山泊不再自动加绿林（负责人 2026-12-15 改成人情账）', () => {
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

describe('水浒大富翁 · 建筑加减事件（负责人 2026-12-09）', () => {
  it('level +1 白盖最贵的自家州县，-1 拆最高的', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wusong']), rounds: 0, seed: 1 });
    const a = tile('阳谷县'), b = tile('东京');
    g.s.owner.fill(null);
    g.s.owner[a] = 0; g.s.owner[b] = 0;
    g.s.level[a] = 2; g.s.level[b] = 0;
    g.applyFx(0, { t: 'level', n: 1 });
    expect(g.s.level[b]).toBe(1);
    g.applyFx(0, { t: 'level', n: -2 });
    expect(g.s.level[a] + g.s.level[b]).toBe(1);
  });
  it('阮氏三雄：水边比武 +2、劫纲再 +2，离了水 -1（负责人 2026-12-09）', () => {
    const g = new Fuweng({ seats: seats(['ruan', 'songjiang']), rounds: 0, seed: 1 });
    const water = BOARD.findIndex((t) => t.name === '石碣村'), land = BOARD.findIndex((t) => t.name === '东京');
    const f = { kind: 'bounty' as const, def: 1, atk: 0, defs: [], atks: [], resume: 0, at: 0 };
    expect((g as any).fightPower({ ...f, tile: water }).aParts).toContain('阮家兄弟水上功夫 +2');
    expect((g as any).fightPower({ ...f, tile: water + 1 }).aParts).toContain('阮家兄弟水上功夫 +2');
    expect((g as any).fightPower({ ...f, tile: land }).aParts).toContain('阮家兄弟上了岸 -1');
    g.s.players[1].convoy = { m: 0, left: 3, via: false, guard: false };
    const rob = (g as any).fightPower({ ...f, kind: 'convoy', tile: water });
    expect(rob.aParts).toContain('水路截纲 +2');
    expect(rob.a).toBe(4);
  });

  it('阮氏三雄：水边买、兑、抬价、贩私盐只能挑一样，盐引最多 10 张（负责人 2026-12-09）', () => {
    const g = new Fuweng({ seats: seats(['ruan', 'songjiang']), rounds: 0, seed: 1 });
    const p = g.s.players[0];
    p.pos = BOARD.findIndex((t) => t.name === '石碣村');
    p.yin = 2;
    g.s.turn = 0;
    (g as any).placeEvent = () => 'go'; // 选完接着走，别让石碣村的奇遇再动官府
    const price = g.s.salt;
    expect(g.arrive(0, 5)).toBe(true);
    expect(g.s.prompt!.kind).toBe('rigSalt');
    expect(g.s.prompt!.options.map((o) => o.key)).toEqual(['buy', 'sell', 'up', 'smuggle', 'no']);
    expect(g.s.prompt!.options[1].label).toContain(String(price + 40 + 30));
    g.choose(g.s.prompt!.options.findIndex((o) => o.key === 'up'));
    expect(g.s.salt).toBe(price + 60);
    expect(p.rep.gov).toBe(-1);
    expect(p.yin).toBe(2);
    expect(g.s.prompt?.kind).not.toBe('sellSalt');
  });
});

describe('水浒大富翁 · 酒店绝活（负责人 2026-12-10）', () => {
  it('朱贵酒店麻翻官府客人，快活林打架夺店，景阳冈打虎或逃命，店主号箭送船', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong', 'linchong', 'shiqian']), rounds: 30, seed: 1, board: 'big' });
    const P = g.s.players;
    // 朱贵酒店：官府 +2 的来客被劫走现银的 5%，店主绿林 +1
    const zg = tile('朱贵酒店');
    g.s.owner[zg] = 1;
    P[0].rep.gov = 2;
    P[0].cash = 2000;
    P[0].pos = zg;
    g.s.dice = [3, 4];
    (g as any).rand = () => 0.1;
    const before = P[1].cash;
    g.payRent(0, zg);
    expect(P[1].cash - before).toBeGreaterThan(g.rent(zg, 7) + 80); // 交完过路银再劫走现银的 5%
    expect(P[1].rep.lulin).toBe(1);
    // 快活林：店主本事外护店 +2，赢了付地价归来客
    const kh = tile('快活林');
    expect(BOARD[kh].kind).toBe('inn');
    g.s.owner[kh] = 2;
    g.s.turn = 0;
    P[0].pos = kh;
    P[0].cash = 3000;
    expect(g.offerRaid(0)).toBe('ask');
    expect(g.s.prompt!.options[0].key).toBe('seize');
    expect(g.fightPower({ kind: 'seize', tile: kh, def: 2, atk: 0, defs: [], atks: [], resume: 0, at: 0 }).dParts).toContain('店主护店 +2');
    g.s.prompt!.resume = 8;
    g.s.prompt!.at = kh;
    g.s.phase = 'choice';
    let n = 0;
    (g as any).die = () => (n++ === 0 ? 6 : 1);
    const p2 = P[2].cash;
    g.choose(0);
    expect(g.s.owner[kh]).toBe(0);
    expect(P[2].cash - p2).toBe(BOARD[kh].price);
    // 景阳冈：打虎（掷 6 打死，赏银、官府 +1，人不动），打不过丢 60 两往回跑；武松、李逵必胜
    const jy = tile('景阳冈');
    P[3].pos = jy;
    P[3].rep.gov = 0;
    (g as any).die = () => 6;
    g.tiger(3, false);
    expect(P[3].pos).toBe(jy);
    expect(P[3].rep.gov).toBe(1);
    (g as any).die = () => 1;
    (g as any).rand = () => 0.99;
    const c3 = P[3].cash;
    g.tiger(3, false);
    expect(P[3].pos).toBe(jy - 6);
    expect(c3 - P[3].cash).toBeGreaterThanOrEqual(60);
    const ev = EVENTS.filter((e) => e.at.includes('景阳冈') && e.title === '冈上有大虫');
    expect(ev.some((e) => e.hero === 'likui')).toBe(true);
    // 朱贵酒店店主停在自家店：号箭叫船去水边
    g.s.turn = 1;
    P[1].pos = zg;
    expect(g.offerArrow(1)).toBe('ask');
    expect(g.s.prompt!.options.at(-1)!.key).toBe('no');
  });
});

describe('水浒大富翁 · 打破祝家庄（负责人 2026-12-10）', () => {
  it('地产最多的那家随机一处地产连房屋归地产最少的那家', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong', 'linchong']), rounds: 30, seed: 1 });
    const a = tile('石碣村'), b = tile('东溪村'), c = tile('青州');
    g.s.owner[a] = 0; g.s.owner[b] = 0; g.s.owner[c] = 1;
    g.s.level[a] = 2; g.s.level[b] = 2;
    g.applyFx(0, { t: 'shareLand' });
    expect(g.s.owner.filter((o) => o === 0).length).toBe(1);
    expect(g.s.owner.filter((o) => o === 2).length).toBe(1);
    const got = g.s.owner.findIndex((o) => o === 2);
    expect([a, b]).toContain(got);
    expect(g.s.level[got]).toBe(2);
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

describe('水浒大富翁 · 宋江及时雨人情账（负责人 2026-12-15）', () => {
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

  it('替人打点分两档：1–3 星 100 两人情 +2，4 星以上 250 两人情 +3', () => {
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
    expect(P[0].rep.lulin).toBe(0); // 济困只加人情，不顺带加声望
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

  it('回梁山泊拿人情换助拳、声望 1–3 点、白盖楼', () => {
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

  it('坐牢时花 3 点人情出狱', () => {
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
