// Battle 的一部分：时光倒流：每回合存档、回退。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import { REWIND_TURNS, type BattleEvent, type Battle } from './battle.ts';
import { type Unit } from './unit.ts';

export const rewindMethods = {
  /** 会随战斗变化的全部状态（地图、剧本、编组是固定的；随机数单独处理） */
  state(this: Battle): string {
    return JSON.stringify({
      units: this.units, items: this.items, turn: this.turn, phase: this.phase, turnLimit: this.turnLimit, status: this.status,
      objectives: this.objectives, fired: [...this.fired], scriptFlag: this.scriptFlag, turnParam: this.turnParam, flags: [...this.flags],
      pendingDeaths: this.pendingDeaths, teamExp: this.teamExp, clearGold: this.clearGold, ambushers: [...this.ambushers],
      expBySource: this.expBySource, benched: [...this.benched], used: this.used, turnAt: this.turnAt, spectators: [...this.spectators],
      spotters: this.spotters, alerts: this.alerts, calmed: this.calmed, cuju: this.cuju, royale: this.royale, credited: [...this.credited], lastHitBy: this.lastHitBy, fire: this.fire?.save(), blaze: this.blaze, stealthOver: this.stealthOver, coverTrail: this.coverTrail.map((p) => ({ ...p })), bgm: this.bgm, unsealed: [...this.unsealed], trapSeals: this.trapSeals.map((c) => ({ ...c })),
      fought: [...this.fought], duelist: this.duelist, refused: this.refused, drugged: [...this.drugged],
      ...(this.siege ? { carts: [...this.prisonCarts], homes: [...this.homes] } : {}),
      ...(this.ferry ? { ferry: this.ferry } : {}),
      ...(this.cart ? { cartAt: this.cartAt } : {}),
      ...(this.escape ? { escaped: this.escaped } : {}),
    });
  },

  /** 我方回合开始时记一份状态，只留最近 REWIND_TURNS 份 */
  record(this: Battle) {
    if (this.status !== 'playing' || this.phase !== 'player') return;
    this.history.push({ turn: this.turn, state: this.state() });
    while (this.history.length > REWIND_TURNS) this.history.shift();
    this.onRecord?.();
  },

  /**
   * 读自动存档：刚建好、还没 begin() 的战斗直接换成存档里最后一份我方回合开始的状态（开战剧本不再演），
   * 时光倒流的记录一并接上。单位数或编号对不上（关卡改过）时抛错，调用方改为从头开打。
   */
  resume(this: Battle, history: { turn: number; state: string }[], seed?: number): BattleEvent[] {
    const last = history.at(-1);
    if (!last) throw new Error('自动存档是空的');
    const s = JSON.parse(last.state);
    const units = s.units as Unit[];
    if (!Array.isArray(units) || units.length !== this.units.length || units.some((u, i) => u.uid !== this.units[i].uid))
      throw new Error('关卡已改动，自动存档对不上');
    this.out = [];
    this.history = history.slice(-REWIND_TURNS);
    this.restoreState(s);
    this.rng.reseed(seed);
    this.emit({ type: 'phase', side: 'player', turn: this.turn });
    const prompt = this.data.prompts?.[0];
    if (this.awaitingSignal && prompt) this.emit({ type: 'ask', prompt });
    return this.flush();
  },

  /** 本回合开始后有没有变化（行动过、或者已经分出胜负） */
  changedSinceTurnStart(this: Battle) {
    const top = this.history.at(-1);
    return !!top && this.state() !== top.state;
  },

  /**
   * 时光倒流会回到第几回合的开始；不能倒流时为 null。
   * 本回合动过（或打输了）就回到本回合开始，否则回到上一回合开始。
   */
  rewindTarget(this: Battle): number | null {
    if (this.status === 'won') return null;
    if (this.changedSinceTurnStart()) return this.history.at(-1)!.turn;
    return this.history.length >= 2 ? this.history.at(-2)!.turn : null;
  },

  /** 时光倒流：恢复到 rewindTarget() 那一回合的我方回合开始，换种子重新掷随机数 */
  rewind(this: Battle, seed?: number): BattleEvent[] {
    this.out = [];
    if (this.rewindTarget() === null) return [];
    if (!this.changedSinceTurnStart()) this.history.pop();
    this.restoreState(JSON.parse(this.history.at(-1)!.state));
    this.rng.reseed(seed);
    this.emit({ type: 'phase', side: 'player', turn: this.turn });
    const prompt = this.data.prompts?.[0];
    if (this.awaitingSignal && prompt) this.emit({ type: 'ask', prompt });
    return this.flush();
  },

  /** 把 state() 存下的状态装回这场战斗（时光倒流、读自动存档共用） */
  restoreState(this: Battle, s: any) {
    // 单位按原对象原地恢复（画面和 AI 拿着的引用不失效）
    s.units.forEach((u: Unit, i: number) => Object.assign(this.units[i], u));
    this.items.splice(0, this.items.length, ...s.items);
    this.turn = s.turn;
    this.phase = s.phase;
    this.turnLimit = s.turnLimit;
    this.status = s.status;
    this.objectives = s.objectives;
    this.fired = new Set(s.fired);
    this.scriptFlag = s.scriptFlag;
    this.turnParam = s.turnParam;
    this.flags = new Set(s.flags ?? []);
    this.pendingDeaths = s.pendingDeaths;
    this.turnAt = s.turnAt ?? {};
    this.teamExp = s.teamExp;
    this.clearGold = s.clearGold;
    this.ambushers = new Set(s.ambushers);
    this.expBySource = s.expBySource;
    this.benched = new Set(s.benched ?? []);
    this.used = s.used ?? {};
    this.spotters = s.spotters ?? {};
    this.credited = new Set(s.credited ?? []);
    this.lastHitBy = s.lastHitBy ?? {};
    this.fought = new Set(s.fought ?? []);
    this.duelist = s.duelist ?? null;
    this.refused = s.refused ?? {};
    this.drugged = new Set(s.drugged ?? []);
    if (this.cuju && s.cuju) this.cuju = s.cuju;
    if (this.ferry && s.ferry) this.ferry = s.ferry;
    if (this.royale && s.royale) this.royale = s.royale;
    if (this.fire && s.fire) this.fire.load(s.fire);
    this.blaze = s.blaze ?? [];
    this.stealthOver = s.stealthOver ?? false;
    this.coverTrail = s.coverTrail ?? [];
    this.alerts = s.alerts ?? {};
    this.calmed = s.calmed ?? {};
    this.bgm = s.bgm ?? null;
    this.unsealed = new Set(s.unsealed ?? []);
    for (const c of this.trapSeals) this.board.blocked[c.y * this.board.width + c.x] = 0;
    this.trapSeals = (s.trapSeals ?? []).map((c: { x: number; y: number; tile?: number }) => ({ ...c }));
    for (const c of [...this.sealed, ...this.trapSeals]) {
      const i = c.y * this.board.width + c.x;
      this.board.blocked[i] = this.unsealed.has(i) ? 0 : 1;
    }
    if (this.fire || this.blaze.length) this.emit({ type: 'fire', cells: this.fireCells() });
    if (s.spectators) { const sp = this.spectators as Set<number>; sp.clear(); for (const id of s.spectators) sp.add(id); }
    if (s.carts) { const pc = this.prisonCarts as Set<number>; pc.clear(); for (const id of s.carts) pc.add(id); }
    if (s.homes) for (const [id, h] of s.homes) this.homes.set(id, h);
    if (s.cartAt !== undefined) this.cartAt = s.cartAt;
    if (s.escaped !== undefined) this.escaped = s.escaped;
  },
};
