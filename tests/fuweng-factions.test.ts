import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BIG_BOARD_V1, BIG_BOARD_V2, BOARD, BOUNTY_PER_STAR, BRIBE_COST, BUILD_COST, CARDS, CHARGES, dateOf, EVENTS, Fuweng, HERO_REP, HEROES, JAIL, leaderLulin, MISSIONS, missionTurns, SALT_PROFIT, UNLOCK, useBoard, type HeroId } from '../src/rules/fuweng/index.ts';
import { declineAll, neutralRep, openAll, realHeroRep, realUnlock, seats, setupFuweng, tile, walk } from './fuweng-helpers.ts';

setupFuweng();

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
