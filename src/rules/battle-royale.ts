// Battle 的一部分：好汉聚义（吃鸡外传，§15.31）。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import type { Battle } from './battle.ts';
import { key } from './board.ts';
import { BAG_SLOTS, freeBagSlot, itemOf } from './data.ts';
import { firstZone, inZone, mainArea, nextZone, openCells, NPC_TEAM, type Zone } from './royale.ts';
import { type Unit } from './unit.ts';

export const royaleMethods = {
  setupRoyale(this: Battle) {
    const r = this.royaleRules!;
    // 宝箱只刷在开阔的格子上（不刷到地图边上石头后面的角落）
    const area = mainArea(this.board);
    const open = openCells(this.board, area);
    this.royaleArea = open.length ? open : area;
    // 参赛好汉不带药：随身物品栏清空，装备照等级表（编译关卡时配好）
    for (const u of this.units)
      if (u.team !== undefined && u.team !== NPC_TEAM)
        for (const k of BAG_SLOTS) {
          u.slots[k] = 0;
          u.forge[k] = 0;
        }
    this.royale = { zone: firstZone(area), next: null, shrinkAt: 1 + r.shrinkEvery, step: 0, out: [], kills: {}, npcKills: {} };
    this.planShrink();
    this.spawnChests(r.chestStart, false);
  },

  /** 还活着的参赛好汉（小头目不算） */
  royaleHeroes(this: Battle): Unit[] {
    return this.units.filter((u) => u.alive && u.team !== undefined && u.team !== NPC_TEAM);
  },

  /** 还要几回合缩圈（不再缩了为 null） */
  royaleCountdown(this: Battle): number | null {
    const st = this.royale;
    return st?.next ? Math.max(0, st.shrinkAt - this.turn) : null;
  },

  /** 公布下一个圈（radii 用完就不再缩） */
  planShrink(this: Battle) {
    const st = this.royale!, r = this.royaleRules!;
    const radius = r.radii[st.step];
    st.next = radius === undefined ? null : nextZone(this.royaleArea, st.zone, Math.min(radius, st.zone.r), this.rng);
  },

  /**
   * 回合开始：圈外的人先掉血（最大体力的 1/damageDivisor，能掉死），再缩圈、公布下一个圈，再刷宝箱。
   * 先掉血后缩圈：缩圈那一回合新落到圈外的人还有一个回合往里跑（下一个圈早就公布了）。
   */
  royaleTick(this: Battle, t: number) {
    const st = this.royale!, r = this.royaleRules!;
    const dead: Unit[] = [];
    let hurt = 0;
    for (const u of this.active()) {
      if (this.spectators.has(u.uid) || inZone(st.zone, u)) continue;
      const hp0 = u.hp;
      // 小头目不跑圈，在圈外直接倒下（负责人 2026-11-27）；好汉掉最大体力的 1/damageDivisor
      u.hp = u.team === NPC_TEAM ? 0 : Math.max(0, u.hp - Math.max(1, Math.floor(u.stats.maxHp / r.damageDivisor)));
      if (u.team !== NPC_TEAM) hurt++;
      this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: u.hp - hp0, text: '毒圈' });
      if (u.hp <= 0) dead.push(u);
    }
    if (hurt) this.emit({ type: 'message', text: `圈外 ${hurt} 人中了毒，各掉 1/${r.damageDivisor} 体力。` });
    this.royalePoisoned(dead);
    if (this.status !== 'playing') return;
    if (st.next && t >= st.shrinkAt) {
      st.zone = st.next;
      st.step++;
      st.shrinkAt = t + r.shrinkEvery;
      this.planShrink();
      this.emit({ type: 'zone', zone: st.zone, next: st.next });
      this.emit({ type: 'message', text: `毒圈缩小了！${st.next ? `下一圈已经标出，${r.shrinkEvery} 回合后再缩。` : '这是最后一圈。'}` });
      // 缩圈后落在圈外的小头目当场倒下
      const npcs = this.active().filter((u) => u.team === NPC_TEAM && !this.spectators.has(u.uid) && !inZone(st.zone, u));
      for (const u of npcs) {
        this.emit({ type: 'hp', uid: u.uid, hp: 0, mp: u.mp, delta: -u.hp, text: '毒圈' });
        u.hp = 0;
      }
      this.royalePoisoned(npcs);
      if (this.status !== 'playing') return;
      // 被圈甩在外面的宝箱（含掉在地上的药）消失（负责人 2026-11-27：没人能开，留着只占地图）
      const gone = this.items.filter((g) => !inZone(st.zone, g));
      if (gone.length) {
        for (const g of gone) this.items.splice(this.items.indexOf(g), 1);
        for (const g of gone) this.emit({ type: 'chestGone', x: g.x, y: g.y });
        this.emit({ type: 'message', text: `圈外的 ${gone.length} 个宝箱被毒雾吞没了。` });
      }
    }
    if (t > 1 && r.chestEvery > 0 && (t - 1) % r.chestEvery === 0) this.spawnChests(this.royaleChestRefill(), true);
  },

  /**
   * 这一批刷几个宝箱（负责人 2026-11-27：原来每批固定 chestCount 个，人越打越少宝箱越堆越多）：
   * 按还活着的好汉占开局人数的比例缩（向上取整），圈里（下一圈）没开的宝箱已经够每人一个就少刷 / 不刷。
   */
  royaleChestRefill(this: Battle): number {
    const st = this.royale!, r = this.royaleRules!;
    const alive = this.royaleHeroes().length;
    const total = this.units.filter((u) => u.team !== undefined && u.team !== NPC_TEAM).length;
    const want = Math.ceil((r.chestCount * alive) / Math.max(1, total));
    const zone = st.next ?? st.zone;
    const waiting = this.items.filter((g) => inZone(zone, g)).length;
    return Math.max(0, Math.min(want, alive - waiting));
  },

  /** 在下一个圈里（没有就现在的圈）随机的空格上刷宝箱 */
  spawnChests(this: Battle, n: number, announce: boolean) {
    const st = this.royale!, r = this.royaleRules!;
    if (!r.chestItems.length || n <= 0) return;
    const busy = new Set([...this.active().map((u) => key(u.x, u.y)), ...this.items.map((g) => key(g.x, g.y))]);
    const free = (z: Zone) => this.royaleArea.filter((c) => inZone(z, c) && !busy.has(key(c.x, c.y)));
    let cells = free(st.next ?? st.zone);
    if (!cells.length) cells = free(st.zone);
    let placed = 0;
    for (; placed < n && cells.length; placed++) {
      const c = cells.splice(this.rng.int(cells.length), 1)[0];
      const item = r.chestItems[this.rng.int(r.chestItems.length)];
      this.items.push({ x: c.x, y: c.y, item, hidden: false });
      if (announce) this.emit({ type: 'chest', x: c.x, y: c.y, item });
    }
    if (announce && placed) this.emit({ type: 'message', text: `地上冒出了 ${placed} 个宝箱。` });
  },

  /** 毒圈里倒下的人（体力已经是 0） */
  royalePoisoned(this: Battle, dead: Unit[]) {
    for (const u of dead) {
      u.alive = false;
      u.defending = false;
      this.emit({ type: 'die', uid: u.uid });
      this.emit({ type: 'message', text: `${u.name}倒在了毒圈里。` });
      this.pendingDeaths.push(u.classId);
      this.royaleOut(u, null);
    }
    if (dead.length) this.afterAction();
  },

  /** 有人出局：小头目掉药（打倒他的人包里有空就直接拿到，否则落在地上成宝箱）；好汉记进出局顺序 */
  royaleOut(this: Battle, t: Unit, by: Unit | null) {
    const st = this.royale!;
    if (by && by !== t) {
      const tally = t.team === NPC_TEAM ? (st.npcKills ??= {}) : (st.kills ??= {});
      tally[by.uid] = (tally[by.uid] ?? 0) + 1;
    }
    if (t.team === NPC_TEAM) {
      // 毒死的小头目不掉（掉了也在圈外，马上被吞掉）
      const drops = this.royaleRules!.npcs.drops;
      if (by && drops.length) this.royaleLoot(t, by, drops[this.rng.int(drops.length)]);
      return;
    }
    st.out.push(t.uid);
    this.emit({ type: 'message', text: `${t.name}出局${by ? `（被${by.name}打倒）` : ''}，还剩 ${this.royaleHeroes().length} 位好汉。` });
    // 打倒好汉：有机会搜出药、药酒（毒死的不掉）
    const hd = this.royaleRules!.heroDrops;
    if (by && by !== t && hd?.items.length && this.rng.next() < hd.chance) this.royaleLoot(t, by, hd.items[this.rng.int(hd.items.length)]);
  },

  /** 战利品：打倒 t 的好汉包里有空就直接拿到，否则落在 t 旁边的地上成宝箱 */
  royaleLoot(this: Battle, t: Unit, by: Unit | null, item: number) {
    const name = this.tr(itemOf(this.data, item)?.name ?? '');
    const slot = by && by.alive && by.team !== NPC_TEAM ? freeBagSlot(by.slots) : -1;
    if (by && slot >= 0) {
      by.slots[slot] = item;
      by.forge[slot] = 0;
      this.emit({ type: 'message', text: `${by.name}从${t.name}身上搜出了${name}。` });
      return;
    }
    const taken = new Set([...this.active().map((u) => key(u.x, u.y)), ...this.items.map((g) => key(g.x, g.y))]);
    const c = this.board.nearestFree(t.x, t.y, taken);
    if (!c) return;
    this.items.push({ x: c.x, y: c.y, item, hidden: false });
    this.emit({ type: 'chest', x: c.x, y: c.y, item });
    this.emit({ type: 'message', text: `${t.name}掉下了${name}。` });
  },

  killText(this: Battle, u: Unit) {
    const k = this.royaleKills(u);
    return `亲手击败 ${k.heroes} 位好汉${k.npcs ? `、${k.npcs} 个小头目` : ''}`;
  },

  /** 这个人亲手打倒的好汉数、小头目数 */
  royaleKills(this: Battle, u: Unit): { heroes: number; npcs: number } {
    return { heroes: this.royale?.kills?.[u.uid] ?? 0, npcs: this.royale?.npcKills?.[u.uid] ?? 0 };
  },

  /** 胜负：我方的好汉倒下就输（报名次），对手全部出局就赢 */
  royaleEnd(this: Battle): boolean {
    const me = this.units.find((u) => u.side === 'player' && u.team !== undefined);
    if (!me) return false;
    const left = this.royaleHeroes();
    if (!me.alive && this.royaleWatch && left.length > 1) return false;
    if (!me.alive) {
      this.finish('lost', `${me.name}倒下了，名列第 ${left.length + 1} 名（共 ${this.units.filter((u) => u.team !== undefined && u.team !== NPC_TEAM).length} 人），${this.killText(me)}。`);
      return true;
    }
    if (left.length === 1) {
      this.finish('won', `${me.name}力压群雄，成为最后站着的好汉！${this.killText(me)}。`);
      return true;
    }
    return false;
  },
};
