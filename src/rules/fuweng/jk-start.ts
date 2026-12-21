// 水浒大富翁「满江红」（§15.43）开局：直接从第 97 轮开局时分家产，以及打到第 97 轮时的二帝北狩。
import { BOARD, LEVEL_NAMES, maxLevelOf } from './board.ts';
import type { Fuweng } from './game.ts';
import type { HeroId } from './heroes.ts';
import { BAR_START } from './war.ts';
import { FALL_ORDER, fallOrder } from './zones.ts';

/** 直接从靖康以后开局：分出去的州县占几成、楼最高几级（负责人 2026-12-11） */
export const JK_DEAL_SHARE = 0.85, JK_DEAL_TOP = 4, JK_CASH_BONUS = 1000;
/**
 * 满江红开局（直接从第 97 轮开局）各人的身家、声望加减（负责人 2026-12-12：要符合人物身份）。
 * 鲁智深、武松六和寺出家，李逵粗莽不存钱，花荣、林冲做官的俸禄有限：少带现银；
 * 柴进大周皇族、家大业大、庄上养着江湖好汉：多带现银，商帮、绿林 +1；
 * 吴用招安后做过官、又是梁山军师：宋廷、绿林 +1，多带现银；戴宗两院节级出身、梁山总探声息：宋廷、绿林 +1，多带现银；
 * 时迁梁山旧部、江湖人头熟：绿林 +1、多带现银；阮氏打鱼为生、水上人缘好：绿林 +1、多带现银。
 * 宋江本来开局三样各 +1，林冲、时迁、李逵、戴宗绿林 +1（HERO_REP），这里是在那之上再加。
 */
export const JK_HERO_START: Partial<Record<HeroId, { cash?: number; gov?: number; lulin?: number; shang?: number; jin?: number }>> = {
  luzhishen: { cash: -800 },
  wusong: { cash: -500 },
  likui: { cash: -500 },
  huarong: { cash: -300 },
  linchong: { cash: -200 },
  chaijin: { cash: 1500, lulin: 1, shang: 1 },
  wuyong: { cash: 800, gov: 1, lulin: 1 },
  daizong: { cash: 800, gov: 1, lulin: 1 },
  shiqian: { cash: 500, lulin: 1 },
  ruan: { cash: 400, lulin: 1 },
};

export const jkStartMethods = {
  /**
   * 直接从靖康以后开局：大约一半的州县事先分给各家（负责人 2026-12-11：不都是空地，适当平均分，但还有空地）。
   * 每家块数一样；按地价从高到低蛇形轮着挑，地价总和接近；不让一家凑齐一整组；每家挑的第二、四……块盖一级。
   */
  jkDeal(this: Fuweng) {
    // 负责人 2026-12-11：直接从靖康以后开局时，大部分州县（约八成五）都已经有主，楼高高低低；
    // 每家分到的块数一样、楼的层数是同一组（0 到 4 级打散），地价和楼钱的差额用现银补齐
    const s = this.s, n = s.players.length;
    const all = BOARD.map((t, i) => ({ t, i })).filter(({ t }) => t.kind === 'town');
    // 不置田产的好汉（时迁）不分州县，州县按能分的人家摊
    const tn = s.players.filter((_, k) => this.mayOwn(k, all[0].i)).length || 1;
    const per = Math.max(1, Math.floor((all.length * JK_DEAL_SHARE) / tn));
    // 开局头一场要打的地空着不分（负责人 2026-12-11）
    s.fallQ ??= fallOrder(() => this.rand());
    const first = new Set(FALL_ORDER[s.fallQ[0]]?.names ?? []);
    const towns = all.filter(({ t }) => !first.has(t.name)).sort((a, b) => b.t.price! - a.t.price! || this.rand() - 0.5);
    const order = s.players.map((_, k) => k).sort(() => this.rand() - 0.5);
    const mine: number[][] = s.players.map(() => []);
    for (let r = 0; r < per; r++) {
      const seq = r % 2 ? [...order].reverse() : order;
      for (const k of seq) {
        if (!this.mayOwn(k, towns[0].i)) continue; // 不置田产的好汉不分州县，下面按地价补现银
        const free = towns.filter(({ i }) => s.owner[i] === null);
        const pick = free.find(({ t, i }) => !this.groupTiles(t.group!).every((j) => j === i || s.owner[j] === k)) ?? free[0];
        if (!pick) continue;
        s.owner[pick.i] = k;
        mine[k].push(pick.i);
      }
    }
    // 楼的层数：每家同一组，0 到 JK_DEAL_TOP 级摊开，再随机分给自家的地
    const lv = Array.from({ length: per }, (_, j) => Math.min(JK_DEAL_TOP, Math.floor((j * (JK_DEAL_TOP + 1)) / per)));
    mine.forEach((tiles) => {
      const ls = [...lv].sort(() => this.rand() - 0.5);
      tiles.forEach((i, j) => (s.level[i] = Math.min(ls[j] ?? 0, maxLevelOf(i))));
    });
    // 酒店、山寨也分（负责人 2026-12-12）：每家 ⌊总数 ÷ 人数⌋ 处，随机蛇形，空地
    const spots = BOARD.map((t, i) => ({ t, i })).filter(({ t }) => (t.kind === 'inn' || t.kind === 'camp') && !first.has(t.name)).sort(() => this.rand() - 0.5);
    const per2 = Math.floor(spots.length / n);
    for (let r = 0; r < per2; r++) {
      const seq = r % 2 ? [...order].reverse() : order;
      for (const k of seq) {
        const pick = spots.find(({ i }) => s.owner[i] === null && this.mayOwn(k, i));
        if (pick) s.owner[pick.i] = k;
      }
    }
    // 开局现银多给（负责人 2026-12-12）
    s.players.forEach((p) => {
      p.cash += JK_CASH_BONUS;
      // 各人开局的身家、声望照身份调（负责人 2026-12-12：满江红开局用银两和势力调平衡）
      const d = JK_HERO_START[p.hero];
      if (!d) return;
      p.cash += d.cash ?? 0;
      for (const f of ['gov', 'lulin', 'shang', 'jin'] as const) if (d[f]) p.rep[f] += d[f]!;
    });
    // 地价不一样的差额用现银补齐（只补分到的地，柴进本来多带的钱照旧）
    const top = Math.max(...s.players.map((_, k) => this.estateOf(k)));
    s.players.forEach((p, k) => (p.cash += top - this.estateOf(k)));
    this.log(`开局分了家产：每家 ${per} 块州县、${per2} 处酒店山寨，楼从空地到${LEVEL_NAMES[JK_DEAL_TOP]}高高低低，每家的层数一样；地价和楼钱少的多给现银补齐，剩下 ${all.length - per * tn} 块还空着（${[...first].join('、')}马上要打仗，没人要）。`);
  },

  /** 进入靖康以后（第 97 轮）：二帝北狩，地图分成宋、金、无主三区 */
  jkIntro(this: Fuweng) {
    const s = this.s;
    s.bar ??= BAR_START;
    s.fallQ ??= fallOrder(() => this.rand());
    s.fronts ??= [];
    this.event(this.s.turn, `${this.date} · 二帝北狩`, '金兵攻破东京，掳走徽、钦二帝。北边的州县归了金国，宋廷退守，各地还有不少无主之地。从此官府改叫宋廷，多了一种金国声望；格子分宋、金、无主三区，各区的规矩不一样。物价不再上涨。金兵还会一处处往南打，打到哪里哪里就成战区。');
    this.openFronts();
  },
};
