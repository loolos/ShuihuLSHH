// 水浒大富翁的界面【新：负责人 2026-12-03】：纯 DOM，盖在标题画面或城镇酒店上面。规则在 src/rules/fuweng/，设计见 docs/design/15.42.md。
// 界面的状态和开关在这里；各块拆在同目录（setup / camera / play / modals / panels），方法装回 FuwengUI.prototype。
import { Fuweng, type HeroDef } from '../../rules/fuweng/index.ts';
import type { Assets } from '../assets.ts';
import { music } from '../music.ts';
import { FuwengBoard } from './board.ts';
import { cameraMethods } from './camera.ts';
import { el, type FuwengShowOptions } from './common.ts';
import { modalMethods } from './modals.ts';
import { panelMethods } from './panels.ts';
import { playMethods } from './play.ts';
import { setupMethods } from './setup.ts';
import type { TipId } from './tips.ts';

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
  logLines: { text: string; who?: number; big?: boolean }[] = [];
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

  /** 好汉栏：各家这一回合（或上一回合）最后碰上的事；点开的几家显示详细状态（负责人 2026-12-04：平时只显示银两和遭遇） */
  news: string[] = [];
  /** 自己那一栏的消息上次换的时刻（负责人 2026-12-09：跟自己有关的消息至少停 1 秒） */
  newsAt = 0;
  newsOwner = -1;
  newsBig = new Map<number, string>();
  /** 大消息栏：自己回合主动行动的结果（交了多少过路银、劫纲、拿人、盖楼、二选一、赌钱……），每条至少停 1 秒（负责人 2026-12-10） */
  result = '';
  /** 别人行动时牵连到这一家的消息（交来的过路银、被偷、被劫、关系变了……）按家排队，每条停 1 秒，不挡电脑行动（负责人 2026-12-10：每位好汉都要） */
  newsQ = new Map<number, string[]>();
  newsTimer = new Map<number, number>();
  /** 各家那一栏上次换消息的时刻 */
  newsAtSeat: number[] = [];
  expanded = new Set<number>();

  /** 正开着的说明弹窗：按回车 / Esc 关掉 */
  modalClose: (() => void) | null = null;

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

  get open() {
    return !this.root.hidden;
  }

  show(o: FuwengShowOptions) {
    this.o = o;
    this.root.hidden = false;
    document.body.classList.add('in-fuweng');
    void music.play(['market', 'comic', 'inn']);
    this.setup();
  }

  close() {
    this.modalClose?.();
    cancelAnimationFrame(this.raf);
    this.side = this.boardBox = null;
    this.epoch++;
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
