// 水浒大富翁·靖康以后（§15.43）
import { describe, expect, it } from 'vitest';
import { missionOf, dynMissionsAt, DYN_BASE, FRONT_SUPPLY_PTS, CHAIJIN_WAR, JIN_CONVOY_PTS, STALE_GIVE, JIN_LURE_REP, depotsOf, lotZone, JIN_LURE_PTS, AID_PAY, CARDS, BOARD, STALE_DOUBLE_BAR, WAR_GRAIN, WAR_GUIDE, SINK_PAY, DRILL_PAY, DRILL_PTS, SONGJIANG_POT, BAR_MAX, BAR_PER_PT, warPace, BIG_BOARD, dateOf, FALL_ORDER, fallOrder, HP_PER_PT, Fuweng, JK_CASH_BONUS, JK_HERO_START, ALMS_GAP, ZHAOFU_COST, WAR_DONATE, SPY_PAY, BOUNTY_PER_STAR, JK_END, JK_STALE, JK_START, MISSIONS, missionOpen, convoyRep, EVENTS, ZONE_START, zoneOf } from '../src/rules/fuweng/index.ts';

const seats = (n: number) => (['songjiang', 'wusong', 'linchong', 'luzhishen', 'wuyong', 'daizong', 'shiqian', 'chaijin'] as const).slice(0, n).map((hero) => ({ hero, human: false }));

describe('水浒大富翁 · 靖康以后由盛转衰', () => {
  const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
  it('括钱按金区地产收、金国 +2 减半；花石纲停了，固定的前线军饷也不开了（改成临时拼的）', () => {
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
    expect(open).not.toContain('前线军饷');
    expect(open).toContain('岁币纲');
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
    const dm = BIG_BOARD.findIndex((t) => t.name === '大名府'), ji = BIG_BOARD.findIndex((t) => t.name === '蓟州');
    g.s.zone = { ...(g.s.zone ?? {}), [dm]: 'jin', [ji]: 'jin' };
    const p = g.s.players[0];
    p.pos = dm;
    p.rep.jin = -1;
    const jinAsks = () => {
      let n = 0;
      for (let k = 0; k < 60; k++) {
        if (g.offerMission(0) === 'ask' && missionOf(g.s, g.s.prompt!.ref!).jin) n++;
        g.s.prompt = undefined;
        g.s.phase = 'start';
      }
      return n;
    };
    expect(jinAsks()).toBe(0);
    p.rep.jin = 0;
    expect(jinAsks()).toBeGreaterThan(0);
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
    // 负责人 2026-12-23：固定的前线军饷、江防军需、燕山军需不开了，改成临时拼的前线军需
    expect(missionOpen(name('前线军饷'), g.s.round, g.s)).toBe(false);
    expect(missionOpen(name('江防军需'), g.s.round, g.s)).toBe(false);
    expect(missionOpen(name('燕山军需'), g.s.round, g.s)).toBe(false);
  });
});
