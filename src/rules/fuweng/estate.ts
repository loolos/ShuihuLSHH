// 水浒大富翁（§15.42）：地产——买地、盖楼、过路银、课税、欠债变卖。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局；拆文件只是为了好找，规则不变。
import { BIG_INN_MULT, BOARD, CAMP_ROB_PCT, INN_TRICK_P, LEVEL_MULT, levelCost, levelName, maxLevelOf, type TileKind } from './board.ts';
import { REP_TOP } from './factions.ts';
import { RUIN_PRICE, zoneOf } from './zones.ts';
import { JIN_OFFICIAL_CUT } from './war-rep.ts';
import type { Fuweng } from './game.ts';
import { JIYU_RENT_RATE } from './songjiang.ts';
import { CHAIJIN_RATE, NO_INN, NO_TOWN, SHIQIAN_DODGE } from './heroes.ts';

/** 柴进好汉解囊：由身家前几名平摊（负责人 2026-12-09） */
export const SAVE_PAYERS = 3;

/**
 * 黄泥冈生辰纲奖池（负责人 2026-12-07：后期身家涨得太快，公家收的钱原先全堆在黄泥冈又被劫回来）：
 * 交给官府的钱只有 POT_SHARE 进奖池，其余真正收走；奖池超过 POT_ROLL 两（随物价）要掷一颗骰子，POT_NEED 点以上才劫得成，
 * 而且不管成不成都多一星通缉（官府再 -POT_WANTED）
 */
export const POT_SHARE = 0.5, POT_ROLL = 400, POT_NEED = 4, POT_WANTED = 1;
/** 传闻「方田均税」（负责人 2026-12-07）：每家按地产（地价 + 建筑花费）交 LAND_TAX_PCT，其中 LAND_TAX_POT 进黄泥冈 */
export const LAND_TAX_PCT = 0.05, LAND_TAX_POT = 0.25;
/** 岁修（负责人 2026-12-11：让钱流出去）：从第二年起每年正月，二级以上的楼按「盖楼钱（跟物价）× 级数」的 SUIXIU_PCT 交修缮钱，
 *  银子交给官府、不进黄泥冈；现银不够修的那处塌一级（不卖地凑钱）。负责人 2026-12-22：5% 太少，翻倍成 10% */
export const SUIXIU_PCT = 0.1, SUIXIU_LEVEL = 2;
/** 停在自家盖满的州县：佃户交租，收这块地过路银的 OWN_RENT_SHARE（负责人 2026-12-07） */
export const OWN_RENT_SHARE = 0.25;

/** 靖康以后各区声望够了过路银打几折（§15.43） */
export const ZONE_RENT_RATE = 0.9;
/** 满江红：地主那边声望 -4 以下、过路的 +4 以上，过路银减半（负责人 2026-12-13） */
export const FAVOR_REP = 4;
/** 满江红·无主区（负责人 2026-12-12）：山寨以外别人的地，停下的人被乱兵劫走过路银那么多，钱不归地主；绿林每 +1 少劫 15%，最少劫两成半 */
export const FREE_ROB_PER_LULIN = 0.15, FREE_ROB_MIN = 0.25;
/** 无主区地主绿林每高 1 点，从乱兵劫的钱里分到过路银的一成（负责人 2026-12-13） */
export const FREE_OWNER_CUT = 0.1;

export const estateMethods = {
  /** 某组的格子 */
  groupTiles(this: Fuweng, g: number): number[] {
    return BOARD.flatMap((t, i) => (t.kind === 'town' && t.group === g ? [i] : []));
  },

  /** 一组州县全归一家 */
  ownsGroup(this: Fuweng, who: number, g: number): boolean {
    return this.groupTiles(g).every((i) => this.s.owner[i] === who);
  },

  /** who 能不能拥有 i 这块地：不置田产的好汉（NO_TOWN）不能有州县，山寨、酒店照样能有 */
  mayOwn(this: Fuweng, who: number, i: number): boolean {
    const h = this.s.players[who].hero, k = BOARD[i]?.kind;
    return !((NO_TOWN[h] && k === 'town') || (NO_INN[h] && k === 'inn'));
  },

  countKind(this: Fuweng, who: number, kind: TileKind): number {
    return BOARD.filter((t, i) => t.kind === kind && this.s.owner[i] === who).length;
  },

  /** 能下山出人的山寨：扩成水寨（2 级）以上的才算（负责人 2026-12-10） */
  fightCamps(this: Fuweng, who: number): number {
    return BOARD.filter((t, i) => t.kind === 'camp' && this.s.owner[i] === who && this.s.level[i] >= 1).length;
  },

  /** 地产值 = 地价 + 建筑花费（方田均税按这个收） */
  estateOf(this: Fuweng, who: number): number {
    return BOARD.reduce((a, t, i) => (this.s.owner[i] === who ? a + (t.price ?? 0) + this.s.level[i] * levelCost(i) : a), 0);
  },

  /** 课税多少（秋税翻倍；官府 -4 以下画影图形，再翻倍） */
  taxOf(this: Fuweng, i: number, who?: number): number {
    who ??= this.s.turn;
    return this.inf((BOARD[i].tax ?? 0) * (this.isFest('qiushui') ? 2 : 1) * (this.s.players[who].rep.gov <= -REP_TOP ? 2 : 1));
  },

  /** 这块地正被官府查封（不收过路银） */
  isSealed(this: Fuweng, i: number): boolean {
    return (this.s.sealed?.[i] ?? 0) >= this.s.round;
  },

  /** 停在 i 要交的过路银（inn 要骰点） */
  rent(this: Fuweng, i: number, roll: number = 7): number {
    const o = this.s.owner[i];
    // 废墟不收过路银（负责人 2026-12-11）
    if (o === null || this.isSealed(i) || this.s.ruin?.[i]) return 0;
    const r = this.baseRent(i, o, roll);
    return this.s.players[o].hero === 'linchong' ? Math.round(r * 1.25) : r;
  },

  baseRent(this: Fuweng, i: number, o: number, roll: number): number {
    const t = BOARD[i];
    if (t.kind === 'town') {
      const base = Math.round(t.price! / 6);
      const lv = this.s.level[i];
      return base * LEVEL_MULT[lv] * (!lv && this.ownsGroup(o, t.group!) ? 2 : 1);
    }
    // 山寨、酒店：扩建过翻倍，跟着物价涨（负责人 2026-12-05）；酒店再扩成大酒楼 ×3，开黑店不变（负责人 2026-12-08）
    const lv = this.s.level[i];
    const ex = (t.kind === 'inn' && lv >= 2 && !this.isBlack(i) ? BIG_INN_MULT : lv ? 2 : 1) * this.priceK;
    if (t.kind === 'camp') {
      const r = Math.round(40 * 2 ** (this.countKind(o, 'camp') - 1) * (this.isFest('chongyang') ? 2 : 1) * ex);
      return this.s.players[o].hero === 'luzhishen' ? r * 2 : r;
    }
    // 商帮 -2 以下：客商绕着走，酒店过路银减半（负责人 2026-12-05）
    if (t.kind === 'inn') return Math.round(roll * (this.countKind(o, 'inn') >= 2 ? 12 : 5) * (this.isFest('yuanxiao') ? 2 : 1) * ex * (this.shangAt(o, i) <= -REP_TOP ? 0 : this.shangAt(o, i) <= -2 ? 0.5 : 1));
    return 0;
  },

  /** 这回停下要交多少过路银（不算时迁溜单这种碰运气的）：给查封、强买、劫寨的询问写「能免多少」用 */
  rentDue(this: Fuweng, who: number, i: number): number {
    const s = this.s, p = s.players[who], o = s.owner[i], t = BOARD[i];
    if (o === null || o === who || this.isSealed(i) || this.warIn(i) !== null) return 0;
    const n = this.rent(i, s.dice.reduce((a, b) => a + b, 0) || 7);
    const fr = this.freeRob(who, i);
    if (fr) return Math.ceil(n * fr);
    const cut = this.rentCut(who, i);
    return cut ? Math.ceil(n * cut.rate) : n;
  },

  /**
   * 过路银的折扣（负责人 2026-12-14 简化：原来几样各打各的折、一层层叠；现在列成一张表，只算最划算的一样）：
   * 停在别人山寨、自己绿林 +2 以上减半；地主坐牢减半；本区声望 +4 以上而地主本区声望 -4 以下减半（favorRent）；
   * 宋江济困（身家后一半）少收三成；满江红里本区声望（宋区宋廷、金区金国）+2 以上九折。没有折扣返回 null。
   */
  rentCut(this: Fuweng, who: number, i: number): { rate: number; why: string; more: boolean } | null {
    const s = this.s, p = s.players[who], o = s.owner[i]!, owner = s.players[o], t = BOARD[i];
    const all: { rate: number; why: string }[] = [];
    if (t.kind === 'camp' && p.rep.lulin >= 2) all.push({ rate: 0.5, why: `山上认得${p.name}是绿林兄弟，过路银减半` });
    if (owner.jail) all.push({ rate: 0.5, why: `${owner.name}还在牢城营里，${t.name}没人张罗，过路银减半` });
    const fv = this.favorRent(who, i);
    if (fv) all.push({ rate: 0.5, why: fv.replace(/。$/, '') });
    if (this.songjiangAid(who, i)) all.push({ rate: JIYU_RENT_RATE, why: `${owner.name}及时雨，见${p.name}手头拮据，过路银少收三成` });
    const zr = this.zoneRent(who, i);
    if (zr) all.push({ rate: ZONE_RENT_RATE, why: zr.replace(/。$/, '') });
    if (!all.length) return null;
    const best = all.reduce((a, b) => (b.rate < a.rate ? b : a));
    return { ...best, more: all.length > 1 };
  },

  /** 宋江及时雨济困（负责人 2026-12-15 改：身家后一半停在宋江的地上，原先只算最后一两名） */
  songjiangAid(this: Fuweng, who: number, i: number): boolean {
    const s = this.s, o = s.owner[i];
    if (o === null || o === who || s.players[o].hero !== 'songjiang' || s.players[o].out) return false;
    const r = this.ranking();
    return r.indexOf(who) >= Math.ceil(r.length / 2);
  },

  /** 满江红·无主区（山寨除外）：停在别人的地上被乱兵劫，返回劫走过路银的几成；不是这种地返回 0 */
  freeRob(this: Fuweng, who: number, i: number): number {
    const s = this.s, o = s.owner[i];
    if (o === null || o === who || BOARD[i].kind === 'camp' || zoneOf(s, i) !== 'free') return 0;
    return Math.max(FREE_ROB_MIN, 1 - FREE_ROB_PER_LULIN * Math.max(0, s.players[who].rep.lulin));
  },

  /** 靖康以后（§15.43）：金区金国 +2 以上、无主区（山寨除外，山寨另有绿林减半）绿林 +2 以上过路银九折；返回说法，不打折返回空串 */
  /** 满江红（负责人 2026-12-13）：金区地主金国 -4 以下、过路的金国 +4 以上，过路银减半；宋区换成宋廷。返回说法，不减返回空串 */
  favorRent(this: Fuweng, who: number, i: number): string {
    const s = this.s, o = s.owner[i], z = zoneOf(s, i);
    if (o === null || o === who || (z !== 'jin' && z !== 'song')) return '';
    const f = z === 'jin' ? 'jin' : 'gov', p = s.players[who], q = s.players[o];
    if (q.rep[f] > -FAVOR_REP || p.rep[f] < FAVOR_REP) return '';
    return z === 'jin'
      ? `${q.name}是金人眼里的钉子，${p.name}却是金人的座上客，金兵替他撑腰，过路银减半。`
      : `${q.name}是朝廷的通缉犯，${p.name}却是朝廷的红人，官差替他撑腰，过路银减半。`;
  },

  /** 满江红：本区声望 +2 以上过路银九折——金区看金国、宋区看宋廷（负责人 2026-12-14：原来只有金区有，按区一样算） */
  zoneRent(this: Fuweng, who: number, i: number): string {
    const p = this.s.players[who], z = zoneOf(this.s, i);
    if (z === 'jin' && p.rep.jin >= 2) return `金人认得${p.name}，过路银打九折。`;
    if (z === 'song' && p.rep.gov >= 2) return `宋廷的官差认得${p.name}，过路银打九折。`;
    return '';
  },

  payRent(this: Fuweng, who: number, i: number): void {
    const s = this.s, p = s.players[who], o = s.owner[i]!, t = BOARD[i];
    const owner = s.players[o];
    if (this.isSealed(i)) {
      this.log(`${owner.name}的${t.name}贴着官府的封条，${p.name}不用交过路银。`, who);
      return;
    }
    const roll = s.dice.reduce((a, b) => a + b, 0);
    let n = this.rent(i, roll);
    const fr = this.freeRob(who, i);
    if (fr) {
      n = Math.ceil(n * fr);
      if (p.hero === 'shiqian' && this.rand() < SHIQIAN_DODGE) {
        this.log(`无主之地乱兵横行，${p.name}飞檐走壁躲过去了，一文没丢。`, who);
        return;
      }
      const cut = p.rep.lulin > 0 ? `（绿林 +${p.rep.lulin}，乱兵认得几分，少劫了些）` : '';
      const share = Math.min(n, Math.ceil(this.rent(i, roll) * FREE_OWNER_CUT * Math.max(0, owner.rep.lulin)));
      if (share > 0) {
        this.log(`${t.name}是无主之地，乱兵横行，${p.name}被劫走 ${n} 两${cut}；${owner.name}绿林 +${owner.rep.lulin}，山上弟兄分给他 ${share} 两，其余归了乱兵。`, who);
        this.charge(who, n, null, 0);
        this.cash(o, share);
      } else {
        this.log(`${t.name}是无主之地，乱兵横行，${p.name}被劫走 ${n} 两${cut}，${owner.name}一文也收不到。`, who);
        this.charge(who, n, null, 0);
      }
      return;
    }
    const cut = this.rentCut(who, i);
    if (cut) {
      n = Math.ceil(n * cut.rate);
      this.log(`${cut.why}${cut.more ? '（能减的有好几样，只算最划算的一样）' : ''}。`, who);
    }
    // 负责人 2026-12-15：宋江济困，义气 +1（原先绿林 +1；折扣不论算没算这一样）
    if (this.songjiangAid(who, i)) this.addFavor(o, 1, `周济了${p.name}`);
    if (p.hero === 'shiqian' && this.rand() < SHIQIAN_DODGE) {
      this.log(`${p.name}飞檐走壁，没交${owner.name} ${n} 两过路银就溜了。`, who);
      return;
    }
    this.log(`${p.name}在${owner.name}的${t.name}交过路银 ${n} 两。`, who);
    this.charge(who, n, o);
    this.grudge(who, o, n, `在${t.name}收了他的过路银`);
    // 金营伪官抽一成（§15.43，负责人 2026-12-11）
    // 拉锯战里宋廷封的官在宋区抽一成（负责人 2026-12-12 两边对称）
    const zi = zoneOf(s, i), off = zi === 'jin' ? this.officialNow() : zi === 'song' ? this.officialNow('song') : null;
    if (off !== null && off !== who && off !== o) {
      const cut = Math.round(n * JIN_OFFICIAL_CUT);
      if (cut > 0 && !owner.out) {
        this.log(`${zi === 'jin' ? '伪官' : '宋官'}${s.players[off].name}从${owner.name}收的过路银里抽了 ${cut} 两。`, o);
        this.charge(o, cut, off);
      }
    }
    if (p.out) return;
    // 酒店各有绝活（负责人 2026-12-05）：十字坡下蒙汗药，浔阳楼酒后题诗
    if (t.name === '十字坡酒店' && p.hero !== 'wusong' && this.rand() < INN_TRICK_P) {
      this.log(`${owner.name}的十字坡酒店里，孙二娘在酒里下了蒙汗药，${p.name}歇一回合。`, who);
      p.skip = true;
    }
    // 黑店：吃了店里的酒饭就被麻翻，歇一回合（武松识得蒙汗药）
    if (t.kind === 'inn' && this.isBlack(i) && p.hero !== 'wusong' && !p.skip) {
      this.log(`${owner.name}的${t.name}是家黑店，${p.name}吃了下过蒙汗药的酒，被麻翻在地，歇一回合。`, who);
      p.skip = true;
      // 负责人 2026-12-08：每麻翻一个人，店主官府 -1（开店时不扣）；满江红按所在区
      this.localFx(o, -1, i);
    }
    // 山寨第二级（负责人 2026-12-08）：剪径寨再抢一笔现银，寨主官府 -1；投名状逼来客纳投名状，来客官府 -1、寨主绿林 +1（寨主不扣官府）
    if (t.kind === 'camp' && this.s.level[i] >= 2) {
      if (this.isAlt(i)) {
        this.log(`${owner.name}的${t.name}要${p.name}纳投名状，逼他下山做了一桩案子，官府记下了他。`, who);
        this.localFx(who, -1, i);
        this.repFx(o, 'lulin', 1);
      } else {
        const take = Math.round(p.cash * CAMP_ROB_PCT);
        if (take > 0) {
          this.log(`${owner.name}的${t.name}喽啰拦路剪径，又从${p.name}身上抢走 ${take} 两。`, who);
          this.charge(who, take, o);
          this.localFx(o, -1, i);
          if (p.out) return;
        }
      }
    }
    if (t.kind === 'inn') this.innTrick(who, i);
    if (p.out) return;
    if (t.name === '浔阳楼' && this.rand() < INN_TRICK_P) {
      this.log(`${p.name}在${owner.name}的浔阳楼上喝多了，在粉壁上题了几句歪诗，被人告到官府。`, who);
      this.localFx(who, -1, i);
    }
  },

  /** 停在自家盖满的州县能收多少租（不是盖满的州县 = 0） */
  ownRent(this: Fuweng, i: number): number {
    const s = this.s;
    if (BOARD[i].kind !== 'town' || s.owner[i] === null || s.level[i] < maxLevelOf(i)) return 0;
    return Math.round((this.rent(i) * OWN_RENT_SHARE) / 5) * 5;
  },

  /** 停在自己的州县（山寨、酒店）上能不能加盖一级（像大富翁：走到自己的地上才能盖） */
  canBuild(this: Fuweng, i: number): boolean {
    const s = this.s;
    if (s.owner[i] !== s.turn || (s.level[i] >= maxLevelOf(i) && !s.ruin?.[i])) return false;
    return this.cur.cash >= this.buildCost(i);
  },

  /** 这一家在 i 加盖一级要花多少（柴进九折） */
  buildCost(this: Fuweng, i: number, who?: number): number {
    who ??= this.s.turn;
    return Math.round(this.inf(levelCost(i)) * (this.s.players[who].hero === 'chaijin' ? CHAIJIN_RATE : 1) * (this.shangAt(who, i) >= REP_TOP ? 0.9 : 1));
  },

  /** 商帮关系折扣：+4 以上九折，+2 以上九五折，-2 以下贵一成 */
  shangRate(this: Fuweng, who: number): number {
    const r = this.shangAt(who);
    return r >= REP_TOP ? 0.9 : r >= 2 ? 0.95 : r <= -2 ? 1.1 : 1;
  },

  /** 这一家买 i 要花多少（柴进九折，清明九折，商帮 +2 九五折、-2 贵一成） */
  priceFor(this: Fuweng, i: number, who?: number): number {
    who ??= this.s.turn;
    const p = (BOARD[i].price ?? 0) * (this.s.players[who].hero === 'chaijin' ? CHAIJIN_RATE : 1) * (this.isFest('qingming') ? 0.9 : 1) * this.shangRate(who) * (this.s.merit?.[i] === who ? 0.5 : 1) * (this.s.ruin?.[i] ? RUIN_PRICE : 1);
    return Math.round(p);
  },

  /** 这家酒店开成了黑店 */
  isBlack(this: Fuweng, i: number): boolean {
    return BOARD[i].kind === 'inn' && this.isAlt(i);
  },

  /** 酒店、山寨第二级选的是第二路（黑店、投名状） */
  isAlt(this: Fuweng, i: number): boolean {
    return this.s.level[i] >= 2 && !!this.s.black?.[i];
  },

  /** black：第二级选第二路（酒店开黑店、山寨投名状；否则大酒楼、剪径寨） */
  build(this: Fuweng, i: number, black = false): boolean {
    if (!this.canBuild(i)) return false;
    const s = this.s, cost = this.buildCost(i);
    this.cash(s.turn, -cost);
    // 废墟比空地还低一级：先清理成空地（负责人 2026-12-11）
    if (s.ruin?.[i]) {
      delete s.ruin[i];
      this.log(`${this.cur.name}把${BOARD[i].name}的废墟清理干净，又是一块空地了（花 ${cost} 两）。`);
      return true;
    }
    s.level[i]++;
    const top = (BOARD[i].kind === 'inn' || BOARD[i].kind === 'camp') && s.level[i] >= 2;
    if (top) {
      s.black ??= {};
      if (black) s.black[i] = true;
      else delete s.black[i];
    }
    this.log(`${this.cur.name}在${BOARD[i].name}${BOARD[i].kind === 'town' ? '盖起' : top && (black || BOARD[i].kind === 'camp') ? '开起' : '扩建'}${levelName(i, s.level[i], top && black)}（花 ${cost} 两）。`);
    // 盖到酒楼、庄园，买卖做大了，商帮 +1（负责人 2026-12-05）
    if (BOARD[i].kind === 'town' && (this.s.level[i] === 3 || this.s.level[i] === 5)) this.repFx(this.s.turn, 'shang', 1);
    return true;
  },

  /** who 付 n 两给 to（null = 堆到黄泥冈）；不够就变卖，还不够就出局（能凑出多少给多少） */
  /** 交给官府的钱：一半堆到黄泥冈，其余收走 */
  potIn(this: Fuweng, n: number, share = POT_SHARE): void {
    this.s.pot += Math.round(n * share);
  },

  /** 劫生辰纲：数目大要掷骰（POT_NEED 点以上），成不成都多一星通缉；sure = 吴用智取，不用掷骰 */
  grabPot(this: Fuweng, who: number, sure = false): void {
    const s = this.s, p = s.players[who];
    if (!s.pot) return;
    if (s.pot > this.inf(POT_ROLL)) {
      this.log(`生辰纲有 ${s.pot} 两，押送的军汉戒备森严，官府也盯得紧（官府 -${POT_WANTED}）。`, who);
      this.repFx(who, 'gov', -POT_WANTED);
      if (!sure) {
        const d = this.die();
        if (d < POT_NEED) {
          this.log(`${p.name}掷了 ${d} 点（要 ${POT_NEED} 点以上），没劫成，生辰纲还留在黄泥冈。`, who);
          return;
        }
        this.log(`${p.name}掷了 ${d} 点，劫成了！`, who);
      }
    }
    this.log(`${p.name}劫走生辰纲 ${s.pot} 两！`, who);
    this.cash(who, s.pot);
    s.pot = 0;
  },

  charge(this: Fuweng, who: number, n: number, to: number | null, share = POT_SHARE): void {
    // 负责人 2026-12-09：柴进头一回要因这笔钱破产，由当时身家前三名（不算他）平摊替他付，他不用掏；收钱的人自己在前三就免了他那一份（不凭空生钱）
    const P = this.s.players, p = P[who];
    if (p.hero === 'chaijin' && !p.saved && !p.out && n > 0 && p.cash - n + this.liquid(who) < 0) {
      const payers = this.ranking().filter((k) => k !== who).slice(0, SAVE_PAYERS);
      if (payers.length) {
        p.saved = true;
        const each = Math.ceil(n / payers.length / 5) * 5;
        this.event(who, '好汉解囊', `${p.name}眼看要倾家荡产，当年受过柴大官人恩惠的${payers.map((k) => P[k].name).join('、')}（身家前${payers.length}名）每人凑 ${each} 两替他付了这 ${n} 两，柴大官人一文不用掏（只救这一回）。`);
        for (const k of payers) {
          if (k === to) this.log(`${P[k].name}自己就是收钱的，免了自己那一份。`, k);
          else this.charge(k, each, to, share);
        }
        return;
      }
    }
    this.cash(who, -n);
    const got = n - this.settleDebt(who);
    // 负责人 2026-12-05：所有银两变动都要进日志；凑不齐的写明实际给了多少
    if (got < n) this.log(`${this.s.players[who].name}只凑出 ${got} 两${to === null ? '' : `给${this.s.players[to].name}`}。`, who);
    if (to === null) this.potIn(got, share);
    else this.cash(to, got);
  },

  /** 每年正月岁修，见 SUIXIU_PCT */
  suixiu(this: Fuweng): void {
    const s = this.s;
    let any = false;
    s.players.forEach((p, k) => {
      if (p.out) return;
      const lots = BOARD.map((_, i) => i).filter((i) => s.owner[i] === k && s.level[i] >= SUIXIU_LEVEL);
      if (!lots.length) return;
      any = true;
      let paid = 0;
      const fixed: string[] = [], fell: string[] = [];
      for (const i of lots) {
        const n = this.suixiuOf(i);
        if (p.cash >= n) {
          this.cash(k, -n);
          paid += n;
          fixed.push(`${BOARD[i].name} ${n} 两`);
        } else {
          const from = levelName(i, s.level[i], this.isAlt(i));
          s.level[i]--;
          fell.push(`${BOARD[i].name}的${from}`);
        }
      }
      if (paid) this.log(`${p.name}岁修 ${fixed.length} 处楼宇，交修缮钱共 ${paid} 两（${fixed.join('、')}）。`, k);
      if (fell.length) this.log(`${p.name}现银不够修，${fell.join('、')}年久失修塌了一级。`, k);
    });
    if (any) this.event(s.turn, '正月岁修', `新年开春，各家二级以上的楼要修缮：按盖楼钱 × 级数的 ${Math.round(SUIXIU_PCT * 100)}% 交给官府，现银不够修的塌一级。`);
  },

  /** 这处楼今年岁修要交多少 */
  suixiuOf(this: Fuweng, i: number): number {
    return Math.max(5, Math.round((this.inf(levelCost(i)) * this.s.level[i] * SUIXIU_PCT) / 5) * 5);
  },

  /** 卖光盐引、拆光建筑、典当全部地产能换回多少（照 settleDebt 的价） */
  liquid(this: Fuweng, who: number): number {
    const s = this.s;
    let n = s.players[who].yin * this.saltPrice;
    BOARD.forEach((t, i) => {
      if (s.owner[i] !== who) return;
      for (let lv = s.level[i]; lv > 0; lv--) n += levelCost(i) / 2;
      n += t.price! / 2;
    });
    return n;
  },

  /** 现银为负：先按行价卖盐引，再拆建筑（退一半），再典当地产（退一半、地归公），还不够就出局；返回最后还欠多少 */
  settleDebt(this: Fuweng, who: number): number {
    const s = this.s, p = s.players[who];
    if (p.cash >= 0) return 0;
    // 负责人 2026-12-19：杨志先卖祖传宝刀
    this.yzSaber(who);
    if (p.cash >= 0) return 0;
    const mine = () => BOARD.map((_, i) => i).filter((i) => s.owner[i] === who);
    // 欠债变卖，生意人不信欠债的：商帮 -1（负责人 2026-12-05）
    if (!p.out && mine().length) this.repFx(who, 'shang', -1);
    // 负责人 2026-12-15：先按行价卖盐引，够了就不用拆房卖地
    if (p.yin > 0 && this.saltPrice > 0) {
      const each = this.saltPrice, n = Math.min(p.yin, Math.ceil(-p.cash / each));
      p.yin -= n;
      this.cash(who, n * each);
      this.log(`${p.name}缺银子，按行价卖了 ${n} 张盐引，换回 ${n * each} 两。`, who);
    }
    // 拆建筑：从最高的楼、最贵的组开始
    while (p.cash < 0) {
      const b = mine().filter((i) => s.level[i] > 0).sort((a, b) => s.level[b] - s.level[a] || BOARD[b].price! - BOARD[a].price!)[0];
      if (b === undefined) break;
      const back = levelCost(b) / 2;
      s.level[b]--;
      this.cash(who, back);
      this.log(`${p.name}缺银子，拆了${BOARD[b].name}的一级建筑，换回 ${back} 两。`, who);
    }
    // 典当：从便宜的开始
    while (p.cash < 0) {
      const m = mine().sort((a, b) => BOARD[a].price! - BOARD[b].price!)[0];
      if (m === undefined) break;
      const back = BOARD[m].price! / 2;
      s.owner[m] = null;
      delete s.sealed[m]; // 封条是封原主的，地易了主就揭掉
      this.cash(who, back);
      this.log(`${p.name}缺银子，把${BOARD[m].name}典当了，换回 ${back} 两。`, who);
    }
    if (p.cash >= 0) return 0;
    const short = -p.cash;
    p.out = true;
    p.cash = 0;
    p.jail = 0;
    this.log(`${p.name}倾家荡产，退出江湖！`, who);
    if (who === s.turn) s.again = false;
    this.checkWinner();
    return short;
  },
};
