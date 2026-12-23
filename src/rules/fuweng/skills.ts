// 水浒大富翁（§15.42）：好汉本事里自成一套的：武松有仇必报、三碗不过冈，时迁偷钱，李逵劫法场、越狱、天杀星。
// 只改几个数的本事（宋江分金、柴进折扣……）在用到它的地方，搜 p.hero ===。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局；拆文件只是为了好找，规则不变。
import { BOARD, levelCost, levelName } from './board.ts';
import type { Fuweng } from './game.ts';
import { AXE_FAIL, AXE_PCT, BREAK_NEED, DRINK_COST, DRUNK_MAX, GRUDGE_MAX, GRUDGE_ROUNDS, HERO_POWER, HOUSE_NIGHTS, HOUSE_STEAL_CAP, HOUSE_STEAL_FAIL, HOUSE_STEAL_LIST, HOUSE_STEAL_MIN, HOUSE_STEAL_PCT, RAZE_P, RAZE_PAY, RESCUE_FEE, RESCUE_NEED, RESCUE_NEED_EACH, REVENGE_FAIL, REVENGE_MUL, STEAL_FRONT_PCT, STEAL_PCT, WILLOW_NEED, ZHEN_FAIL, ZHEN_PCT, JK_ZHEN_PCT, JK_HOUSE_MUL } from './heroes.ts';
import type { Fight } from './types.ts';
import type { HeroId } from './heroes.ts';
import type { Player, Prompt, PromptRules } from './types.ts';
import { inJk } from './zones.ts';

/** 满江红：坐金牢能砸牢出去的（负责人 2026-12-12；李逵哪个牢都能砍） */
export const JIN_BREAKERS: HeroId[] = ['luzhishen', 'wusong'];
/** 宋江坐金牢花几点绿林让梁山弟兄劫出来（负责人 2026-12-12） */
export const SONGJIANG_OUT = 2;
/** 满江红：坐宋牢花 2 点金国、坐金牢花 2 点宋廷，请对家劫牢（负责人 2026-12-14，人人一样） */
export const RIVAL_OUT = 2;

export const skillMethods = {
  /** 武松（avenger）这会儿记着 foe 的仇 */
  grudgeOn(this: Fuweng, avenger: number, foe: number): boolean {
    return !!this.grudgeOf(avenger, foe) && !this.s.players[avenger].jail;
  },

  /** 武松记着 foe 的那笔仇（过期了 = 没有） */
  grudgeOf(this: Fuweng, avenger: number, foe: number): { amt: number; until: number; why: string } | undefined {
    const g = this.s.players[avenger].grudges?.[foe];
    return g && g.until >= this.s.round ? g : undefined;
  },

  /** 武松吃了亏就记仇：最多记金额最大的 GRUDGE_MAX 笔（负责人 2026-12-10）；同一个仇家又欠一笔就加上去，从这回合重新算 */
  grudge(this: Fuweng, victim: number, foe: number | null, amt: number, why: string): void {
    const s = this.s, p = s.players[victim];
    if (p.hero !== 'wusong' || foe === null || foe === victim || p.out || s.players[foe].out || amt <= 0) return;
    const old = this.grudgeOf(victim, foe), total = (old?.amt ?? 0) + amt;
    // 过期的先清掉，加上这一笔，只留金额最大的 GRUDGE_MAX 笔
    const list = Object.entries(p.grudges ?? {}).filter(([k, g]) => Number(k) !== foe && g.until >= s.round).map(([k, g]) => ({ k: Number(k), g }));
    list.push({ k: foe, g: { amt: total, until: s.round + GRUDGE_ROUNDS, why } });
    list.sort((a, b) => b.g.amt - a.g.amt);
    const kept = list.slice(0, GRUDGE_MAX);
    p.grudges = Object.fromEntries(kept.map(({ k, g }) => [k, g]));
    if (!kept.some(({ k }) => k === foe)) {
      this.log(`${p.name}心里记着更大的仇，${s.players[foe].name}这 ${total} 两就不放在心上了。`, victim);
      return;
    }
    const dropped = list.slice(GRUDGE_MAX).map(({ k }) => s.players[k].name);
    this.log(`${p.name}记下了${s.players[foe].name}的仇（${old ? `又添 ${amt} 两，共 ` : ''}${total} 两），${GRUDGE_ROUNDS} 回合内碰上可以寻仇${dropped.length ? `；和${dropped.join('、')}的小仇就算了` : ''}。`, victim);
  },

  /** 武松停在酒店或酒肆以上的州县：三碗不过冈（负责人 2026-12-06） */
  offerDrink(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i];
    if (p.hero !== 'wusong' || p.jail || p.out) return 'go';
    if (!(t.kind === 'inn' || (t.kind === 'town' && s.level[i] >= 2))) return 'go';
    const have = p.drunk?.n ?? 0, room = DRUNK_MAX - have, cost = this.inf(DRINK_COST);
    if (room <= 0 || p.cash < cost * 3) return 'go';
    const opts = [1, 2, 3].filter((b) => b <= room).map((b) => ({ key: String(b), label: `喝 ${b} 碗（${cost * b} 两${b > 1 ? `，${b - 1}/6 醉倒` : ''}）` }));
    return this.ask({
      kind: 'drink', who, title: '三碗不过冈',
      text: `${t.name}有好酒。武松每喝一碗，比武（劫纲、护纲、拿人、寻仇、劫寨）+1，最多 ${DRUNK_MAX} 碗，醉意留到下一场比武，打完就用完。一次喝两碗以上，掷骰不大于碗数减一就醉倒，下回合歇一回合。${have ? `现在已经有 ${have} 碗的醉意。` : ''}`,
      options: [...opts, { key: 'no', label: '不喝' }],
    });
  },

  /** 时迁停在有别家好汉的格子上：可以偷钱，掷骰定偷多少（负责人 2026-12-06） */
  offerSteal(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who];
    if (p.hero !== 'shiqian' || p.jail) return 'go';
    // 负责人 2026-12-10：同一格、往前一格的都能偷；偷前一格的是夜里摸过去，没人看见，不扣官府
    const front = (p.pos + 1) % BOARD.length;
    const targets = s.players.map((_, k) => k).filter((k) => k !== who && !s.players[k].out && !s.players[k].jail && (s.players[k].pos === p.pos || s.players[k].pos === front) && s.players[k].cash > 0);
    // 负责人 2026-12-21：路过、停下的别家高级房（酒楼以上）也能偷，最多列三座偷得最多的
    const path = [...new Set([p.pos, ...this.stealPath])];
    this.stealPath = [];
    const houses = path.filter((i) => this.houseLoot(who, i) > 0).sort((a, b) => this.houseLoot(who, b) - this.houseLoot(who, a)).slice(0, HOUSE_STEAL_LIST);
    if (!targets.length && !houses.length) return 'go';
    const near = (k: number) => s.players[k].pos === p.pos, pc = (k: number) => +((near(k) ? STEAL_PCT : STEAL_FRONT_PCT) * 100).toFixed(1);
    const own = (i: number) => `${s.players[s.owner[i]!].name}在${BOARD[i].name}的${levelName(i, s.level[i])}`, text: string[] = [];
    if (houses.length) text.push(`${houses.map(own).join('、')}就在${houses.length > 1 ? '这一路上' : '路边'}。时迁可以飞檐走壁摸进去偷东西：掷一颗骰子，每点偷走这座楼过路银的 ${HOUSE_STEAL_PCT * 100}%（从楼主的现银里出），掷 ${HOUSE_STEAL_FAIL} 点失手，什么也没偷到，官府 -1。停在别家楼上的，过路银照样要交。偷一回用掉一次，经过梁山泊补满（最多 ${HOUSE_NIGHTS} 次）。`);
    if (targets.length) text.push(`${targets.map((k) => `${s.players[k].name}（${near(k) ? '同一格' : `前一格${BOARD[front].name}`}）`).join('、')}就在近旁。时迁可以趁夜摸进他的住处偷钱：掷一颗骰子，每点偷走他现银的 ${STEAL_PCT * 100}%（掷 6 偷 ${STEAL_PCT * 600}%）。偷同一格的被人瞧见，官府 -1；偷前一格的要摸黑走过去，每点只偷 ${STEAL_FRONT_PCT * 100}%，但神不知鬼不觉，不扣官府。`);
    if (houses.length + targets.length > 1) text.push('只能偷一处。');
    return this.ask({
      kind: 'steal', who, title: '鼓上蚤',
      text: text.join(''),
      options: [
        ...houses.map((i) => ({ key: `h${i}`, label: `偷${own(i)}（每点 ${this.houseLoot(who, i)} 两，掷 ${HOUSE_STEAL_FAIL} 失手官府 -1）` })),
        ...targets.map((k) => ({ key: String(k), label: `偷${s.players[k].name}的（现银 ${s.players[k].cash} 两，每点 ${pc(k)}%${near(k) ? '，官府 -1' : '，不扣官府'}）` })),
        { key: 'no', label: '不偷' },
      ],
    });
  },

  /** 时迁偷高级房（负责人 2026-12-21）：别家 HOUSE_STEAL_MIN 级以上的州县，每点能偷多少（0 = 偷不了） */
  houseLoot(this: Fuweng, who: number, i: number): number {
    const s = this.s, p = s.players[who], o = s.owner[i];
    if (p.hero !== 'shiqian' || BOARD[i].kind !== 'town' || o === null || o === who || s.players[o].out || s.level[i] < HOUSE_STEAL_MIN || this.isSealed(i) || s.players[o].cash <= 0 || (p.night ?? HOUSE_NIGHTS) <= 0) return 0;
    return Math.max(1, Math.round(Math.min(this.inf(HOUSE_STEAL_CAP), this.rent(i, 7) * HOUSE_STEAL_PCT * (inJk(this.s) ? JK_HOUSE_MUL : 1))));
  },

  /** 李逵劫法场（负责人 2026-12-06）：走过或停在牢城营，可以杀进去劫出一家坐牢的 */
  offerRescue(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], passed = this.passedJail;
    this.passedJail = false;
    if (p.hero !== 'likui' || p.jail || p.out || !passed) return 'go';
    const targets = s.players.map((_, k) => k).filter((k) => k !== who && !s.players[k].out && s.players[k].jail > 0);
    if (!targets.length) return 'go';
    const fee = this.inf(RESCUE_FEE), { add, parts } = this.rescueBonus(who), need = this.rescueNeed(who);
    const pc = Math.round(this.rescueOdds(who) * 100), names = targets.map((k) => s.players[k].name).join('、');
    return this.ask({
      kind: 'rescue', who, title: '劫法场',
      text: `牢城营里关着${names}。黑旋风抡起板斧杀进去，要劫就全劫出来：掷一颗骰子${parts.length ? `（${parts.join('、')}，共 +${add}）` : ''}，到 ${need} 点就劫得成（${RESCUE_NEED} 点起，牢里每多一家多要 ${RESCUE_NEED_EACH} 点），被救的马上出狱，每家给你 ${fee} 两谢银（不够就有多少给多少），你绿林 +1、官府 -1；不到就被官兵拿住，自己下狱、官府 -1。胜算约 ${pc}%。`,
      // 负责人 2026-12-06：必须都劫出来，不能挑
      options: [
        { key: 'all', label: `劫法场（${names}，谢银共 ${targets.reduce((t, k) => t + Math.min(fee, s.players[k].cash), 0)} 两）` },
        { key: 'no', label: '不管' },
      ],
    });
  },

  /** 李逵性起拆房：不分敌我，停在盖了楼的州县上有 RAZE_P 的机会砍掉一级，不退钱 */
  likuiRaze(this: Fuweng, who: number): void {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i], o = s.owner[i];
    if (p.hero !== 'likui' || p.jail || p.out || t.kind !== 'town' || o === null || !s.level[i] || this.rand() >= RAZE_P) return;
    const from = levelName(i, s.level[i]);
    s.level[i]--;
    const mine = o === who, pay = mine ? 0 : Math.round(this.inf(levelCost(i)) * RAZE_PAY);
    this.event(who, '黑旋风性起', `${p.name}在${t.name}吃醉了酒，不分青红皂白抡起板斧，把${mine ? '自家' : `${s.players[o].name}家`}的${from}砍塌了一层${s.level[i] ? `，只剩${levelName(i, s.level[i])}` : '，成了空地'}。${pay ? `赔给${s.players[o].name} ${pay} 两。` : ''}`);
    if (pay) this.charge(who, pay, o);
    if (!mine) this.grudge(o, who, this.inf(levelCost(i)), '砍了他家的楼');
  },

  /** 鲁智深倒拔垂杨柳（负责人 2026-12-11）：停在别家盖了楼的州县上，可以掷骰拔掉一级楼，不赔钱，拔倒了官府 -1 */
  offerWillow(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i], o = s.owner[i];
    if (p.hero !== 'luzhishen' || p.jail || p.out || !(p.willow ?? 0) || t.kind !== 'town' || o === null || o === who || !s.level[i]) return 'go';
    return this.ask({
      kind: 'willow', who, other: o, title: '倒拔垂杨柳',
      text: `${s.players[o].name}在${t.name}盖了${levelName(i, s.level[i])}。鲁智深可以使出倒拔垂杨柳的蛮力，把它掀掉一层：掷一颗骰子，${WILLOW_NEED} 点以上拔得动，拆掉一级楼、不赔钱，但官府 -1；拔不动白费力气。每回经过梁山泊攒一次力气，最多存 1 次（现在 ${p.willow} 次）。`,
      options: [{ key: 'pull', label: `倒拔垂杨柳（${WILLOW_NEED} 点以上拆一级，官府 -1）` }, { key: 'no', label: '算了' }],
    });
  },

  /** 鲁智深拳打镇关西（负责人 2026-12-21）的对手：身家第一的别家（鲁智深自己第一就没有） */
  /** 拳打镇关西打下几成现银：满江红里减半（负责人 2026-12-23） */
  zhenPct(this: Fuweng): number {
    return inJk(this.s) ? JK_ZHEN_PCT : ZHEN_PCT;
  },

  zhenTarget(this: Fuweng, who: number): number {
    const P = this.s.players;
    const alive = P.map((_, k) => k).filter((k) => !P[k].out);
    const top = alive.sort((a, b) => this.worth(b) - this.worth(a))[0];
    return top === undefined || top === who ? -1 : top;
  },

  /** 替最穷的出头：除了鲁智深和挨打的，身家最少的一家（没有就是 -1） */
  zhenPoor(this: Fuweng, who: number, foe: number): number {
    const P = this.s.players;
    return P.map((_, k) => k).filter((k) => k !== who && k !== foe && !P[k].out).sort((a, b) => this.worth(a) - this.worth(b))[0] ?? -1;
  },

  offerZhen(this: Fuweng, who: number, j: number): 'ask' {
    const P = this.s.players, q = P[j];
    const f: Fight = { kind: 'zhen', def: j, atk: who, defs: [], atks: [], resume: 0, at: 0 };
    const pc = Math.round(this.fightOdds(f) * 100), amt = Math.round(q.cash * this.zhenPct()), poor = this.zhenPoor(who, j);
    const give = poor >= 0 ? Math.floor(amt / 2) : 0;
    return this.ask({
      kind: 'zhen', who, other: j, title: '拳打镇关西',
      text: `${q.name}是眼下身家第一的财主，就在路上。鲁智深看不惯他仗势欺人，可以学当年拳打镇关西替穷苦人出头：赢了打下他 ${Math.round(this.zhenPct() * 100)}% 的现银（${amt} 两），${poor >= 0 ? `自己留 ${amt - give} 两、${give} 两送给身家最少的${P[poor].name}` : '都归自己'}，绿林 +1，打完逃往五台山，往前再走一颗骰子的步数（只结算落脚那一格）；打赢了闹出人命官府 -1；输了赔 ${this.inf(ZHEN_FAIL)} 两汤药钱。比武各掷一颗骰子再加：${this.powerText(f)}。胜算约 ${pc}%。`,
      options: [{ key: 'go', label: `拳打镇关西（打下 ${amt} 两）` }, { key: 'no', label: '放他过去' }],
    });
  },

  resolveZhen(this: Fuweng, f: Fight, atkWin: boolean, score: string) {
    const P = this.s.players, lu = P[f.atk], foe = P[f.def];
    if (atkWin) {
      const amt = Math.round(foe.cash * this.zhenPct()), poor = this.zhenPoor(f.atk, f.def), give = poor >= 0 ? Math.floor(amt / 2) : 0;
      this.event(f.atk, '拳打镇关西', `${score}。${lu.name}三拳打翻了${foe.name}，打下 ${amt} 两${give ? `，自己留 ${amt - give} 两，${give} 两送给了${P[poor].name}` : ''}。绿林 +1，官府 -1。`);
      this.charge(f.def, amt - give, f.atk);
      if (give) this.charge(f.def, give, poor);
      this.repFx(f.atk, 'lulin', 1);
      this.grudge(f.def, f.atk, amt, '拳打镇关西打了他');
      f.flee = this.die();
    } else {
      this.event(f.def, '花和尚吃了亏', `${score}。${foe.name}挡住了${lu.name}的拳头，${lu.name}赔 ${this.inf(ZHEN_FAIL)} 两汤药钱。`);
      this.charge(f.atk, this.inf(ZHEN_FAIL), f.def);
    }
    if (f.flee && !lu.out && !lu.jail) {
      this.log(`${lu.name}怕吃官司，一溜烟逃往五台山，往前走 ${f.flee} 步。`, f.atk);
      this.advance(f.atk, f.flee);
    }
  },

  /** 劫法场掷骰的加值：本事、斧劲、绿林兄弟接应 */
  rescueBonus(this: Fuweng, who: number): { add: number; parts: string[] } {
    const p = this.s.players[who], parts: string[] = [];
    if (HERO_POWER[p.hero]) parts.push(`本事 +${HERO_POWER[p.hero]}`);
    if (p.fury) parts.push('斧劲 +1');
    if (p.rep.lulin >= 2) parts.push('绿林兄弟接应 +1');
    if (p.drunk?.n) parts.push(`醉意 +${p.drunk.n}`);
    return { add: parts.reduce((t, x) => t + Number(x.split('+').pop()), 0), parts };
  },

  /** 牢里关着的别家 */
  jailedOthers(this: Fuweng, who: number): number[] {
    const P = this.s.players;
    return P.map((_, j) => j).filter((j) => j !== who && !P[j].out && P[j].jail > 0);
  },

  /** 劫法场要掷到几点：牢里每多一家多要 RESCUE_NEED_EACH */
  rescueNeed(this: Fuweng, who: number): number {
    return RESCUE_NEED + RESCUE_NEED_EACH * Math.max(0, this.jailedOthers(who).length - 1);
  },

  rescueOdds(this: Fuweng, who: number): number {
    const need = this.rescueNeed(who) - this.rescueBonus(who).add;
    return Math.max(0, Math.min(6, 7 - Math.max(1, need))) / 6;
  },

  /** 李逵坐牢时可以不掷对子，抡斧子砍出去 */
  canBreakOut(this: Fuweng): boolean {
    const s = this.s, p = this.cur;
    if (s.phase !== 'start' || !(p.jail > 0)) return false;
    // 满江红（负责人 2026-12-12）：鲁智深、武松坐金牢也能砸牢出去
    return p.hero === 'likui' || (JIN_BREAKERS.includes(p.hero) && this.jailSide(s.turn) === 'jin');
  },

  /** 宋江坐金牢（负责人 2026-12-12）：花 SONGJIANG_OUT 点绿林，梁山弟兄劫出金牢，出狱照常降一星，接着照常掷骰 */
  canLulinOut(this: Fuweng): boolean {
    const s = this.s, p = this.cur;
    return s.phase === 'start' && p.jail > 0 && p.hero === 'songjiang' && this.jailSide(s.turn) === 'jin' && p.rep.lulin >= SONGJIANG_OUT;
  },

  lulinOut(this: Fuweng): boolean {
    if (!this.canLulinOut()) return false;
    const s = this.s, p = this.cur;
    this.repFx(s.turn, 'lulin', -SONGJIANG_OUT);
    p.jail = 0;
    this.event(s.turn, '梁山劫牢', `梁山弟兄听说哥哥陷在金营，连夜杀进牢里，把${p.name}救了出来（绿林 -${SONGJIANG_OUT}）。`);
    this.leaveJail(s.turn);
    return true;
  },

  /** 请对家劫牢（负责人 2026-12-14）：满江红里坐宋牢花 RIVAL_OUT 点金国，坐金牢花 RIVAL_OUT 点宋廷，直接出狱；人人都能用 */
  canRivalOut(this: Fuweng): boolean {
    const s = this.s, p = this.cur;
    if (!inJk(s) || s.phase !== 'start' || p.jail <= 0) return false;
    return (this.jailSide(s.turn) === 'jin' ? p.rep.gov : p.rep.jin) >= this.rivalCost(s.turn);
  },

  rivalCost(this: Fuweng, who: number): number {
    void who;
    return RIVAL_OUT;
  },

  rivalOut(this: Fuweng): boolean {
    if (!this.canRivalOut()) return false;
    const s = this.s, p = this.cur, jin = this.jailSide(s.turn) === 'jin', n = this.rivalCost(s.turn);
    this.repFx(s.turn, jin ? 'gov' : 'jin', -n);
    p.jail = 0;
    this.event(s.turn, jin ? '宋军劫营' : '金人劫牢', jin
      ? `宋军夜袭金营，把${p.name}从金牢里救了出来（宋廷 -${n}）。`
      : `金人的细作买通内应，半夜打开牢门，把${p.name}劫了出去（金国 -${n}）。`);
    this.leaveJail(s.turn);
    return true;
  },

  breakOdds(this: Fuweng, who?: number): number {
    who ??= this.s.turn;
    const need = BREAK_NEED - this.rescueBonus(who).add;
    return Math.max(0, Math.min(6, 7 - Math.max(1, need))) / 6;
  },

  /** 越狱：掷一颗骰子加本事、斧劲、绿林接应，到 BREAK_NEED 点砍出去（官府 -1、绿林 +1，接着照常掷骰）；不到就再挨一回合 */
  breakOut(this: Fuweng): boolean {
    if (!this.canBreakOut()) return false;
    const s = this.s, p = this.cur, x = this.die();
    const { add, parts } = this.rescueBonus(s.turn);
    p.fury = undefined;
    p.drunk = undefined;
    this.beats.push({ t: 'dice', who: s.turn, dice: [x] });
    const how = `掷 ${x}${parts.map((t) => `，${t}`).join('')}，共 ${x + add}（要 ${BREAK_NEED}）`;
    if (x + add >= BREAK_NEED) {
      p.jail = 0;
      if (p.hero !== 'likui') {
        // 鲁智深、武松砸金牢：金国 -1，宋这边战功 +1（有战役在打时）
        const what = p.hero === 'luzhishen' ? '抡起禅杖砸断牢门，一路打出金营' : '一拳打翻看守的金兵，夺了腰刀杀出金营';
        this.event(s.turn, '砸金牢', `${p.name}${what}（${how}）。金国 -1${this.s.fronts?.length ? '，宋这边战功 +1' : ''}。`);
        this.repFx(s.turn, 'jin', -1);
        if (this.s.fronts?.length) this.heroWar('song', 1, s.turn);
        s.dice = [];
        return true;
      }
      this.event(s.turn, '越狱', `${p.name}在牢里发起性来，扭断枷锁，抡起板斧砍翻牢子，杀出了牢城营（${how}）。${this.jailSide(s.turn) === 'jin' ? '金兵' : '官府'}又记下一桩罪，绿林好汉却都叫好。`);
      this.repFx(s.turn, this.jailRep(s.turn), -1);
      // 负责人 2026-12-06：越狱成了绿林 +1
      this.repFx(s.turn, 'lulin', 1);
      s.dice = [];
      return true;
    }
    p.jail++;
    this.log(`${p.name}想${p.hero === 'likui' ? '砍出牢城营' : '砸开金牢'}（${how}），被众牢子死死按住，又挨一回合。`);
    if ((p.jail - 1) % 2 === 0 && this.jailStars(s.turn) > 1) {
      this.log(`${p.name}在牢里吃了两回合官司，罪减一等。`);
      this.jailEase(s.turn);
    }
    s.phase = 'done';
    s.again = false;
    return true;
  },
};

/** 寻仇、抡斧子、喝酒、偷钱、劫法场 */
export const skillPrompts: PromptRules = {
  revenge: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s, P = s.players;
      const amt = this.grudgeOf(who, pr.other!)?.amt ?? 0;
      if (P[who].grudges) delete P[who].grudges![pr.other!];
      if (key === 'go') s.fight = { kind: 'revenge', def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at, amt };
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      if (key === 'no') return 0;
      const g = this.grudgeOf(who, pr.other!)!, w = this.fightOdds({ kind: 'revenge', def: pr.other!, atk: who, defs: [], atks: [], resume: 0, at: 0 });
      return w * (Math.round(g.amt * REVENGE_MUL) + this.localValue(who, -1)) - (1 - w) * this.inf(REVENGE_FAIL);
    },
    target(this: Fuweng, pr: Prompt, key: string) {
      if (key === 'go') return { who: pr.other! };
      return null;
    },
  },
  axe: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s;
      if (key === 'go') s.fight = { kind: 'axe', def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at };
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const P = this.s.players;
      if (key === 'no') return 0;
      const w = this.fightOdds({ kind: 'axe', def: pr.other!, atk: who, defs: [], atks: [], resume: 0, at: 0 });
      return w * P[pr.other!].cash * AXE_PCT - (1 - w) * this.inf(AXE_FAIL) + this.localValue(who, -1);
    },
    target(this: Fuweng, pr: Prompt, key: string) {
      if (key === 'go') return { who: pr.other! };
      return null;
    },
  },
  drink: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s, P = s.players;
      if (key !== 'no') {
        const b = Number(key), cost = this.inf(DRINK_COST) * b, o = s.owner[P[who].pos];
        const n = Math.min(DRUNK_MAX, (P[who].drunk?.n ?? 0) + b);
        P[who].drunk = { n };
        this.log(`${P[who].name}连喝 ${b} 碗，付酒钱 ${cost} 两${o !== null && o !== who ? `给${P[o].name}` : ''}，醉意 ${n} 碗（下一场比武 +${n}）。`, who);
        this.charge(who, cost, o !== null && o !== who ? o : null);
        if (b > 1) {
          const d = this.die();
          if (d <= b - 1) {
            P[who].skip = true;
            this.log(`掷 ${d} 点，${P[who].name}醉倒了，下回合歇一回合。`, who);
          } else this.log(`掷 ${d} 点，${P[who].name}酒量好，没醉倒。`, who);
        }
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const P = this.s.players;
      if (key === 'no') return 0;
      const b = Number(key), want = P.some((_, k) => this.grudgeOf(who, k)) || P.some((q) => q.convoy && !q.out) ? 40 : 12;
      return want * b - this.inf(DRINK_COST) * b - ((b - 1) / 6) * 80;
    },
  },
  willow: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number) {
      if (key !== 'pull') return;
      const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i], o = pr.other!;
      p.willow = Math.max(0, (p.willow ?? 0) - 1);
      const d = this.die();
      if (d < WILLOW_NEED || !s.level[i]) {
        this.event(who, '倒拔垂杨柳', `${p.name}抱住${s.players[o].name}家的${levelName(i, s.level[i])}使劲一拔，掷 ${d} 点，没拔动。`);
        return;
      }
      const from = levelName(i, s.level[i]);
      s.level[i]--;
      this.event(who, '倒拔垂杨柳', `${p.name}掷 ${d} 点，抱住${s.players[o].name}在${t.name}的${from}，连根拔起，掀掉了一层${s.level[i] ? `，只剩${levelName(i, s.level[i])}` : '，成了空地'}。官府 -1。`);
      this.localFx(who, -1);
      this.grudge(o, who, this.inf(levelCost(i)), '拆了他家的楼');
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number) {
      if (key !== 'pull') return 0;
      // 电脑只拆身家在前一半的人家，自己官府不到 +1 不拆（免得被通缉）
      if (!this.ahead(pr.other!) || this.s.players[who].rep.gov < 1) return -1000;
      const i = this.s.players[who].pos, odds = (7 - WILLOW_NEED) / 6;
      return odds * (this.inf(levelCost(i)) * 1.5 + this.localValue(who, -1));
    },
  },
  zhen: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number) {
      if (key === 'go') this.s.fight = { kind: 'zhen', def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at };
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number) {
      if (key === 'no') return 0;
      const P = this.s.players, w = this.fightOdds({ kind: 'zhen', def: pr.other!, atk: who, defs: [], atks: [], resume: 0, at: 0 });
      // 打下的钱一半自留；领头的少了钱自己名次也好看些，算进一点
      return w * (P[pr.other!].cash * this.zhenPct() * 0.75 + 30) - (1 - w) * this.inf(ZHEN_FAIL) ;
    },
    target(this: Fuweng, pr: Prompt, key: string) {
      if (key === 'go') return { who: pr.other! };
      return null;
    },
  },
  steal: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const P = this.s.players;
      if (key.startsWith('h')) {
        const i = Number(key.slice(1)), o = this.s.owner[i]!, per = this.houseLoot(who, i), d = this.die(), lv = levelName(i, this.s.level[i]);
        P[who].night = (P[who].night ?? HOUSE_NIGHTS) - 1;
        if (d <= HOUSE_STEAL_FAIL) {
          this.event(who, '鼓上蚤失手', `${P[who].name}夜里翻进${P[o].name}家的${lv}，掷 ${d} 点，踩响了瓦片被庄客发觉，空手逃了出来。官府 -1。`);
          this.localFx(who, -1, i);
          return;
        }
        const n = Math.min(P[o].cash, per * d);
        this.event(who, '鼓上蚤', `${P[who].name}夜里飞檐走壁翻进${P[o].name}家的${lv}，掷 ${d} 点，从库房里摸走 ${n} 两。`);
        if (n > 0) this.charge(o, n, who);
        this.grudge(o, who, n, '偷了他家的楼');
      } else if (key !== 'no') {
        const k = Number(key), d = this.die(), near = P[k].pos === P[who].pos, pct = near ? STEAL_PCT : STEAL_FRONT_PCT;
        const n = Math.max(0, Math.round(P[k].cash * pct * d));
        this.event(who, '鼓上蚤', `${P[who].name}夜里摸进${P[k].name}的住处，掷 ${d} 点，偷走他现银的 ${+(pct * 100 * d).toFixed(1)}%，共 ${n} 两。${near ? '官府 -1。' : '神不知鬼不觉，官府没察觉。'}`);
        if (n > 0) this.charge(k, n, who);
        this.grudge(k, who, n, '偷了他的钱');
        if (near) this.localFx(who, -1); // 负责人 2026-12-06：偷钱扣官府；2026-12-10 偷前一格的不扣
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const P = this.s.players;
      if (key === 'no') return 0;
      // 掷 HOUSE_STEAL_FAIL 点以上才偷到：期望点数 = Σ(FAIL+1..6) ÷ 6；失手扣官府
      if (key.startsWith('h')) {
        const i = Number(key.slice(1)), ok = (6 - HOUSE_STEAL_FAIL) / 6, gov = this.localValue(who, -1, i);
        return (this.houseLoot(who, i) * (21 - (HOUSE_STEAL_FAIL * (HOUSE_STEAL_FAIL + 1)) / 2)) / 6 + gov * (1 - ok);
      }
      const k = Number(key);
      const near = P[k].pos === p.pos;
      return P[k].cash * (near ? STEAL_PCT : STEAL_FRONT_PCT) * 3.5 + (near ? this.localValue(who, -1) : 0);
    },
    target(this: Fuweng, pr: Prompt, key: string) {
      if (key.startsWith('h')) return { who: this.s.owner[Number(key.slice(1))]! };
      if (key !== 'no') return { who: Number(key) };
      return null;
    },
  },
  rescue: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s, P = s.players;
      if (key !== 'no') {
        const ks = this.jailedOthers(who), need = this.rescueNeed(who);
        const names = ks.map((j) => P[j].name).join('、');
        const { add, parts } = this.rescueBonus(who), x = this.die();
        P[who].fury = undefined;
        const how = `掷 ${x}${parts.map((t) => `，${t}`).join('')}，共 ${x + add}（要 ${need}）`;
        if (x + add >= need) {
          const fees = ks.map((j) => Math.min(this.inf(RESCUE_FEE), P[j].cash));
          this.event(who, '劫法场', `${P[who].name}抡着两把板斧杀进牢城营（${how}），劫出了${names}。${ks.map((j, n) => `${P[j].name}谢他 ${fees[n]} 两`).join('，')}。`);
          ks.forEach((j, n) => {
            P[j].jail = 0;
            if (fees[n] > 0) this.charge(j, fees[n], who);
          });
          this.repFx(who, 'lulin', 1);
        } else {
          this.event(who, '劫法场失手', `${P[who].name}杀进牢城营（${how}），寡不敌众，被官兵拿住，自己也关了进去。`);
          this.sendToJail(who);
          if (who === s.turn) s.again = false;
        }
        this.repFx(who, 'gov', -1);
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const P = this.s.players;
      // 谢银 + 绿林 − 官府；放出比自己富的人要掂量
      if (key === 'no') return 0;
      const ks = this.jailedOthers(who);
      const w = this.rescueOdds(who);
      const gain = ks.reduce((t, k) => t + Math.min(this.inf(RESCUE_FEE), P[k].cash) - Math.max(0, Math.min(200, (this.worth(k) - this.worth(who)) / 8)), 0);
      return w * (gain + this.repValue(who, 'lulin', 1)) - (1 - w) * 150 + this.repValue(who, 'gov', -1);
    },
  },
};
