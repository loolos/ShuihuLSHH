// 水浒大富翁的界面【新：负责人 2026-12-03】：纯 DOM，盖在标题画面或城镇酒店上面。规则在 src/rules/fuweng/，设计见 docs/design/15.42.md。
// 界面的状态和开关在这里；各块拆在同目录（setup / camera / play / modals / panels），方法装回 FuwengUI.prototype。
import { Fuweng, type HeroDef, inJk, inStale } from '../../rules/fuweng/index.ts';
import type { Assets } from '../assets.ts';
import { music } from '../music.ts';
import { FuwengBoard } from './board.ts';
import { cameraMethods } from './camera.ts';
import { el, type FuwengShowOptions } from './common.ts';
import { Messages } from './news.ts';
import { modalMethods } from './modals.ts';
import { panelMethods } from './panels.ts';
import { playMethods } from './play.ts';
import { setupMethods } from './setup.ts';
import type { TipId } from './tips.ts';

/** 大富翁背景音乐：平时；满江红·沦陷战；满江红·拉锯战 */
const CALM_BGM = ['market', 'comic', 'inn'];
const FALL_BGM = ['lament', 'escape', 'sad'];
const STALE_BGM = ['army', 'cavalry', 'march'];

export class FuwengUI {
  root: HTMLElement;
  g: Fuweng | null = null;
  o!: FuwengShowOptions;

  /** 动画中棋子显示的位置和银子（规则那边已经结算完了） */
  shownPos: number[] = [];
  shownCash: number[] = [];
  busy = false;
  quitArmed = false;

  /** 关掉界面（退出）时让正在跑的电脑回合停下 */
  epoch = 0;
  info: number | null = null;

  /** 绿林 +4 定点数：正在挑点数 */
  fixOpen = false;
  frameOpen = false;

  /** 顶上「更多」菜单（玩法、棋盘、电脑快进、音乐）展开着没有 */
  moreOpen = false;

  /** 当中那张结果卡：只放自己碰上的（或牵扯到自己的）事和节令；who = 碰上的好汉（节令没有） */
  lastCard: { deck: string; title: string; text: string; who: number | null } | null = null;
  board: FuwengBoard;
  side: HTMLElement | null = null;
  boardBox: HTMLElement | null = null;

  /** 地图视角（负责人 2026-12-06：能缩放，焦点默认在自己身上，可以拖动）：缩放倍数、拖动 / 双指缩放中的手指 */
  zoom = 1;
  pointers = new Map<number, { x: number; y: number }>();
  pinch: { d: number; z: number } | null = null;

  /** 这次按下拖动过（松开时不算点击） */
  dragged = false;

  /** 玩家自己拖过视角：自己走动时不再自动跟着，等下回合掷骰或按「◎」 */
  camLock = false;
  /** 镜头现在对着谁（轮到别人时转过去） */
  camOn = -1;

  /** 棋子的朝向、正在走的那一步 */
  facing: number[] = [];
  walk: { who: number; from: number; to: number; t0: number; ms: number } | null = null;
  raf = 0;
  skipAi = false;
  view: 'map' | 'grid' = 'map';

  /** 这一局已经弹过的说明；播放事件时记下要弹的 */
  tipsSeen = new Set<TipId>();
  tipsDue = new Set<TipId>();

  /** 自己的关系值上次看到的样子（变了才弹「江湖关系」；开局柴进本来就 +2 不算） */
  repShown: string | null = null;

  /** 消息：大消息栏、好汉栏、日志区（news.ts） */
  msg = new Messages(() => this.render());
  /** 几个真人轮流（负责人 2026-12-10）：最近操作的真人、上回交给谁操作（换人时弹「轮到某某」） */
  lastMe = -1;
  /** 日志区展开着没有；手指 / 鼠标正按在日志上（这时重画不换掉日志，免得拖到一半跳回底下） */
  logOpen = false;
  /** 地块说明展开着（全部规矩）还是简要（负责人 2026-12-10） */
  tileOpen = false;
  logHeld = false;
  handTo = -1;
  expanded = new Set<number>();

  /** 正开着的说明弹窗：按回车 / Esc 关掉 */
  modalClose: (() => void) | null = null;
  /** 刚在对决画面里选了动手，下一场对决自动掷骰 */
  autoDuel = false;

  constructor(readonly face: (h: HeroDef) => string | null, assets: Assets) {
    this.board = new FuwengBoard(assets);
    this.root = document.getElementById('fuweng')!;
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.root.hidden) return;
        e.stopPropagation();
        if (this.modalClose) {
          if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            this.modalClose();
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          if (this.info !== null) this.select(null);
          else this.quit();
        } else if ((e.key === ' ' || e.key === 'Enter') && !(document.activeElement instanceof HTMLButtonElement)) {
          const b = this.root.querySelector<HTMLButtonElement>('.fw-actions button.primary:not(:disabled)');
          if (b) {
            e.preventDefault();
            b.click();
          }
        }
      },
      true,
    );
  }

  /** 背景音乐跟着阶段换（负责人 2026-12-22）：平时市井曲；满江红沦陷战悲歌、逃难；拉锯战行军、骑兵 */
  tune() {
    const s = this.g?.s;
    void music.play(s && inJk(s) ? (inStale(s) ? STALE_BGM : FALL_BGM) : CALM_BGM);
  }

  get open() {
    return !this.root.hidden;
  }

  show(o: FuwengShowOptions) {
    this.o = o;
    this.root.hidden = false;
    document.body.classList.add('in-fuweng');
    this.tune();
    this.setup();
  }

  close() {
    this.modalClose?.();
    cancelAnimationFrame(this.raf);
    this.side = this.boardBox = null;
    this.epoch++;
    this.msg.stop();
    this.busy = false;
    this.g = null;
    this.root.hidden = true;
    this.root.replaceChildren();
    document.body.classList.remove('in-fuweng');
    this.o.onExit();
  }

  quit() {
    if (!this.g || this.g.s.phase === 'over') return this.close();
    if (!this.quitArmed) {
      this.quitArmed = true;
      this.render();
      return;
    }
    this.close();
  }

  faceImg(h: HeroDef, cls = 'fw-face') {
    const url = this.face(h);
    const img = el('img', cls);
    img.alt = h.name;
    if (url) img.src = url;
    return img;
  }
}

// 拆出去的方法装回 FuwengUI 上
type Mixins = typeof setupMethods & typeof cameraMethods & typeof playMethods & typeof modalMethods & typeof panelMethods;
export interface FuwengUI extends Mixins {}
Object.assign(FuwengUI.prototype, setupMethods, cameraMethods, playMethods, modalMethods, panelMethods);
