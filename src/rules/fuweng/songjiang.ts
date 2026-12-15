// 水浒大富翁（§15.42）：宋江「及时雨」人情账（负责人 2026-12-15 重做）。
// 只在宋江自己的回合里：走路、停下时碰上落难的好汉可以济困，攒人情；回梁山泊（路过或停下）拿人情换助拳、声望、白盖楼；坐牢时拿人情换出狱。
// 别人在宋江地上交过路银：身家后一半的少交三成，宋江人情 +1（不用他做什么）。
import { BOARD, JAIL, MAX_LEVEL, levelCost, levelName } from './board.ts';
import type { Fuweng } from './game.ts';
import { type Faction, repName } from './factions.ts';
import type { Player, Prompt, PromptRules } from './types.ts';
import { inJk } from './zones.ts';

/** 人情最多存几点 */
export const FAVOR_MAX = 6;
/** 替人打点（负责人 2026-12-15：分两档固定银两）：通缉 1–3 星、4 星以上宋江出的银两（跟着物价涨）和人情 */
export const JIYU_BAIL = [100, 250], JIYU_BAIL_FAVOR = [2, 3];
/** 牢里这人算哪一档 */
const bailTier = (stars: number) => (stars >= 4 ? 1 : 0);
/** 雪中送炭：对方得多少、宋江自己出多少（其余乡里凑份子），人情 */
export const JIYU_AID_GIVE = 100, JIYU_AID_PAY = 60, JIYU_AID_FAVOR = 1;
/** 通风报信：人情 */
export const JIYU_WARN_FAVOR = 1;
/** 人情兑换：助拳（下一次比武 +FIST_POWER）、声望每点、白盖一级楼、坐牢时出狱 */
export const FAVOR_FIST = 3, FIST_POWER = 2, FAVOR_PER_REP = 2, FAVOR_BUILD = 4, FAVOR_OUT = 3;
/** 别人在宋江地上交过路银：身家后一半少交的比例 */
export const JIYU_RENT_RATE = 0.7;

export const songjiangMethods = {
  /** 加人情（到 FAVOR_MAX 为止） */
  addFavor(this: Fuweng, who: number, n: number, why: string): void {
    const p = this.s.players[who], had = p.favor ?? 0, now = Math.min(FAVOR_MAX, had + n);
    if (now === had) return;
    p.favor = now;
    this.log(`${p.name}${why}，人情 +${now - had}（现在 ${now} 点）。`, who);
  },

  /** 这回合宋江碰上的别家（走过的格子和停下那格） */
  songMet(this: Fuweng, who: number): number[] {
    const s = this.s, path = new Set(this.songPath);
    return s.players.map((_, k) => k).filter((k) => k !== who && !s.players[k].out && !s.players[k].jail && path.has(s.players[k].pos));
  },

  /** 身家最少的两家 */
  poorest(this: Fuweng): number[] {
    return this.ranking().slice(-2);
  },

  /** 停下以后：及时雨济困（一回合只帮一个） */
  offerJiyu(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who];
    if (p.hero !== 'songjiang' || p.jail || p.out || !this.songPath.length) return 'go';
    const opts: { key: string; label: string }[] = [];
    const give = this.inf(JIYU_AID_GIVE), pay = this.inf(JIYU_AID_PAY);
    if (this.songPath.includes(JAIL))
      for (const k of s.players.map((_, k) => k).filter((k) => k !== who && !s.players[k].out && s.players[k].jail > 0)) {
        const t = bailTier(this.jailStars(k)), bail = this.inf(JIYU_BAIL[t]);
        if (p.cash >= bail) opts.push({ key: `bail:${k}`, label: `替${s.players[k].name}打点出狱（${t ? '4 星以上' : '1–3 星'}，你出 ${bail} 两，人情 +${JIYU_BAIL_FAVOR[t]}）` });
      }
    const met = this.songMet(who), poor = this.poorest();
    if (p.cash >= pay) for (const k of met.filter((k) => poor.includes(k))) opts.push({ key: `aid:${k}`, label: `送${s.players[k].name} ${give} 两（你只出 ${pay} 两，人情 +${JIYU_AID_FAVOR}）` });
    for (const k of met.filter((k) => this.stars(k) > 0)) opts.push({ key: `warn:${k}`, label: `给${s.players[k].name}通风报信（他通缉降一星，人情 +${JIYU_WARN_FAVOR}，${this.localRep(s.players[k].pos) === 'jin' ? '金国' : inJk(s) ? '宋廷' : '官府'} -1）` });
    if (!opts.length) return 'go';
    return this.ask({
      kind: 'jiyu', who, title: '及时雨济困',
      text: `一路上碰上落难的好汉。及时雨可以帮一把（一回合只帮一个），攒下人情（现在 ${p.favor ?? 0} 点，最多 ${FAVOR_MAX} 点），回梁山泊能换助拳、声望、白盖楼，坐牢时能换出狱。`,
      options: [...opts, { key: 'no', label: '这回不管' }],
    });
  },

  /** 回梁山泊（路过或停下）：拿人情兑换 */
  offerFavor(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], f = p.favor ?? 0;
    const passed = this.songPath.includes(0);
    this.songPath = [];
    if (p.hero !== 'songjiang' || p.jail || p.out || !passed || f < FAVOR_PER_REP) return 'go';
    const opts = this.favorOptions(who);
    if (!opts.length) return 'go';
    return this.ask({
      kind: 'favor', who, title: '梁山聚义',
      text: `回到梁山泊，众头领念着及时雨的好处。拿人情换一样（现在 ${f} 点）：助拳 ${FAVOR_FIST} 点（下一次比武 +${FIST_POWER}）；声望每点 ${FAVOR_PER_REP} 点人情，一次换 1–3 点；白盖一级楼 ${FAVOR_BUILD} 点。人情也可以留着坐牢时换出狱（${FAVOR_OUT} 点）。`,
      options: [...opts, { key: 'no', label: '先留着' }],
    });
  },

  favorOptions(this: Fuweng, who: number): { key: string; label: string }[] {
    const s = this.s, p = s.players[who], f = p.favor ?? 0, opts: { key: string; label: string }[] = [];
    if (f >= FAVOR_FIST && !p.fist) opts.push({ key: 'fist', label: `好汉助拳（${FAVOR_FIST} 点，下一次比武 +${FIST_POWER}）` });
    const facs: Faction[] = inJk(s) ? ['gov', 'lulin', 'shang', 'jin'] : ['gov', 'lulin', 'shang'];
    for (const fac of facs)
      for (let n = 1; n <= 3 && n * FAVOR_PER_REP <= f; n++) opts.push({ key: `rep:${fac}:${n}`, label: `${repName(fac, s)} +${n}（${n * FAVOR_PER_REP} 点）` });
    if (f >= FAVOR_BUILD)
      for (const i of this.favorLots(who).slice(0, 4)) opts.push({ key: `build:${i}`, label: `众人帮工：${BOARD[i].name}白盖一级（${levelName(i, s.level[i] + 1)}，${FAVOR_BUILD} 点）` });
    return opts;
  },

  /** 能白盖楼的自家州县：贵的在前 */
  favorLots(this: Fuweng, who: number): number[] {
    const s = this.s;
    return BOARD.map((_, i) => i)
      .filter((i) => BOARD[i].kind === 'town' && s.owner[i] === who && s.level[i] < MAX_LEVEL && !s.ruin?.[i] && this.warIn(i) === null)
      .sort((a, b) => levelCost(b) - levelCost(a));
  },

  /** 坐牢时拿人情出狱 */
  canFavorOut(this: Fuweng): boolean {
    const s = this.s, p = this.cur;
    return s.phase === 'start' && p.jail > 0 && p.hero === 'songjiang' && (p.favor ?? 0) >= FAVOR_OUT;
  },

  favorOut(this: Fuweng): boolean {
    if (!this.canFavorOut()) return false;
    const s = this.s, p = this.cur;
    p.favor = (p.favor ?? 0) - FAVOR_OUT;
    p.jail = 0;
    this.event(s.turn, '众好汉搭救', `受过及时雨恩惠的好汉们上下打点，把${p.name}救出了牢城营（人情 -${FAVOR_OUT}，还剩 ${p.favor} 点）。`);
    this.leaveJail(s.turn);
    return true;
  },
};

export const songjiangPrompts: PromptRules = {
  jiyu: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number) {
      if (key === 'no') return;
      const s = this.s, P = s.players, [kind, ks] = key.split(':'), k = Number(ks);
      if (kind === 'bail') {
        const t = bailTier(this.jailStars(k)), n = this.inf(JIYU_BAIL[t]);
        this.event(who, '及时雨打点', `${P[who].name}拿出 ${n} 两上下打点，把${P[k].name}从牢城营里保了出来。`);
        this.charge(who, n, null);
        P[k].jail = 0;
        this.leaveJail(k);
        this.addFavor(who, JIYU_BAIL_FAVOR[t], `救了${P[k].name}`);
      } else if (kind === 'aid') {
        const give = this.inf(JIYU_AID_GIVE), pay = this.inf(JIYU_AID_PAY);
        this.event(who, '雪中送炭', `${P[who].name}见${P[k].name}手头拮据，送了 ${give} 两盘缠（自己出 ${pay} 两，其余乡里凑的）。`);
        this.cash(who, -pay);
        this.cash(k, give);
        this.addFavor(who, JIYU_AID_FAVOR, `周济了${P[k].name}`);
      } else if (kind === 'warn') {
        const at = P[k].pos, side = this.localRep(at) === 'jin' ? 'jin' : 'song';
        this.event(who, '通风报信', `${P[who].name}悄悄给${P[k].name}报了信，官差扑了个空，${P[k].name}的通缉降了一星。`);
        if (inJk(s)) this.sideEase(k, side);
        else this.repFx(k, 'gov', 1);
        this.addFavor(who, JIYU_WARN_FAVOR, `放了${P[k].name}一马`);
        this.localFx(who, -1, at);
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      if (key === 'no') return 0;
      const [kind, ks] = key.split(':'), k = Number(ks);
      // 人情一点约值 60 两；帮的是身家第一就不帮
      if (k === this.leader()) return -100;
      if (kind === 'bail') { const t = bailTier(this.jailStars(k)); return JIYU_BAIL_FAVOR[t] * 60 - this.inf(JIYU_BAIL[t]); }
      if (kind === 'aid') return JIYU_AID_FAVOR * 60 - this.inf(JIYU_AID_PAY);
      return JIYU_WARN_FAVOR * 60 + this.localValue(who, -1, this.s.players[k].pos);
    },
  },
  favor: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number) {
      if (key === 'no') return;
      const s = this.s, p = s.players[who], [kind, a, b] = key.split(':');
      if (kind === 'fist') {
        p.favor = (p.favor ?? 0) - FAVOR_FIST;
        p.fist = FIST_POWER;
        this.event(who, '好汉助拳', `众头领答应下回替${p.name}助拳（下一次比武 +${FIST_POWER}，人情 -${FAVOR_FIST}，还剩 ${p.favor} 点）。`);
      } else if (kind === 'rep') {
        const fac = a as Faction, n = Number(b);
        p.favor = (p.favor ?? 0) - n * FAVOR_PER_REP;
        this.event(who, '广结人缘', `${p.name}托众兄弟四处说项，${repName(fac, s)} +${n}（人情 -${n * FAVOR_PER_REP}，还剩 ${p.favor} 点）。`);
        this.repFx(who, fac, n);
      } else if (kind === 'build') {
        const i = Number(a);
        if (s.owner[i] !== who || s.level[i] >= MAX_LEVEL) return;
        p.favor = (p.favor ?? 0) - FAVOR_BUILD;
        s.level[i]++;
        this.event(who, '众人帮工', `众兄弟下山帮${p.name}在${BOARD[i].name}盖起了${levelName(i, s.level[i])}，一文不花（人情 -${FAVOR_BUILD}，还剩 ${p.favor} 点）。`);
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      if (key === 'no') return (p.favor ?? 0) >= FAVOR_MAX ? -50 : 20;
      const [kind, a, b] = key.split(':');
      if (kind === 'fist') return 150;
      if (kind === 'rep') return (this.repValue(who, a as Faction, Number(b)) - Number(b) * FAVOR_PER_REP * 40) / 1;
      return this.inf(levelCost(Number(a))) * 0.8 - FAVOR_BUILD * 40;
    },
  },
};
