import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BIG_BOARD_V1, BIG_BOARD_V2, BOARD, BOUNTY_PER_STAR, BRIBE_COST, BUILD_COST, CARDS, CHARGES, dateOf, EVENTS, Fuweng, HERO_REP, HEROES, JAIL, leaderLulin, MISSIONS, missionTurns, SALT_PROFIT, UNLOCK, useBoard, type HeroId } from '../src/rules/fuweng/index.ts';
import { declineAll, neutralRep, openAll, realHeroRep, realUnlock, seats, setupFuweng, tile, walk } from './fuweng-helpers.ts';

setupFuweng();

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
