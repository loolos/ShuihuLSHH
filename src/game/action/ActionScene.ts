// 江湖快打（docs/design/15.44.md）的画面：地图、人物、红格、飘字。规则在 src/rules/action/engine.ts。
// 玩家有动作就推进一拍（出招 1 秒、走一格 0.5 秒，全场同时播）；玩家不动，已经开始的动作播完，没人再动。
import Phaser from 'phaser';
import type { StageInput } from '../../rules/battle.ts';
import type { Cell } from '../../rules/board.ts';
import type { SkillDef } from '../../rules/data.ts';
import { loadStageMap } from '../../rules/load.ts';
import { ActionBattle, type ActionCommand, type ActionEvent, type ActionRules } from '../../rules/action/engine.ts';
import { attackSkill, DIRS, type Unit } from '../../rules/unit.ts';
import { learnedSkills } from '../../rules/skills.ts';
import { ensureSkill, frameToCanvas, ICON_KEY, prefetchSkills, type Assets } from '../assets.ts';
import { actionMs, castSegmentMs } from '../cast-timing.ts';
import { dirIndex, FX_CHARGE, FX_HEAL, fxChain, fxGroups, fxSpots, skillFx } from '../effects.ts';
import { FLOAT_COLOR } from '../float-text.ts';
import { cellToWorld, depthOf, HALF_H, HALF_W, worldToCell } from '../iso.ts';
import { sound } from '../sound.ts';
import { ACTION, animFor, classHead, EFFECT_FRAME_MS, effectAnim, idleAction, textureFor } from '../sprites.ts';
import { UnitBar } from '../unit-bar.ts';
import { ActionControls } from './controls.ts';

/**
 * 一拍在画面上播多久（ms）。负责人 2026-12-17：动作慢一点，和原版一次普攻差不多。
 * 原版普攻动作约 0.9–1.4 秒、走一格的动作约 0.5 秒，所以出招 / 回气 / 吃药这一拍 1 秒，走一格（和出招后收招的拍）0.5 秒。
 * 动作不压缩，按原速播；下一拍谁开始新动作，就把他还没播完的动作截停。
 */
export const ACT_BEAT_MS = 1000;

/** 按钮上的节奏提示：蓄（前摇）、收（后摇）、晕 N、退 N（击退） */
function timingTag(t: { windup: number; recovery: number; stun: number; knock: number; waves: number; spread: boolean; dash: number }): string {
  return [t.dash ? `冲${t.dash}` : '', t.windup ? '蓄' : '', t.spread ? '扩' : t.waves > 1 ? `${t.waves}波` : '', t.recovery ? '收' : '', t.stun ? `晕${t.stun}` : '', t.knock > 0 ? `退${t.knock}` : t.knock < 0 ? `拉${-t.knock}` : ''].filter(Boolean).join('');
}
export const WALK_BEAT_MS = 500;
/** 特别长的动作（超过这个）才压缩 */
const MAX_ACTION_MS = 1500;
/** 受击最多晚多久显示（特效传得很远时不拖到下一拍以后） */
const MAX_HIT_DELAY_MS = 900;
/** 地上小药包用的图标：原版狗皮膏药（Goods.dab 155 号道具的图标） */
const ITEM_ICON = 155;
/** 场地机关用的原版上层图块（快活林 N05 里的）：酒缸一堆、带刀刺的木栅、草丛 */
export const PROP_TILES = { jar: 547, wall: 437, grass: 813 } as const;
/** 草垛着火用的特效组（回风返火破阵的火） */
export const FX_FIRE = 6;
/** 换了方向后，按住多久才开始走（推一下只转身） */
const TURN_HOLD_MS = 160;

export interface ActionSceneData {
  assets: Assets;
  map: string;
  input: StageInput;
  rules?: Partial<ActionRules>;
  intro?: string;
  /** left：剩下的体力比例、药（多关闯荡带到下一关） */
  onEnd: (won: boolean, text: string, left: { hp: number; potions: number }) => void;
}

const SIDE_COLOR = { player: 0x6fbf5a, ally: 0x2e6e3e, enemy: 0xd0603e } as const;

interface View {
  spr: Phaser.GameObjects.Sprite;
  bar: UnitBar;
  head: number;
  /** 正在出手 / 受击，播完才回待机 */
  acting: boolean;
}

export class ActionScene extends Phaser.Scene {
  private assets!: Assets;
  private data0!: ActionSceneData;
  battle!: ActionBattle;
  private views = new Map<number, View>();
  /** 地上药包的图 */
  private itemViews = new Map<number, Phaser.GameObjects.Image>();
  /** 机关的图和火 */
  private propViews = new Map<number, { img: Phaser.GameObjects.Image; fire?: Phaser.GameObjects.Sprite }>();
  private warnG!: Phaser.GameObjects.Graphics;
  private flashG!: Phaser.GameObjects.Graphics;
  private controls!: ActionControls;
  /** 下一拍最早什么时候开始 */
  private nextAt = 0;
  /** 换方向后要按住到这个时候才走 */
  private holdUntil = 0;
  private frozen = false;
  /** 这一拍在画面上多长 */
  private beatLen = WALK_BEAT_MS;
  /** 这一拍每个挨打的人在画面上多久后受击（跟出手命中帧和特效同步） */
  private hitDelay = new Map<number, number>();
  /** 这一拍每个出手的人打中的时刻（按位置对不上挨打的人时用；画面里的位置是这一拍走完以后的） */
  private castDelay = new Map<number, number>();
  private ended = false;
  private started = false;
  /** 点地图走路的目的地（点了敌人就是敌人站的格）；摇杆、按键一动就取消 */
  private route: Cell | null = null;
  private routeG!: Phaser.GameObjects.Graphics;

  constructor() {
    super('action');
  }

  init(data: ActionSceneData) {
    this.data0 = data;
    this.assets = data.assets;
    this.views = new Map();
    this.itemViews = new Map();
    this.propViews = new Map();
    this.nextAt = 0;
    this.holdUntil = 0;
    this.frozen = false;
    this.ended = false;
    this.started = false;
    this.route = null;
  }

  create() {
    const { files } = this.assets;
    const loaded = loadStageMap(files, this.data0.map);
    if (!loaded) throw new Error(`找不到地图 ${this.data0.map}`);
    const { map } = loaded;
    this.battle = ActionBattle.fromStage(this.data0.input, this.data0.rules);
    const b = this.battle;

    for (let y = 0; y < map.height; y++)
      for (let x = 0; x < map.width; x++)
        map.cells[y * map.width + x].forEach((l, k) => {
          if (k === 0 && l.tile === 0) return;
          const p = cellToWorld(x, y, l.flags);
          const lib = k === 0 ? 'ground' : 'upper';
          const fr = this.assets[lib].frame(l.tile);
          const key = textureFor(this, `${lib}:${l.tile}`, () => frameToCanvas(fr, this.assets.palette));
          this.add
            .image(p.x, p.y, key)
            .setOrigin(fr.anchorX / Math.max(1, fr.width), fr.anchorY / Math.max(1, fr.height))
            .setDepth(k === 0 ? -2 : depthOf(x, y, k));
        });
    this.warnG = this.add.graphics().setDepth(-1);
    this.flashG = this.add.graphics().setDepth(-0.9);
    this.routeG = this.add.graphics().setDepth(-0.8);
    // 点地图走路（负责人 2026-12-17）：点一下（没拖动）就走过去，点敌人就走到他旁边
    let down: { x: number; y: number } | null = null;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => (down = { x: p.x, y: p.y }));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (!down || Math.hypot(p.x - down.x, p.y - down.y) > 10) return;
      down = null;
      this.tapAt(p.x, p.y);
    });

    const skills = b.units.map((u) => ({ classId: u.classId, skills: [attackSkill(u, this.assets.data), ...learnedSkills(u, this.assets.data)] }));
    void prefetchSkills(this.assets, skills);
    const all = skills.flatMap((x) => x.skills);
    sound.preload(['46', '44', 'm12', 'm05', 'm09', 'm07', ...sound.skillSounds(all), ...all.flatMap((s) => fxGroups(s)).map((g) => String(g + 1))]);
    for (const u of b.units) this.spawn(u);
    for (const o of b.props) this.spawnProp(o);

    const cam = this.cameras.main;
    cam.setZoom(this.scale.width < 700 || this.scale.height < 500 ? 1 : 1.4);
    cam.roundPixels = true;
    const pv = this.views.get(b.player.uid)!;
    cam.startFollow(pv.spr, true, 0.2, 0.2, 0, 40);
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => this.zoomBy(dy > 0 ? 1 / 1.2 : 1.2));
    this.input.keyboard?.on('keydown', (e: KeyboardEvent) => {
      if (e.key === '+' || e.key === '=') this.zoomBy(1.25);
      else if (e.key === '-' || e.key === '_') this.zoomBy(1 / 1.25);
    });

    this.controls = new ActionControls(b.player.name, b.moves.slice(1).map((s, i) => ({ name: this.assets.tr(s.name), mp: b.mpCost(i + 1), tag: timingTag(b.moveTiming(i + 1)) })), this.data0.intro ?? '');
    this.events.once('shutdown', () => {
      this.controls.destroy();
      this.anims.resumeAll();
    });
    this.refreshHud();
  }

  update(time: number) {
    try {
      this.tick(time);
    } catch (e) {
      // 画面出错（比如某个动作的图还没下载好）也不能让整个关卡停住：这一拍的规则已经结算，下一拍照常
      console.error('江湖快打', e);
      this.nextAt = time + WALK_BEAT_MS;
    }
  }

  private tick(time: number) {
    if (this.ended || this.battle.status !== 'playing') return;
    if (time < this.nextAt) return;
    const cmd = this.command(time);
    if (!cmd) {
      if (!this.frozen) {
        // 玩家不动：这一拍已经开始的动作照样播完，只是没人开始新的动作（负责人 2026-12-17）
        this.frozen = true;
        this.refreshHud();
      }
      return;
    }
    if (this.frozen) {
      this.frozen = false;
    }
    if (!this.started) {
      this.started = true;
      this.time.delayedCall(4000, () => this.controls.hideIntro());
    }
    const ev = this.battle.beat(cmd);
    const len = cmd.kind === 'move' || cmd.kind === 'wait' ? WALK_BEAT_MS : ACT_BEAT_MS;
    this.beatLen = len;
    this.nextAt = time + len;
    this.play(ev);
    if (this.battle.player.alive) this.drawBar(this.battle.player);
    this.showStuns(); // 慢慢回的体力、气不出事件，这里补画头上的条
    this.refreshHud();
  }

  /** 击退落地扬起的尘土：几团灰色小圆往外散开、变淡 */
  private dust(x: number, y: number, depth: number) {
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI * 2 * i) / 6 + Math.random() * 0.5;
      const c = this.add.circle(x, y, 4 + Math.random() * 3, 0xb8a888, 0.7).setDepth(depth);
      this.tweens.add({
        targets: c, x: x + Math.cos(ang) * 18, y: y + Math.sin(ang) * 9 - 4, scale: 1.8, alpha: 0, duration: 380,
        ease: 'Quad.easeOut', onComplete: () => c.destroy(),
      });
    }
  }

  /** 晕着的人染成淡蓝（每拍刷新） */
  private showStuns() {
    for (const u of this.battle.units) {
      const v = this.views.get(u.uid);
      if (!v || !u.alive) continue;
      if (this.battle.stunned(u.uid)) v.spr.setTint(0x90b0ff);
      else if (v.spr.isTinted && !v.acting) v.spr.clearTint();
    }
  }

  /** 缩放画面：顶栏的 ＋ / －、鼠标滚轮、键盘 + / -（负责人 2026-12-17） */
  zoomBy(f: number) {
    const cam = this.cameras.main;
    cam.setZoom(Phaser.Math.Clamp(cam.zoom * f, 0.4, 3));
  }

  /** 点地图：走过去（点敌人 = 走到他旁边）；x、y 是画面坐标 */
  private tapAt(x: number, y: number) {
    const w = this.cameras.main.getWorldPoint(x, y);
    const c = worldToCell(w.x, w.y);
    if (!this.battle.board.inBounds(c.x, c.y) || this.ended) return;
    this.route = c;
    this.drawRoute();
  }

  /** 这一拍玩家做什么；null = 没操作（不推进拍子） */
  private command(time: number): ActionCommand | null {
    const b = this.battle;
    if (b.playerBusy) return { kind: 'wait' };
    const k = this.controls.take();
    if (k || this.controls.busy()) this.setRoute(null);
    if (k?.kind === 'skill' && b.canUse(k.slot)) return k;
    if (k?.kind === 'skill') sound.sfx('m02'); // 气不够
    // 吃不了（没药、满血）就当没按，摇杆照常能用（原来直接返回「不动」，按着药键时整个人卡住）
    if (k?.kind === 'potion' && b.potions > 0 && b.player.hp < b.player.stats.maxHp) return k;
    const dir = this.controls.dir();
    if (dir === null && this.route && !k) {
      const d = b.routeDir(this.route);
      const target = b.enemies.find((e) => e.x === this.route!.x && e.y === this.route!.y);
      if (d === null) {
        // 到了；点的是敌人就转过去对着他
        if (target && Math.abs(target.x - b.player.x) + Math.abs(target.y - b.player.y) === 1) {
          const f = target.x > b.player.x ? 3 : target.x < b.player.x ? 1 : target.y > b.player.y ? 2 : 0;
          this.playEvents(b.turn(f));
        }
        this.setRoute(null);
        return null;
      }
      return { kind: 'move', dir: d };
    }
    if (dir !== null) {
      if (b.player.facing !== dir) {
        // 推一下只转身（不推进时间）；按住才走
        this.playEvents(b.turn(dir));
        this.holdUntil = time + TURN_HOLD_MS;
        return null;
      }
      if (time >= this.holdUntil) return { kind: 'move', dir };
      return null;
    }
    if (k?.kind === 'charge') return k;
    return null;
  }

  private setRoute(c: Cell | null) {
    if (!this.route && !c) return;
    this.route = c;
    this.drawRoute();
  }

  private drawRoute() {
    this.routeG.clear();
    if (this.route) this.diamond(this.routeG, this.route, 0x80e0ff, 0.35, true);
  }

  private refreshHud() {
    const b = this.battle;
    const p = b.player;
    this.controls.update({ hp: p.hp, maxHp: p.stats.maxHp, mp: p.mp, maxMp: p.stats.maxMp, potions: b.potions, beat: b.beatNo, still: this.frozen, usable: b.moves.map((_, i) => b.canUse(i)), cds: b.moves.map((_, i) => b.cooldown(i)), enemies: b.enemies.length });
    this.drawWarnings();
  }

  // ───────────── 人物 ─────────────

  private spawn(u: Unit) {
    const p = cellToWorld(u.x, u.y);
    const spr = this.add.sprite(p.x, p.y, '__DEFAULT').setDepth(depthOf(u.x, u.y, 8));
    const bar = new UnitBar(this);
    this.views.set(u.uid, { spr, bar, head: classHead(this.assets, u.classId), acting: false });
    this.pose(u);
  }

  private pose(u: Unit) {
    const v = this.views.get(u.uid);
    if (!v) return;
    const key = animFor(this, this.assets, u.classId, idleAction(this.assets, u.classId), u.facing) ?? animFor(this, this.assets, u.classId, ACTION.walk, u.facing);
    if (key) {
      v.spr.play(key);
      v.spr.anims.pause(v.spr.anims.currentAnim!.frames[0]);
    }
    this.drawBar(u);
  }

  private drawBar(u: Unit) {
    const v = this.views.get(u.uid);
    if (!v) return;
    const x = v.spr.x, y = v.spr.y;
    const w = 30;
    const rows: [number, number][] = [[SIDE_COLOR[u.side], u.hp / Math.max(1, u.stats.maxHp)]];
    if (u.side === 'player') rows.push([0xe0c040, u.mp / Math.max(1, u.stats.maxMp)]);
    const top = y - v.head - 3 - (rows.length * 3 + 1);
    v.bar.clear().setDepth(v.spr.depth + 0.5);
    if (!u.alive) return;
    v.bar.fillStyle(0x000000, 0.7).fillRect(x - w / 2 - 1, top, w + 2, rows.length * 3 + 1);
    rows.forEach(([c, r], i) => v.bar.fillStyle(c, 1).fillRect(x - w / 2, top + 1 + i * 3, Math.round(w * Math.min(1, Math.max(0, r))), 2));
  }

  /** 播一次动作（出手 / 受击），时长压到 ms 以内，播完回待机 */
  /** 截停这个人还没播完的动作（不回站姿，接下来马上要播新的） */
  private cut(v: { spr: Phaser.GameObjects.Sprite; acting: boolean }) {
    v.spr.off('animationcomplete');
    v.spr.anims.timeScale = 1;
    v.acting = false;
  }

  /** 播一个动作：按原速，只有特别长的才压到 MAX_ACTION_MS；正在播的旧动作截停 */
  private playOnce(u: Unit, action: number, skill?: SkillDef) {
    const v = this.views.get(u.uid);
    if (!v) return;
    let key: string | null = null;
    try {
      key = animFor(this, this.assets, u.classId, action, u.facing, 0);
    } catch {
      // 出手动作的图还在后台下载：这一下不播，下次就有了
      if (skill) void ensureSkill(this.assets, u.classId, skill);
      return;
    }
    if (!key) return;
    const natural = actionMs(this.assets, u.classId, action, u.facing) ?? 0;
    this.cut(v);
    v.acting = true;
    v.spr.play(key);
    v.spr.anims.timeScale = natural > MAX_ACTION_MS ? natural / MAX_ACTION_MS : 1;
    v.spr.once('animationcomplete', () => {
      v.spr.anims.timeScale = 1;
      v.acting = false;
      if (u.alive) this.pose(u);
    });
  }

  // ───────────── 事件 ─────────────

  private play(ev: ActionEvent[]) {
    this.flashG.clear();
    this.hitDelay.clear();
    this.castDelay.clear();
    this.playEvents(ev);
  }

  private playEvents(ev: ActionEvent[]) {
    for (const e of ev) {
      try {
        this.playEvent(e);
      } catch (err) {
        console.error('江湖快打', e.type, err);
      }
    }
  }

  /** now：已经等过命中时刻，不再延后 */
  private playEvent(e: ActionEvent, now = false) {
    const b = this.battle;
    {
      const u = 'uid' in e ? b.unit(e.uid) : undefined;
      switch (e.type) {
        case 'face':
          if (u && !this.views.get(u.uid)?.acting) this.pose(u);
          break;
        case 'move': {
          const v = this.views.get(e.uid);
          if (!v || !u) break;
          if (u === this.battle.player) sound.sfx('m09'); // 主角走一格响一声脚步（原版开始移动的声音）
          // 上一个动作还没播完就开始走：截停
          this.cut(v);
          this.tweens.killTweensOf(v.spr);
          const from = cellToWorld(e.from.x, e.from.y);
          v.spr.setPosition(from.x, from.y);
          const key = animFor(this, this.assets, u.classId, ACTION.walk, e.facing);
          if (key && v.spr.anims.currentAnim?.key !== key) v.spr.play(key);
          else v.spr.anims.resume();
          v.spr.setDepth(depthOf(Math.max(e.from.x, e.to.x), Math.max(e.from.y, e.to.y), 8));
          const p = cellToWorld(e.to.x, e.to.y);
          this.tweens.add({
            targets: v.spr, x: p.x, y: p.y, duration: Math.min(WALK_BEAT_MS, this.beatLen),
            onUpdate: () => this.drawBar(u),
            onComplete: () => {
              v.spr.setDepth(depthOf(e.to.x, e.to.y, 8));
              // 下一拍不接着走就停在站姿（走路动画停在第一帧）
              this.time.delayedCall(40, () => {
                if (!v.acting && u.alive && !this.tweens.isTweening(v.spr)) this.pose(u);
              });
            },
          });
          break;
        }
        case 'cast':
          if (u) this.cast(u, e.skill, e.at, e.area, e.wave);
          break;
        case 'warn':
          if (u) {
            // 普攻（弓箭手拉弓）不飘招式名，只亮红格
            if (e.skill !== attackSkill(u, this.assets.data)) this.float(u, this.assets.tr(e.skill.name), u.side === 'player' ? '#ffffff' : '#ffb070');
            // 起手：出手动作播到一半停住（蓄力）
            this.pose(u);
          }
          break;
        case 'hit': {
          if (!u) break;
          const wait = now ? 0 : this.hitDelay.get(u.uid) ?? this.castDelay.get(e.by) ?? 0;
          if (wait > 0) {
            this.time.delayedCall(wait, () => this.playEvent(e, true));
            break;
          }
          sound.hurt(e.crit);
          this.float(u, String(e.damage), FLOAT_COLOR.damage);
          if (e.crit) this.float(u, '必杀', '#ffe060', 1);
          if (e.stun > 0) this.float(u, `晕 ${e.stun}`, '#a0c8ff', e.crit ? 2 : 1);
          const v = this.views.get(u.uid);
          if (v && !v.acting && e.hp > 0) this.playOnce(u, ACTION.hurt);
          v?.spr.setTint(0xff8080);
          this.time.delayedCall(120, () => (this.battle.stunned(u.uid) ? v?.spr.setTint(0x90b0ff) : v?.spr.clearTint()));
          this.drawBar(u);
          if (u === b.player) this.cameras.main.shake(80, 0.003);
          break;
        }
        case 'restore':
          if (!u) break;
          if (e.gainHp > 0) this.float(u, String(e.gainHp), FLOAT_COLOR.hp);
          if (e.gainMp > 0) this.float(u, String(e.gainMp), FLOAT_COLOR.mp);
          this.fx(u, e.gainHp > 0 ? FX_HEAL : FX_CHARGE);
          this.drawBar(u);
          break;
        case 'drop': {
          // 倒下的动作播完再掉出来
          const wait = (this.hitDelay.get(e.from) ?? Math.max(0, ...this.castDelay.values())) + 450;
          this.time.delayedCall(wait, () => this.spawnItem(e.id, e.at));
          break;
        }
        case 'prop': {
          const pv = this.propViews.get(e.id);
          const o = b.props.find((x) => x.id === e.id);
          if (!pv || !o) break;
          const wait = Math.max(0, ...this.castDelay.values());
          this.time.delayedCall(wait, () => {
            const p = cellToWorld(o.x, o.y);
            if (e.state === 'break') {
              // 酒缸碎了：一晃、散开、扬尘，留一摊碎片
              sound.hurt(false);
              this.dust(p.x, p.y, depthOf(o.x, o.y, 9));
              this.cameras.main.shake(80, 0.003);
              this.tweens.add({ targets: pv.img, scaleX: 1.25, scaleY: 0.4, alpha: 0.35, duration: 260, ease: 'Quad.easeOut', onComplete: () => pv.img.setTint(0x806040) });
            } else if (e.state === 'burn') {
              const anim = effectAnim(this, this.assets, FX_FIRE);
              if (anim && !pv.fire) pv.fire = this.add.sprite(p.x, p.y, '__DEFAULT').setDepth(depthOf(o.x, o.y, 10)).setScale(0.8).play({ key: anim, repeat: -1 });
              pv.img.setTint(0xffa060);
            } else {
              pv.fire?.destroy();
              pv.fire = undefined;
              pv.img.setTint(0x303030).setAlpha(0.7);
            }
          });
          break;
        }
        case 'pickup': {
          const img = this.itemViews.get(e.id);
          this.itemViews.delete(e.id);
          if (img) {
            this.tweens.killTweensOf(img);
            this.tweens.add({ targets: img, y: img.y - 30, alpha: 0, duration: 300, onComplete: () => img.destroy() });
          }
          if (!u) break;
          sound.sfx('m07'); // 原版拾取声
          this.float(u, String(e.gain), FLOAT_COLOR.hp);
          this.fx(u, FX_HEAL);
          this.drawBar(u);
          break;
        }
        case 'knock': {
          const v = this.views.get(e.uid);
          if (!v || !u) break;
          const wait = now ? 0 : this.hitDelay.get(u.uid) ?? 0;
          if (wait > 0) {
            this.time.delayedCall(wait, () => this.playEvent(e, true));
            break;
          }
          // 击退（负责人 2026-12-17：要有把人往后推的动画）：受击动作 + 往后飞出去、落地顿一下、扬起尘土；
          // 撞墙推不动就往后一晃再弹回来
          if (u.x !== e.to.x || u.y !== e.to.y) break;
          this.tweens.killTweensOf(v.spr);
          v.acting = false;
          this.playOnce(u, ACTION.hurt);
          const from = cellToWorld(e.from.x, e.from.y);
          const to = cellToWorld(e.to.x, e.to.y);
          const d = e.d;
          const step = cellToWorld(e.from.x + d.x, e.from.y + d.y);
          v.spr.setPosition(from.x, from.y).setDepth(depthOf(Math.max(e.from.x, e.to.x), Math.max(e.from.y, e.to.y), 8));
          const moved = e.from.x !== e.to.x || e.from.y !== e.to.y;
          if (moved) {
            const cells = Math.max(Math.abs(e.to.x - e.from.x), Math.abs(e.to.y - e.from.y));
            this.tweens.add({
              targets: v.spr, x: to.x, y: to.y, duration: 200 + 110 * cells, ease: 'Cubic.easeOut',
              onUpdate: () => this.drawBar(u),
              onComplete: () => {
                v.spr.setDepth(depthOf(e.to.x, e.to.y, 8));
                this.dust(to.x, to.y, depthOf(e.to.x, e.to.y, 9));
              },
            });
          } else {
            const bx = from.x + (step.x - from.x) * 0.3, by = from.y + (step.y - from.y) * 0.3;
            this.tweens.add({ targets: v.spr, x: bx, y: by, duration: 90, yoyo: true, ease: 'Quad.easeOut', onUpdate: () => this.drawBar(u) });
            this.cameras.main.shake(60, 0.002);
          }
          this.float(u, '击退', '#ffd080', 1);
          break;
        }
        case 'dash': {
          // 头目冲撞：猛地滑过去，身后扬尘
          const v = this.views.get(e.uid);
          if (!v || !u) break;
          this.cut(v);
          this.tweens.killTweensOf(v.spr);
          const from = cellToWorld(e.from.x, e.from.y);
          const to = cellToWorld(e.to.x, e.to.y);
          v.spr.setPosition(from.x, from.y).setDepth(depthOf(Math.max(e.from.x, e.to.x), Math.max(e.from.y, e.to.y), 8));
          this.dust(from.x, from.y, depthOf(e.from.x, e.from.y, 9));
          this.tweens.add({
            targets: v.spr, x: to.x, y: to.y, duration: 220, ease: 'Quad.easeIn',
            onUpdate: () => this.drawBar(u),
            onComplete: () => v.spr.setDepth(depthOf(e.to.x, e.to.y, 8)),
          });
          this.cameras.main.shake(120, 0.004);
          break;
        }
        case 'die': {
          const v = this.views.get(e.uid);
          if (!v) break;
          const wait = this.hitDelay.get(e.uid) ?? Math.max(0, ...this.castDelay.values());
          this.time.delayedCall(wait, () => v.bar.clear());
          this.tweens.add({ targets: v.spr, alpha: 0, delay: 200 + wait, duration: 400, onComplete: () => v.spr.setVisible(false) });
          // 保底藏起来：同一拍里稍晚播的击退、冲撞会 killTweensOf 把淡出掐断，留下半透明的空壳（负责人 2026-12-19 撞见）
          this.time.delayedCall(200 + wait + 450, () => {
            if (u && !u.alive) v.spr.setAlpha(0).setVisible(false);
          });
          break;
        }
        case 'end':
          this.ended = true;
          this.controls.hideIntro();
          this.anims.resumeAll();
          sound.sfx(e.result === 'won' ? 'm12' : 'm05', e.result === 'won' ? 'win' : 'lose');
          this.time.delayedCall(900, () => {
            const s = b.stats;
            const text = e.result === 'won'
              ? `打倒了全部敌人！用了 ${b.beatNo} 拍，挨打 ${s.hurt} 下，躲开红格 ${s.dodged} 次。`
              : `${b.player.name}倒下了。打倒 ${s.kills} 人，还剩 ${b.enemies.length} 人。`;
            this.data0.onEnd(e.result === 'won', text, { hp: b.player.hp / b.player.stats.maxHp, potions: b.potions });
          });
          break;
      }
    }
  }

  /** 出手：动作压到这一招占的拍数里播；作用格闪一下，按技能播特效 */
  /** wave = 分波招后面的一波：人不再出手，只从当初出手的格子往外放特效 */
  private cast(u: Unit, skill: SkillDef, at: Cell, area: Cell[], wave?: Cell) {
    const basic = skill === attackSkill(u, this.assets.data);
    if (!wave) {
      sound.cast(skill.skillId, skill.type, basic);
      if (!basic && u.side === 'player') this.float(u, this.assets.tr(skill.name), '#ffffff');
      this.playOnce(u, ACTION.firstSkill + skill.group, skill);
    }
    // 这一拍正在打的格子亮一下再淡掉（负责人 2026-12-18：要看得出正在打哪些格子）
    const g = this.add.graphics().setDepth(-0.85);
    for (const c of area) this.diamond(g, c, u.side === 'player' ? 0xfff0b0 : 0xff6040, 0.55, true);
    this.tweens.add({ targets: g, alpha: 0, delay: 250, duration: 500, onComplete: () => g.destroy() });
    // 命中时刻：出手动作播到第一个命中帧（原版 HUM 帧号，45 ms 一帧）；有特效的再加上特效传到那一格的时间
    const frames = skill.hits.filter((h) => h.frame > 0).map((h) => h.frame);
    const release = wave ? 0 : castSegmentMs(frames.length ? Math.min(...frames) : 1, skill);
    // 弓箭（负责人 2026-12-19「弓箭要有箭的动画」）：出手帧放箭，箭飞到落点才算打中
    const fly = !wave && this.battle.isArrow(u, skill) && (at.x !== u.x || at.y !== u.y) ? this.arrow(u, at, release) : 0;
    const hitMs = release + fly;
    const fx = skillFx(skill);
    const v = this.views.get(u.uid);
    const delay = (ms: number) => Math.min(MAX_HIT_DELAY_MS, ms);
    if (!wave) this.castDelay.set(u.uid, delay(hitMs));
    if (!fx || basic || fx.atEnd || !v) {
      for (const t of this.battle.units) if (area.some((c) => c.x === t.x && c.y === t.y)) this.hitDelay.set(t.uid, delay(hitMs));
      return;
    }
    // 特效按原速播（负责人 2026-12-17），和正式战斗一样从施放点一圈圈往外、每格按几段接力（src/game/effects.ts）
    const from = wave ?? { x: u.x, y: u.y };
    const hitAt = new Set(this.battle.units.filter((t) => t.alive && t.side !== u.side && area.some((c) => c.x === t.x && c.y === t.y)).map((t) => `${t.x},${t.y}`));
    const spots = fxSpots(skill, from, at, area, (c) => hitAt.has(`${c.x},${c.y}`));
    const dir = dirIndex(from, at, u.facing);
    const triggers = this.assets.data.effectTriggers ?? [];
    const chains = spots.map((sp) => ({ ...sp, chain: fxChain(fx, dir, hitAt.has(`${sp.cell.x},${sp.cell.y}`), triggers) }));
    for (const t of this.battle.units) {
      const sp = chains.find((x) => x.cell.x === t.x && x.cell.y === t.y);
      if (sp) this.hitDelay.set(t.uid, delay(hitMs + (sp.ring + sp.chain.resolveFrame) * EFFECT_FRAME_MS));
    }
    const played = new Set<number>();
    this.time.delayedCall(hitMs, () => {
      for (const sp of chains)
        for (const [pi, part] of sp.chain.parts.entries()) {
          const anim = effectAnim(this, this.assets, part.group);
          if (!anim) continue;
          this.time.delayedCall((sp.ring + part.startFrame) * EFFECT_FRAME_MS, () => {
            // 同一段特效的声音一拍只响一次（格子多时不叠成一片）
            if (!(pi === 0 && fx.directional) && !played.has(part.group)) {
              played.add(part.group);
              sound.effect(part.group);
            }
            const p = cellToWorld(sp.cell.x, sp.cell.y);
            const s = this.add.sprite(p.x, p.y, '__DEFAULT').setDepth(depthOf(sp.cell.x, sp.cell.y, 10));
            if (skill.fxTint !== undefined) s.setTint(skill.fxTint);
            s.play(anim);
            s.once('animationcomplete', () => s.destroy());
            this.time.delayedCall(4000, () => s.active && s.destroy());
          });
        }
    });
  }

  /** 放一支箭：release 毫秒后从人身上飞到 at 那格（按距离 150–450 毫秒），返回飞行时间 */
  private arrow(u: Unit, at: Cell, release: number): number {
    const from = cellToWorld(u.x, u.y), to = cellToWorld(at.x, at.y);
    const cells = Math.max(Math.abs(at.x - u.x), Math.abs(at.y - u.y));
    const ms = Math.min(450, 90 + 60 * cells);
    const g = this.add.graphics().setDepth(100000);
    // 箭杆、箭头、尾羽（和正式战斗剧情射箭同一个画法）
    g.lineStyle(2, 0xe8d4a0).lineBetween(-24, 0, 7, 0);
    g.fillStyle(0xd9e2eb).fillTriangle(11, 0, 3, -4, 3, 4);
    g.lineStyle(2, 0xf2eee0).lineBetween(-23, -4, -17, 0).lineBetween(-23, 4, -17, 0);
    g.setPosition(from.x, from.y - 40).setRotation(Math.atan2(to.y - from.y, to.x - from.x)).setVisible(false);
    this.time.delayedCall(release, () => {
      g.setVisible(true);
      this.tweens.add({ targets: g, x: to.x, y: to.y - 40, duration: ms, onComplete: () => g.destroy() });
    });
    return ms;
  }

  private fx(u: Unit, group: number) {
    const anim = effectAnim(this, this.assets, group);
    const v = this.views.get(u.uid);
    if (!anim || !v) return;
    const s = this.add.sprite(v.spr.x, v.spr.y, '__DEFAULT').setDepth(v.spr.depth + 1);
    s.play(anim);
    s.once('animationcomplete', () => s.destroy());
  }

  /** 敌人起手的招：作用格画红，快落下时更深 */
  private drawWarnings() {
    const g = this.warnG.clear();
    const b = this.battle;
    for (const { uid, w } of b.windups()) {
      const left = w.landAt - b.beatNo; // 0 = 下一拍落下
      const a = left <= 0 ? 0.6 : 0.35;
      // 敌人起手：红格；好汉自己蓄力：金格
      const color = b.unit(uid)?.side === 'player' ? 0xf0c040 : 0xff2020;
      for (const c of w.area) this.diamond(g, c, color, a, true);
      // 分波的招：后面几块淡一些，越远越淡
      w.rest?.forEach((band, i) => { for (const c of band) this.diamond(g, c, color, Math.max(0.12, 0.3 - i * 0.06), true); });
    }
  }

  private diamond(g: Phaser.GameObjects.Graphics, c: Cell, color: number, alpha: number, outline = false) {
    const p = cellToWorld(c.x, c.y);
    const pts = [new Phaser.Math.Vector2(p.x, p.y - HALF_H), new Phaser.Math.Vector2(p.x + HALF_W, p.y), new Phaser.Math.Vector2(p.x, p.y + HALF_H), new Phaser.Math.Vector2(p.x - HALF_W, p.y)];
    g.fillStyle(color, alpha).fillPoints(pts, true);
    if (outline) g.lineStyle(1, color, 0.9).strokePoints(pts, true);
  }

  /** 场地机关：用原版地图上层图块画 */
  private spawnProp(o: { id: number; kind: 'jar' | 'wall' | 'grass'; x: number; y: number }) {
    const tile = PROP_TILES[o.kind];
    const p = cellToWorld(o.x, o.y);
    let img: Phaser.GameObjects.Image;
    try {
      const fr = this.assets.upper.frame(tile);
      const key = textureFor(this, `upper:${tile}`, () => frameToCanvas(fr, this.assets.palette));
      img = this.add.image(p.x, p.y, key).setOrigin(fr.anchorX / Math.max(1, fr.width), fr.anchorY / Math.max(1, fr.height));
    } catch {
      // 图块没载到：画个简单的方块代替
      const key = `prop-${o.kind}`;
      if (!this.textures.exists(key)) {
        const g = this.make.graphics({}, false);
        g.fillStyle(o.kind === 'jar' ? 0x8a5a30 : o.kind === 'wall' ? 0x5a4030 : 0x3a7a30).fillRect(0, 0, 24, 24);
        g.generateTexture(key, 24, 24);
        g.destroy();
      }
      img = this.add.image(p.x, p.y, key).setOrigin(0.5, 1);
    }
    img.setDepth(o.kind === 'grass' ? depthOf(o.x, o.y, 0) - 0.02 : depthOf(o.x, o.y, 1));
    this.propViews.set(o.id, { img });
  }

  /** 地上的小药包：原版狗皮膏药的图标，上下轻轻浮动 */
  private spawnItem(id: number, at: Cell) {
    if (!this.battle.items.some((it) => it.id === id)) return; // 已经被踩掉了
    const p = cellToWorld(at.x, at.y);
    let key = 'action-item';
    try {
      const fr = this.assets.objects.frame(ITEM_ICON);
      key = textureFor(this, `icon:${ITEM_ICON}`, () => frameToCanvas(fr, this.assets.palette, ICON_KEY));
    } catch {
      if (!this.textures.exists(key)) {
        const g = this.make.graphics({}, false);
        g.fillStyle(0xc03030).fillRoundedRect(2, 6, 16, 14, 4).fillStyle(0xf0e0c0).fillRect(6, 2, 8, 5).fillStyle(0xffffff).fillRect(9, 9, 2, 8).fillRect(6, 12, 8, 2);
        g.generateTexture(key, 20, 22);
        g.destroy();
      }
    }
    const img = this.add.image(p.x, p.y - 6, key).setOrigin(0.5, 1).setDepth(depthOf(at.x, at.y, 0) - 0.01).setScale(0.9);
    this.itemViews.set(id, img);
    img.setAlpha(0);
    this.tweens.add({ targets: img, alpha: 1, y: p.y - 2, duration: 250, ease: 'Back.easeOut' });
    this.tweens.add({ targets: img, y: p.y - 8, duration: 700, delay: 250, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  private float(u: Unit, text: string, color: string, row = 0) {
    const v = this.views.get(u.uid);
    if (!v) return;
    const y = v.spr.y - v.head - 24 - row * 24;
    const t = this.add
      .text(v.spr.x, y, text, { fontFamily: 'serif', fontSize: '22px', fontStyle: 'bold', color, stroke: '#000000', strokeThickness: 4 })
      .setOrigin(0.5)
      .setDepth(100000);
    this.tweens.add({ targets: t, y: y - 22, duration: 350, ease: 'Cubic.easeOut' });
    this.tweens.add({ targets: t, alpha: 0, delay: 700, duration: 300, onComplete: () => t.destroy() });
  }
}
