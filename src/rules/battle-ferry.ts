// Battle 的一部分：夺渡口：渡口归属、刷兵、好汉波次与复活（ferries，§15.23.1）。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import type { Battle } from './battle.ts';
import { inZone as inFerry, zoneCenter, zoneDist, type FerryInput, type FerrySide, type FerryState, type FerryZone } from './ferry.ts';
import { type Side, type Unit } from './unit.ts';

export const ferryMethods = {
  setupFerries(this: Battle, f: FerryInput) {
    const st: FerryState = { owner: f.zones.map((_, i) => f.owner?.[i] ?? 'enemy'), points: 0, wave: 0, role: {}, home: {} };
    for (const [uid, i] of Object.entries(f.bind)) { st.home[Number(uid)] = i; st.role[Number(uid)] = 'd'; }
    for (const side of ['ours', 'enemy'] as const) f.pools[side].forEach((ids, i) => ids.forEach((uid) => { st.home[uid] = i; st.role[uid] = 'd'; }));
    this.ferry = st;
    this.ferryFlags();
  },

  /** 算在哪一边：我方、友军（梁山喽啰）一边，敌方一边 */
  ferrySide(this: Battle, u: Unit): FerrySide {
    return u.side === 'enemy' ? 'enemy' : 'ours';
  },

  /** 渡口里两边各有几个人（被绑的、观战的不算） */
  ferryCount(this: Battle, i: number): Record<FerrySide, number> {
    const z = this.ferries!.zones[i];
    const n = { ours: 0, enemy: 0 };
    for (const u of this.active()) if (!this.spectators.has(u.uid) && !this.isBound(u) && inFerry(z, u)) n[this.ferrySide(u)]++;
    return n;
  },

  /** 正在守这个渡口的人（属于这个渡口、分派去守的，活着在场） */
  ferryDefenders(this: Battle, i: number, side: FerrySide) {
    const st = this.ferry!;
    return this.active().filter((u) => st.home[u.uid] === i && st.role[u.uid] === 'd' && this.ferrySide(u) === side);
  },

  /**
   * 这人的任务（AI 17 / 18 和状态栏用）：守 / 夺哪个渡口。守的人渡口丢了就去夺回来；
   * 攻的人去最近一个在对方手里的渡口，都在自己手里就回去守自己的渡口。
   * AI 18（都监亲随）不属于哪个渡口：对方占着渡口就去夺最近的一处，没有就没有任务（照常主动进攻）。
   */
  ferryTask(this: Battle, u: Unit): { kind: 'hold' | 'take'; zone: number } | null {
    const st = this.ferry;
    if (!st || !u.alive || !u.present) return null;
    const side = this.ferrySide(u);
    const raider = st.home[u.uid] === undefined && u.ai.mode === 18;
    if (st.home[u.uid] === undefined && !raider) return null;
    const home = st.home[u.uid];
    if (raider || st.role[u.uid] === 'a') {
      let best = -1, bd = Infinity;
      this.ferries!.zones.forEach((z, i) => {
        if (st.owner[i] === side) return;
        const d = zoneDist(z, u);
        if (d < bd) { bd = d; best = i; }
      });
      if (best >= 0) return { kind: 'take', zone: best };
      // AI 18（都监亲随，负责人 2026-11-28）：对方一处渡口都没有就照常主动进攻
      if (raider) return null;
    }
    return { kind: st.owner[home] === side ? 'hold' : 'take', zone: home };
  },

  /** 状态栏、头顶上的任务字样 */
  ferryTaskLabel(this: Battle, u: Unit): { short: string; text: string } | null {
    const t = this.ferryTask(u);
    if (!t) return null;
    const name = this.ferries!.zones[t.zone].name;
    return t.kind === 'hold' ? { short: '守', text: `守·${name}` } : { short: '夺', text: `夺·${name}` };
  },

  /** 援军到齐后下一次复活要攒到几点；不复活的关是 null */
  nextRevive(this: Battle): number | null {
    const f = this.ferries!, st = this.ferry!;
    if (!f.revive || st.wave < f.waves.length) return null;
    return (f.waves.at(-1)?.at ?? 0) + f.revive * ((st.revived ?? 0) + 1);
  },

  /** 顶栏：援军点数和下一拨（援军到齐后是复活） */
  ferryInfo(this: Battle): { points: number; next?: { at: number; name: string }; held: number } | null {
    const st = this.ferry;
    if (!st) return null;
    const w = this.ferries!.waves[st.wave];
    const nr = w ? null : this.nextRevive();
    // 我方好汉都活着时复活的是两位友军好汉（负责人 2026-12-01）
    const allAlive = !this.units.some((u) => u.side === 'player' && !u.alive);
    const next = w ? { at: w.at, name: w.name } : nr !== null ? { at: nr, name: allAlive ? '复活两位倒下的友军好汉' : '复活一位倒下的好汉' } : undefined;
    return { points: st.points, held: st.owner.filter((o) => o === 'ours').length, ...(next ? { next } : {}) };
  },

  ferryFlags(this: Battle) {
    const held = this.ferry!.owner.filter((o) => o === 'ours').length;
    for (const h of this.ferries!.heldFlags) {
      if (held >= h.n) this.flags.add(h.flag);
      else this.flags.delete(h.flag);
    }
  },

  /**
   * 比人数定归属（负责人 2026-11-28：两方回合结束都判）：我方（含友军）行动完、敌方回合开始前判一次，敌方行动完、下一回合开始时再判一次。
   * 判完守的人不够就叫攻的人回来。
   */
  ferryJudge(this: Battle) {
    const f = this.ferries!, st = this.ferry!;
    const before = st.owner.filter((o) => o === 'ours').length;
    f.zones.forEach((z, i) => {
      const n = this.ferryCount(i);
      const now: FerrySide = n.ours > n.enemy ? 'ours' : n.enemy > n.ours ? 'enemy' : st.owner[i];
      if (now === st.owner[i]) return;
      st.owner[i] = now;
      if (now === 'ours') st.fresh = [...(st.fresh ?? []).filter((k) => k !== i), i];
      this.emit({ type: 'message', text: now === 'ours' ? `梁山好漢奪下了${z.name}！` : `官軍奪回了${z.name}！` });
      this.emit({ type: 'ferry', zone: i, owner: now });
    });
    const held = st.owner.filter((o) => o === 'ours').length;
    // 刚占齐全部渡口：下个敌方回合开始时都监身边加刷一队马军
    if (held === f.zones.length && before < held && f.allHeld?.length) st.allHeldDue = true;
    // 守的人不够了：离渡口最近的攻的人回来补位
    f.zones.forEach((z, i) => {
      const side = st.owner[i];
      const away = this.active().filter((u) => st.home[u.uid] === i && st.role[u.uid] === 'a' && this.ferrySide(u) === side).sort((a, b) => zoneDist(z, a) - zoneDist(z, b));
      for (let k = this.ferryDefenders(i, side).length; k < f.hold && away.length; k++) st.role[away.shift()!.uid] = 'd';
    });
    this.ferryFlags();
  },

  /** 整回合结束（下一回合开始、我方回合之前）：再判一次归属 → 攒援军点数、来援军（或复活）。刷兵在我方 / 敌方回合开始时（ferrySpawn） */
  ferryTick(this: Battle) {
    const f = this.ferries!, st = this.ferry!;
    this.ferryJudge();
    const held = st.owner.filter((o) => o === 'ours').length;
    st.points += held;
    // 好汉援军只在我方手里的渡口登场；一处都没有就先等着，下回合再看（负责人 2026-11-28）
    while (st.wave < f.waves.length && st.points >= f.waves[st.wave].at) {
      const z = this.ourFerryZone();
      if (!z) { this.emit({ type: 'message', text: `${f.waves[st.wave].name}已到江邊，渡口卻都在官軍手裡，只得等奪下渡口再上岸。` }); break; }
      this.landWave(f.waves[st.wave++], z);
    }
    // 援军到齐后攒够点数复活一位倒下的好汉（一次一个）；我方好汉都活着时改成复活两位倒下的友军好汉（负责人 2026-12-01）
    const nr = this.nextRevive();
    if (nr !== null && st.points >= nr) {
      // 开场就在庙旁的好汉回庙旁；后来的援军好汉随机回一处我方渡口，我方一处渡口都没有时援军好汉先不复活
      const fromWave = (u: Unit) => f.waves.some((w) => w.units.includes(u.uid));
      const anyOurs = st.owner.includes('ours');
      const pool = new Set(f.pools.ours.flat());
      const fallenOf = (side: Unit['side']) => this.units.filter((u) => u.side === side && !u.alive && !pool.has(u.uid) && this.homes.has(u.uid) && (anyOurs || !fromWave(u))).sort((a, b) => b.level - a.level);
      const players = fallenOf('player');
      const picked = players.length ? players.slice(0, 1) : this.units.some((u) => u.side === 'player' && !u.alive) ? [] : fallenOf('ally').slice(0, 2);
      if (picked.length) st.revived = (st.revived ?? 0) + 1;
      for (const fallen of picked) {
        const z = fromWave(fallen) ? this.ourFerryZone() : null;
        this.respawn(fallen, undefined, z ? zoneCenter(z) : undefined);
        this.emit({ type: 'message', text: `援軍點數到了 ${nr}：${fallen.name}重整旗鼓，回到${z ? z.name : '廟旁'}再戰！` });
        this.emit({ type: 'hp', uid: fallen.uid, hp: fallen.hp, mp: fallen.mp, delta: 0 });
      }
    }
  },

  /**
   * 渡口刷兵（负责人 2026-11-28：刷出来要能立刻行动）：我方回合开始时我方渡口刷梁山喽啰（和加点数、好汉援军同一时机，喽啰是友军，当回合友军段就动），敌方回合开始时官军渡口刷官兵
   * （和刚占齐渡口时加刷的马军）。新刷的兵：渡口守的人不到 hold 个就守，否则去进攻。
   */
  ferrySpawn(this: Battle, phase: Side) {
    const f = this.ferries!, st = this.ferry!;
    const side: FerrySide = phase === 'enemy' ? 'enemy' : 'ours';
    const ready = (u: Unit) => { u.ended = false; u.acted = false; u.movementRemaining = u.stats.move; u.forcedMarch = false; u.turnStart = null; };
    f.zones.forEach((_, i) => {
      if (st.owner[i] !== side) return;
      const [lo, hi] = f.spawn;
      let n = lo + this.rng.int(hi - lo + 1);
      for (const uid of f.pools[side][i] ?? []) {
        if (n <= 0) break;
        if (!this.offField(uid)) continue;
        const u = this.unit(uid)!;
        st.role[uid] = this.ferryDefenders(i, side).length < f.hold ? 'd' : 'a';
        this.respawn(u);
        ready(u);
        n--;
      }
    });
    if (side === 'enemy' && st.allHeldDue) {
      st.allHeldDue = false;
      const who = (f.allHeld ?? []).filter((uid) => this.offField(uid));
      for (const uid of who) { const u = this.unit(uid)!; this.respawn(u); ready(u); }
      if (who.length) this.emit({ type: 'message', text: '渡口盡失，都監大怒，又遣一隊馬軍殺來！' });
    }
  },

  /**
   * 都监就近派兵夺渡口（负责人 2026-11-28）：每个敌方回合开始、刷完兵之后，我方手里的每处渡口，
   * 都监从还没有任务的敌兵里挑离它最近的几个去夺：刚丢的那回合 3–6 个（随机），之后仍在我方手里每回合再派 2 个（改 AI 17，归这处渡口：夺回后就守）。
   * 没有任务 = 不属于哪个渡口、也不在主动进攻：本阵还在戒备的（AI 2）和都监身边刷出来的亲随（AI 18）。
   * 已经有夺渡任务的不再改，已经主动进攻的也不重新派。
   */
  ferryDispatch(this: Battle) {
    const f = this.ferries!, st = this.ferry!, d = f.dispatch!;
    const by = this.unit(d.by);
    f.zones.forEach((z, i) => {
      if (st.owner[i] !== 'ours') return;
      const pool = this.active().filter((u) => u.side === 'enemy' && u.uid !== d.by && st.home[u.uid] === undefined && (u.ai.mode === 2 || u.ai.mode === 18))
        .sort((a, b) => zoneDist(z, a) - zoneDist(z, b));
      const first = !!st.fresh?.includes(i);
      const n = Math.min(pool.length, first ? d.n[0] + this.rng.int(d.n[1] - d.n[0] + 1) : d.then ?? 0);
      if (!n) return;
      for (const u of pool.slice(0, n)) {
        st.home[u.uid] = i;
        st.role[u.uid] = 'd';
        (st.sent ??= {})[u.uid] = true;
        u.ai.mode = 17;
      }
      if (by && by.alive && by.present) this.emit({ type: 'say', uid: by.uid, speaker: by.name, text: first ? `${z.name}落在賊人手裡！離得近的${n}個，速速給我奪回來！` : `${z.name}還沒奪回來？再去${n}個！` });
      else this.emit({ type: 'message', text: `官軍${n}人轉去奪${z.name}！` });
    });
    st.fresh = [];
  },

  /** 随机挑一处我方手里的渡口，有几处时尽量不挑上一次登场的那处（负责人 2026-11-28）；一处都没有是 null */
  ourFerryZone(this: Battle): FerryZone | null {
    const st = this.ferry!, zones = this.ferries!.zones;
    const mine = zones.map((_, i) => i).filter((i) => st.owner[i] === 'ours');
    if (!mine.length) return null;
    const fresh = mine.length > 1 ? mine.filter((i) => i !== st.lastLand) : mine;
    const i = fresh[this.rng.int(fresh.length)];
    st.lastLand = i;
    return zones[i];
  },

  /** 一拨好汉援军在渡口 z 旁登场 */
  landWave(this: Battle, w: FerryInput['waves'][number], z: FerryZone) {
    const c = zoneCenter(z);
    for (const uid of w.units) {
      const u = this.unit(uid);
      if (!u || !u.alive || u.present) continue;
      u.x = c.x;
      u.y = c.y;
      this.appear(u);
    }
    this.emit({ type: 'message', text: `援軍點數到了 ${w.at}：${w.name}趕到${z.name}！` });
    this.flags.add(w.flag);
  },
};
