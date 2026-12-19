// 水浒大富翁·满江红（§15.43）：好汉在战役里出手——捐钱、比武、带路、献粮，各家的帮宋帮金本事（花荣放箭、林冲操练、
// 鲁智深募化、宋江呼保义……），追赶折扣，电脑选边的心向和局势。战役本身（开打、每月、结算）在 war.ts。
import { BOARD } from './board.ts';
import type { GameState } from './types.ts';
import type { Fuweng } from './game.ts';
import { HERO_POWER, type HeroId } from './heroes.ts';
import type { Player, Prompt, PromptRule, StepResult } from './types.ts';
import { BAR_MAX, BAR_START, barText, type Front, frontText, JIN_KEEP, LULIN_KEEP, pts } from './war.ts';
import { inJk, inStale, JK_PHASES, JK_START, lotZone, zoneOf } from './zones.ts';
import { jinPrompt } from './war-rep.ts';

/** 好汉每出 1 点战功，战力条往那边走多少（负责人 2026-12-11：好汉做的事都推战力条） */
export const BAR_PER_PT = 0.1;
/** 前期在战区真去打（比武、带路）的每点战功补 / 砍这处多少个月的血 */
export const HP_PER_PT = 0.25;
/** 精忠报国（负责人 2026-12-12：铁杆帮宋的拿到战功时给些好处）：整局没帮过金、累计宋战功 LOYAL_PTS 以上，
 *  捐钱打 LOYAL_DONATE 折，比武 +1 */
export const LOYAL_PTS = 4, LOYAL_DONATE = 0.7;
/** 停在战区或前后几格以内能出手 */
export const FRONT_NEAR = 2;
/** 帮宋好汉的实利（负责人 2026-12-12）：花荣城头放箭能打几格外的战役、斩金将另赏多少；林冲操练禁军的战功、饷银；宋江呼保义分给同场帮宋的人每人多少 */
export const ARROW_WAR_RANGE = 5, ARROW_WAR_PAY = 150, DRILL_PTS = 2, DRILL_PAY = 150;
/** 宋江呼保义：每次一笔宋廷赏银，宋江和同场帮过宋的别家平分（负责人 2026-12-13：原来别家每人固定 30、宋江没有） */
export const SONGJIANG_POT = 70;
/** 宋江捐钱由富户摊派的份额（负责人 2026-12-13 从一半改三成） */
export const SJ_SHARE = 0.3;
/** 柴进「柴大官人」（负责人 2026-12-13）：帮哪边都行，捐钱、献粮打折 */
export const CHAIJIN_WAR = 0.5;
/** 商帮 +2 以上：捐钱、献粮八折（负责人 2026-12-14） */
export const SHANG_WAR_REP = 2, SHANG_WAR = 0.8;
/** 军需所（满江红）：路过或停在这几座城时，宋军军需所（还在宋区时）可以捐钱抗金，金营粮台（已归金时）可以献粮（负责人 2026-12-12） */
export const SONG_DEPOTS = ['大名府', '东京', '江州'], JIN_DEPOTS = ['蓟州', '沧州'];
export const WAR_DEPOTS = [...SONG_DEPOTS, ...JIN_DEPOTS];

/** 这一边现在的军需所（负责人 2026-12-14：两边都至少一个）：上面五座城归谁就是谁的；
 *  一座都没有时，满江红第 DEPOT_FILL_AFTER 回合以后才用那一区最值钱的州县当临时军需所（负责人 2026-12-14） */
export const DEPOT_FILL_AFTER = 12;
export function depotsOf(s: GameState, side: 'song' | 'jin'): number[] {
  const own = BOARD.map((_, i) => i).filter((i) => WAR_DEPOTS.includes(BOARD[i].name) && lotZone(s, i) === side);
  if (own.length || s.round - JK_START < DEPOT_FILL_AFTER) return own;
  const towns = BOARD.map((_, i) => i).filter((i) => BOARD[i].kind === 'town' && lotZone(s, i) === side)
    .sort((a, b) => (BOARD[b].price ?? 0) - (BOARD[a].price ?? 0) || a - b);
  return towns.slice(0, 1);
}
/** 出手（银两跟着物价）：捐钱宋 +1；比武赢了宋 +2、得赏，输了金 +1、丢钱；带路金 +2、得赏；献粮金 +1 */
export const WAR_DONATE = 250, WAR_GUIDE = 90, WAR_GRAIN = 75;
/** 拉锯战里捐钱、献粮同价（负责人 2026-12-14：拉锯战两边一样） */
export const STALE_GIVE = 50;
/**
 * 告急（负责人 2026-12-14：原来四套落后追赶合成一条，门槛提高）：这一边满足任一条就算告急——
 * 这一场战功落后 URGENT_GAP 点以上；全图能买的地比对方少 MAP_GAP 块以上；拉锯战里战力条偏对方 URGENT_BAR 以上。
 * 告急的一边：捐钱 / 献粮八折（URGENT_PRICE），比武 +1「告急」，每次出手战功多 1 点；带路另外赏银多 GUIDE_CATCH_PAY、金国多 1。
 */
export const URGENT_GAP = 4, URGENT_BAR = 5, URGENT_PRICE = 0.8;
export const GUIDE_CATCH_PAY = 0.3;
/** 这一场里 side 落后对方几点 */
export function behind(f: Front, side: 'song' | 'jin'): number {
  return side === 'song' ? f.jin - f.song : f.song - f.jin;
}
/** 停在正在打仗的格子上金宋都不帮，强征军费：身家的 2%（负责人 2026-12-12） */
export const WAR_TAX_PCT = 0.02;
/**
 * 好汉的心向（负责人 2026-12-11：选边除了利益还看性格）：正数向宋，负数投机。电脑估值时帮宋的选项每点 +WAR_HEART_PT、帮金的每点 -WAR_HEART_PT。
 * 推测（照小说性格定）：宋江一心招安报国，只能帮宋（真人也一样，没有带路、献粮）；武松、林冲、鲁智深、李逵、花荣恨金兵；阮氏三雄、戴宗偏宋；
 * 吴用、柴进（后周柴家子孙）看利害；时迁只认钱。
 */
export const WAR_HEART: Partial<Record<HeroId, number>> = {
  songjiang: 3, wusong: 1, linchong: 1, luzhishen: 1, likui: 1, huarong: 1, ruan: 0, daizong: 0, wuyong: 0, chaijin: 0, shiqian: -1, yangzhi: 1,
};
export const WAR_HEART_PT = 60;
/**
 * 看局势（负责人 2026-12-12：不要都帮宋，更多人看情况站边）：电脑估值时战力条每偏一点，向强的那边 +WAR_TREND_PT；
 * 人在金区帮金、在宋区帮宋各 +WAR_ZONE_PT（就近靠拢）。
 */
export const WAR_TREND_PT = 8, WAR_ZONE_PT = 25;
/** 鲁智深募化：同一家几个月内只化一次 */
export const ALMS_GAP = 12;
/** 只能帮宋的好汉 */
export const SONG_ONLY: HeroId[] = ['songjiang'];

/** 抗金比武：金兵兵力（第一、二、三段；负责人 2026-12-13：第 120 轮以前 +2，以后 +1） */
export const JIN_ARMY = [0, 2, 1, 1];
export const WAR_FIGHT_WIN = 60, WAR_FIGHT_LOSS = 150;


export const helpMethods = {
  /** 精忠报国：整局没帮过金、累计宋战功够了 */
  loyal(this: Fuweng, who: number): boolean {
    const p = this.s.players[who], w = p.warPts;
    return !!w && !p.jinAid && w[1] === 0 && w[0] >= LOYAL_PTS;
  },

  /** 劫纲里帮了金（劫宋纲、押金纲、帮护金纲）：记下，从此不能精忠报国 */
  markJinAid(this: Fuweng, who: number, what: string): void {
    const p = this.s.players[who];
    if (p.jinAid || !inJk(this.s)) return;
    const was = this.loyal(who);
    p.jinAid = true;
    if (was) this.event(who, '晚节不保', `${p.name}${what}，帮了金人，从此算不得精忠报国。`);
  },

  /** 好汉出的力：推战力条；捐钱、献粮（at 不给）平分给所有在打的战役，真去打的（at）全归那一场（负责人 2026-12-11） */
  heroWar(this: Fuweng, side: 'song' | 'jin', n: number, who: number, at?: Front): string {
    const s = this.s, fs = at ? [at] : s.fronts ?? [];
    for (const f of fs) {
      this.warAdd(f, side, n / fs.length, who);
      // 前期真去打的：每点战功补 / 砍这处的血 HP_PER_PT 个月，补不过开战时的血（负责人 2026-12-11：战区像一条血槽）
      if (at && !inStale(s) && f.att === 'jin') f.left = Math.max(0, Math.min(f.len ?? f.left, f.left + (side === 'song' ? 1 : -1) * n * HP_PER_PT));
    }
    if (side === 'song' && n > 0 && s.players[who]?.hero === 'songjiang') this.huBaoyi(who, fs);
    const where = at ? '' : fs.length > 1 ? `，平分给 ${fs.length} 场战役各 ${pts(n / fs.length)}` : '';
    // 沦陷战里宋的战功不推战力条，只有金的推（负责人 2026-12-13）
    if (side === 'song' && !inStale(s)) return `宋战功 +${n}${where}`;
    const old = s.bar ?? BAR_START;
    s.bar = Math.max(-BAR_MAX, Math.min(BAR_MAX, old + (side === 'song' ? 1 : -1) * n * BAR_PER_PT));
    return `${side === 'song' ? '宋' : '金'}战功 +${n}${where}，战力条往${side === 'song' ? '宋' : '金'}那边走了 ${pts(Math.abs(s.bar - old))}（${barText(s.bar)}）`;
  },

  /** 宋江呼保义（负责人 2026-12-12、12-13）：宋江帮宋得战功时，一笔宋廷赏银 SONGJIANG_POT 由宋江（两份）和同场帮过宋的别家（各一份）分，宋江宋廷 +1 */
  huBaoyi(this: Fuweng, who: number, fs: Front[]): void {
    const P = this.s.players;
    const got = [...new Set(fs.flatMap((f) => Object.entries(f.credit).filter(([k, c]) => +k !== who && c[0] > 0 && !P[+k].out).map(([k]) => +k)))];
    // 宋江自己拿两份（负责人 2026-12-13）
    const n = Math.round(this.inf(SONGJIANG_POT) / (got.length + 2) / 5) * 5;
    if (got.length) {
      this.event(who, '呼保义', `${P[who].name}在前线振臂一呼，四方好汉都来相投。宋廷赏银 ${this.inf(SONGJIANG_POT)} 两，${P[who].name}和同场帮过宋的${got.map((k) => P[k].name).join('、')}分，${P[who].name}拿两份 ${2 * n} 两，别人每人 ${n} 两；${P[who].name}宋廷 +1。`);
      for (const k of got) this.cash(k, n);
    } else this.log(`${P[who].name}在前线振臂一呼，宋廷赏银 ${2 * n} 两、宋廷 +1（呼保义）。`, who);
    this.cash(who, 2 * n);
    this.repFx(who, 'gov', 1);
  },

  /** 鲁智深募化军粮：最有钱、钱够的别家（没有就是 null；不是鲁智深就是自己） */
  almsFrom(this: Fuweng, who: number, n: number): number | null {
    const P = this.s.players;
    if (P[who].hero !== 'luzhishen') return who;
    // 每场战役只化一次缘（看最吃紧的那场；化过就自己掏钱）
    const t = this.warTarget(who);
    if (t?.f.alms?.includes(who)) return P[who].cash >= n ? who : null;
    // 同一家 ALMS_GAP 个月内只化一次（负责人 2026-12-12）
    const rich = P.map((q, k) => k).filter((k) => k !== who && !P[k].out && P[k].cash >= n && (P[k].almsAt ?? -99) + ALMS_GAP <= this.s.round).sort((a, b) => P[b].cash - P[a].cash)[0];
    return rich ?? (P[who].cash >= n ? who : null);
  },

  /** 宋江替天行道（负责人 2026-12-13）：宋江捐钱抗金，一半由其他好汉里身家前一半的人平摊。返回 [宋江自己出, 摊派的人, 每人出] */
  sjDonate(this: Fuweng, who: number, n: number): [number, number[], number] {
    const P = this.s.players;
    if (P[who].hero !== 'songjiang') return [n, [], 0];
    const others = P.map((q, k) => k).filter((k) => k !== who && !P[k].out).sort((a, b) => this.worth(b) - this.worth(a));
    const top = others.slice(0, Math.ceil(others.length / 2));
    if (!top.length) return [n, [], 0];
    const each = Math.round(n * SJ_SHARE / top.length / 5) * 5;
    return [n - each * top.length, top, each];
  },

  /** 林冲能不能在这场战役操练禁军（每场一次） */
  canDrill(this: Fuweng, who: number, f: Front): boolean {
    return this.s.players[who].hero === 'linchong' && !f.drill?.includes(who);
  },

  /** 停在第 i 格能帮的战役：在战区里，或前后 FRONT_NEAR 格以内（最近的那场） */
  frontNear(this: Fuweng, i: number, range = FRONT_NEAR): Front | null {
    const s = this.s, n = BOARD.length;
    for (let d = 0; d <= range; d++) for (const k of d ? [(i + d) % n, (i - d + n) % n] : [i]) {
      const f = s.fronts?.find((x) => x.tiles.includes(k));
      if (f) return f;
    }
    return null;
  },

  /** 停在这里能帮哪场战役：战区附近什么都能做；不在附近时（负责人 2026-12-11）
   *  宋区的州县能捐钱给宋军最吃紧的那场，金区的格子能献粮给金兵最吃紧的那场 */
  warTarget(this: Fuweng, who: number): { f: Front; remote: 'song' | 'jin' | null; depot?: number; arrow?: boolean } | null {
    const s = this.s, p = s.players[who];
    if (!inJk(s) || p.jail || !s.fronts?.length) return null;
    const f = this.frontNear(p.pos);
    if (f) return { f, remote: null };
    // 花荣城头放箭（负责人 2026-12-12）：战区前后 ARROW_WAR_RANGE 格内也能抗金比武
    const af = p.hero === 'huarong' ? this.frontNear(p.pos, ARROW_WAR_RANGE) : null;
    if (af) return { f: af, remote: null, arrow: true };
    // 远程捐钱 / 献粮只在路过或停在军需所时问（负责人 2026-12-12：原来停在哪块宋区都问，太频繁）
    const dep = who === s.turn ? this.passedDepots : [];
    const worst = (side: 'song' | 'jin') => [...s.fronts!].sort((a, b) =>
      (side === 'song' ? (b.jin - b.song) - (a.jin - a.song) : (b.song - b.jin) - (a.song - a.jin)) || a.left - b.left)[0];
    const sdep = depotsOf(s, 'song'), jdep = depotsOf(s, 'jin');
    const sd = dep.find((i) => sdep.includes(i));
    if (sd !== undefined) return { f: worst('song'), remote: 'song', depot: sd };
    const jd = dep.find((i) => jdep.includes(i));
    if (jd !== undefined && !SONG_ONLY.includes(p.hero)) return { f: worst('jin'), remote: 'jin', depot: jd };
    return null;
  },

  /** 停在这里能做的出手选项（§15.43） */
  warOptions(this: Fuweng, who: number): { key: string; label: string }[] {
    const s = this.s, p = s.players[who];
    const t = this.warTarget(who);
    if (!t) return [];
    const out: { key: string; label: string }[] = [];
    const dc = this.warCost(t.f, 'donate', who), gc = this.warCost(t.f, 'grain', who), cut = (side: 'song' | 'jin') => (this.urgent(side, t.f) ? `，${side === 'song' ? '宋军' : '金兵'}告急八折` : '');
    const alms = this.almsFrom(who, dc);
    // 告急的一边多一个倾囊加倍（两倍钱、两倍战功和声望），照常捐一份也还在（负责人 2026-12-14：先简化成只剩加倍，又要求两个都留）
    const dbl = (side: 'song' | 'jin') => this.urgent(side, t.f);
    if (t.remote === 'song' && alms !== null && alms !== who) out.push({ key: 'donate', label: `募化军粮（${s.players[alms].name}出 ${dc} 两，他商帮 +1；宋战功 +${1 + this.urgentPt('song', t.f)}，宋廷 +1、金国 -1）` });
    else if (t.remote === 'song' && p.cash >= this.sjDonate(who, dc)[0]) out.push({ key: 'donate', label: `捐钱抗金（${this.sjDonate(who, dc)[1].length ? `${dc} 两，你出 ${this.sjDonate(who, dc)[0]} 两，其余由富户摊派` : `${dc} 两`}${cut('song')}${this.loyal(who) ? '，精忠报国七折' : ''}${p.hero === 'chaijin' ? '，柴大官人五折' : ''}${p.rep.shang >= SHANG_WAR_REP ? '，商帮八折' : ''}，宋战功 +${1 + this.urgentPt('song', t.f)}，宋廷 +1、金国 -1）` });
    if (t.remote === 'song' && (alms === null || alms === who) && dbl('song') && p.cash >= this.sjDonate(who, 2 * dc)[0]) out.push({ key: 'donate2', label: `倾囊抗金（加倍：${2 * dc} 两${this.sjDonate(who, 2 * dc)[1].length ? `，你出 ${this.sjDonate(who, 2 * dc)[0]} 两` : ''}，宋战功 +${2 * (1 + this.urgentPt('song', t.f))}，宋廷 +2、金国 -2）` });
    if (t.remote === 'song' && this.canDrill(who, t.f)) out.push({ key: 'drill', label: `操练禁军（不花钱，宋战功 +${DRILL_PTS}，宋廷发饷 ${this.inf(DRILL_PAY)} 两；每场战役一次）` });
    if (t.remote === 'jin' && p.cash >= gc) out.push({ key: 'grain', label: `献粮给金营（${gc} 两${cut('jin')}${p.hero === 'chaijin' ? '，柴大官人五折' : ''}${p.rep.shang >= SHANG_WAR_REP ? '，商帮八折' : ''}，金战功 +${1 + this.urgentPt('jin', t.f)}，金国 +1、宋廷 -1）` });
    if (t.remote === 'jin' && dbl('jin') && p.cash >= 2 * gc) out.push({ key: 'grain2', label: `倾囊献粮（加倍：${2 * gc} 两，金战功 +${2 * (1 + this.urgentPt('jin', t.f))}，金国 +2、宋廷 -2）` });
    if (t.remote) return out;
    out.push({ key: 'fight', label: `${t.arrow ? '城头放箭，' : ''}抗金比武（约 ${Math.round(this.warOdds(who) * 100)}% 赢；赢了宋战功 +${2 + this.urgentPt('song', t.f)}、得 ${this.inf(WAR_FIGHT_WIN) + (p.hero === 'huarong' ? this.inf(ARROW_WAR_PAY) : 0)} 两，输了金战功 +1${this.fightLoss(who) ? `、丢 ${this.fightLoss(who)} 两` : '、不丢钱'}）` });
    if (SONG_ONLY.includes(p.hero)) return out;
    // 拉锯战里两边都靠比武攒战功，不再带路（负责人 2026-12-13）；花荣远处放箭也能助金（负责人 2026-12-14：远程比武、百发百中宋金都可用）
    if (inStale(s)) {
      out.push({ key: 'jfight', label: `${t.arrow ? '远处放箭，' : ''}助金比武（约 ${Math.round(this.warOdds(who, 'jin') * 100)}% 赢；赢了金战功 +${2 + this.urgentPt('jin', t.f)}、金人赏 ${this.inf(WAR_FIGHT_WIN) + (p.hero === 'huarong' ? this.inf(ARROW_WAR_PAY) : 0)} 两，输了宋战功 +1${this.fightLoss(who) ? `、丢 ${this.fightLoss(who)} 两` : '，不丢钱'}）` });
      return out;
    }
    if (t.arrow) return out;
    out.push({ key: 'guide', label: `给金兵带路（金战功 +${this.guidePts(t.f)}${this.urgent('jin', t.f) ? '，金兵告急：战功、金国各多 1，赏银多三成' : ''}，得 ${this.guidePay(t.f)} 两，金国 +${this.guideRep(t.f)}、宋廷 -2）` });
    return out;
  },

  /** 抗金比武：自己一颗骰子 + 本事 + 绿林 +2 义军接应 + 醉意，对金兵一颗骰子 + 兵力；平手算金兵赢 */
  warBonus(this: Fuweng, who: number): { add: number; parts: string[] } {
    const p = this.s.players[who], parts: string[] = [];
    let add = 0;
    const put = (name: string, n: number) => { if (n) { add += n; parts.push(`${name} +${n}`); } };
    put('本事', HERO_POWER[p.hero] ?? 0);
    // 负责人 2026-12-14：拉锯战两边一样——绿林 +2 以上抗金、助金比武都 +1
    put('义军接应', p.rep.lulin >= 2 ? 1 : 0);
    // 负责人 2026-12-11：鲁智深、武松抗金比武额外 +1
    put('花和尚抗金', p.hero === 'luzhishen' ? 1 : 0);
    put('行者抗金', p.hero === 'wusong' ? 1 : 0);
    put('醉意', p.drunk?.n ?? 0);
    put('好汉助拳', p.fist ?? 0);
    const t = this.warTarget(who);
    put('宋军告急', this.urgent('song', t?.f) ? 1 : 0);
    put('精忠报国', this.loyal(who) ? 1 : 0);
    return { add, parts };
  },
  /** 告急（见 URGENT_GAP）：f 是眼下这一场；不给 f 只看全图和战力条。沦陷战里金强是史实，战力条只在拉锯战里算 */
  urgent(this: Fuweng, side: 'song' | 'jin', f?: Front | null): boolean {
    if (!inJk(this.s)) return false;
    const b = this.s.bar ?? BAR_START;
    return (!!f && behind(f, side) >= URGENT_GAP) || this.mapBehind(side) > 0 || (inStale(this.s) && (side === 'song' ? b <= -URGENT_BAR : b >= URGENT_BAR));
  },
  /** 告急的一边每次出手战功多 1 点 */
  urgentPt(this: Fuweng, side: 'song' | 'jin', f?: Front | null): number {
    return this.urgent(side, f) ? 1 : 0;
  },
  /** 某一边落后很多（江湖奇遇用）：整体告急，不看某一场 */
  behindSide(this: Fuweng, side: 'song' | 'jin'): boolean {
    return this.urgent(side);
  },
  /** 拉锯战助金比武（负责人 2026-12-13）：自己一颗骰子 + 本事 + 金国 +2 金营接应 + 醉意 + 金这边落后「前线告急」，对宋军一颗骰子 + 兵力 */
  jinBonus(this: Fuweng, who: number): { add: number; parts: string[] } {
    const p = this.s.players[who], parts: string[] = [];
    let add = 0;
    const put = (name: string, n: number) => { if (n) { add += n; parts.push(`${name} +${n}`); } };
    put('本事', HERO_POWER[p.hero] ?? 0);
    put('金营接应', p.rep.jin >= 2 ? 1 : 0);
    put('绿林助阵', p.rep.lulin >= 2 && inStale(this.s) ? 1 : 0);
    put('醉意', p.drunk?.n ?? 0);
    put('好汉助拳', p.fist ?? 0);
    const t = this.warTarget(who);
    put('金兵告急', this.urgent('jin', t?.f) ? 1 : 0);
    return { add, parts };
  },
  /** 抗金比武输了丢多少：花荣城头放箭，输了退得回来，不丢钱（负责人 2026-12-12） */
  fightLoss(this: Fuweng, who: number): number {
    return this.s.players[who].hero === 'huarong' ? 0 : this.inf(WAR_FIGHT_LOSS);
  },
  /** 捐钱 / 献粮的价钱：那边告急八折 */
  warCost(this: Fuweng, f: Front, key: 'donate' | 'grain', who?: number): number {
    const side = key === 'donate' ? 'song' : 'jin';
    let k = this.urgent(side, f) ? URGENT_PRICE : 1;
    if (key === 'donate' && who !== undefined && this.loyal(who)) k *= LOYAL_DONATE;
    if (who !== undefined && this.s.players[who].hero === 'chaijin') k *= CHAIJIN_WAR;
    // 负责人 2026-12-14：商帮 +2 以上捐钱、献粮八折（商帮在满江红里也有战时用处）
    if (who !== undefined && this.s.players[who].rep.shang >= SHANG_WAR_REP) k *= SHANG_WAR;
    const n = this.inf(inStale(this.s) ? STALE_GIVE : key === 'donate' ? WAR_DONATE : WAR_GRAIN);
    return k === 1 ? n : Math.round((n * k) / 5) * 5;
  },
  guidePts(this: Fuweng, f: Front): number {
    return 2 + this.urgentPt('jin', f);
  },
  /** 带路得的赏银、金国声望：金兵告急时赏银多 GUIDE_CATCH_PAY、金国另 +1（负责人 2026-12-14） */
  guidePay(this: Fuweng, f: Front): number {
    return this.urgent('jin', f) ? Math.round((this.inf(WAR_GUIDE) * (1 + GUIDE_CATCH_PAY)) / 5) * 5 : this.inf(WAR_GUIDE);
  },
  guideRep(this: Fuweng, f: Front): number {
    return this.urgent('jin', f) ? 3 : 2;
  },
  warArmy(this: Fuweng): number {
    return JIN_ARMY[Math.max(1, Math.min(3, JK_PHASES.filter((r) => this.s.round >= r).length))];
  },
  warOdds(this: Fuweng, who: number, side: 'song' | 'jin' = 'song'): number {
    const d = (side === 'song' ? this.warBonus(who) : this.jinBonus(who)).add - this.warArmy(), two = this.s.players[who].hero === 'huarong';
    let w = 0, n = 0;
    for (let a = 1; a <= 6; a++) for (let a2 = 1; a2 <= (two ? 6 : 1); a2++) for (let b = 1; b <= 6; b++) {
      n++;
      if (Math.max(a, two ? a2 : 0) + d > b) w++;
    }
    return w / n;
  },

  /** 停下第 17 步：帮宋还是帮金 */
  offerWar(this: Fuweng, who: number): StepResult {
    const opts = this.warOptions(who);
    this.s.warMenu = undefined;
    if (!opts.length) return 'go';
    const s = this.s, { f, remote, depot } = this.warTarget(who)!;
    this.passedDepots = [];
    // 花声望的几样也放进这个选单，第 19 步就不再问（负责人 2026-12-14）
    const jm = this.jinMenu(who);
    if (jm) s.warMenu = who;
    const at = depot !== undefined ? BOARD[depot].name : '';
    const far = remote === 'song' ? `路过${at}的宋军军需所，可以捐钱给宋军最吃紧的这一场。` : remote === 'jin' ? `路过${at}的金营粮台，可以给金兵最吃紧的这一场送粮。` : '';
    return this.ask({
      kind: 'war', who, ref: f.tiles[0], title: remote === 'song' ? '捐钱抗金' : remote === 'jin' ? '献粮金营' : '帮宋还是帮金',
      text: `${far}${frontText(f)}战力条${barText(s.bar ?? BAR_START)}。${this.mapNote()}${jm ? `\n${jm.text}` : ''}`,
      options: [...opts, ...(jm?.opts ?? []), { key: 'no', label: this.warTax(who) ? `都不做（强征军费 ${this.warTax(who)} 两）` : '不管' }],
    });
  },

  /** 停在正在打仗的格子上金宋都不帮要交的军费（不在战区的远处出手不收；地主停在自家的地上可以跳过，不收） */
  warTax(this: Fuweng, who: number): number {
    const i = this.s.players[who].pos;
    if (this.frontAt(i) < 0 || this.s.owner[i] === who) return 0;
    return Math.max(0, Math.round((this.worth(who) * WAR_TAX_PCT) / 5) * 5);
  },

};

/** 帮宋帮金选单里自己的几项；别的（封官、引兵、招抚……）交给金营 / 宋营那一问去办 */
const WAR_KEYS = ['no', 'donate', 'donate2', 'grain', 'grain2', 'drill', 'fight', 'jfight', 'guide'];
const asJin = (g: Fuweng, pr: Prompt, who: number): Prompt => ({ ...pr, kind: 'jin', ref: g.s.players[who].pos });

export const warPrompt: PromptRule = {
  choose(this: Fuweng, key: string, pr: Prompt, who: number) {
    if (!WAR_KEYS.includes(key)) return jinPrompt.choose.call(this, key, asJin(this, pr, who), who, this.s.turn);
    const s = this.s, p = s.players[who], i = pr.ref!, f = s.fronts?.[this.frontAt(i)];
    if (!f) return;
    if (key === 'no') {
      const n = this.warTax(who);
      if (n > 0) {
        this.charge(who, n, null, 0);
        this.event(who, '强征军费', `${p.name}在${BOARD[p.pos].name}金宋都不帮，被两边的兵丁强征军费 ${n} 两（身家的 ${WAR_TAX_PCT * 100}%）。`);
      }
      return;
    }
    const names = f.tiles.map((k) => BOARD[k].name).join('、');
    if (key === 'donate2') {
      // 告急的一边加倍：两倍的钱（八折价）、两倍声望、两倍战功
      const n = 2 * this.warCost(f, 'donate', who), [own, top, each] = this.sjDonate(who, n);
      this.charge(who, own, null, 0);
      for (const k of top) this.charge(k, each, null, 0);
      const how = this.heroWar('song', 2 * (1 + this.urgentPt('song', f)), who);
      this.event(who, '倾囊抗金', `${p.name}见宋军告急，加倍捐了 ${n} 两${top.length ? `（自己出 ${own} 两，${top.map((k) => s.players[k].name).join('、')}每家摊 ${each} 两）` : ''}给前线，${how}。`);
      this.repFx(who, 'gov', 2);
      this.repFx(who, 'jin', -2);
      return;
    }
    if (key === 'grain2') {
      const n = 2 * this.warCost(f, 'grain', who);
      this.charge(who, n, null, 0);
      const how = this.heroWar('jin', 2 * (1 + this.urgentPt('jin', f)), who);
      this.event(who, '倾囊献粮', `${p.name}见金兵告急，加倍给金营送了 ${n} 两的粮草，${how}。`);
      this.repFx(who, 'jin', 2);
      this.repFx(who, 'gov', -2);
      return;
    }
    if (key === 'donate') {
      const n = this.warCost(f, 'donate', who), alms = this.almsFrom(who, n);
      if (alms !== null && alms !== who) {
        // 鲁智深募化军粮（负责人 2026-12-12）：钱由最有钱的那家出，那家商帮 +1，战功算鲁智深的
        const q = s.players[alms];
        for (const g of s.fronts ?? []) (g.alms ??= []).push(who);
        this.charge(alms, n, null, 0);
        q.almsAt = s.round;
        this.repFx(alms, 'shang', 1);
        const how = this.heroWar('song', 1 + this.urgentPt('song', f), who);
        this.event(who, '募化军粮', `${p.name}托着钵盂上门，硬是从${q.name}那里化来 ${n} 两给前线买粮造甲（${q.name}商帮 +1），${how}。`);
      } else {
        const [own, top, each] = this.sjDonate(who, n);
        this.charge(who, own, null, 0);
        for (const k of top) this.charge(k, each, null, 0);
        const how = this.heroWar('song', 1 + this.urgentPt('song', f), who);
        if (top.length) this.event(who, '替天行道', `${p.name}为前线筹饷 ${n} 两：自己出 ${own} 两，其余向富户摊派，${top.map((k) => s.players[k].name).join('、')}每家出 ${each} 两；${how}。`);
        else this.event(who, '捐钱抗金', `${p.name}捐了 ${n} 两给前线的官军买粮造甲，${how}。`);
      }
      this.repFx(who, 'gov', 1);
      this.repFx(who, 'jin', -1);
    } else if (key === 'drill') {
      const n = this.inf(DRILL_PAY);
      for (const g of s.fronts ?? []) (g.drill ??= []).push(who);
      this.cash(who, n);
      const how = this.heroWar('song', DRILL_PTS, who);
      this.event(who, '操练禁军', `${p.name}在${BOARD[p.pos].name}的校场操练禁军，八十万禁军教头的枪棒一传，新兵都像了样子。宋廷发饷 ${n} 两，${how}。`);
    } else if (key === 'guide') {
      const n = this.guidePay(f), r = this.guideRep(f);
      this.cash(who, n);
      const how = this.heroWar('jin', this.guidePts(f), who, f);
      this.event(who, '带路降金', `${p.name}给打${names}的金兵带路，指点宋军的虚实，金人赏了 ${n} 两${this.urgent('jin', f) ? '（金兵告急，重赏）' : ''}，${how}（这一场宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
      this.repFx(who, 'jin', r);
      this.repFx(who, 'gov', -2);
    } else if (key === 'grain') {
      const n = this.warCost(f, 'grain', who);
      this.charge(who, n, null, 0);
      const how = this.heroWar('jin', 1 + this.urgentPt('jin', f), who);
      this.event(who, '献粮金营', `${p.name}给金营送了 ${n} 两的粮草，${how}。`);
      this.repFx(who, 'jin', 1);
      this.repFx(who, 'gov', -1); // 负责人 2026-12-14：献粮也扣宋廷，跟捐钱对称
    } else if (key === 'jfight') {
      const x = this.sureShot(who, this.die()), y = this.die(), { add, parts } = this.jinBonus(who), army = this.warArmy();
      this.beats.push({
        t: 'fight', who, title: `助金 · ${names}`, atkWin: x + add > y + army,
        atk: { ids: [who], label: '助金', roll: x, power: add, parts, ...this.shotOf(who) },
        def: { ids: [], npc: '宋军', label: '宋军', roll: y, power: army, parts: [`兵力 +${army}`] },
      });
      this.shots.clear();
      p.drunk = undefined;
      p.fist = undefined;
      const how = `${p.name}掷 ${x}${parts.map((q) => `，${q}`).join('')}，共 ${x + add}；宋军掷 ${y}，兵力 +${army}，共 ${y + army}`;
      if (x + add > y + army) {
        // 花荣射落宋将也另赏（负责人 2026-12-14：拉锯战两边一样）
        const head = p.hero === 'huarong' ? this.inf(ARROW_WAR_PAY) : 0, n = this.inf(WAR_FIGHT_WIN) + head;
        this.cash(who, n);
        const got = this.heroWar('jin', 2 + this.urgentPt('jin', f), who, f);
        this.event(who, '助金', `${p.name}在${names}替金兵冲阵，${p.hero === 'huarong' ? '张弓放箭，射退一路宋军' : '杀退一路宋军'}（${how}），金人赏了 ${n} 两${head ? `（其中宋将首级 ${head} 两）` : ''}，${got}（这一场宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
        this.repFx(who, 'jin', 1);
        this.repFx(who, 'gov', -2);
      } else {
        const n = this.fightLoss(who);
        if (n) this.charge(who, n, null, 0);
        this.warAdd(f, 'song', 1);
        this.event(who, '助金失利', `${p.name}在${names}替金兵冲阵（${how}），被宋军打了回来，${n ? `丢了 ${n} 两` : '一文没丢（花荣远处放箭）'}，宋战功 +1（这一场宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
        this.repFx(who, 'gov', -1);
      }
    } else if (key === 'fight') {
      // 负责人 2026-12-12：花荣抗金比武也百发百中（掷两颗取大的）
      const x = this.sureShot(who, this.die()), y = this.die(), { add, parts } = this.warBonus(who), army = this.warArmy();
      // 跟金兵比武也用对决画面（负责人 2026-12-11）
      this.beats.push({
        t: 'fight', who, title: `抗金 · ${names}`, atkWin: x + add > y + army,
        atk: { ids: [who], label: '抗金', roll: x, power: add, parts, ...this.shotOf(who) },
        def: { ids: [], npc: '金兵', label: '金兵', roll: y, power: army, parts: [`兵力 +${army}`] },
      });
      this.shots.clear();
      p.drunk = undefined;
      p.fist = undefined;
      const how = `${p.name}掷 ${x}${parts.map((q) => `，${q}`).join('')}，共 ${x + add}；金兵掷 ${y}，兵力 +${army}，共 ${y + army}`;
      if (x + add > y + army) {
        // 花荣射杀金将，首级另赏（负责人 2026-12-12）
        const head = p.hero === 'huarong' ? this.inf(ARROW_WAR_PAY) : 0, n = this.inf(WAR_FIGHT_WIN) + head;
        this.cash(who, n);
        const got = this.heroWar('song', 2 + this.urgentPt('song', f), who, f);
        this.event(who, '抗金', `${p.name}在${names}${p.hero === 'huarong' ? '城头张弓，一箭射落金将' : '带着义军杀退一路金兵'}（${how}），得赏 ${n} 两${head ? `（其中金将首级 ${head} 两）` : ''}，${got}（这一场宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
        this.repFx(who, 'gov', 1);
        this.repFx(who, 'jin', -2);
      } else {
        const n = this.fightLoss(who);
        if (n) this.charge(who, n, null, 0);
        this.warAdd(f, 'jin', 1);
        this.event(who, '抗金失利', `${p.name}在${names}跟金兵打了一仗（${how}），败下阵来，${n ? `丢了 ${n} 两` : '退回城头，一文没丢（花荣城头放箭）'}，金战功 +1（这一场宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
        this.repFx(who, 'jin', -1);
      }
    }
  },
  ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
    if (!WAR_KEYS.includes(key)) return jinPrompt.ai!.call(this, asJin(this, pr, who), key, who, p);
    const s = this.s, f = s.fronts?.[this.frontAt(pr.ref!)];
    if (!f) return 0;
    if (key === 'no') return -this.warTax(who);
    // 自家在这场战役里的地：宋这边赢（或拖）对自己有好处；能献地保产的反过来
    const stakeOf = (g: Front) => {
      let v = 0;
      for (const i of g.tiles) if (s.owner[i] === who) {
        const keep = g.to === 'jin' ? p.rep.jin >= JIN_KEEP : g.to === 'free' ? p.rep.lulin >= LULIN_KEEP : p.rep.gov >= 0;
        v += (keep ? -1 : 1) * (40 + 30 * s.level[i]) * (g.att === 'jin' ? 1 : -1);
      }
      return v;
    };
    // 捐钱、献粮平分给所有战役；真去打、带路只管这一场
    const all = s.fronts ?? [f];
    const stake = key === 'donate' || key === 'grain' || key === 'donate2' || key === 'grain2' ? all.reduce((a, g) => a + stakeOf(g), 0) / all.length : stakeOf(f);
    const poor = (n: number) => (p.cash < n * 4 ? 3 : 1);
    // 性格：向宋的帮宋加分、帮金减分
    const zoneHere = zoneOf(s, p.pos);
    const heart = (WAR_HEART[p.hero] ?? 0) * WAR_HEART_PT + (s.bar ?? 0) * WAR_TREND_PT + (zoneHere === 'song' ? WAR_ZONE_PT : zoneHere === 'jin' ? -WAR_ZONE_PT : 0);
    const dc = this.warCost(f, 'donate', who), gc = this.warCost(f, 'grain', who), alms = this.almsFrom(who, dc);
    if (key === 'drill') return heart + this.inf(DRILL_PAY) + 40 + stake;
    if (key === 'grain2') return -heart * 1.5 - 2 * gc * poor(2 * gc) + this.repValue(who, 'jin', 2) + this.repValue(who, 'gov', -2) - stake * 1.5;
    if (key === 'donate2') { const o = this.sjDonate(who, 2 * dc)[0]; return heart * 1.5 - o * poor(o) + this.repValue(who, 'gov', 2) + this.repValue(who, 'jin', -2) + stake * 1.5; }
    if (key === 'donate' && alms !== null && alms !== who) return heart + 30 + this.repValue(who, 'gov', 1) + this.repValue(who, 'jin', -1) + stake;
    if (key === 'donate') return heart - this.sjDonate(who, dc)[0] * poor(this.sjDonate(who, dc)[0]) + this.repValue(who, 'gov', 1) + this.repValue(who, 'jin', -1) + stake;
    if (key === 'guide') return -heart + this.guidePay(f) + this.repValue(who, 'jin', this.guideRep(f)) + this.repValue(who, 'gov', -2) - stake * 2;
    if (key === 'grain') return -heart - gc * poor(gc) + this.repValue(who, 'jin', 1) + this.repValue(who, 'gov', -1) - stake;
    if (key === 'jfight') {
      const wj = this.warOdds(who, 'jin');
      return -heart + wj * (this.inf(WAR_FIGHT_WIN) + (this.s.players[who].hero === 'huarong' ? this.inf(ARROW_WAR_PAY) : 0) + this.repValue(who, 'jin', 1) + this.repValue(who, 'gov', -2) - stake * 2) - (1 - wj) * (this.fightLoss(who) - this.repValue(who, 'gov', -1) - stake);
    }
    const w = this.warOdds(who);
    return heart + w * (this.inf(WAR_FIGHT_WIN) + (p.hero === 'huarong' ? this.inf(ARROW_WAR_PAY) : 0) + this.repValue(who, 'gov', 1) + this.repValue(who, 'jin', -2) + stake * 2) - (1 - w) * (this.fightLoss(who) - this.repValue(who, 'jin', -1) + stake);
  },
  target(this: Fuweng, pr: Prompt, key: string) {
    if (WAR_KEYS.includes(key)) return null;
    return jinPrompt.target!.call(this, asJin(this, pr, pr.who), key);
  },
};
