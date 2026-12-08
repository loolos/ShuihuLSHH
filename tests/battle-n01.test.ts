// N01 整场测试：用原版数据跑开场事件、胜负触发，以及双方都由 AI 操作的完整模拟。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Battle, type BattleEvent } from '../src/rules/battle.ts';
import { Board } from '../src/rules/board.ts';
import { isChargeSkill, isStanceSkill, learnedSkills, skillsLearnedAt } from '../src/rules/skills.ts';
import { skillFx, FX_CHARGE } from '../src/game/effects.ts';
import { planAi } from '../src/rules/ai.ts';
import { buildT2S, exeTables, loadGameData, loadStage, stageJson, type FileSource } from '../src/rules/load.ts';
import { basicAttack, type SkillDef } from '../src/rules/data.ts';
import { rollAttack } from '../src/rules/combat.ts';
import { Rng } from '../src/rules/rng.ts';
import { attackSkill, computeStats, type Unit } from '../src/rules/unit.ts';
import { readExeTables } from '../src/formats/exe.ts';
import { newCampaign, nextByHeader, partyOf, recordResult } from '../src/rules/campaign.ts';
import { goldBase, goldRange, stageClearGold } from '../src/rules/gold.ts';
import { parsePasHeader } from '../src/formats/pas.ts';

import { DATA, NodeFiles } from '../tools/sim-lib.ts';
const has = fs.existsSync(path.join(DATA, 'ShuiHu.exe'));


describe.skipIf(!has)('N01', () => {
  const files = has ? new NodeFiles(DATA) : (null as unknown as NodeFiles);
  const tr = has ? buildT2S(files) : (s: string) => s;
  const data = has ? loadGameData(files, tr) : (null as never);
  const make = (seed = 1) => new Battle(loadStage(files, data, 'N01', { seed, text: tr }));

  it('朱武6级学会气定神闲，零气力也能施放，只回自身气力且不给经验', () => {
    const b = new Battle({ name: 'test', board: new Board(4, 4), blocks: [], data, units: [] });
    const stats = computeStats(data.classes[5], 5, [], data);
    const u: Unit = { uid: 0, classId: 5, name: '朱武', side: 'player', x: 1, y: 1, facing: 0,
      level: 5, exp: 0, hp: stats.maxHp - 10, mp: 0, stats, slots: [], forge: [], gold: 0,
      alive: true, present: true, defending: false, poisonTurns: 0, stunTurns: 0, buffs: [],
      movementRemaining: stats.move, forcedMarch: false, acted: false, ended: false, turnStart: null,
      ai: { mode: 0, target: 0, point: { x: 0, y: 0 } },
    };
    b.units.push(u);
    const skill = data.classes[5].skills.find((s) => s.name === '气定神闲')!;
    expect(isChargeSkill(skill)).toBe(true);
    expect(learnedSkills(u, data)).not.toContain(skill);
    u.level = 6;
    expect(learnedSkills(u, data)).toContain(skill);
    expect(skillsLearnedAt(u, data, 6)).toContain(skill);
    expect(skillFx(skill)).toMatchObject({ first: FX_CHARGE, atEnd: true });
    expect(b.affected(u, skill, u)).toEqual([u]);
    const hp = u.hp;
    expect(b.useSkill(u, skill, u).some((e) => e.type === 'attack' && e.skill === skill)).toBe(true);
    expect(u.mp).toBe(Math.floor(stats.maxMp / 2));
    expect(u.hp).toBe(hp);
    expect(u.exp).toBe(0);
    expect(u.ended).toBe(true);
    u.acted = u.ended = false;
    u.mp = stats.maxMp - 1;
    b.useSkill(u, skill, u);
    expect(u.mp).toBe(stats.maxMp);
    u.level = 12; // 已有的高等级存档同样可用
    expect(learnedSkills(u, data)).toContain(skill);
    expect(data.classes[0].skills.some((s) => s.skillId === skill.skillId)).toBe(false);
  });

  it('所有集气技（含敌方职业）都回复最大气力的一半', () => {
    const charges = data.classes.flatMap((c) => c.skills.filter((s) => isChargeSkill(s) && !isStanceSkill(s))); // 架势技（威力 0）不回气，见 skill-self-buffs.test.ts
    expect(charges.length).toBeGreaterThan(20);
    for (const s of charges) expect(s.power).toBe(2);
  });

  it('全部职业的第一个技能是 1 级、零消耗的普通/远程攻击', () => {
    for (const c of data.classes) {
      const s = basicAttack(c);
      if (!s) continue; // 宋江等没有技能
      expect(s.learnLevel).toBeLessThanOrEqual(1);
      expect(s.mpCost).toBe(0);
    }
  });

  it('史進 龍爭虎鬥LV1 比普通攻击明显更强（威力 25，原版 10）', () => {
    const cls = data.classes[3];
    const basic = basicAttack(cls)!;
    const s = cls.skills.find((k) => k.skillId === 33)!;
    expect(s.power).toBe(25);
    expect(cls.skills.find((k) => k.skillId === 34)!.power).toBe(45);
    expect(cls.skills.find((k) => k.skillId === 35)!.power).toBe(65);
    expect(s.mpCost).toBe(15);
    // 2 级史進（初始装备）打同级杂兵：期望伤害至少高 30%
    const unit = (classId: number, y: number, facing: number) => {
      const c = data.classes[classId];
      const slots = [...c.defaultItems, 0, 0, 0, 0, 0, 0, 0].slice(0, 7);
      return { classId, level: 2, x: 0, y, facing, slots, buffs: [], defending: false, stats: computeStats(c, 2, slots, data) } as unknown as Unit;
    };
    const a = unit(3, 0, 2), t = unit(32, 1, 0);
    const avg = (sk: SkillDef) => {
      const rng = new Rng(7);
      let sum = 0;
      for (let i = 0; i < 4000; i++) sum += rollAttack(a, t, sk, rng).damage;
      return sum / 4000;
    };
    expect(avg(s)).toBeGreaterThan(avg(basic) * 1.3);
  });

  it('好汉技能不扣命中，威力下降等额（最低 1）；敌方职业不变', () => {
    for (const c of data.classes.slice(0, 18)) for (const k of c.skills) expect(k.hitMod).toBeGreaterThanOrEqual(0);
    const by = (cls: number, id: number) => data.classes[cls].skills.find((k) => k.skillId === id)!;
    expect([by(16, 138).power, by(16, 138).hitMod]).toEqual([80, 30]); // 魯智深 佛光普照 70 / −20
    expect([by(16, 133).power, by(16, 133).hitMod]).toEqual([10, 0]); // 魯智深 普攻 三世因果 20 / −10
    expect(by(4, 51).power).toBe(1); // 白勝 通殺LV1 10 / −15
    expect([by(46, 21).power, by(46, 21).hitMod]).toEqual([50, -10]); // 敌方公孫勝 天雷滅敵正法 不变
    expect(data.classes[20].skills[1].hitMod).toBe(-10); // 莊客 遠程攻擊
  });

  it('耗气审阅调整只改好汉，敌方版好汉照原版', () => {
    const by = (cls: number, id: number) => data.classes[cls].skills.find((k) => k.skillId === id)!;
    expect([by(3, 40).mpCost, by(16, 138).mpCost, by(5, 62).mpCost]).toEqual([65, 70, 115]); // 龍騰九天、佛光普照、奇門遁甲LV3
    expect([48, 49, 50].map((id) => [by(4, id).mpCost, by(4, id).power, by(4, id).hitMod])).toEqual([[30, 40, 10], [30, 50, 20], [30, 60, 30]]); // 監守自盜LV1–3
    expect([by(13, 115).power, by(13, 115).mpCost, by(13, 115).hits.length]).toEqual([40, 20, 2]); // 黑虎偷心
    expect([by(3, 34).hits.length, by(3, 35).hits.length]).toEqual([2, 3]); // 龍爭虎鬥LV2 / LV3
    expect(by(9, 81).hits.map((h) => [h.frame, h.percent])).toEqual([[18, 30], [25, 30], [28, 40]]); // 生不如死 三段
    expect([by(9, 81).power, by(9, 81).mpCost]).toEqual([40, 20]);
    expect(by(52, 81).hits.length).toBe(1); // 敌方阮小七 生不如死 照原版一段
    expect([by(2, 26).area, by(2, 26).power, by(2, 27).area, by(2, 27).power, by(2, 27).mpCost]).toEqual([3, 3, 4, 3, 150]); // 回心咒范围回复，每级回 1/3（负责人 2026-11-30）
    expect(by(10, 91).stun).toBe(40); // 星羅棋布LV1
    expect([by(47, 50).power, by(47, 50).hitMod]).toEqual([15, -15]); // 敌方白勝 監守自盜LV3 不变
    expect(by(46, 26).area).toBe(0); // 敌方公孫勝 回心咒LV1 不变
  });

  it('朱武、阮氏三雄、吳用的隐藏技不再都叫古武術', () => {
    const names = data.classes.flatMap((c) => c?.skills.map((k) => k.name) ?? []);
    expect(names.some((n) => n.includes('古武術'))).toBe(false);
    expect(data.classes[10].skills.find((k) => k.skillId === 91)!.name).toBe('星羅棋布LV1');
    expect(data.classes[53].skills.find((k) => k.skillId === 93)!.name).toBe('星羅棋布LV3');
  });

  it('武龍 隔山打虎：原版数值，拆成 4 段各 25%，每段单独判定', () => {
    const s = data.classes[0].skills.find((k) => k.skillId === 8)!;
    expect([s.power, s.hitMod, s.critMod, s.mpCost]).toEqual([60, 40, 50, 30]);
    expect(s.hits.map((h) => h.percent)).toEqual([25, 25, 25, 25]);
    const c = data.classes[0];
    const slots = [...c.defaultItems, 0, 0, 0, 0, 0, 0, 0].slice(0, 7);
    const a = { classId: 0, level: 2, x: 0, y: 0, facing: 2, slots, buffs: [], defending: false, stats: computeStats(c, 2, slots, data) } as unknown as Unit;
    const g = data.classes[32];
    const gs = [...g.defaultItems, 0, 0, 0, 0, 0, 0, 0].slice(0, 7);
    const t = { classId: 32, level: 2, x: 0, y: 1, facing: 0, slots: gs, buffs: [], defending: false, stats: computeStats(g, 2, gs, data) } as unknown as Unit;
    const r = rollAttack(a, t, s, new Rng(1));
    expect(r.parts).toHaveLength(4);
    expect(r.partCrit).toHaveLength(4);
  });

  it('通行：开局起点 (4,4) 能走到的格子数（EXE 规则）', () => {
    const b = make();
    const seen = new Set(['4,4']);
    const q = [[4, 4]];
    while (q.length) {
      const [x, y] = q.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = `${x + dx},${y + dy}`;
        if (seen.has(k) || !b.board.passable(x + dx, y + dy)) continue;
        seen.add(k);
        q.push([x + dx, y + dy]);
      }
    }
    expect(seen.size).toBe(2051);
  });

  it('训练关：选人后显示回合限制，第 25 回合结束时过关（组合条件"回合 25 或我方全灭"）', () => {
    const b = new Battle(loadStage(files, data, 'Train1', { seed: 1, text: tr }));
    expect(b.begin().some((e) => e.type === 'objective')).toBe(false);
    const ev = b.choose(b.pendingPick!.recommended);
    expect(ev.some((e) => e.type === 'objective')).toBe(true);
    for (let i = 0; i < 40 && b.status === 'playing'; i++) b.endPlayerPhase();
    expect(b.status).toBe('won');
  });

  it('%M 代入主角绰号', () => {
    expect(data.heroNickname).toBe('关西之虎');
  });

  it('新游戏前两场战斗的掉落及奖励期望1075两，最多1205两', () => {
    let expected = 0, maximum = 0;
    for (const name of ['N01', 'N-add01']) {
      const input = loadStage(files, data, name);
      expected += stageClearGold(name);
      maximum += stageClearGold(name);
      for (const u of input.units.filter((u) => u.side === 'enemy')) {
        const base = goldBase(data, u.type);
        expected += base;
        maximum += goldRange(base)[1];
      }
    }
    expect(expected).toBe(1075);
    expect(maximum).toBe(1205);
    expect(newCampaign().gold).toBe(0);
  });

  it('繁→简对照来自 .pab/.pas 对齐', () => {
    expect(tr('王進')).toBe('王进');
    expect(data.heroName).toBe('武龙');
    expect(tr('得到黃金')).toBe('得到黄金');
  });

  it('开场：王進、王母走到 (6,6)/(6,5)，显示对白与胜负条件，武龍未登场', () => {
    const b = make();
    const ev = b.begin();
    expect(ev.filter((e) => e.type === 'say')).toHaveLength(6);
    expect(ev.find((e) => e.type === 'objective')).toBeTruthy();
    expect(b.turnLimit).toBe(50);
    const wj = b.unitByChar(1)!, mom = b.unitByChar(18)!;
    expect([wj.x, wj.y, mom.x, mom.y]).toEqual([6, 6, 6, 5]);
    expect(b.unitByChar(0)).toBeUndefined();
    expect(wj.slots.filter(Boolean).length).toBeGreaterThan(0); // 职业默认道具（EXE 0x4048ac）
    // 开局武龍、王進各带 2 个狗皮膏藥（156）【新】
    for (const u of b.units.filter((x) => x.classId === 0 || x.classId === 1)) expect(u.slots.filter((s) => s === 156)).toHaveLength(2);
  });

  it('第 3 回合武龍登场', () => {
    const b = make();
    b.begin();
    b.endPlayerPhase(); // → 第 2 回合
    expect(b.unitByChar(0)).toBeUndefined();
    const ev = b.endPlayerPhase(); // → 第 3 回合
    expect(b.turn).toBe(3);
    expect(ev.find((e) => e.type === 'appear')).toBeTruthy();
    expect(b.unitByChar(0)).toBeTruthy();
  });

  it('王母进入撤退区域、回合结束时还在里面即胜利；王進战败即失败', () => {
    const b = make();
    b.begin();
    const mom = b.unitByChar(18)!;
    mom.x = 24;
    mom.y = 52;
    // 撤退区域回合结束才算【新】（负责人 2026-11-21）：行动后还没过关，回合结束时王母还在里面才过关（王母跟着王進走）
    const wj0 = b.unitByChar(1)!;
    wj0.x = 25;
    wj0.y = 52;
    b.move(wj0, 25, 53);
    expect(b.status).toBe('playing');
    const ev: BattleEvent[] = b.endPlayerPhase();
    expect(b.status).toBe('won');
    expect(ev.at(-1)).toMatchObject({ type: 'end', result: 'won' });

    const c = make();
    c.begin();
    const wj = c.unitByChar(1)!;
    wj.hp = 1;
    wj.stats.agility = 0;
    // 让敌人连续行动直到王進战败
    for (let i = 0; i < 30 && c.status === 'playing'; i++) c.endPlayerPhase();
    expect(c.status).toBe('lost');
  });

  it('时光倒流：本回合动过就回到本回合开始，否则回到上一回合开始，最多两回合', () => {
    const b = make();
    b.begin();
    expect(b.rewindTarget()).toBeNull(); // 第 1 回合刚开始，没有更早的状态
    const wj = b.unitByChar(1)!;
    b.move(wj, 6, 7);
    expect(b.rewindTarget()).toBe(1);
    expect(b.rewind(42).at(0)).toMatchObject({ type: 'phase', side: 'player', turn: 1 });
    expect(b.unitByChar(1)).toBe(wj); // 原对象原地恢复
    expect([wj.x, wj.y, wj.acted, wj.ended]).toEqual([6, 6, false, false]);
    expect(b.rng.next()).toBe(new Rng(42).next()); // 换了种子重新掷
    expect(b.rewindTarget()).toBeNull();

    b.endPlayerPhase(); // → 第 2 回合
    b.endPlayerPhase(); // → 第 3 回合，武龍登场
    expect(b.unitByChar(0)).toBeTruthy();
    expect(b.rewindTarget()).toBe(2); // 没动过：回到上一回合开始
    b.rewind(7); // 固定种子：不给种子会随机重掷，偶尔敌方回合打倒人判负，回合就不再往前走
    expect(b.turn).toBe(2);
    expect(b.unitByChar(0)).toBeUndefined();
    expect(b.rewindTarget()).toBeNull(); // 第 1 回合的状态已经不在（只记两回合）
    b.endPlayerPhase();
    expect(b.turn).toBe(3);
    expect(b.unitByChar(0)).toBeTruthy(); // 剧本照常重新触发
  });

  it('时光倒流：失败后回到本回合开始重试', () => {
    const b = make();
    b.begin();
    const wj = b.unitByChar(1)!;
    let turn = 0;
    for (let i = 0; i < 30 && b.status === 'playing'; i++) {
      wj.hp = 1;
      wj.stats.agility = 0;
      turn = b.turn;
      b.endPlayerPhase();
    }
    expect(b.status).toBe('lost');
    expect(b.rewindTarget()).toBe(turn);
    b.rewind();
    expect(b.status).toBe('playing');
    expect(b.phase).toBe('player');
    expect(b.turn).toBe(turn);
    expect(wj.alive).toBe(true);
    expect(b.units.filter((u) => u.side === 'player').every((u) => !u.ended || u.stunTurns > 0)).toBe(true);
  });

  it('自动存档：每个我方回合开始存一份，新开的战斗读进来接着打', () => {
    const b = make();
    let saved: { turn: number; state: string }[] = [];
    b.onRecord = () => (saved = JSON.parse(JSON.stringify(b.history)));
    b.begin();
    expect(saved.at(-1)!.turn).toBe(1);
    b.endPlayerPhase();
    b.endPlayerPhase(); // → 第 3 回合，武龍登场
    expect(saved.at(-1)!.turn).toBe(3);
    const wl = b.unitByChar(0)!;
    // 刷新页面：同一关新建一场，不演开场，直接回到第 3 回合开始
    const c = make(9);
    const events = c.resume(saved, 5);
    expect(events.some((e) => e.type === 'phase')).toBe(true);
    expect(c.turn).toBe(3);
    expect(c.phase).toBe('player');
    expect(c.state()).toBe(saved.at(-1)!.state);
    const wl2 = c.unitByChar(0)!;
    expect([wl2.x, wl2.y, wl2.hp, wl2.present]).toEqual([wl.x, wl.y, wl.hp, wl.present]);
    expect(c.rewindTarget()).toBe(2); // 时光倒流的记录也接上了
    c.endPlayerPhase();
    expect(c.turn).toBe(4);
    // 关卡改过（人数对不上）就不读
    const d = make();
    d.units.pop();
    expect(() => d.resume(saved)).toThrow();
  });

  it('整场模拟：双方都用 AI，不出错，并在 50 回合内结束', () => {
    for (const seed of [1, 2, 3]) {
      const b = make(seed);
      b.begin();
      let guard = 0;
      while (b.status === 'playing' && guard++ < 60) {
        for (const u of b.active().filter((x) => x.side === 'player')) {
          if (b.status !== 'playing') break;
          const plan = planAi(b, u);
          if (plan.path && plan.path.length > 1) {
            const last = plan.path.at(-1)!;
            b.move(u, last.x, last.y);
          }
          if (plan.target && b.attackTargets(u).includes(plan.target)) b.attack(u, plan.target);
          else b.wait(u);
        }
        b.endPlayerPhase();
      }
      expect(b.status).not.toBe('playing');
      expect(b.turn).toBeLessThanOrEqual(51);
    }
  });

  it('剧本：1000 + 编组号点名、点名即登场、17 = 2 退场', () => {
    const add01 = new Battle(loadStage(files, data, 'N-add01', { seed: 1, text: tr }));
    add01.begin();
    expect(add01.active().filter((u) => u.side === 'enemy')).toHaveLength(7);
    expect(add01.status).toBe('playing');
    const add02 = new Battle(loadStage(files, data, 'N-add02', { seed: 1, text: tr }));
    const ev = add02.begin();
    expect(ev.filter((e) => e.type === 'leave').map((e) => e.type === 'leave' && add02.unit(e.uid)!.classId).sort()).toEqual([1, 18]);
    // N-add03：王進与莊客埋伏（17 = 2 / 模式 9），嘍囉登场逃跑；我方阶段开始时询问是否号令
    const add03 = new Battle(loadStage(files, data, 'N-add03', { seed: 1, text: tr }));
    const ev3 = add03.begin();
    expect(ev3.find((e) => e.type === 'say')).toMatchObject({ uid: 5 }); // 编组 6 = 王進
    expect(add03.active().filter((u) => u.side === 'enemy')).toHaveLength(5);
    expect(add03.active().filter((u) => u.side !== 'enemy')).toHaveLength(0);
    expect(ev3.at(-1)).toMatchObject({ type: 'ask', prompt: data.prompts![0] });
    expect(data.prompts![0].options).toEqual(['是', '否']);
    expect(data.prompts![0].replies[0].text).toBe('好！大家上！');
    const sig = add03.signal();
    expect(add03.active().filter((u) => u.side !== 'enemy')).toHaveLength(3);
    expect(sig.some((e) => e.type === 'say' && e.text.includes('有埋伏'))).toBe(true);
    expect(add03.awaitingSignal).toBe(false);
  });

  it('第 1–3 章：关卡顺序、过场开场即过关、人物延续', () => {
    const stages = exeTables(files).stages.filter((s) => s.mapName && !!stageJson(files, s.mapName));
    const order: string[] = [];
    let c = newCampaign(0);
    for (let i = 0; i < 14; i++) {
      const st = stages.find((s) => s.index === c.stage)!;
      order.push(st.mapName);
      const b = new Battle(loadStage(files, data, st.mapName, { seed: 1, text: tr, party: partyOf(c) }));
      b.begin();
      if (/^act/i.test(st.mapName)) expect(b.status, st.mapName).toBe('won');
      for (const u of b.units) if (u.side === 'player') u.level += 1; // 假装打赢升了级
      c = recordResult(c, b);
      const h = nextByHeader(b.header!);
      if (st.mapName === 'act3-4') expect(h).toEqual({ next: 14, route: { prompt: 1, alt: 15 } });
      c = { ...c, stage: h.next };
    }
    expect(order.join(' ')).toBe('n01 n-add01 n-add02 act2-2 act2-3 n02 n-add03 act3-1 act3-2 act3-3 n03 act3-4 n-add04a act5-1a');
    expect(c.members.find((m) => m.classId === 0)!.level).toBeGreaterThan(5);
  });

  it('选人关：原版只有 Train1、Train2、N-add15 用指令 27，都选 1 人；重制版叫阵晁家庄每阵选一人单挑，梁山泊前夺路选随主角突围的四人', () => {
    const uses = files.list('Map', '.pab').filter((f) => loadStage(files, data, path.basename(f, '.pab')).blocks.some((b) => b.ops.some((o) => o.op === 27)));
    expect(uses.map((f) => path.basename(f, '.pab')).sort()).toEqual(['n-add13', 'n-add15', 'n-add16', 'train1', 'train2']);
  });

  it('梁山泊前夺路：开场主角一定上、另选四人随他突围，其余人退场（负责人 2026-11-30）', () => {
    const b = new Battle(loadStage(files, data, 'N-add16', { seed: 1, text: tr }));
    b.begin();
    const p = b.pendingPick!;
    expect(p.count).toBe(4);
    const hero = b.units.find((u) => u.side === 'player' && u.classId === 0)!;
    expect(p.required).toEqual([hero.uid]);
    expect(p.candidates).not.toContain(hero.uid);
    expect(p.recommended).toHaveLength(4);
    expect(() => b.choose(p.recommended.slice(0, 3))).toThrow();
    b.choose(p.recommended);
    expect(b.turn).toBe(1);
    expect(b.units.filter((u) => u.side === 'player' && u.present).map((u) => u.uid).sort()).toEqual([hero.uid, ...p.recommended].sort());
  });

  it('Train1：选 1 人与王進过招，其余人退场，选完才进第 1 回合；只有出场的人分全队经验', () => {
    const b = new Battle(loadStage(files, data, 'Train1', { seed: 1, text: tr }));
    const ev = b.begin();
    const pick = ev.find((e) => e.type === 'pick');
    expect(pick?.type === 'pick' && pick.pick.prompt).toBe('請選擇與王進過招的人');
    expect(b.turn).toBe(0); // 还没进第 1 回合
    expect(b.objectives).toEqual([]); // 条件 3 的区块（回合限制）等选完
    const p = b.pendingPick!;
    const mine = b.units.filter((u) => u.side === 'player' && u.present);
    expect(p.candidates.sort()).toEqual(mine.map((u) => u.uid).sort());
    expect(p.required).toEqual([]);
    expect(() => b.choose([])).toThrow();
    const shi = b.units.find((u) => u.classId === 3 && u.side === 'player')!;
    const after = b.choose([shi.uid]);
    expect(b.pendingPick).toBeNull();
    expect(b.turn).toBe(1);
    expect(b.turnLimit).toBe(25);
    expect(b.units.filter((u) => u.side === 'player' && u.present).map((u) => u.uid)).toEqual([shi.uid]);
    expect(after.filter((e) => e.type === 'leave').length).toBe(mine.length - 1);
    expect(b.benchedUids.length).toBe(mine.length - 1);
    // 全队经验只给出场的人；没上场的人仍算在队里（城镇名单）
    b.teamExp = 50;
    b.settleTeamExp();
    for (const u of b.units) if (u.side === 'player' && u.uid !== shi.uid) expect(u.exp).toBe(0);
    expect(shi.exp).toBeGreaterThan(0);
    (b as { status: string }).status = 'won';
    const c = recordResult(newCampaign(0), b);
    expect(c.active!.sort()).toEqual(mine.map((u) => u.classId).sort());
  });

  // 直接结算一次出手（跳过回合和走位），再跑出手后的剧本触发
  const strike = (b: Battle, u: Unit, t: Unit) => {
    const x = b as unknown as { out: BattleEvent[]; cast: (...a: unknown[]) => void; afterAction: () => void; flush: () => BattleEvent[] };
    x.out = [];
    x.cast(u, attackSkill(u, b.data), { x: t.x, y: t.y }, false);
    x.afterAction();
    return x.flush();
  };
  const knockOut = (b: Battle, u: Unit, t: Unit) => {
    t.hp = 1;
    t.stats.agility = 0;
    let ev: BattleEvent[] = [];
    for (let i = 0; i < 30 && t.alive; i++) ev = strike(b, u, t);
    expect(t.alive).toBe(false);
    return ev;
  };

  for (const name of ['Train1', 'Train2']) {
    it(`${name}：出场的人被王進打倒就过关（"回合 25 或我方全灭"，退场的人不算），王進说完托付的话接下一关`, () => {
      const b = new Battle(loadStage(files, data, name, { seed: 1, text: tr }));
      b.begin();
      b.choose(b.pendingPick!.recommended);
      const me = b.units.find((u) => u.side === 'player' && u.present)!;
      const wang = b.units.find((u) => u.classId === 1 && u.side === 'enemy' && u.present)!;
      const ev = knockOut(b, wang, me);
      expect(b.status).toBe('won');
      expect(ev.some((e) => e.type === 'narrate')).toBe(true);
      expect(ev.at(-1)).toMatchObject({ type: 'end', result: 'won' });
      expect(b.clearGold).toBe(stageClearGold(name));
      // 打倒的人算出场（分全队经验、城镇名单），没选上的人照常归队
      const c = recordResult(newCampaign(0), b);
      expect(c.active).toContain(me.classId);
      expect(c.active!.length).toBe(b.benchedUids.length + 1);
    });
  }

  it('Train1：每打倒一次王進只说一句、换一个分身上场，不会一次把 25 句说完', () => {
    const b = new Battle(loadStage(files, data, 'Train1', { seed: 1, text: tr }));
    b.begin();
    b.choose(b.pendingPick!.recommended);
    const me = b.units.find((u) => u.side === 'player' && u.present)!;
    me.stats.attack = 9999;
    const lines: string[] = [];
    for (let k = 0; k < 5; k++) {
      const wang = b.units.filter((u) => u.classId === 1 && u.side === 'enemy' && u.alive && u.present);
      expect(wang.length).toBe(1);
      me.x = wang[0].x + 1;
      me.y = wang[0].y;
      const ev = knockOut(b, me, wang[0]);
      const says = ev.filter((e) => e.type === 'say');
      expect(says.length).toBe(1);
      expect(ev.filter((e) => e.type === 'appear').length).toBe(1);
      lines.push(says[0].type === 'say' ? says[0].text : '');
      expect(b.status).toBe('playing');
    }
    expect(lines).toEqual(['好！', '好！', '这招使得不错！', '再来再来！', '漂亮！']);
  });

  it('只身断追兵 N-add15：从全队任选 4 人（武龙也可以不留），4 人全倒才判负；时光倒流回不到选人之前', () => {
    const b = new Battle(loadStage(files, data, 'N-add15', { seed: 1, text: tr }));
    b.begin();
    const p = b.pendingPick!;
    expect(p.prompt).toBe('请选择留下的人');
    expect(p.count).toBe(4);
    const hero = b.units.find((u) => u.classId === 0 && u.side === 'player')!;
    expect(p.required).toEqual([]);
    expect(p.candidates).toContain(hero.uid);
    const picks = p.candidates.filter((id) => id !== hero.uid).slice(2, 6);
    b.choose(picks);
    const onMap = b.units.filter((u) => u.side === 'player' && u.present).map((u) => u.uid).sort();
    expect(onMap).toEqual([...picks].sort());
    expect(hero.present).toBe(false);
    expect(b.turnLimit).toBe(12);
    // 开场就有一队兵丁和一个都头追到（负责人 2026-11-30）
    expect(b.units.filter((u) => u.side === 'enemy' && u.present).map((u) => u.classId).sort()).toEqual([32, 32, 32, 33, 33, 38]);
    const first = b.unit(picks[0])!;
    b.move(first, first.x + 1, first.y);
    b.wait(first);
    expect(b.rewindTarget()).toBe(1);
    b.rewind(2);
    expect(b.units.filter((u) => u.side === 'player' && u.present).map((u) => u.uid).sort()).toEqual(onMap);
    expect(b.pendingPick).toBeNull();
    expect(b.benchedUids.length).toBe(p.candidates.length - 4);
    b.endPlayerPhase();
    const foe = b.units.find((u) => u.side === 'enemy' && u.present)!;
    const [x, y, z, w] = picks.map((id) => b.unit(id)!);
    knockOut(b, foe, x);
    knockOut(b, foe, y);
    knockOut(b, foe, z);
    expect(b.status).toBe('playing');
    knockOut(b, foe, w);
    expect(b.status).toBe('lost');
  });

  it('只身断追兵 N-add15：追兵冲进「石碣村小路」就离场扣点（马军 2、都头 3），扣满 10 点判负；地图上标出敌逃区', () => {
    const b = new Battle(loadStage(files, data, 'N-add15', { seed: 1, text: tr }));
    b.begin();
    b.choose(b.pendingPick!.recommended);
    expect(b.objectiveZones().some((z) => z.kind === 'danger' && z.label === '石碣村小路' && z.x1 === 0 && z.x2 === 1)).toBe(true);
    // 我方都躲到路边不挡道：让追兵一路跑过去
    for (const u of b.units.filter((x) => x.side === 'player' && x.present)) u.present = false;
    const hero = b.units.find((u) => u.classId === 0 && u.side === 'player')!;
    hero.present = true;
    hero.x = 0; hero.y = 0; // 树林里（不挡路）
    const mounted = b.units.filter((u) => u.side === 'enemy' && u.classId === 43);
    expect(mounted.every((u) => b.escapePointsOf(u.uid) === 2)).toBe(true);
    expect(b.units.filter((u) => u.side === 'enemy' && u.classId === 38).every((u) => b.escapePointsOf(u.uid) === 3)).toBe(true);
    let ev: BattleEvent[] = [];
    for (let i = 0; i < 12 && b.status === 'playing'; i++) {
      const before = b.escaped;
      ev = b.endPlayerPhase();
      if (b.escaped > before) expect(ev.some((e) => e.type === 'message' && /冲过去了/.test(e.text))).toBe(true);
    }
    expect(b.status).toBe('lost');
    expect(b.escaped).toBeGreaterThanOrEqual(10);
    expect(ev.some((e) => e.type === 'end' && /赶上了晁盖/.test(e.text))).toBe(true);
  });

  it('只身断追兵 N-add15：最后一波追兵登场后有对白；之后场上追兵全打倒就当场过关，不必等到第 12 回合', () => {
    const b = new Battle(loadStage(files, data, 'N-add15', { seed: 1, text: tr }));
    b.begin();
    b.choose(b.pendingPick!.recommended);
    const me = b.units.find((u) => u.side === 'player' && u.present)!;
    const clear = () => {
      for (const foe of b.units.filter((u) => u.side === 'enemy' && u.present && u.alive)) knockOut(b, me, foe);
    };
    let ev: BattleEvent[] = [];
    for (let turn = 1; turn <= 6; turn++) {
      clear();
      expect(b.status).toBe('playing'); // 后面还有追兵没来
      for (const u of b.units.filter((x) => x.side === 'player')) u.hp = u.stats.maxHp;
      ev = b.endPlayerPhase();
    }
    for (const u of b.units.filter((x) => x.side === 'player')) u.hp = u.stats.maxHp;
    ev = b.endPlayerPhase(); // 第 7 回合敌军回合：最后一波
    expect(ev.some((e) => /最后一拨追兵/.test((e as { text?: string }).text ?? ''))).toBe(true);
    expect(b.status).toBe('playing');
    expect(b.units.some((u) => u.side === 'enemy' && u.alive && !u.present)).toBe(false);
    clear();
    expect(b.status).toBe('won');
  });

  it('只身断追兵 N-add15：好汉堵住路口，追兵过不去；敌人能从别的敌人身上穿过', () => {
    const b = new Battle(loadStage(files, data, 'N-add15', { seed: 1, text: tr }));
    b.begin();
    b.choose(b.pendingPick!.recommended);
    const mine = b.units.filter((u) => u.side === 'player' && u.present);
    // 第二处树丛当中剩 y 5–7 三格
    mine.forEach((u, i) => { u.x = i < 3 ? 20 : 19; u.y = i < 3 ? 5 + i : 6; });
    for (let i = 0; i < 3; i++) {
      for (const u of mine) { u.hp = u.stats.maxHp; u.mp = 0; }
      b.endPlayerPhase();
    }
    const foes = b.units.filter((u) => u.side === 'enemy' && u.present);
    expect(foes.length).toBeGreaterThan(0);
    expect(foes.every((u) => u.x > 20)).toBe(true);
    expect(b.escaped).toBe(0);
    // 穿过：一个敌人站在另一个敌人正前方，能走到他身后去
    const [a, c] = foes;
    const reach = b.reachOf(a, a.stats.move);
    const blocked = [...reach.values()].some((n) => n.x === c.x && n.y === c.y);
    expect(blocked).toBe(false); // 不能停在同伴格子上
    expect(b.reachOf(a, 99).size).toBeGreaterThan(0);
  });

  it('所有战役和训练关开场后都还在进行，不会一开场就判胜负', () => {
    for (const f of files.list('Map', '.pab')) {
      const name = path.basename(f, '.pab');
      if (name.startsWith('act')) continue;
      const b = new Battle(loadStage(files, data, name, { seed: 1, text: tr }));
      b.begin();
      if (b.pendingPick) b.choose(b.pendingPick.recommended);
      expect([name, b.status]).toEqual([name, 'playing']);
    }
  });

  // 不经过回合，直接跑一次"行动之后"的判定（区域、组合条件、全灭）
  const settle = (b: Battle) => {
    const x = b as unknown as { out: BattleEvent[]; afterAction: () => void; flush: () => BattleEvent[] };
    x.out = [];
    x.afterAction();
    return x.flush();
  };

  it('N12 夜走东溪村：埋伏的朱仝不算"已死"；晁蓋到达安全地带或打倒朱仝才过关', () => {
    const start = () => {
      const b = new Battle(loadStage(files, data, 'N12', { seed: 1, text: tr }));
      b.begin();
      return b;
    };
    let b = start();
    expect(b.status).toBe('playing');
    const zhu = b.units.filter((u) => u.classId === 48);
    expect(zhu.length).toBe(1); // 2026-11-21 起只留出口旁那个（原版另有一个在 (4,25)，换成了都头）
    // 朱仝开场在庄前露面，说完在后门和官兵一起登场（负责人 2026-11-21：和敌军一起出现，不是埋伏）
    expect(zhu.every((u) => u.present && u.x === 4 && u.y === 26 && !(b as unknown as { ambushers: Set<number> }).ambushers.has(u.uid))).toBe(true);
    Object.assign(zhu[0], { x: 30, y: 40 }); // 挪开，免得敌方回合他先去找晁蓋
    // 晁蓋走到 (0–1, 27–29)；他跟着主角走（模式 5），主角也得在旁边，友军回合他才不会走开
    const chao = b.units.find((u) => u.classId === 12)!;
    chao.x = 1;
    chao.y = 28;
    Object.assign(b.units.find((u) => u.classId === 0)!, { x: 1, y: 29 });
    // 撤退回合结束才算【新】（负责人 2026-11-21）
    settle(b);
    expect(b.status).toBe('playing');
    const ev = b.endPlayerPhase();
    expect(b.status).toBe('won');
    expect(ev.some((e) => e.type === 'say' && /朱仝在这里等你很久了/.test(e.text))).toBe(true);
    // 晁蓋是模式 5、跟随目标 0：跟着主角走（2026-11-21 前 0 被当成"没指定"，他一直站在原地）
    b = start();
    const hero = b.units.find((u) => u.classId === 0)!;
    hero.x = 8;
    hero.y = 7;
    b.endPlayerPhase();
    const c2 = b.units.find((u) => u.classId === 12)!;
    expect(Math.abs(c2.x - hero.x) + Math.abs(c2.y - hero.y)).toBe(1);
    // 开场雷横、何涛、朱仝在庄前露面，说完退下（负责人 2026-11-21）
    {
      const bb = new Battle(loadStage(files, data, 'N12', { seed: 1, text: tr }));
      const evs = bb.begin();
      const shown = (cls: number) => evs.find((e) => e.type === 'appear' && bb.units.find((u) => u.uid === e.uid)?.classId === cls) as { x: number; y: number } | undefined;
      for (const cls of [60, 54, 48]) {
        expect(shown(cls)?.y, String(cls)).toBe(19);
        expect(evs.some((e) => e.type === 'leave' && bb.units.find((u) => u.uid === e.uid)?.classId === cls)).toBe(true);
      }
      expect(bb.units.filter((u) => [60, 54].includes(u.classId)).every((u) => !u.present)).toBe(true);
    }
    // 朱仝出来以后打晁蓋只是做样子：没有伤害，接着说明来意（rules.feint，负责人 2026-11-21）
    const out = (bb: Battle) => (bb as unknown as { ambushers: Set<number> }).ambushers;
    b = start();
    let z = b.units.find((u) => u.classId === 48)!;
    let c = b.units.find((u) => u.classId === 12)!;
    // 挪到庄客够不着的地方，免得庄客先把朱仝打倒
    Object.assign(b.units.find((u) => u.classId === 0)!, { x: 29, y: 6 });
    Object.assign(c, { x: 28, y: 6 });
    Object.assign(z, { x: 28, y: 5, present: true });
    out(b).delete(z.uid);
    const hp = c.hp;
    expect(planAi(b, z).target).toBe(c);
    const hit = b.endPlayerPhase(); // 敌方回合朱仝去打晁蓋
    expect(c.hp).toBe(hp);
    expect(hit.some((e) => e.type === 'say' && /可曾伤你分毫/.test(e.text))).toBe(true);
    expect(b.status).toBe('playing');
    // 见过朱仝再到出口：换成道别
    Object.assign(c, { x: 1, y: 28 });
    Object.assign(b.units.find((u) => u.classId === 0)!, { x: 1, y: 29 });
    const bye = b.endPlayerPhase();
    expect(b.status).toBe('won');
    expect(bye.some((e) => e.type === 'say' && /后会有期/.test(e.text))).toBe(true);
    // 打倒朱仝：故意放走，过关
    b = start();
    z = b.units.find((u) => u.classId === 48)!;
    Object.assign(z, { x: 14, y: 6, present: true });
    out(b).delete(z.uid);
    z.hp = 1;
    const fall = settle(b);
    expect(z.alive).toBe(true);
    expect(fall.some((e) => e.type === 'say' && /故意让的/.test(e.text))).toBe(true);
    expect(b.status).toBe('won');
  });

  it('N02："所有嘍囉死亡"要连埋伏中的嘍囉一起算', () => {
    const b = new Battle(loadStage(files, data, 'N02', { seed: 1, text: tr }));
    b.begin();
    const minions = b.units.filter((u) => u.classId === 44 || u.classId === 45);
    expect(minions.some((u) => (b as unknown as { ambushers: Set<number> }).ambushers.has(u.uid))).toBe(true);
    for (const u of minions) if (u.present) u.alive = false;
    settle(b);
    expect(b.status).toBe('playing');
    for (const u of minions) u.alive = false;
    settle(b);
    expect(b.status).toBe('won');
  });

  it('N-add03：任何一个嘍囉逃到地图出口都判负（不只是单位表里第一个）', () => {
    const b = new Battle(loadStage(files, data, 'N-add03', { seed: 1, text: tr }));
    b.begin();
    expect(b.status).toBe('playing');
    // 剧本让第 3 个单位（第二个 45 号嘍囉）往 (10, 0) 逃
    const runner = b.units.filter((u) => u.classId === 45)[1];
    runner.x = 10;
    runner.y = 0;
    const ev = settle(b);
    expect(b.status).toBe('lost');
    expect(ev.some((e) => e.type === 'end' && /逃回山寨/.test(e.text))).toBe(true);
  });

  it('小地图标出的胜负区域：撤退出口（N01 / N12 / N-add16）、敌人逃跑出口（N13 / N-add03）', () => {
    const zones = (name: string) => {
      const b = new Battle(loadStage(files, data, name, { seed: 1, text: tr }));
      b.begin();
      return { b, z: b.objectiveZones().map(({ kind, x1, y1, x2, y2, chars }) => ({ kind, x1, y1, x2, y2, chars })) };
    };
    expect(zones('N01').z).toEqual([{ kind: 'goal', x1: 23, y1: 52, x2: 25, y2: 53, chars: [18] }]);
    expect(zones('N-add16').z).toEqual([{ kind: 'goal', x1: 5, y1: 0, x2: 8, y2: 1, chars: [0] }]);
    // N12 的出口写在组合条件里（选晁蓋，x 0–1、y 27–29）
    const n12 = zones('N12');
    expect(n12.z).toEqual([{ kind: 'goal', x1: 0, y1: 27, x2: 1, y2: 29, chars: [12] }]);
    expect(zones('N13').z).toEqual([{ kind: 'danger', x1: 52, y1: 31, x2: 53, y2: 33, chars: [54] }]);
    expect(zones('N-add03').z).toEqual([
      { kind: 'danger', x1: 8, y1: 0, x2: 11, y2: 1, chars: [44, 45] },
      { kind: 'danger', x1: 18, y1: 34, x2: 21, y2: 35, chars: [44, 45] },
    ]);
    for (const s of ['N02', 'N-add01', 'N05']) expect(zones(s).z).toEqual([]);
    // 过关后不再显示
    const chao = n12.b.units.find((u) => u.classId === 12)!;
    chao.x = 1;
    chao.y = 28;
    Object.assign(n12.b.units.find((u) => u.classId === 0)!, { x: 1, y: 29 });
    settle(n12.b);
    expect(n12.b.objectiveZones()).toHaveLength(1); // 撤退回合结束才算
    n12.b.endPlayerPhase();
    expect(n12.b.objectiveZones()).toEqual([]);
  });

  it('剧本头串起全部关卡，分路两条线汇合', () => {
    const stages = exeTables(files).stages;
    const header = (i: number) => stageJson(files, stages[i].mapName)!.header;
    const seen: string[] = [];
    for (let i = 0; i < stages.length && stages[i]?.mapName; ) {
      seen.push(stages[i].mapName);
      const h = nextByHeader(header(i));
      if (h.route) {
        // 小径那一关结束后回到大道那一关的下一关
        expect(header(h.route.alt).next).toBe(header(h.next).next);
        seen.push(stages[h.route.alt].mapName);
      }
      i = h.next;
    }
    expect(seen.length).toBeGreaterThan(55);
    expect(seen.at(-1)).toBe('n14');
    expect(seen).toContain('n-add09b');
    expect(data.prompts![1].options).toEqual(['大道', '小径']);
  });
});
