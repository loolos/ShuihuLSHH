// 水浒大富翁·靖康以后（§15.43）
import { describe, expect, it } from 'vitest';
import { CHAIJIN_WAR, JIN_CONVOY_PTS, STALE_GIVE, JIN_LURE_REP, depotsOf, lotZone, JIN_LURE_PTS, AID_PAY, CARDS, BOARD, STALE_DOUBLE_BAR, WAR_GRAIN, WAR_GUIDE, SINK_PAY, DRILL_PAY, DRILL_PTS, SONGJIANG_POT, BAR_MAX, BAR_PER_PT, warPace, BIG_BOARD, dateOf, FALL_ORDER, fallOrder, HP_PER_PT, Fuweng, JK_CASH_BONUS, JK_HERO_START, NO_TOWN, ALMS_GAP, ZHAOFU_COST, WAR_DONATE, SPY_PAY, BOUNTY_PER_STAR, JK_END, JK_STALE, JK_START, MISSIONS, missionOpen, convoyRep, EVENTS, ZONE_START, zoneOf } from '../src/rules/fuweng/index.ts';

const seats = (n: number) => (['songjiang', 'wusong', 'linchong', 'luzhishen', 'wuyong', 'daizong', 'shiqian', 'chaijin'] as const).slice(0, n).map((hero) => ({ hero, human: false }));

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
    // 金告急时多一个倾囊献粮（grain2），照常一份还在（负责人 2026-12-14）
    const gk = keys(g, 1).filter((k) => k !== 'grain2');
    expect(gk).toEqual(['grain']);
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
    // 不置田产的好汉（时迁、鲁智深）不分州县，靠现银补齐
    const ks = g.s.players.map((_, k) => k).filter((k) => !NO_TOWN[g.s.players[k].hero]);
    expect(owned.length).toBeGreaterThanOrEqual(towns.length * 0.7 * (ks.length / g.s.players.length));
    expect(g.s.players.filter((p, k) => NO_TOWN[p.hero] && owned.some(({ i }) => g.s.owner[i] === k))).toEqual([]);
    const cnt = ks.map((k) => owned.filter(({ i }) => g.s.owner[i] === k).length);
    expect(new Set(cnt).size).toBe(1);
    // 楼有高有低，每家的层数是同一组
    const lvs = ks.map((k) => owned.filter(({ i }) => g.s.owner[i] === k).map(({ i }) => g.s.level[i]).sort().join());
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
    // 告急：照常一份和倾囊加倍都有（负责人 2026-12-14）
    expect(keys(g, 1)).toEqual(['donate', 'donate2']);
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
    const lvs = g.s.players.map((_, k) => k).filter((k) => !NO_TOWN[g.s.players[k].hero]).map((k) => towns.filter(({ i }) => g.s.owner[i] === k).map(({ i }) => g.s.level[i]).sort().join());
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
