import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BIG_BOARD_V1, BIG_BOARD_V2, BOARD, BOUNTY_PER_STAR, BRIBE_COST, BUILD_COST, CARDS, CHARGES, dateOf, EVENTS, Fuweng, HERO_REP, HEROES, JAIL, leaderLulin, MISSIONS, missionTurns, RUAN_SALT_BONUS, SALT_PROFIT, UNLOCK, useBoard, type HeroId } from '../src/rules/fuweng/index.ts';
import { declineAll, neutralRep, openAll, realHeroRep, realUnlock, seats, setupFuweng, tile, walk } from './fuweng-helpers.ts';

setupFuweng();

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
    expect(g.s.prompt!.options[1].label).toContain(String(price + 40 + RUAN_SALT_BONUS));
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
