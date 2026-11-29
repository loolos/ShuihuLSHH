// Battle 的一部分：道具：使用、交给、丢弃、装备。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import type { Battle, BattleEvent } from './battle.ts';
import type { Item } from '../formats/goo.ts';
import { itemExp } from './exp.ts';
import { applyBuffs, buffName, canEquip, EQUIP_SLOTS, equipSlotOf, freeBagSlot, isUsable, itemBuffs, itemOf } from './data.ts';
import { dist, hostile, refreshStats, type Unit } from './unit.ts';

export const itemsMethods = {
  /** 可以使用的道具槽（回复、解毒解昏、抗毒抗昏、增益；类型 15–22） */
  usableSlots(this: Battle, u: Unit): number[] {
    if (!this.canAct(u) || this.cuju) return [];
    return u.slots.flatMap((id, k) => (isUsable(itemOf(this.data, id)) ? [k] : []));
  },

  /**
   * 道具能用在谁身上：自己和上下左右相邻格的非敌方单位。
   * 原版"使用"指令（0x409618）调 0x40d5d0(位置, 0, 1)，沿 4 个方向标出距离 0–1 的格子；
   * 执行时（0x409798）只要光标处的单位不是敌方（unit+0x3b ≠ 2）就交给 0x408dc0。
   */
  itemTargets(this: Battle, u: Unit, slot: number): Unit[] {
    if (!this.usableSlots(u).includes(slot)) return [];
    return this.active().filter((t) => dist(u, t) <= 1 && !hostile(u, t));
  },

  /** 使用道具：不算行动、不消耗移动力、不限次数（原版 0x409798 → 0x408dc0 → 0x4094e0，不碰行动结束标志） */
  useItem(this: Battle, u: Unit, slot: number, target: Unit = u): BattleEvent[] {
    this.out = [];
    if (!this.itemTargets(u, slot).includes(target)) return [];
    const area = itemOf(this.data, u.slots[slot])?.area ? this.areaTargets(u) : [];
    const used = u.slots[slot];
    this.applyItem(u, slot, target);
    this.gainExp(u, itemExp(this.rng), 'item');
    u.turnStart = null;
    target.turnStart = null; // 用在别人身上：对方也不能再撤销移动
    for (const x of area) x.turnStart = null;
    this.noteDid(u, 'item', used);
    const fired = this.fired.size;
    this.checkDid();
    // 剧情道具设了标志（公孙胜照天书三回破尽妖法）：flag 区块立刻接着演，不等下一次行动【新】
    if (this.fired.size > fired && this.status === 'playing') this.runCondBlocks();
    return this.flush();
  },

  /**
   * 给予的对象：上下左右相邻的我方人物。原版"給予"指令（0x4095ec）调 0x40d5d0(位置, 1, 1)，
   * 执行时（0x409752）要求对方是我方（unit+0x3b = 0）。
   */
  giveTargets(this: Battle, u: Unit, slot: number): Unit[] {
    if (!this.canAct(u) || u.side !== 'player' || !u.slots[slot] || u.slots[slot] > 200) return [];
    return this.active().filter((t) => t !== u && t.side === 'player' && dist(u, t) === 1);
  },

  /**
   * 给予：放进对方随身物品栏的第一个空位（装备也一样，交过去再由对方装上），打铁次数跟着走；
   * 对方道具栏满了就不给（0x409460 返回 0）。不算行动（0x409752 不碰行动结束标志）。
   */
  giveItem(this: Battle, u: Unit, slot: number, target: Unit): BattleEvent[] {
    this.out = [];
    if (!this.giveTargets(u, slot).includes(target)) return [];
    const it = itemOf(this.data, u.slots[slot])!;
    const k = freeBagSlot(target.slots);
    if (k < 0) {
      this.emit({ type: 'message', text: `${target.name}的道具已滿。` });
      return this.flush();
    }
    target.slots[k] = u.slots[slot];
    target.forge[k] = u.forge[slot] ?? 0;
    this.clearSlot(u, slot);
    u.turnStart = null;
    target.turnStart = null; // 收东西的人也不能再撤销移动（负责人 2026-11-22）
    this.emit({ type: 'message', text: `${u.name}把${this.tr(it.name)}交給了${target.name}。` });
    this.noteDid(u, 'give');
    this.checkDid();
    return this.flush();
  },

  /** 丢弃【新：原版战斗菜单里的丟棄未核对】 */
  discardItem(this: Battle, u: Unit, slot: number): BattleEvent[] {
    this.out = [];
    const it = itemOf(this.data, u.slots[slot]);
    if (!this.canAct(u) || u.side !== 'player' || !it) return [];
    this.clearSlot(u, slot);
    this.emit({ type: 'message', text: `${u.name}丟棄了${this.tr(it.name)}。` });
    return this.flush();
  },

  /**
   * 装备 / 卸下（原版命令 8"裝備"在菜单里直接完成，不算行动）：
   * 物品栏里的装备换进对应的装备栏（原来的换到这一格）；装备栏里的则卸到第一个空的物品栏。
   */
  equipItem(this: Battle, u: Unit, slot: number): BattleEvent[] {
    this.out = [];
    const it = itemOf(this.data, u.slots[slot]);
    if (!this.canAct(u) || u.side !== 'player' || !it) return [];
    let to: number;
    if (slot < EQUIP_SLOTS) {
      to = freeBagSlot(u.slots);
      if (to < 0) {
        this.emit({ type: 'message', text: '道具已滿，無法卸下。' });
        return this.flush();
      }
    } else {
      to = equipSlotOf(it);
      if (to < 0 || !canEquip(this.data.classes[u.classId], it, this.data)) {
        this.emit({ type: 'message', text: `${u.name}不能裝備${this.tr(it.name)}。` });
        return this.flush();
      }
    }
    if (u.storyGear?.[slot] || u.storyGear?.[to]) {
      this.emit({ type: 'message', text: '本场暂以拳脚应战，原武器已妥善保管。' });
      return this.flush();
    }
    [u.slots[slot], u.slots[to]] = [u.slots[to] ?? 0, u.slots[slot]];
    [u.forge[slot], u.forge[to]] = [u.forge[to] ?? 0, u.forge[slot] ?? 0];
    const before = u.stats.move;
    refreshStats(u, this.data);
    this.adjustMovement(u, u.stats.move - before);
    u.turnStart = null;
    this.emit({ type: 'message', text: `${u.name}${slot < EQUIP_SLOTS ? '卸下' : '裝備'}了${this.tr(it.name)}。` });
    this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
    return this.flush();
  },

  canEquipItem(this: Battle, u: Unit, slot: number): boolean {
    const it = itemOf(this.data, u.slots[slot]);
    if (!it || u.side !== 'player' || !this.canAct(u)) return false;
    if (u.storyGear?.[slot] || u.storyGear?.[equipSlotOf(it)]) return false;
    if (slot < EQUIP_SLOTS) return freeBagSlot(u.slots) >= 0;
    return equipSlotOf(it) >= 0 && canEquip(this.data.classes[u.classId], it, this.data);
  },

  clearSlot(this: Battle, u: Unit, slot: number) {
    u.slots[slot] = 0;
    u.forge[slot] = 0;
    if (slot < EQUIP_SLOTS) {
      const before = u.stats.move;
      refreshStats(u, this.data);
      this.adjustMovement(u, u.stats.move - before);
    }
  },

  /** 移动力变了（换装备、增益）时，本回合还没走完的部分跟着变 */
  adjustMovement(this: Battle, u: Unit, delta: number) {
    if (!delta || u.side !== this.phase || u.ended || u.acted) return;
    u.movementRemaining = Math.max(0, u.movementRemaining + delta);
  },

  /** 道具效果（EXE 0x408dc0）：回复、解毒解昏、限时效果；战报按原版"甲使用了某某，乙生命力恢復了 N 點。" */
  applyItem(this: Battle, u: Unit, slot: number, t: Unit = u) {
    const it = itemOf(this.data, u.slots[slot])!;
    this.clearSlot(u, slot);
    this.emit({ type: 'sound', name: 'm10' }); // 使用道具音（EXE 0x408dc0）
    // 群体药（萬靈藥、回春丹，负责人 2026-11-26）：自己和上下左右相邻的友方各按本药回复，选谁都一样
    for (const x of it.area ? this.areaTargets(u) : [t]) this.itemEffect(u, it, x);
  },

  /** 群体药的对象：使用者和相邻的非敌对单位 */
  areaTargets(this: Battle, u: Unit): Unit[] {
    return [u, ...this.active().filter((x) => x !== u && dist(u, x) === 1 && !hostile(u, x))];
  },

  itemEffect(this: Battle, u: Unit, it: Item, t: Unit) {
    const name = this.tr(it.name);
    const hp0 = t.hp, mp0 = t.mp;
    if (it.healHp) t.hp = it.healHp < 0 ? t.stats.maxHp : Math.min(t.stats.maxHp, t.hp + it.healHp);
    if (it.healMp) t.mp = it.healMp < 0 ? t.stats.maxMp : Math.min(t.stats.maxMp, t.mp + it.healMp);
    const who = `${u.name}使用了${name}，${t === u ? '' : t.name}`;
    if (it.healHp) this.emit({ type: 'message', text: it.healHp < 0 ? `${who}生命力全部恢復` : `${who}生命力恢復了${t.hp - hp0}點。` });
    if (it.healMp) this.emit({ type: 'message', text: it.healMp < 0 ? `${who}氣力全部恢復` : `${who}氣力恢復了${t.mp - mp0}點。` });
    let cured = false;
    if ((it.type === 18 || it.curePoison) && t.poisonTurns > 0) (t.poisonTurns = 0), (cured = true);
    if ((it.type === 19 || it.cureStun) && t.stunTurns > 0) {
      t.stunTurns = 0;
      cured = true;
      // 昏迷时这回合本来不能行动；解昏后照常行动【新】
      if (t.side === this.phase && !t.acted) t.ended = false;
    }
    if (cured) this.emit({ type: 'message', text: `${who}狀態恢復正常了！` });
    const buffs = itemBuffs(it);
    const move0 = t.stats.move;
    // 同一道具再用一次：只刷新回合，不叠加【新】
    if (buffs.length) t.buffs = applyBuffs(t.buffs, buffs, name);
    refreshStats(t, this.data);
    this.adjustMovement(t, t.stats.move - move0);
    if (buffs.length) this.emit({ type: 'message', text: `${who}${buffs.map((b) => `${buffName(b.stat)}${b.value ? `+${b.value}` : ''}`).join('、')}，持續 ${Math.max(...buffs.map((b) => b.turns))} 回合。` });
    if (!it.healHp && !it.healMp && !cured && !buffs.length && !it.story) this.emit({ type: 'message', text: `${who}沒有效果。` });
    this.emit({ type: 'hp', uid: t.uid, hp: t.hp, mp: t.mp, delta: t.hp - hp0, mpDelta: t.mp - mp0, text: name });
  },
};
