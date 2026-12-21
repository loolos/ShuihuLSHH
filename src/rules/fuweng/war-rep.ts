// 水浒大富翁·满江红（§15.43）：拿声望换好处——金兵掳掠、金人帮盖楼、封官、引金兵和宋这边的镜像（袭扰、朝廷帮盖楼、
// 宋廷封官、请宋军北伐），阮氏凿船，招抚、招安无主地，废墟上的坏事。战役本身在 war.ts，出手在 war-help.ts。
import { BOARD, levelCost, levelName, MAX_LEVEL } from './board.ts';
import type { Fuweng } from './game.ts';
import type { Player, Prompt, PromptRule, StepResult } from './types.ts';
import { LURE_FRONTS, pts } from './war.ts';
import { FRONT_NEAR, WAR_HEART, WAR_HEART_PT, WAR_TREND_PT, WAR_ZONE_PT } from './war-help.ts';
import { inJk, inStale, lastRound, lotZone, zoneOf } from './zones.ts';

/**
 * 拉锯战里金国声望的用处（负责人 2026-12-11：后面用途要多些）：
 * 掳掠：金国 +1 起，花 1 点，停在别家盖了楼的宋区地上，拆一级楼拿一半的楼钱，这回不交过路银（整个靖康以后都能用）；
 * 封官：金国 +3 起，停在金区的州县花 2 点当 6 个月伪官，别家在金区交的过路银抽一成；
 * 引金兵：金国 +4 起，停在金区花 3 点，引金兵打挨着金区的别家的宋区地，开头给金记 2 点在你名下。
 */
export const JIN_LOOT_COST = 1, JIN_LOOT_PAY = 0.5;
/** 金人帮盖楼（负责人 2026-12-12）：停在金区自家的州县，花这么多金国声望白盖一级 */
export const JIN_BUILD_COST = 1;
/** 掳掠一次算的金战功（平分给在打的战役；负责人 2026-12-12） */
export const JIN_LOOT_PTS = 1;
export const JIN_OFFICIAL_REP = 3, JIN_OFFICIAL_COST = 2, JIN_OFFICIAL_MONTHS = 6, JIN_OFFICIAL_CUT = 0.1;
export const JIN_LURE_REP = 3, JIN_LURE_COST = 3, JIN_LURE_PTS = 5;
/** 请宋军北伐的门槛（负责人 2026-12-12 从 +4 降到 +3） */
export const SONG_LURE_REP = 3;
/** 阮氏凿船劫粮（负责人 2026-12-12）：停在水边、有战役在打时，不花钱抢金营粮船 SINK_PAY 两，宋战功 +1；金国 +2 以上的不干（试过另扣金国 1 点：阮氏常在金区的水边被金兵拿，反倒更弱） */
export const SINK_PAY = 60;
/** 别家停在废墟上碰上坏事的机会；溃兵抢走多少（地主分一半）、瓦砾里开路钱（归地主）（负责人 2026-12-11） */
export const RUIN_EVENT_P = 0.35, RUIN_ROB = 60, RUIN_TOLL = 40;
/**
 * 招抚无主地（负责人 2026-12-12）：停在无主区的州县、酒店、山寨（正在打仗的不行），花 ZHAOFU_COST 点宋廷 / 金国，
 * 这块地归宋 / 归金；地是别家的，还可以顺手强买下来，跟商帮强买同一个价（负责人 2026-12-14 统一）。
 */
export const ZHAOFU_COST = 4;
/** 宋江「招安」（负责人 2026-12-12）：招抚可以改花绿林声望，只要这么多点，地一定归宋 */
export const SONGJIANG_ZHAOFU = 2;

export const repMethods = {
  /** 现在的伪官（没有或过期了是 null） */
  /** 现在的伪官（金区）/ 宋官（宋区，拉锯战里宋廷封的；负责人 2026-12-12 两边对称） */
  officialNow(this: Fuweng, side: 'jin' | 'song' = 'jin'): number | null {
    const o = side === 'jin' ? this.s.official : this.s.songOfficial;
    return o && o.until >= this.s.round && !this.s.players[o.who]?.out ? o.who : null;
  },

  /** 引金兵能打的：挨着金区（前后 3 格）、还归宋、没在打仗、别家的地 */
  /** side = 'song'：宋廷北伐能打的，挨着宋区、归金、别家的地（负责人 2026-12-12 两边对称） */
  /** 能请兵去打的地；at 给了就只算停的这格和前后 FRONT_NEAR 格以内的（负责人 2026-12-14：要走到那块地跟前才能请） */
  lureTargets(this: Fuweng, who: number, side: 'jin' | 'song' = 'jin', at?: number): number[] {
    const s = this.s, n = BOARD.length, mine = side, theirs = side === 'jin' ? 'song' : 'jin';
    // 负责人 2026-12-14：自己这边一块地都没了，可以请兵打对方任何一块地
    const none = !BOARD.some((t, k) => t.price && lotZone(s, k) === mine);
    const nearJin = (i: number) => {
      if (none) return true;
      for (let d = -3; d <= 3; d++) {
        const k = (i + d + n) % n;
        if (d && BOARD[k].price && lotZone(s, k) === mine) return true;
      }
      return false;
    };
    return BOARD.map((t, i) => i).filter((i) => BOARD[i].price && lotZone(s, i) === theirs && this.frontAt(i) < 0
      && s.owner[i] !== null && s.owner[i] !== who && nearJin(i)
      && (at === undefined || Math.min((i - at + n) % n, (at - i + n) % n) <= FRONT_NEAR))
      .sort((a, b) => this.lotWorth(b) - this.lotWorth(a)).slice(0, 3);
  },
  /** 掳掠拆一级楼拿多少 */
  lootPay(this: Fuweng, i: number): number {
    return Math.round((this.inf(levelCost(i)) * JIN_LOOT_PAY) / 5) * 5;
  },
  lotWorth(this: Fuweng, i: number): number {
    return (BOARD[i].price ?? 0) + this.s.level[i] * levelCost(i);
  },

  /** 停下第 19 步：拉锯战里花金国声望（负责人 2026-12-11） */
  /** 招抚以后强买别家无主地的价钱 */
  /** 招抚顺带强买：跟商帮强买同一个价（负责人 2026-12-14 统一） */
  zhaofuCost(this: Fuweng, i: number): number {
    return this.takeoverCost(i);
  },

  /** 停在这里能引兵拆楼、免过路银的：金兵掳掠（宋区）、宋军袭扰（拉锯战的金区） */
  lootOptions(this: Fuweng, who: number): { opts: { key: string; label: string }[]; text: string[] } {
    const s = this.s, p = s.players[who], i = p.pos, o = s.owner[i], z = zoneOf(s, i);
    const opts: { key: string; label: string }[] = [], text: string[] = [];
    if (!inJk(s) || o === null || o === who || !s.level[i] || this.raided === i || this.isSealed(i)) return { opts, text };
    const how = (side: string) => (s.fronts?.length ? `，还算${side}战功 +${JIN_LOOT_PTS}（平分给在打的战役）` : '');
    if (z === 'song' && p.rep.jin >= JIN_LOOT_COST) {
      opts.push({ key: 'loot', label: `金兵掳掠（金国 -${JIN_LOOT_COST}、宋廷 -1，拆一级楼得 ${this.lootPay(i)} 两，免过路银 ${this.rentDue(who, i)} 两）` });
      text.push(`掳掠：引金兵把${s.players[o].name}的${BOARD[i].name}拆掉一级，你拿一半的楼钱，这回也不交过路银${how('金')}。`);
    }
    // 拉锯战里宋这边也能掳掠：花 1 点宋廷，拆别家金区的一级楼（负责人 2026-12-12）
    if (inStale(s) && z === 'jin' && p.rep.gov >= JIN_LOOT_COST) {
      opts.push({ key: 'sloot', label: `宋军袭扰（宋廷 -${JIN_LOOT_COST}、金国 -1，拆一级楼得 ${this.lootPay(i)} 两，免过路银 ${this.rentDue(who, i)} 两）` });
      text.push(`袭扰：引宋军把${s.players[o].name}的${BOARD[i].name}拆掉一级，你拿一半的楼钱，这回也不交过路银${how('宋')}。`);
    }
    return { opts, text };
  },
  /** 金兵掳掠 / 宋军袭扰结算 */
  doLoot(this: Fuweng, who: number, key: string, i: number): void {
    const s = this.s, p = s.players[who], song = key === 'sloot';
    const o = s.owner[i]!, n = this.lootPay(i), saved = this.rentDue(who, i);
    this.repFx(who, song ? 'gov' : 'jin', -JIN_LOOT_COST);
    // 负责人 2026-12-12：引兵掳掠，那一边的声望也掉（金兵掳掠宋廷 -1，宋军袭扰金国 -1）
    this.repFx(who, song ? 'jin' : 'gov', -1);
    s.level[i]--;
    this.raided = i;
    this.cash(who, n);
    // 负责人 2026-12-12：沦陷战里也帮金打仗——金战功 +1，平分给在打的战役
    const how = s.fronts?.length ? `；${this.heroWar(song ? 'song' : 'jin', JIN_LOOT_PTS, who)}` : '';
    this.event(who, song ? '宋军袭扰' : '金兵掳掠', `${p.name}引来一队${song ? '宋军' : '金兵'}，把${s.players[o].name}的${BOARD[i].name}拆了一级（剩${levelName(i, s.level[i])}），抢得 ${n} 两，这回也不交过路银（免了 ${saved} 两）${how}。`);
  },
  /** 电脑给掳掠 / 袭扰打的分 */
  lootValue(this: Fuweng, who: number, key: string, i: number): number {
    const o = this.s.owner[i]!;
    return this.lootPay(i) + this.rentDue(who, i) + (this.ranking()[0] === o ? 60 : 20) + this.repValue(who, key === 'sloot' ? 'gov' : 'jin', -JIN_LOOT_COST) + this.repValue(who, key === 'sloot' ? 'jin' : 'gov', -1) + (this.s.fronts?.length ? 15 : 0);
  },

  offerJin(this: Fuweng, who: number): StepResult {
    // 第 17 步帮宋帮金的选单已经把这些一起列了，这里不再问（负责人 2026-12-14：两个选单并成一个）
    if (this.s.warMenu === who) { this.s.warMenu = undefined; return 'go'; }
    const m = this.jinMenu(who);
    return m ? this.ask({ kind: 'jin', who, ref: this.s.players[who].pos, title: m.title, text: m.text, options: [...m.opts, { key: 'no', label: '不用' }] }) : 'go';
  },

  /** 满江红花声望的几样（封官、帮盖楼、引金兵 / 北伐、招抚、招安、凿船）；没有就 null */
  jinMenu(this: Fuweng, who: number): { opts: { key: string; label: string }[]; text: string; title: string } | null {
    const s = this.s, p = s.players[who], i = p.pos;
    if (!inJk(s) || p.jail) return null;
    const z = zoneOf(s, i), o = s.owner[i], opts: { key: string; label: string }[] = [];
    const stale = inStale(s);
    // 金兵掳掠、宋军袭扰挪到第 7 步，跟劫寨、查封一起问（负责人 2026-12-14：免过路银的放在同一个界面选一样）
    if (z === 'jin' && o === who && BOARD[i].kind === 'town' && !s.ruin?.[i] && s.level[i] < MAX_LEVEL && this.warIn(i) === null && p.rep.jin >= JIN_BUILD_COST)
      opts.push({ key: 'build', label: `金人帮盖楼（金国 -${JIN_BUILD_COST}，白盖到${levelName(i, s.level[i] + 1)}，省 ${this.buildCost(i, who)} 两）` });
    // 拉锯战里宋这边对称的三样：宋廷帮盖楼、宋廷封官、北伐（负责人 2026-12-12）
    if (stale && z === 'song' && o === who && BOARD[i].kind === 'town' && !s.ruin?.[i] && s.level[i] < MAX_LEVEL && this.warIn(i) === null && p.rep.gov >= JIN_BUILD_COST)
      opts.push({ key: 'sbuild', label: `朝廷帮盖楼（宋廷 -${JIN_BUILD_COST}，白盖到${levelName(i, s.level[i] + 1)}，省 ${this.buildCost(i, who)} 两）` });
    if (stale && z === 'song' && BOARD[i].kind === 'town' && p.rep.gov >= JIN_OFFICIAL_REP && this.officialNow('song') === null)
      opts.push({ key: 'sofficial', label: `宋廷封官（宋廷 -${JIN_OFFICIAL_COST}，${JIN_OFFICIAL_MONTHS} 个月）` });
    if (stale && p.rep.gov >= SONG_LURE_REP && (s.fronts?.length ?? 0) < LURE_FRONTS)
      for (const k of this.lureTargets(who, 'song', i)) opts.push({ key: `slure:${k}`, label: `请宋军北伐${s.players[s.owner[k]!].name}的${BOARD[k].name}（宋廷 -${JIN_LURE_COST}）` });
    if (stale && z === 'jin' && BOARD[i].kind === 'town' && p.rep.jin >= JIN_OFFICIAL_REP && this.officialNow() === null)
      opts.push({ key: 'official', label: `金营封官（金国 -${JIN_OFFICIAL_COST}，${JIN_OFFICIAL_MONTHS} 个月）` });
    if (stale && p.rep.jin >= JIN_LURE_REP && (s.fronts?.length ?? 0) < LURE_FRONTS)
      for (const k of this.lureTargets(who, 'jin', i)) opts.push({ key: `lure:${k}`, label: `引金兵打${s.players[s.owner[k]!].name}的${BOARD[k].name}（金国 -${JIN_LURE_COST}）` });
    // 山寨开局算无主，但也能被招抚、在拉锯战里被打（负责人 2026-12-12）
    if (z === 'free' && ['town', 'inn', 'camp'].includes(BOARD[i].kind) && this.warIn(i) === null) {
      const buy = o !== null && o !== who && this.mayOwn(who, i) ? this.zhaofuCost(i) : 0;
      for (const [side, rf, nm] of [['song', 'gov', '宋廷'], ['jin', 'jin', '金国']] as const) {
        if (p.rep[rf] < ZHAOFU_COST) continue;
        const to = side === 'song' ? '宋区' : '金区';
        opts.push({ key: `z${side}`, label: `招抚归${to}（${nm} -${ZHAOFU_COST}）` });
        if (buy && p.cash >= buy) opts.push({ key: `z${side}:buy`, label: `招抚归${to}，再把${s.players[o!].name}的地强买下来（${nm} -${ZHAOFU_COST}，付他 ${buy} 两）` });
      }
      if (p.hero === 'songjiang' && p.rep.lulin >= SONGJIANG_ZHAOFU) {
        opts.push({ key: 'zsongL', label: `招安归宋区（绿林 -${SONGJIANG_ZHAOFU}）` });
        if (buy && p.cash >= buy) opts.push({ key: 'zsongL:buy', label: `招安归宋区，再把${s.players[o!].name}的地强买下来（绿林 -${SONGJIANG_ZHAOFU}，付他 ${buy} 两）` });
      }
    }
    // 两边都能凿（负责人 2026-12-13）：凿金营粮船帮宋，凿宋军粮船帮金
    if (p.hero === 'ruan' && this.waterZone(i) && s.fronts?.length) {
      opts.push({ key: 'sink', label: `凿金营粮船（得 ${this.inf(SINK_PAY)} 两，宋战功 +1）` });
      opts.push({ key: 'jsink', label: `凿宋军粮船（得 ${this.inf(SINK_PAY)} 两，金战功 +1）` });
    }
    if (!opts.length) return null;
    const isSong = (k: string) => k.startsWith('s') || k.startsWith('zsong');
    const onlySong = opts.every((x) => isSong(x.key)), both = !onlySong && opts.some((x) => isSong(x.key) && x.key !== 'sink');
    const text: string[] = opts.every((x) => x.key === 'sink' || x.key === 'jsink') ? [] : [both ? `你在宋廷、金营都有面子（宋廷 ${p.rep.gov > 0 ? '+' : ''}${p.rep.gov}、金国 ${p.rep.jin > 0 ? '+' : ''}${p.rep.jin}），可以花掉一些：` : onlySong ? `你在宋廷有面子（宋廷 +${p.rep.gov}），可以花掉一些：` : `你在金营里有面子（金国 ${p.rep.jin > 0 ? '+' : ''}${p.rep.jin}），可以花掉一些：`];
    if (opts.some((x) => x.key.startsWith('zsongL'))) text.push(`招安：宋江花 ${SONGJIANG_ZHAOFU} 点绿林，说动这一带的绿林人马受朝廷招安，这块无主之地就归宋区。`);
    if (opts.some((x) => x.key.startsWith('z') && !x.key.startsWith('zsongL'))) text.push(`招抚：${BOARD[i].name}是无主之地，花 ${ZHAOFU_COST} 点声望请${opts.some((x) => /^zsong(:|$)/.test(x.key)) ? '宋廷' : ''}${opts.some((x) => /^zsong(:|$)/.test(x.key)) && opts.some((x) => x.key.startsWith('zjin')) ? '或' : ''}${opts.some((x) => x.key.startsWith('zjin')) ? '金营' : ''}派官来管，这块地就归过去，地主照收过路银、不再遭抢${o !== null && o !== who ? `；还可以照商帮强买的价（地价一倍半加楼钱、三次过路银）把地从${s.players[o].name}手里强买下来` : ''}。`);
    if (opts.some((x) => x.key === 'sbuild')) text.push(`盖楼：朝廷拨来工匠，在${BOARD[i].name}白盖一级楼，不用花钱。`);
    if (opts.some((x) => x.key === 'sofficial')) text.push(`封官：做 ${JIN_OFFICIAL_MONTHS} 个月宋官，这期间别家在宋区交的过路银，你抽一成（从地主那份里出）。`);
    if (opts.some((x) => x.key.startsWith('slure:'))) text.push(`北伐：宋军去打你跟前（前后 ${FRONT_NEAR} 格内）挨着宋区的一块金区地，开一场拉锯战，开头给宋记 ${JIN_LURE_PTS} 点在你名下；金国 -2。`);
    if (opts.some((x) => x.key === 'sink')) text.push(`凿船劫粮：阮家兄弟潜到水底，凿沉金营或宋军运粮的船，捞起 ${this.inf(SINK_PAY)} 两的财货；凿哪边的船，另一边战功 +1（平分给在打的战役）。`);
    if (opts.some((x) => x.key === 'build')) text.push(`盖楼：金人派工匠来，在${BOARD[i].name}白盖一级楼，不用花钱。`);
    if (opts.some((x) => x.key === 'official')) text.push(`封官：当 ${JIN_OFFICIAL_MONTHS} 个月伪官，这期间别家在金区交的过路银，你抽一成（从地主那份里出）。`);
    if (opts.some((x) => x.key.startsWith('lure:'))) text.push(`引金兵：金兵来打你跟前（前后 ${FRONT_NEAR} 格内）挨着金区的一块宋区地，开一场拉锯战，开头给金记 ${JIN_LURE_PTS} 点在你名下；宋廷 -2。`);
    return { opts, text: text.join(''), title: both ? '宋营、金营' : onlySong ? '宋营' : '金营' };
  },

  /** 停在废墟上：别家可能碰上溃兵、瓦砾（地主自己不会碰上，还能分到钱；负责人 2026-12-11） */
  ruinVisit(this: Fuweng, who: number): StepResult {
    const s = this.s, p = s.players[who], i = p.pos, o = s.owner[i];
    if (!s.ruin?.[i] || o === who || this.rand() >= RUIN_EVENT_P) return 'go';
    const name = BOARD[i].name, host = o === null ? null : s.players[o];
    if (this.rand() < 0.5) {
      const n = Math.min(p.cash, this.inf(RUIN_ROB)), half = host ? Math.round(n / 2 / 5) * 5 : 0;
      this.charge(who, n, null, 0);
      if (half) this.cash(o!, half);
      this.event(who, '废墟里的溃兵', `${name}的废墟里藏着一伙溃兵，抢走${p.name} ${n} 两${half ? `，${host!.name}收留了他们，分到 ${half} 两` : ''}。`);
    } else {
      const n = Math.min(p.cash, this.inf(RUIN_TOLL));
      this.charge(who, n, o, 0);
      this.event(who, '瓦砾挡路', `${name}的废墟瓦砾遍地，${p.name}${host ? `只好花 ${n} 两雇${host.name}的人开路` : `花了 ${n} 两雇人开路`}。`);
    }
    return p.out ? 'stop' : 'go';
  },

};

export const jinPrompt: PromptRule = {
  choose(this: Fuweng, key: string, pr: Prompt, who: number) {
    const s = this.s, p = s.players[who], i = pr.ref!;
    if (key === 'sink' || key === 'jsink') {
      const n = this.inf(SINK_PAY), song = key === 'sink';
      this.cash(who, n);
      const how = this.heroWar(song ? 'song' : 'jin', 1, who);
      this.event(who, '凿船劫粮', `${p.name}潜到${BOARD[i].name}的水底，凿沉了${song ? '金营' : '宋军'}的运粮船，捞起 ${n} 两的财货，${how}。`);
      return;
    }
    if (key.startsWith('z')) {
      const song = key.startsWith('zsong'), flag = key.startsWith('zsongL'), o = s.owner[i];
      const rf = flag ? 'lulin' : song ? 'gov' : 'jin', need = flag ? SONGJIANG_ZHAOFU : ZHAOFU_COST;
      if (zoneOf(s, i) !== 'free' || p.rep[rf] < need) return;
      this.repFx(who, rf, -need);
      s.zone = { ...s.zone, [i]: song ? 'song' : 'jin' };
      let bought = '';
      if (key.endsWith(':buy') && o !== null && o !== who && this.mayOwn(who, i)) {
        const cost = this.zhaofuCost(i);
        if (p.cash >= cost) {
          this.cash(who, -cost);
          this.cash(o, cost);
          s.owner[i] = who;
          delete s.sealed[i];
          bought = `，又付给${s.players[o].name} ${cost} 两把地强买了下来`;
        }
      }
      if (flag) this.event(who, '招安', `${p.name}说动${BOARD[i].name}一带的绿林人马受了招安（绿林 -${need}），这块无主之地归顺宋廷，归了宋区${bought}。`);
      else this.event(who, song ? '宋廷招抚' : '金营招抚', `${p.name}花了 ${ZHAOFU_COST} 点${song ? '宋廷' : '金国'}声望，请${song ? '宋廷' : '金营'}派官来管${BOARD[i].name}，这块无主之地归了${song ? '宋区' : '金区'}${bought}。`);
      return;
    }
    if (key === 'loot' || key === 'sloot') {
      this.doLoot(who, key, i);
    } else if (key === 'sbuild') {
      if (s.owner[i] !== who || s.level[i] >= MAX_LEVEL) return;
      this.repFx(who, 'gov', -JIN_BUILD_COST);
      s.level[i]++;
      this.event(who, '朝廷帮盖楼', `${p.name}请朝廷拨来工匠，在${BOARD[i].name}白盖起${levelName(i, s.level[i])}，一文没花。`);
      if (s.level[i] === 3 || s.level[i] === 5) this.repFx(who, 'shang', 1);
    } else if (key === 'sofficial') {
      this.repFx(who, 'gov', -JIN_OFFICIAL_COST);
      s.songOfficial = { who, until: s.round + JIN_OFFICIAL_MONTHS - 1 };
      this.event(who, '宋廷封官', `${p.name}在${BOARD[i].name}受了朝廷的官，${JIN_OFFICIAL_MONTHS} 个月里别家在宋区交的过路银，他抽一成。`);
    } else if (key.startsWith('slure:')) {
      const k = Number(key.slice(6)), o = s.owner[k];
      if (lotZone(s, k) !== 'jin' || this.frontAt(k) >= 0) return;
      this.repFx(who, 'gov', -JIN_LURE_COST);
      this.repFx(who, 'jin', -2);
      const f = this.newFront([k], 'song', 'song', `${p.name}请宋军北伐`);
      this.warAdd(f, 'song', JIN_LURE_PTS, who);
      (s.fronts ??= []).push(f);
      this.event(who, '请宋军北伐', `${p.name}上书请战，宋军越过边境来打${o === null ? '' : `${s.players[o].name}的`}${BOARD[k].name}，要打 ${f.left} 个月（宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
    } else if (key === 'build') {
      if (s.owner[i] !== who || s.level[i] >= MAX_LEVEL) return;
      this.repFx(who, 'jin', -JIN_BUILD_COST);
      s.level[i]++;
      this.event(who, '金人帮盖楼', `${p.name}请金营派来工匠，在${BOARD[i].name}白盖起${levelName(i, s.level[i])}，一文没花。`);
      if (s.level[i] === 3 || s.level[i] === 5) this.repFx(who, 'shang', 1);
    } else if (key === 'official') {
      this.repFx(who, 'jin', -JIN_OFFICIAL_COST);
      s.official = { who, until: s.round + JIN_OFFICIAL_MONTHS - 1 };
      this.event(who, '金营封官', `${p.name}在${BOARD[i].name}受了金人的官，${JIN_OFFICIAL_MONTHS} 个月里别家在金区交的过路银，他抽一成。`);
    } else if (key.startsWith('lure:')) {
      const k = Number(key.slice(5)), o = s.owner[k];
      if (lotZone(s, k) !== 'song' || this.frontAt(k) >= 0) return;
      this.repFx(who, 'jin', -JIN_LURE_COST);
      this.repFx(who, 'gov', -2);
      const f = this.newFront([k], 'jin', 'jin', `${p.name}引金兵来攻`);
      this.warAdd(f, 'jin', JIN_LURE_PTS, who);
      f.mJin = 0;
      (s.fronts ??= []).push(f);
      this.event(who, '引金兵来攻', `${p.name}给金营递了消息，金兵越过边境来打${o === null ? '' : `${s.players[o].name}的`}${BOARD[k].name}，要打 ${f.left} 个月（宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
    }
  },
  ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
    const s = this.s;
    if (key === 'no') return 0;
    if (key === 'sink' || key === 'jsink') {
      // 看性格和局势挑凿哪边的船，跟上阵选边一样
      const z = zoneOf(s, p.pos);
      const heart = (WAR_HEART[p.hero] ?? 0) * WAR_HEART_PT + (s.bar ?? 0) * WAR_TREND_PT + (z === 'song' ? WAR_ZONE_PT : z === 'jin' ? -WAR_ZONE_PT : 0);
      return this.inf(SINK_PAY) + 15 + (key === 'sink' ? heart : -heart);
    }
    if (key.startsWith('z')) {
      const i = pr.ref!, o = s.owner[i], song = key.startsWith('zsong');
      const left = Math.max(0, lastRound(s) - s.round), others = s.players.filter((q, k) => k !== who && !q.out).length;
      const flow = (left * others * this.rent(i)) / 28;
      const cost = key.startsWith('zsongL') ? this.repValue(who, 'lulin', -SONGJIANG_ZHAOFU) : this.repValue(who, song ? 'gov' : 'jin', -ZHAOFU_COST);
      if (key.endsWith(':buy')) {
        const c = this.zhaofuCost(i);
        if (p.cash - c < 300) return -1000;
        return flow - (c - (BOARD[i].price ?? 0)) + (this.completesGroup(who, i) ? 250 : 0) + cost;
      }
      if (o === who) return flow + cost;
      if (o === null) return 20 + cost;
      return -50 + cost;
    }
    if (key === 'loot' || key === 'sloot') return this.lootValue(who, key, pr.ref!);
    if (key === 'build' || key === 'sbuild') return this.buildCost(pr.ref!, who) * 1.2 + this.repValue(who, key === 'sbuild' ? 'gov' : 'jin', -JIN_BUILD_COST);
    if (key === 'official' || key === 'sofficial') {
      // 估一估：别家在那一区停下的机会 × 过路银一成
      const zz = key === 'official' ? 'jin' : 'song', rf = key === 'official' ? 'jin' : 'gov';
      const lots = BOARD.filter((t, i) => t.price && lotZone(s, i) === zz && s.owner[i] !== null && s.owner[i] !== who).length;
      return lots * 12 * JIN_OFFICIAL_MONTHS * JIN_OFFICIAL_CUT * (s.players.length - 1) / 2 + this.repValue(who, rf, -JIN_OFFICIAL_COST);
    }
    const song = key.startsWith('slure:');
    const k = Number(key.slice(song ? 6 : 5)), o = s.owner[k]!;
    const foe = this.ranking()[0] === o ? 2 : 1;
    return (this.lotWorth(k) * 0.15 + 30) * foe + this.repValue(who, song ? 'gov' : 'jin', -JIN_LURE_COST) + this.repValue(who, song ? 'jin' : 'gov', -2);
  },
  target(this: Fuweng, pr: Prompt, key: string) {
    if (key === 'loot' || key === 'sloot') { const o = this.s.owner[pr.ref!]; return o === null ? null : { who: o }; }
    if (!key.startsWith('lure:') && !key.startsWith('slure:')) return null;
    const o = this.s.owner[Number(key.slice(key.startsWith('s') ? 6 : 5))];
    return o === null ? null : { who: o };
  },
};
