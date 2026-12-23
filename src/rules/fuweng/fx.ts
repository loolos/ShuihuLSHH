// 水浒大富翁（§15.42）：地点事件和锦囊、传闻的效果。事件数据在 events.ts，牌在 cards.ts。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局；拆文件只是为了好找，规则不变。
import { BOARD, type Deck, levelName, maxLevelOf } from './board.ts';
import { CARDS } from './cards.ts';
import { conscriptMission } from './convoy.ts';
import { ROBIN_SHARE } from './economy.ts';
import { EVENTS, type Fx, type PlaceEvent } from './events.ts';
import { REP_MAX, REP_MIN, repName } from './factions.ts';
import { JK_GAIN_RATE } from './war.ts';

/** 江湖奇遇没在打仗时，每点战功推战力条多少 */
export const AID_BAR = 0.25;
import { inJk } from './zones.ts';
import type { Fuweng } from './game.ts';
import { LAND_TAX_PCT, LAND_TAX_POT } from './estate.ts';
import { CHAIJIN_GOV_MIN } from './heroes.ts';
import { SALT_MAX, SALT_MIN, SMUGGLE_SALT_DROP } from './salt.ts';
import type { Player, Prompt, PromptRules, StepResult } from './types.ts';

/** 跟盐引有关的效果（盐引没开放前不出） */
function isSaltFx(fx: Fx): boolean {
  return fx.t === 'yin' || fx.t === 'saltCut' || fx.t === 'saltPrice' || fx.t === 'smuggle';
}

export const fxMethods = {
  /** 身家排名档：前 25% = 1，后 25% = −1，中间 = 0（至少各一家；只剩一家算 0） */
  richTier(this: Fuweng, who: number): number {
    const r = this.ranking(), n = Math.max(1, Math.floor(r.length / 4)), at = r.indexOf(who);
    return r.length < 2 || at < 0 ? 0 : at < n ? 1 : at >= r.length - n ? -1 : 0;
  },

  /** 事件的条件 */
  eventOk(this: Fuweng, e: PlaceEvent, who: number): boolean {
    const s = this.s, p = s.players[who], i = p.pos;
    if (!e.at.includes(BOARD[i].name)) return false;
    if (e.hero && e.hero !== p.hero) return false;
    if (e.notHero && [e.notHero].flat().includes(p.hero)) return false;
    if ((e.from && s.round < e.from) || (e.until && s.round > e.until)) return false;
    if (e.board && !(s.board ?? 'small').startsWith(e.board)) return false;
    // 盐引还没开放：碰不上跟盐有关的事
    if (!this.open('salt') && (e.options ?? []).some((o) => o.fx.some(isSaltFx))) return false;
    if (!this.open('smuggle') && (e.options ?? []).some((o) => o.fx.some((f) => f.t === 'smuggle'))) return false;
    for (const w of e.when ?? []) {
      if (w === 'unowned' && s.owner[i] !== null) return false;
      if (w === 'owned' && (s.owner[i] === null || s.owner[i] === who)) return false;
      if (w === 'others' && s.owner[i] === who) return false;
      if (w === 'pot' && !s.pot) return false;
      if (w === 'wanted' && !this.wanted(who)) return false;
      if (w === 'notFriend' && p.rep.lulin >= 1) return false;
      if (w === 'govLow' && p.rep.gov >= 2) return false;
      if (w === 'ahead' && !this.ahead(who)) return false;
      if (w === 'jinFriend' && p.rep.jin < 2) return false;
      if (w === 'loyal' && !this.loyal(who)) return false;
      if (w === 'notLast2' && this.ranking().slice(-2).includes(who)) return false;
      if (w === 'escort' && !p.convoy) return false;
      if (w === 'noEscort' && p.convoy) return false;
    }
    return true;
  },

  drawCard(this: Fuweng, who: number, deck: Deck): void {
    const s = this.s;
    // 盐引还没开放（或已作废）：跟盐有关的卡放回牌底，换下一张
    // 还没到年份的卡（兵灾摊派）、已经过时的卡（靖康以前的事）也一样放回牌底
    // 给每家发钱、收每家钱的牌（及时雨、七星聚义；负责人 2026-12-23）：身家前 25% 只发不收，后 25% 只收不发
    const tier = this.richTier(who);
    const ok = (k: number) => {
      const c = CARDS[deck][k];
      if ((tier < 0 && c.fx.t === 'payEach') || (tier > 0 && c.fx.t === 'collectEach')) return false;
      return !(c.from && s.round < c.from) && !(c.until && s.round > c.until) && !(c.behind && (!this.behindSide(c.behind) || s.aidDone?.includes(c.title))) && (this.open('salt') || ![c.fx, ...(c.also ?? [])].some(isSaltFx));
    };
    // 剩下的牌都抽不得，就重新洗一副
    if (!s.decks[deck].some(ok)) s.decks[deck] = this.shuffle(CARDS[deck].length);
    while (!ok(s.decks[deck][0])) s.decks[deck].push(s.decks[deck].shift()!);
    const c = CARDS[deck][s.decks[deck].shift()!];
    if (c.behind) (s.aidDone ??= []).push(c.title);
    this.beats.push({ t: 'card', who, deck, card: { ...c, title: this.era(c.title), text: this.era(this.infText(c.text)) } });
    for (const f of c.also ?? []) this.applyFx(who, f);
    this.applyFx(who, c.fx);
    // 挪到地方以后的小插曲（到了那里照常结算之后）
    const p = s.players[who];
    for (const f of c.then ?? []) if (!p.out && !p.jail) this.applyFx(who, f);
  },

  applyFx(this: Fuweng, who: number, fx: Fx): void {
    const s = this.s, p = s.players[who];
    const others = s.players.map((_, k) => k).filter((k) => k !== who && !s.players[k].out);
    switch (fx.t) {
      case 'gain':
        // 靖康以后兵荒马乱，事件、锦囊、传闻里得的钱打折（§15.43 由盛转衰）
        this.cash(who, inJk(this.s) ? Math.round((this.inf(fx.n) * JK_GAIN_RATE) / 5) * 5 : this.inf(fx.n));
        break;
      case 'pay':
        this.charge(who, this.inf(fx.n), null);
        break;
      case 'to':
        this.moveTo(who, fx.tile);
        this.land(who, false);
        break;
      case 'goto':
        this.moveTo(who, BOARD.findIndex((t) => t.name === fx.name));
        this.land(who, false);
        break;
      case 'back': {
        const n = fx.max ? fx.n + Math.floor(this.rand() * (fx.max - fx.n + 1)) : fx.n;
        if (fx.max) this.log(`${p.name}往回跑了 ${n} 步。`, who);
        this.advance(who, -n);
        this.land(who, false);
        break;
      }
      case 'tiger':
        this.tiger(who, !!fx.flee);
        break;
      case 'dropRent': {
        const o = s.owner[p.pos];
        if (o !== null && o !== who) this.payRent(who, p.pos);
        break;
      }
      case 'payOwner': {
        const o = s.owner[p.pos];
        this.charge(who, this.inf(fx.n), o === null || o === who ? null : o);
        break;
      }
      case 'rep': {
        // 满江红（负责人 2026-12-12）：事件、锦囊和在某地犯事、立功动「官府」的，按所在区算——宋区宋廷，金区金国，无主区谁也不管
        if (fx.f === 'gov' && !fx.fixed) {
          const f = this.localRep(fx.at ?? p.pos);
          if (f === null) {
            this.log(`${BOARD[fx.at ?? p.pos].name}是无主之地，没有官府管，声望不变。`, who);
            break;
          }
          if (f !== 'gov') return this.applyFx(who, { ...fx, f, fixed: true });
        }
        // 背水一战（负责人 2026-12-14）：宋区 / 金区只剩 3 块以下，给那一边涨的声望翻倍
        if (fx.n > 0 && (fx.f === 'gov' || fx.f === 'jin') && inJk(s) && !fx.stand && this.lastStand(fx.f === 'gov' ? 'song' : 'jin')) {
          this.log(`${fx.f === 'gov' ? '宋' : '金'}这边地快丢光了，背水一战，${p.name}的${repName(fx.f, s)}声望加倍。`, who);
          return this.applyFx(who, { ...fx, n: fx.n * 2, stand: true, fixed: true });
        }
        const old = p.rep[fx.f];
        // 负责人 2026-12-06：柴进有丹书铁券，通缉不超过 2 星
        const min = (fx.f === 'gov' || fx.f === 'jin') && p.hero === 'chaijin' ? CHAIJIN_GOV_MIN : REP_MIN;
        p.rep[fx.f] = Math.max(Math.min(min, old), Math.min(REP_MAX, old + fx.n));
        if (min !== REP_MIN && old + fx.n < min && old >= min) this.log(fx.f === 'jin' ? `${p.name}是前朝柴世宗的后人，金人也想拉拢，不敢往死里追（金兵通缉最多 ${-min} 星）。` : `${p.name}家有太祖御赐的丹书铁券，官府不敢再往上加罪（通缉最多 ${-min} 星）。`, who);
        const d = p.rep[fx.f] - old;
        if (d) this.log(`${p.name}和${repName(fx.f, this.s)}的关系 ${d > 0 ? '+' : ''}${d}（现在 ${p.rep[fx.f] > 0 ? '+' : ''}${p.rep[fx.f]}）${fx.f === 'gov' && p.rep.gov < 0 ? `，通缉${'★'.repeat(-p.rep.gov)}` : ''}。`, who);
        break;
      }
      case 'pot':
        this.grabPot(who, fx.sure);
        break;
      case 'claim': {
        const i = fx.name ? BOARD.findIndex((t) => t.name === fx.name) : p.pos;
        if (s.owner[i] === null && BOARD[i].price && this.mayOwn(who, i)) {
          s.owner[i] = who;
          this.log(`${BOARD[i].name}归了${p.name}。`, who);
        } else {
          this.log(`${BOARD[i].name}${s.owner[i] === null ? `${p.name}不要` : '已经有主'}，${p.name}改得 ${this.inf(fx.n)} 两。`, who);
          this.cash(who, this.inf(fx.n));
        }
        break;
      }
      case 'jail':
        this.sendToJail(who);
        s.again = false;
        break;
      case 'pardon':
        p.pardons++;
        break;
      case 'fist':
        p.fist = Math.max(p.fist ?? 0, fx.n);
        this.log(`${p.name}下一次比武 +${fx.n}。`, who);
        break;
      case 'shield':
        p.shield = 1;
        this.log(`${p.name}下一回被官差认出可以躲过一次。`, who);
        break;
      case 'freeBuild': {
        const lots = this.favorLots(who);
        if (!lots.length) {
          this.log(`${p.name}没有能加盖的州县，这回用不上。`, who);
          break;
        }
        const i = lots[0];
        s.level[i]++;
        this.log(`${p.name}在${BOARD[i].name}白盖起了${levelName(i, s.level[i])}。`, who);
        break;
      }
      case 'amnesty':
        if (this.wanted(who)) return this.applyFx(who, { t: 'rep', f: 'gov', n: 1, fixed: true });
        p.pardons++;
        this.log(`${p.name}没有案子在身，得了一道赦书，留着可免一次牢狱。`, who);
        break;
      case 'payEach':
        // 身家前 25% 的人不收这笔钱（只发不收，负责人 2026-12-23）
        for (const k of others.filter((k) => this.richTier(k) <= 0)) {
          if (p.out) break;
          this.log(`${p.name}付给${s.players[k].name} ${this.inf(fx.n)} 两。`, who);
          this.charge(who, this.inf(fx.n), k);
        }
        break;
      case 'collectEach':
        // 身家后 25% 的人不用给（只收不发，负责人 2026-12-23）
        for (const k of others.filter((k) => this.richTier(k) >= 0)) {
          this.log(`${s.players[k].name}付给${p.name} ${this.inf(fx.n)} 两。`, k);
          this.charge(k, this.inf(fx.n), who);
        }
        break;
      case 'level': {
        for (let k = 0; k < Math.abs(fx.n); k++) {
          const mine = BOARD.map((_, i) => i).filter((i) => s.owner[i] === who && BOARD[i].kind === 'town');
          const i = fx.n > 0
            ? mine.filter((i) => s.level[i] < maxLevelOf(i)).sort((a, b) => BOARD[b].price! - BOARD[a].price! || s.level[a] - s.level[b])[0]
            : mine.filter((i) => s.level[i] > 0).sort((a, b) => s.level[b] - s.level[a] || BOARD[b].price! - BOARD[a].price!)[0];
          if (i === undefined) {
            this.log(fx.n > 0 ? `${p.name}没有能加盖的州县，这回作罢。` : `${p.name}没有建筑可拆。`, who);
            break;
          }
          s.level[i] += fx.n > 0 ? 1 : -1;
          this.log(fx.n > 0 ? `${BOARD[i].name}白加盖一级（${levelName(i, s.level[i], this.isAlt(i))}）。` : `${BOARD[i].name}的建筑拆了一级。`, who);
        }
        break;
      }
      case 'repair': {
        const lv = BOARD.reduce((a, _, i) => a + (s.owner[i] === who ? s.level[i] : 0), 0);
        if (lv) {
          this.log(`${p.name}有 ${lv} 级建筑，赔 ${lv * this.inf(fx.n)} 两。`, who);
          this.charge(who, lv * this.inf(fx.n), null);
        }
        else this.log(`${p.name}没有建筑，不用赔。`, who);
        break;
      }
      case 'skip':
        p.skip = true;
        s.again = false;
        break;
      case 'steal': {
        const rich = others.sort((a, b) => s.players[b].cash - s.players[a].cash)[0];
        if (rich === undefined) break;
        const n = Math.min(this.inf(fx.n), s.players[rich].cash);
        this.cash(rich, -n);
        this.cash(who, n);
        this.log(`从${s.players[rich].name}那里偷来 ${n} 两。`, who);
        break;
      }
      case 'saltPrice':
        s.salt = Math.max(SALT_MIN, Math.min(SALT_MAX, s.salt + fx.n));
        this.log(`盐引行价变成每张 ${this.saltPrice} 两。`, who);
        break;
      case 'gamble': {
        const stake = this.inf(fx.n), d = this.die(), back = this.inf(fx.step) * (d - 1);
        this.charge(who, stake, null);
        this.beats.push({ t: 'dice', who, dice: [d] });
        this.log(`${p.name}押了 ${stake} 两，掷出 ${d} 点，${back ? `拿回 ${back} 两` : '本钱输光了'}。`, who);
        if (back) this.cash(who, back);
        break;
      }
      case 'march': {
        const c = p.convoy;
        if (fx.stop) p.skip = true;
        if (!c) break;
        if (fx.grumble) c.grumble = Math.max(0, (c.grumble ?? 0) + fx.grumble);
        // 负责人 2026-12-19：减护纲的只管到下回掷骰前（和第一颗骰子掷 1、2 一样），加的一路都算
        if (fx.power && fx.power < 0) c.weak = (c.weak ?? 0) - fx.power;
        // 负责人 2026-12-19：加的（梁中书拨兵）管两回合：再掷两次骰子就没了
        else if (fx.power) { c.power = (c.power ?? 0) + fx.power; c.powerTurns = 2; }
        if (fx.left) c.left = Math.max(1, c.left + fx.left);
        break;
      }
      case 'aidPoor': {
        const poor = this.ranking().filter((k) => k !== who).slice(-2), n = this.inf(fx.n);
        for (const k of poor) {
          this.charge(who, n, null);
          this.cash(k, n);
        }
        this.log(`${s.players[who].name}送${poor.map((k) => s.players[k].name).join('、')}各 ${n} 两。`, who);
        break;
      }
      case 'robin': {
        const r = this.ranking();
        if (r.length < 2) break;
        const rich = r[0], poor = r.slice(-2).filter((k) => k !== rich);
        const take = Math.round((s.players[rich].cash * ROBIN_SHARE) / poor.length / 5) * 5 * poor.length;
        if (!take) {
          this.log(`${s.players[rich].name}手头没现银，好汉们空手而回。`, rich);
          break;
        }
        this.cash(rich, -take);
        this.log(`梁山好汉劫富济贫：从${s.players[rich].name}手里取走 ${take} 两，${poor.map((k) => `${s.players[k].name}得 ${take / poor.length} 两`).join('，')}。`, rich);
        for (const k of poor) this.cash(k, take / poor.length);
        break;
      }
      case 'conscript': {
        // 李逵不押运（负责人 2026-12-06），已经押着纲的也派不了
        if (p.convoy || p.hero === 'likui' || p.jail) {
          this.log(p.hero === 'likui' ? `差人见了${p.name}的板斧，没敢派差。` : `${p.name}手上已经有差事，差人走了。`, who);
          break;
        }
        const m = conscriptMission(s, p.pos, () => this.rand());
        if (m) p.conscript = this.addDyn(m);
        break;
      }
      case 'loseLot': {
        const mine = s.owner.map((o, i) => (o === who && (!fx.kind || BOARD[i].kind === fx.kind) && this.frontAt(i) < 0 ? i : -1)).filter((i) => i >= 0);
        if (!mine.length) {
          this.log(`${p.name}没有能丢的地，这回躲过了。`, who);
          break;
        }
        const i = mine.sort((a, b) => (BOARD[a].price ?? 0) + s.level[a] * 50 - (BOARD[b].price ?? 0) - s.level[b] * 50)[0];
        this.log(`${p.name}丢了${BOARD[i].name}${s.level[i] ? `（连${levelName(i, s.level[i], this.isAlt(i))}）` : ''}，那里成了没主的空地。`, who);
        s.owner[i] = null;
        s.level[i] = 0;
        delete s.sealed[i];
        break;
      }
      case 'shareLand': {
        // 负责人 2026-12-10：地产（地价 + 建筑）最多的随机一处给地产最少的；一样多看身家
        const alive = s.players.map((_, k) => k).filter((k) => !s.players[k].out);
        const est = (k: number) => this.estateOf(k);
        const by = [...alive].sort((a, b) => est(b) - est(a) || this.worth(b) - this.worth(a));
        const rich = by[0], mine = s.owner.map((o, i) => (o === rich ? i : -1)).filter((i) => i >= 0);
        if (by.length < 2 || !mine.length || est(rich) === 0) {
          this.log('各家地产差不多，梁山没有分谁的庄子。');
          break;
        }
        const i = mine[Math.floor(this.rand() * mine.length)];
        // 不置田产的好汉（时迁、鲁智深）分不到州县，就分给下一家
        const poor = [...by].reverse().find((k) => k !== rich && this.mayOwn(k, i)) ?? rich;
        if (est(rich) === est(poor)) {
          this.log('各家地产差不多，梁山没有分谁的庄子。');
          break;
        }
        s.owner[i] = poor;
        delete s.sealed[i];
        this.log(`梁山把${s.players[rich].name}的${BOARD[i].name}${s.level[i] ? `（连${levelName(i, s.level[i], this.isAlt(i))}）` : ''}分给了${s.players[poor].name}。`, rich);
        break;
      }
      case 'aid': {
        const fs = s.fronts ?? [];
        if (fs.length) {
          for (const f of fs) this.warAdd(f, fx.side, fx.n / fs.length);
          this.log(`${fx.side === 'song' ? '宋' : '金'}战功 +${fx.n}${fs.length > 1 ? `，平分给 ${fs.length} 场战役` : ''}。`, who);
          // 负责人 2026-12-14：好处给落后那边出过力的好汉，不给抽到的人
          const me = fx.side === 'song' ? 0 : 1, pay = this.inf(fx.pay);
          const got = s.players.map((_, k) => k).filter((k) => !s.players[k].out && fs.some((f) => (f.credit[k]?.[me] ?? 0) > 0));
          for (const k of got) {
            this.cash(k, pay);
            this.log(`${s.players[k].name}帮过${fx.side === 'song' ? '宋' : '金'}，得赏银 ${pay} 两。`, k);
          }
          if (!got.length) this.log(`在打的战役里还没人帮过${fx.side === 'song' ? '宋' : '金'}，赏银没人领。`, who);
        } else this.barShift((fx.side === 'song' ? 1 : -1) * fx.n * AID_BAR, '这件事传开了');
        break;
      }
      case 'levy': {
        for (const k of s.players.map((_, j) => j)) {
          const q = s.players[k];
          if (q.out) continue;
          const n = Math.round((this.worth(k) * fx.pct) / 5) * 5;
          if (!n) continue;
          this.log(`${q.name}身家 ${this.worth(k)} 两，摊派军饷 ${n} 两。`, k);
          this.charge(k, n, null, 0);
        }
        break;
      }
      case 'landTax': {
        const before = s.pot;
        let paid = 0;
        for (const k of s.players.map((_, j) => j)) {
          const q = s.players[k];
          if (q.out) continue;
          const n = Math.round((this.estateOf(k) * LAND_TAX_PCT) / 5) * 5;
          if (!n) continue;
          this.log(`${q.name}名下地产 ${this.estateOf(k)} 两，交方田税 ${n} 两。`, k);
          this.charge(k, n, null, LAND_TAX_POT);
          paid++;
        }
        if (!paid) this.log('各家都没有地产，这回方田税一文没收着。', who);
        else this.log(`方田税有 ${s.pot - before} 两运往黄泥冈，其余解送东京。`, who);
        break;
      }
      case 'smuggle': {
        const old = this.saltPrice;
        s.salt = Math.max(SALT_MIN, s.salt - SMUGGLE_SALT_DROP);
        this.log(`私盐冲了官盐的行市，盐引行价 ${old} → ${this.saltPrice} 两。`, who);
        break;
      }
      case 'saltCut':
        for (const q of s.players) q.yin = Math.floor(q.yin / 2);
        this.log('各家的盐引都作废了一半。', who);
        break;
      case 'yin': {
        const n = Math.min(fx.n, this.yinMax(who) - p.yin);
        p.yin += n;
        this.log(n ? `${p.name}得了 ${n} 张盐引（现有 ${p.yin} 张）。` : `${p.name}的盐引已经攥满 ${this.yinMax(who)} 张，没再多拿。`, who);
        break;
      }
      case 'nearestCamp': {
        let k = p.pos;
        do k = (k + 1) % BOARD.length;
        while (BOARD[k].kind !== 'camp');
        this.moveTo(who, k);
        this.land(who, false);
        // 负责人 2026-12-08：投奔别人的（或没主的）山寨算入伙，绿林 +1；自家山寨照常 +1，不重复给
        if (!p.out && !p.jail && s.owner[k] !== who) {
          this.log(`${p.name}在${BOARD[k].name}拜了山头入伙。`, who);
          this.repFx(who, 'lulin', 1);
        }
        break;
      }
      case 'roll': {
        const pick = fx.outcomes.find((o) => o.hero === p.hero);
        let o = pick;
        if (!o) {
          const d = this.die();
          o = fx.outcomes.find((x) => !x.hero && x.notHero !== p.hero && d >= x.min && d <= x.max);
          if (!o) {
            this.log(`${p.name}掷出 ${d} 点，${fx.title}没出什么事。`, who);
            break;
          }
          this.event(who, fx.title, `掷出 ${d} 点：${this.infText(o.text)}`);
        } else this.event(who, fx.title, this.infText(o.text));
        this.applyAll(who, o.fx);
        break;
      }
      case 'again':
        if (p.out || p.jail) break;
        s.again = true;
        s.againWhy = fx.why;
        break;
    }
  },

  /** 停下第 6 步：地点事件——依次好汉专属、要选择的、随机的；碰上一件就停 */
  placeEvent(this: Fuweng, who: number): StepResult {
    // 依次：好汉专属、要选择的、随机的；碰上一件就停
    for (const e of EVENTS) {
      if (!this.eventOk(e, who) || this.rand() >= e.p) continue;
      const ref = EVENTS.indexOf(e);
      if (e.options) {
        const text = this.infText(e.text);
        this.event(who, e.title, text);
        return this.ask({ kind: 'event', who, title: e.title, text, options: e.options.map((o, j) => ({ key: String(j), label: this.infText(o.label) })), ref });
      }
      this.event(who, e.title, this.infText(e.text));
      return this.applyAll(who, e.fx ?? []) ? 'stop' : 'go';
    }
    return 'go';
  },
};

/** 选择事 */
export const fxPrompts: PromptRules = {
  event: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      this.applyAll(mover, EVENTS[pr.ref!].options![Number(key)].fx);
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const s = this.s;
      let v = 0, gov = p.rep.gov;
      for (const fx of EVENTS[pr.ref!].options![Number(key)].fx) {
        if (fx.t === 'gain') v += this.inf(fx.n);
        else if (fx.t === 'pay' || fx.t === 'payOwner') v -= this.inf(fx.n) * (p.cash < this.inf(fx.n) + 100 ? 3 : 1);
        else if (fx.t === 'pot') v += this.potValue(who, fx.sure);
        else if (fx.t === 'gamble') v += this.inf(fx.step) * 2.5 - this.inf(fx.n) * (p.cash < this.inf(fx.n) + 100 ? 3 : 1);
        else if (fx.t === 'jail') v -= 200;
        else if (fx.t === 'saltPrice') v += p.yin * fx.n;
        else if (fx.t === 'smuggle') v -= p.yin * SMUGGLE_SALT_DROP;
        else if (fx.t === 'skip') v -= 100;
        else if (fx.t === 'tiger') v += this.tigerValue(who, !!fx.flee);
        else if (fx.t === 'rep') {
          const lf = fx.f === 'gov' && !fx.fixed ? this.localRep(fx.at ?? p.pos) : fx.f;
          if (lf === null) continue;
          if (lf === 'jin') v += this.repValue(who, 'jin', fx.n);
          else if (fx.f === 'gov') {
            const after = Math.max(REP_MIN, Math.min(REP_MAX, gov + fx.n));
            v += (after - gov) * (Math.min(gov, after) < 0 ? 80 + 20 * Math.max(0, -gov) : 35);
            gov = after;
          } else v += this.repValue(who, fx.f, fx.n);
        }
      }
      return v;
    },
  },
};
