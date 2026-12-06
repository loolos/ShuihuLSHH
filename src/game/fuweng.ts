// 水浒大富翁的界面【新：负责人 2026-12-03】：纯 DOM，盖在标题画面或城镇酒店上面。规则在 src/rules/fuweng.ts，设计见 docs/design/15.42.md。
import {
  BOARD,
  BUILD_COST,
  CARDS,
  Fuweng,
  GROUP_COLORS,
  HEROES,
  LEVEL_NAMES,
  MAX_LEVEL,
  EXPAND_COST,
  FRAME_COST,
  FRAME_HIT,
  BREAK_NEED,
  EXPAND_NAMES,
  levelName,
  heroOf,
  AID_ROUND,
  type Beat,
  type FightSide,
  type BoardId,
  MAX_SEATS,
  type GameState,
  type HeroDef,
  type HeroId,
} from '../rules/fuweng.ts';
import { FACTION_NAMES, type Faction } from '../rules/fuweng-events.ts';
import { FESTIVALS, MISSIONS, SALT_BUY_AT, SALT_BUY_NOTE, SALT_PROFIT, SALT_SELL_AT, SALT_SELL_NOTE, dateOf } from '../rules/fuweng-song.ts';
import { music } from './music.ts';
import type { Assets } from './assets.ts';
import { FuwengBoard, SPOTS, boardSide, facingBetween, tileCell, type RouteView, type TokenView } from './fuweng-board.ts';
import { TIPS, setTipsOff, tipOf, tipsOff, type TipId } from './fuweng-tips.ts';
import { sound } from './sound.ts';

const SAVE_KEY = 'shuihu.fuweng';
const PREFS_KEY = 'shuihu.fuweng.prefs';
/** 状态栏上的关系缩成一个字（负责人 2026-12-04） */
const FACTION_SHORT: Record<Faction, string> = { gov: '官', lulin: '绿', shang: '商' };
/** 各家的颜色：地产的底色、棋子的边框（大棋盘最多八家） */
const SEAT_COLORS = ['#e0b04a', '#d0503e', '#4f9fd0', '#7cc06a', '#b07ad8', '#e08a3c', '#4fc4b8', '#d8d0c0'];
const DICE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
/** 动画快慢（毫秒）：真人看得清，电脑快一些（负责人 2026-12-03：电脑行动快一点，不用一直等）；电脑「快进」时不放动画 */
const PACE = {
  human: { think: 0, dice: 380, step: 200, card: 1100, log: 140 },
  ai: { think: 160, dice: 220, step: 95, card: 650, log: 60 },
  skip: { think: 0, dice: 0, step: 0, card: 0, log: 0 },
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function loadJson<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function saveJson(key: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* 存不下就算了 */
  }
}

interface Prefs {
  hero: HeroId;
  rivals: number;
  rounds: number;
  /** 电脑回合快进（不放动画） */
  skipAi?: boolean;
  /** 棋盘画面：等距地图（默认）或原来的格子 */
  view?: 'map' | 'grid';
  /** 小棋盘（28 格，四家）或大棋盘（40 格，八家） */
  board?: BoardId;
}

export interface FuwengShowOptions {
  /** 从哪里进来的（显示在退出按钮上） */
  from: string;
  onExit: () => void;
}

export class FuwengUI {
  private root: HTMLElement;
  private g: Fuweng | null = null;
  private o!: FuwengShowOptions;
  /** 动画中棋子显示的位置和银子（规则那边已经结算完了） */
  private shownPos: number[] = [];
  private shownCash: number[] = [];
  private busy = false;
  private quitArmed = false;
  /** 关掉界面（退出）时让正在跑的电脑回合停下 */
  private epoch = 0;
  private info: number | null = null;
  /** 当中那张结果卡：只放自己碰上的（或牵扯到自己的）事和节令；who = 碰上的好汉（节令没有） */
  /** 绿林 +4 定点数：正在挑点数 */
  private fixOpen = false;
  private frameOpen = false;
  /** 顶上「更多」菜单（玩法、棋盘、电脑快进、音乐）展开着没有 */
  private moreOpen = false;
  private lastCard: { deck: string; title: string; text: string; who: number | null } | null = null;
  private logLines: { text: string; who?: number }[] = [];
  private board: FuwengBoard;
  private side: HTMLElement | null = null;
  private boardBox: HTMLElement | null = null;
  /** 地图视角（负责人 2026-12-06：能缩放，焦点默认在自己身上，可以拖动）：缩放倍数、拖动 / 双指缩放中的手指 */
  private zoom = 1;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; z: number } | null = null;
  /** 这次按下拖动过（松开时不算点击） */
  private dragged = false;
  /** 玩家自己拖过视角：自己走动时不再自动跟着，等下回合掷骰或按「◎」 */
  private camLock = false;
  /** 棋子的朝向、正在走的那一步 */
  private facing: number[] = [];
  private walk: { who: number; from: number; to: number; t0: number; ms: number } | null = null;
  private raf = 0;
  private skipAi = false;
  private view: 'map' | 'grid' = 'map';
  /** 这一局已经弹过的说明；播放事件时记下要弹的 */
  private tipsSeen = new Set<TipId>();
  private tipsDue = new Set<TipId>();
  /** 自己的关系值上次看到的样子（变了才弹「江湖关系」；开局柴进本来就 +2 不算） */
  private repShown: string | null = null;
  /** 好汉栏：各家这一回合（或上一回合）最后碰上的事；点开的几家显示详细状态（负责人 2026-12-04：平时只显示银两和遭遇） */
  private news: string[] = [];
  private newsOwner = -1;
  private newsBig = new Set<number>();
  private expanded = new Set<number>();
  /** 正开着的说明弹窗：按回车 / Esc 关掉 */
  private modalClose: (() => void) | null = null;

  constructor(private face: (h: HeroDef) => string | null, assets: Assets) {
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

  private close() {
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

  private quit() {
    if (!this.g || this.g.s.phase === 'over') return this.close();
    if (!this.quitArmed) {
      this.quitArmed = true;
      this.render();
      return;
    }
    this.close();
  }

  private faceImg(h: HeroDef, cls = 'fw-face') {
    const url = this.face(h);
    const img = el('img', cls);
    img.alt = h.name;
    if (url) img.src = url;
    return img;
  }

  // ------------------------------------------------------------ 开局

  private setup() {
    cancelAnimationFrame(this.raf);
    this.side = this.boardBox = null;
    this.g = null;
    const prefs: Prefs = { hero: 'songjiang', rivals: 3, rounds: 30, ...loadJson<Prefs>(PREFS_KEY) };
    const saved = loadJson<GameState>(SAVE_KEY);
    const page = el('div', 'fw-setup');
    const head = el('div', 'fw-setup-head');
    const back = el('button', undefined, `‹ ${this.o.from}`);
    back.type = 'button';
    back.onclick = () => this.close();
    head.append(back, el('h2', undefined, '水浒大富翁'));
    page.append(head, el('p', 'fw-hint', '掷骰子绕着江湖走一圈：买下州县、山寨、酒店收过路银，走到自己的州县上加盖茶坊、酒楼、庄园。别人倾家荡产就出局；打满轮数时身家（现银 + 地产 + 建筑）最多的赢。路上会碰到原著里的事，有的要你选择：劫不劫生辰纲、入不入伙……和官府、绿林、商帮的关系会变，得罪官府就被通缉，被官差撞见要下狱。'),
      el('p', 'fw-hint', `从宣和元年正月起，一轮一个月，逢${FESTIVALS.map((f) => f.name).join('、')}各有讲究。在${MISSIONS.map((m) => m.from).join('、')}能接押运（${MISSIONS.map((m) => m.name).join('、')}），路上别家可以劫纲，其他人选边帮劫或帮护送；碰上被通缉的人可以拿人领赏；京城买盐引，到盐场兑出赚差价。`));

    if (saved && saved.phase !== 'over') {
      const cont = el('button', 'primary fw-continue');
      cont.type = 'button';
      const me = saved.players.find((p) => p.human);
      cont.append(el('span', undefined, '继续上一局'), el('small', undefined, `${me?.name ?? ''} · 第 ${saved.round} 轮${saved.rounds ? ` / ${saved.rounds}` : ''} · ${dateOf(saved.round)}`));
      cont.onclick = () => this.start(Fuweng.load(saved));
      page.append(cont);
    }

    page.append(el('h3', undefined, '选一位好汉'));
    const grid = el('div', 'fw-heroes');
    const pick = (id: HeroId) => {
      prefs.hero = id;
      for (const b of grid.querySelectorAll<HTMLElement>('button')) b.classList.toggle('on', b.dataset.hero === id);
    };
    for (const h of HEROES) {
      const b = el('button', 'fw-hero');
      b.type = 'button';
      b.dataset.hero = h.id;
      const txt = el('div');
      txt.append(el('b', undefined, h.name), el('span', 'fw-nick', h.nick), el('div', 'fw-skill', `【${h.skill}】${h.text}`));
      b.append(this.faceImg(h), txt);
      b.onclick = () => pick(h.id);
      grid.append(b);
    }
    page.append(grid);

    const row = (label: string, opts: [string, number][], get: () => number, set: (v: number) => void) => {
      const r = el('div', 'fw-opt');
      r.append(el('span', undefined, label));
      for (const [t, v] of opts) {
        const b = el('button', get() === v ? 'on' : undefined, t);
        b.type = 'button';
        b.onclick = () => {
          set(v);
          for (const x of r.querySelectorAll('button')) x.classList.toggle('on', x === b);
        };
        r.append(b);
      }
      return r;
    };
    // 大棋盘 40 格，最多八家（负责人 2026-12-06）；对手超过三家就得用大棋盘
    const boardRow = row('棋盘', [['小（28 格，最多 4 家）', 0], ['大（40 格，最多 8 家）', 1]], () => (prefs.board === 'big' ? 1 : 0), (v) => {
      prefs.board = v ? 'big' : 'small';
      if (!v && prefs.rivals > MAX_SEATS.small - 1) prefs.rivals = MAX_SEATS.small - 1;
      sync();
    });
    const rivalRow = row('对手', [1, 2, 3, 4, 5, 6, 7].map((n) => [`${n} 家`, n] as [string, number]), () => prefs.rivals, (v) => {
      prefs.rivals = v;
      if (v > MAX_SEATS.small - 1) prefs.board = 'big';
      sync();
    });
    const sync = () => {
      const on = (r: HTMLElement, v: number) => r.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === v));
      on(boardRow, prefs.board === 'big' ? 1 : 0);
      on(rivalRow, prefs.rivals - 1);
    };
    page.append(
      boardRow,
      rivalRow,
      row('轮数', [['20 轮', 20], ['30 轮', 30], ['打到靖康之变（96 轮）', 0]], () => prefs.rounds, (v) => (prefs.rounds = v)),
    );
    const go = el('button', 'primary fw-go', saved && saved.phase !== 'over' ? '开新局（覆盖上一局）' : '开局');
    go.type = 'button';
    go.onclick = () => {
      saveJson(PREFS_KEY, prefs);
      const others = HEROES.filter((h) => h.id !== prefs.hero).sort(() => Math.random() - 0.5).slice(0, prefs.rivals);
      const seats = [{ hero: prefs.hero, human: true }, ...others.map((h) => ({ hero: h.id, human: false }))];
      this.start(new Fuweng({ seats, rounds: prefs.rounds, board: prefs.board ?? 'small' }));
    };
    page.append(go);
    this.root.replaceChildren(page);
    pick(prefs.hero);
    go.focus({ preventScroll: true });
  }

  private async start(g: Fuweng) {
    const epoch = ++this.epoch;
    const msg = el('p', 'fw-loading', '正在准备棋盘…');
    this.root.replaceChildren(msg);
    try {
      await this.board.load((m) => (msg.textContent = m));
    } catch (e) {
      msg.textContent = `棋盘素材下载失败：${(e as Error).message}。请检查网络后重试。`;
      return;
    }
    if (epoch !== this.epoch) return;
    this.g = g;
    this.skipAi = !!loadJson<Prefs>(PREFS_KEY)?.skipAi;
    this.view = loadJson<Prefs>(PREFS_KEY)?.view === 'grid' ? 'grid' : 'map';
    this.tipsSeen = new Set();
    this.tipsDue = new Set();
    this.repShown = null;
    this.news = g.s.players.map(() => '');
    this.newsOwner = -1;
    this.newsBig = new Set();
    this.expanded = new Set();
    this.shownPos = g.s.players.map((p) => p.pos);
    this.shownCash = g.s.players.map((p) => p.cash);
    this.facing = g.s.players.map(() => 1);
    this.walk = null;
    this.info = null;
    this.board.selected = null;
    this.lastCard = null;
    this.logLines = [{ text: g.s.round === 1 && g.s.turn === 0 && g.s.phase === 'start' ? '各路好汉齐聚梁山泊，开局！' : '接着上一局。' }];
    this.quitArmed = false;
    // 左边（手机上面）棋盘画布，右边（手机下面）操作、各家、记录
    const wrap = el('div', 'fw-game');
    const boardWrap = el('div', 'fw-boardwrap');
    this.boardBox = el('div', 'fw-boardbox');
    this.boardBox.append(this.board.canvas);
    this.board.canvas.onclick = (e) => {
      if (this.dragged) {
        this.dragged = false;
        return;
      }
      const r = this.board.canvas.getBoundingClientRect();
      const i = this.board.tileAt(e.clientX - r.left, e.clientY - r.top, r.width);
      this.select(i === this.info ? null : i);
    };
    this.bindCamera();
    const cam = el('div', 'fw-cam');
    const camBtn = (label: string, title: string, fn: () => void) => {
      const b = el('button', undefined, label);
      b.type = 'button';
      b.title = title;
      b.onclick = fn;
      cam.append(b);
    };
    camBtn('＋', '放大', () => this.setZoom(this.zoom * 1.25));
    camBtn('－', '缩小', () => this.setZoom(this.zoom / 1.25));
    camBtn('◎', '回到自己身上', () => {
      this.camLock = false;
      this.focusSelf(true);
    });
    boardWrap.append(this.boardBox, cam);
    this.side = el('div', 'fw-side');
    wrap.append(boardWrap, this.side);
    this.root.replaceChildren(wrap);
    this.zoom = 1;
    this.camLock = false;
    this.render();
    // 开局先把视角对准自己
    requestAnimationFrame(() => requestAnimationFrame(() => this.focusSelf(false)));
    const frame = (now: number) => {
      if (!this.g || !this.boardBox) return;
      if (this.view === 'map') this.drawBoard(now);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
    void this.loop();
  }

  private select(i: number | null) {
    this.info = i;
    this.board.selected = i;
    this.render();
  }

  /** 画布在页面上的宽度 = 底宽 × 缩放 */
  private boardWidth(): number {
    return this.baseWidth() * this.zoom;
  }
  /** 不缩放时的宽度：电脑上占满左边但不超过窗口高度，手机上至少 560 像素宽（左右卷动看） */
  private baseWidth(): number {
    const box = this.boardBox!;
    const ratio = this.board.canvas.height && this.board.canvas.width ? this.board.canvas.height / this.board.canvas.width : 0.61;
    const narrow = window.innerWidth <= 760 || window.innerWidth / window.innerHeight < 1.25;
    if (narrow) return Math.max(box.clientWidth, 560);
    return Math.min(box.clientWidth, (window.innerHeight - 20) / ratio);
  }

  private drawBoard(now: number) {
    const g = this.g!, s = g.s;
    const tokens: TokenView[] = s.players.map((p, k) => {
      let pos = SPOTS[this.shownPos[k]].stand, walking = false;
      const w = this.walk;
      if (w && w.who === k) {
        const t = Math.min(1, (now - w.t0) / w.ms);
        const a = SPOTS[w.from].stand, b = SPOTS[w.to].stand;
        pos = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        walking = t < 1;
      }
      return {
        hero: p.hero,
        color: SEAT_COLORS[k],
        x: pos.x,
        y: pos.y,
        facing: this.facing[k] ?? 1,
        walking,
        current: k === s.turn && s.phase !== 'over',
        out: p.out,
        stars: g.wanted(k),
        flag: p.convoy ? MISSIONS[p.convoy.m].name[0] : undefined,
      };
    });
    const cssW = this.boardWidth();
    this.board.canvas.style.width = `${cssW}px`;
    // 视角框的高度按不缩放时的棋盘定，放大了在框里拖着看
    const boxH = `${Math.round(this.baseWidth() * this.board.aspect())}px`;
    if (this.boardBox!.style.height !== boxH) this.boardBox!.style.height = boxH;
    this.board.target = this.landing();
    this.board.draw(s, tokens, SEAT_COLORS, cssW, now, this.routes());
  }

  /** 自己掷完、还能重掷（吴用）时，这一步会落到哪一格；否则 null */
  private landing(): number | null {
    const g = this.g;
    if (!g || this.busy) return null;
    const s = g.s, p = g.cur;
    if (s.phase !== 'rolled' || !p.human || p.rerolls <= 0) return null;
    return (p.pos + s.dice.reduce((a, b) => a + b, 0)) % BOARD.length;
  }

  /** 各家押运的路线：从棋子现在的格子往前走到目的地（生辰纲先到黄泥冈） */
  private routes(): RouteView[] {
    const s = this.g!.s, at = (name: string) => BOARD.findIndex((t) => t.name === name);
    const out: RouteView[] = [];
    s.players.forEach((p, k) => {
      if (!p.convoy || p.out) return;
      const m = MISSIONS[p.convoy.m];
      const via = m.via && !p.convoy.via ? at(m.via) : null, dest = at(m.to);
      const path = [this.shownPos[k]];
      let i = path[0];
      for (const stop of via !== null ? [via, dest] : [dest]) {
        while (i !== stop) {
          i = (i + 1) % BOARD.length;
          path.push(i);
        }
      }
      out.push({ color: SEAT_COLORS[k], path, via, dest, label: `${p.name}·${m.name}终点` });
    });
    return out;
  }

  /** 缩放范围：最小能看到整张棋盘，最大 3 倍 */
  private zoomRange(): [number, number] {
    const box = this.boardBox!;
    return [Math.min(1, box.clientWidth / this.baseWidth()), 3];
  }
  /** 缩放；(cx, cy) 是视角框里不动的那一点（默认正中） */
  private setZoom(z: number, cx?: number, cy?: number) {
    const box = this.boardBox;
    if (!box || this.view !== 'map') return;
    const [lo, hi] = this.zoomRange();
    z = Math.max(lo, Math.min(hi, z));
    if (Math.abs(z - this.zoom) < 1e-3) return;
    const r = this.board.canvas.getBoundingClientRect(), b = box.getBoundingClientRect();
    const px = cx ?? box.clientWidth / 2, py = cy ?? box.clientHeight / 2;
    // 那一点在棋盘上的比例位置
    const fx = (px + b.left - r.left) / r.width, fy = (py + b.top - r.top) / r.height;
    this.zoom = z;
    const w = this.boardWidth(), h = w * this.board.aspect();
    this.board.canvas.style.width = `${w}px`;
    this.board.canvas.style.height = `${h}px`;
    box.scrollLeft = fx * w - px;
    box.scrollTop = fy * h - py;
  }
  /** 把视角对准第 i 块地上站的人 */
  private focusTile(i: number, smooth: boolean) {
    const box = this.boardBox;
    if (!box || this.view !== 'map') return;
    const w = this.board.canvas.getBoundingClientRect().width;
    const { x, y } = this.board.standAt(i, w);
    const left = x - box.clientWidth / 2, top = y - box.clientHeight * 0.55;
    box.scrollTo({ left, top, behavior: smooth ? 'smooth' : 'auto' });
  }
  /** 焦点默认在自己身上（负责人 2026-12-06） */
  private focusSelf(smooth: boolean) {
    const g = this.g;
    if (!g) return;
    const me = g.s.players.findIndex((p) => p.human);
    if (me >= 0) this.focusTile(this.shownPos[me], smooth);
  }
  /** 走动时：自己的棋子在视角外就跟过去（自己拖过视角就不跟） */
  private follow(who: number, i: number) {
    const box = this.boardBox, g = this.g;
    if (!box || !g || this.view !== 'map' || this.camLock || !g.s.players[who].human) return;
    if (box.scrollWidth <= box.clientWidth + 4 && box.scrollHeight <= box.clientHeight + 4) return;
    const w = this.board.canvas.getBoundingClientRect().width;
    const { x, y } = this.board.standAt(i, w);
    const dx = x - box.scrollLeft - box.clientWidth / 2, dy = y - box.scrollTop - box.clientHeight / 2;
    if (Math.abs(dx) > box.clientWidth * 0.3 || Math.abs(dy) > box.clientHeight * 0.3) this.focusTile(i, true);
  }
  /** 拖动看棋盘、滚轮 / 双指缩放 */
  private bindCamera() {
    const cv = this.board.canvas;
    cv.addEventListener('wheel', (e) => {
      if (this.view !== 'map' || !this.boardBox) return;
      e.preventDefault();
      const b = this.boardBox.getBoundingClientRect();
      this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.0015), e.clientX - b.left, e.clientY - b.top);
    }, { passive: false });
    cv.onpointerdown = (e) => {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) this.dragged = false;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: this.zoom };
      }
    };
    cv.onpointermove = (e) => {
      const last = this.pointers.get(e.pointerId), box = this.boardBox;
      if (!last || !box) return;
      const now = { x: e.clientX, y: e.clientY };
      this.pointers.set(e.pointerId, now);
      if (this.pinch && this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()], r = box.getBoundingClientRect();
        this.setZoom((this.pinch.z * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(1, this.pinch.d), (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        this.dragged = this.camLock = true;
        return;
      }
      const dx = now.x - last.x, dy = now.y - last.y;
      if (!this.dragged && Math.abs(dx) + Math.abs(dy) < 2) return;
      if (!this.dragged) {
        try {
          cv.setPointerCapture(e.pointerId);
        } catch {
          /* 有的浏览器拿不到就算了 */
        }
      }
      this.dragged = this.camLock = true;
      box.scrollLeft -= dx;
      box.scrollTop -= dy;
    };
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
    };
    cv.onpointerup = up;
    cv.onpointercancel = up;
  }

  // ------------------------------------------------------------ 流程

  /** 电脑连着走；轮到真人就停下等按钮 */
  private async loop() {
    const g = this.g!, epoch = this.epoch;
    if (this.busy) return;
    this.busy = true;
    try {
      await this.tips(epoch);
      for (;;) {
        if (epoch !== this.epoch || g.s.phase === 'over') break;
        // 等谁：做选择时是被问的那家（可能不是当前回合的人）
        const who = g.s.phase === 'choice' && g.s.prompt ? g.s.prompt.who : g.s.turn;
        const p = g.s.players[who];
        if (p.human) {
          // 真人：掷完骰子没有可选的（不是吴用）就直接走；这一步做完了就自动下一步
          if (g.s.phase === 'rolled' && p.rerolls <= 0) g.go();
          else if (g.s.phase === 'done') g.next();
          else break;
          await this.play(g.take(), epoch);
          await this.tips(epoch);
          continue;
        }
        await sleep(this.pace(who).think * (g.s.phase === 'start' ? 2 : 1));
        if (epoch !== this.epoch) break;
        g.aiStep();
        await this.play(g.take(), epoch);
        await this.tips(epoch);
      }
    } finally {
      if (epoch === this.epoch) {
        this.busy = false;
        this.persist();
        this.render();
        if (g.s.phase === 'over') {
          sound.play(g.s.players[g.s.winner!]?.human ? 'win' : 'lose');
        } else if ((g.cur.human && g.s.phase === 'start') || this.myPrompt()) sound.play('turn');
      }
    }
  }

  /** 看看有没有该弹的说明（每局每条第一次碰上弹一次，勾了「不再显示」的不弹），一条一条等玩家关掉 */
  private async tips(epoch: number) {
    const g = this.g;
    if (!g || epoch !== this.epoch) return;
    const s = g.s, me = s.players.findIndex((p) => p.human);
    if (me < 0) return;
    const p = s.players[me], ask = this.myPrompt();
    const due = this.tipsDue;
    // 只看自己碰上的事（负责人 2026-12-04：碰到这件事才弹，不要一开局全弹）；「怎么玩」只在「玩法」里看
    if (g.cur.human && s.phase === 'buy' && g.offer === 'build') due.add('build');
    if (p.jail || ask?.kind === 'bribe') due.add('jail');
    if (ask?.kind === 'event') due.add('choice');
    if (ask?.kind === 'steal') due.add('steal');
    if (ask?.kind === 'revenge') due.add('revenge');
    if (ask?.kind === 'drink') due.add('drink');
    if (ask?.kind === 'axe') due.add('axe');
    if (ask?.kind === 'rescue') due.add('rescue');
    if (p.human && p.jail && g.canBreakOut()) due.add('breakout');
    if (ask?.ranged) due.add('arrow');
    const rep = JSON.stringify(p.rep);
    if (this.repShown !== null && rep !== this.repShown) {
      due.add('rep');
      // 关系升（降）到哪一级才弹那一级的说明（负责人 2026-12-05：不一下全给）；开局就有的等关系头一回变动时再说
      for (const t of TIPS) if (t.rep && (t.rep[1] > 0 ? p.rep[t.rep[0]] >= t.rep[1] : p.rep[t.rep[0]] <= t.rep[1])) due.add(t.id);
    }
    this.repShown = rep;
    if (g.wanted(me)) due.add('wanted');
    if (ask?.kind === 'mission' || p.convoy) due.add('mission');
    if (ask?.kind === 'convoy' || ask?.kind === 'join') due.add('rob');
    if (ask?.kind === 'bounty') due.add('bounty');
    if (ask?.kind === 'buySalt' || ask?.kind === 'sellSalt' || p.yin) due.add('salt');
    if (ask?.kind === 'takeover') due.add('shang4');
    if (ask?.kind === 'raid') due.add(ask.options.some((o) => o.key === 'raid') ? 'raid' : 'gov3');
    if (ask?.kind === 'troops') due.add('gov2');
    if (ask?.kind === 'donate') due.add('donate');
    if (s.round >= AID_ROUND && (g.leader() === me || g.laggard() === me)) due.add('catchup');
    const off = tipsOff();
    for (const t of TIPS) {
      if (!due.has(t.id) || this.tipsSeen.has(t.id)) continue;
      // 还没开放的机制先不讲，留到开放以后（负责人 2026-12-06）
      if (t.open && !g.open(t.open)) continue;
      due.delete(t.id);
      this.tipsSeen.add(t.id);
      if (off.has(t.id)) continue;
      // 押运、劫纲连着来时，先讲押运
      if (t.id === 'rob' && !this.tipsSeen.has('mission')) {
        this.tipsSeen.add('mission');
        if (!off.has('mission')) await this.showTips(['mission']);
      }
      if (epoch !== this.epoch) return;
      this.render();
      await this.showTips([t.id]);
      if (epoch !== this.epoch) return;
    }
    // 没开放的留着，开放以后再弹；别的清掉
    for (const id of [...due]) if (!TIPS.some((t) => t.id === id && t.open && !g.open(t.open))) due.delete(id);
  }

  /** 对决动画：两边带头的好汉对面站，点一下掷骰，骰子转一会儿停下、亮出点数和胜负，再点一下收起 */
  private duel(title: string, atk: FightSide, def: FightSide, atkWin: boolean): Promise<void> {
    this.modalClose?.();
    const P = this.g!.s.players;
    return new Promise((done) => {
      const wrap = el('div', 'fw-modal fw-duelwrap');
      const box = el('div', 'fw-duel');
      box.append(el('div', 'fw-duel-title', title));
      const row = el('div', 'fw-duel-row');
      const dice: HTMLElement[] = [];
      const sides: HTMLElement[] = [];
      for (const side of [atk, def]) {
        const col = el('div', 'fw-duel-side');
        col.append(el('div', 'fw-duel-label', side.label));
        const lead = side.ids[0];
        const face = el('div', 'fw-duel-face');
        if (lead !== undefined) {
          face.append(this.faceImg(heroOf(P[lead].hero)));
          face.style.borderColor = SEAT_COLORS[lead];
        } else face.append(el('span', 'fw-duel-npc', '七星'));
        col.append(face, el('div', 'fw-duel-name', lead !== undefined ? `${P[lead].name}${P[lead].human ? '（你）' : ''}` : side.npc ?? ''));
        if (side.ids.length > 1) col.append(el('div', 'fw-duel-help', `帮手：${side.ids.slice(1).map((k) => P[k].name).join('、')}`));
        const power = el('div', 'fw-duel-power');
        for (const t of side.parts.length ? side.parts : ['没有加成']) power.append(el('div', undefined, t));
        col.append(power);
        const d = el('div', 'fw-duel-die', '🎲');
        dice.push(d);
        col.append(d);
        sides.push(col);
        row.append(col);
        if (side === atk) row.append(el('div', 'fw-duel-vs', '对'));
      }
      box.append(row);
      const result = el('div', 'fw-duel-result', '点一下掷骰比武');
      box.append(result);
      wrap.append(box);
      let stage = 0, timer = 0;
      const step = () => {
        if (stage === 0) {
          stage = 1;
          box.classList.add('fight');
          sound.play('click');
          result.textContent = '……';
          // 骰子乱转 0.9 秒再停
          timer = window.setInterval(() => {
            for (const d of dice) d.textContent = DICE[1 + Math.floor(Math.random() * 6)];
          }, 70);
          window.setTimeout(() => {
            clearInterval(timer);
            [atk, def].forEach((side, k) => (dice[k].textContent = `${DICE[side.roll]} ${side.roll}${side.power ? ` + ${side.power} = ${side.roll + side.power}` : ''}`));
            sides[atkWin ? 0 : 1].classList.add('win');
            sides[atkWin ? 1 : 0].classList.add('lose');
            const winner = atkWin ? atk : def;
            const meWon = (atkWin ? atk : def).ids.some((k) => P[k].human);
            result.textContent = `${winner.label}的一方赢了${atk.roll + atk.power === def.roll + def.power ? '（平手算守的一方赢）' : ''}！点一下收起`;
            sound.play(meWon ? 'win' : 'hit');
            stage = 2;
          }, 900);
          return;
        }
        if (stage === 1) return;
        clearInterval(timer);
        wrap.remove();
        if (this.modalClose === step) this.modalClose = null;
        done();
      };
      wrap.onclick = step;
      this.modalClose = step;
      this.root.append(wrap);
    });
  }

  /** 抽卡动画：合着的卡在当中，点一下（或按回车）翻开，再点一下收起 */
  private cardReveal(kind: 'jinnang' | 'chuanwen', deck: string, title: string, text: string): Promise<void> {
    this.modalClose?.();
    return new Promise((done) => {
      const wrap = el('div', 'fw-modal fw-cardwrap');
      const card = el('div', `fw-flip fw-flip-${kind}`);
      const inner = el('div', 'fw-flip-inner');
      const back = el('div', 'fw-flip-back');
      back.append(el('div', 'fw-flip-seal', kind === 'jinnang' ? '锦' : '传'), el('div', 'fw-flip-name', deck), el('div', 'fw-flip-hint', '点一下打开'));
      const front = el('div', 'fw-flip-front');
      front.append(el('div', 'fw-flip-deck', deck), el('b', undefined, title), el('p', undefined, text), el('div', 'fw-flip-hint', '点一下收起'));
      inner.append(back, front);
      card.append(inner);
      wrap.append(card);
      let opened = false;
      const step = () => {
        if (!opened) {
          opened = true;
          card.classList.add('open');
          sound.play('status');
          return;
        }
        wrap.remove();
        if (this.modalClose === step) this.modalClose = null;
        done();
      };
      wrap.onclick = step;
      this.modalClose = step;
      sound.play('click');
      this.root.append(wrap);
    });
  }

  /** 弹窗：一条说明（带「不再显示」），或「玩法」里的全部说明 */
  private showTips(ids: TipId[], all = false): Promise<void> {
    this.modalClose?.();
    return new Promise((done) => {
      const wrap = el('div', 'fw-modal');
      const box = el('div', 'fw-modal-box');
      wrap.append(box);
      const off = tipsOff();
      const checks: [TipId, HTMLInputElement][] = [];
      if (all) box.append(el('h3', undefined, '玩法'));
      for (const id of ids) {
        const t = tipOf(id);
        const sec = el('section');
        sec.append(el(all ? 'h4' : 'h3', undefined, t.title));
        const ul = el('ul');
        for (const l of t.lines) ul.append(el('li', undefined, l));
        sec.append(ul);
        if (!all) {
          const lab = el('label', 'fw-modal-check');
          const cb = el('input');
          cb.type = 'checkbox';
          cb.checked = off.has(id);
          checks.push([id, cb]);
          lab.append(cb, document.createTextNode(' 不再显示这条提示'));
          sec.append(lab);
        }
        box.append(sec);
      }
      const acts = el('div', 'fw-modal-acts');
      if (all) {
        const n = off.size;
        const reset = el('button', undefined, n ? `重新显示已关掉的 ${n} 条提示` : '提示都开着');
        reset.type = 'button';
        reset.disabled = !n;
        reset.onclick = () => {
          setTipsOff(new Set());
          reset.textContent = '已重新打开所有提示';
          reset.disabled = true;
        };
        acts.append(reset);
      }
      const ok = el('button', 'primary', all ? '关上' : '知道了');
      ok.type = 'button';
      acts.append(ok);
      box.append(acts);
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        if (!checks.length) {
          /* 「玩法」不改设置 */
        } else {
          const cur = tipsOff();
          for (const [id, cb] of checks) cb.checked ? cur.add(id) : cur.delete(id);
          setTipsOff(cur);
        }
        wrap.remove();
        if (this.modalClose === close) this.modalClose = null;
        done();
      };
      ok.onclick = close;
      // 负责人 2026-12-06：有时点「知道了」没反应，改成点弹窗哪里都能关（「不再显示」那一行除外；「玩法」里点框外关）
      wrap.onclick = (e) => {
        const tgt = e.target as Element;
        if (tgt.closest('.fw-modal-check')) return;
        if (!all || tgt === wrap) close();
      };
      this.modalClose = close;
      this.root.append(wrap);
      ok.focus({ preventScroll: true });
    });
  }

  /** 正在等真人做的选择 */
  private myPrompt() {
    const s = this.g?.s;
    return s && s.phase === 'choice' && s.prompt && s.players[s.prompt.who].human ? s.prompt : null;
  }

  private persist() {
    const g = this.g;
    if (!g) return;
    saveJson(SAVE_KEY, g.s.phase === 'over' ? null : g.s);
  }

  private pace(who: number) {
    const p = this.g!.s.players[who];
    return p.human ? PACE.human : this.skipAi ? PACE.skip : PACE.ai;
  }

  /** 播放一串事件：骰子、走棋、抽卡、记录 */
  private async play(beats: Beat[], epoch: number) {
    const g = this.g!;
    for (const b of beats) {
      if (epoch !== this.epoch) return;
      // 记下各家的遭遇：轮到谁第一次掷骰时清掉他上一回合的
      if (b.t === 'dice' && b.who !== this.newsOwner) {
        this.newsOwner = b.who;
        this.news[b.who] = '';
        this.newsBig.delete(b.who);
      }
      // 抽卡、奇遇比流水记录要紧：这一回合碰上过就留着，不让后面的「关系 +1」「领 150 两」盖掉
      if (b.t === 'card' || b.t === 'event') {
        this.news[b.who] = b.t === 'card' ? `${b.deck === 'jinnang' ? '锦囊' : '江湖传闻'}：${b.card.title}` : b.title;
        this.newsBig.add(b.who);
      } else if (b.t === 'log' && b.who !== undefined && !b.text.startsWith('【') && !this.newsBig.has(b.who)) this.news[b.who] = b.text;
      const pace = this.pace(b.t === 'log' || b.t === 'cash' ? g.s.turn : b.who);
      switch (b.t) {
        case 'dice':
          if (g.s.players[b.who].human) this.lastCard = null; // 自己新掷一次，上一张结果收起
          if (pace.dice) sound.play('click');
          this.render(b.dice);
          await sleep(pace.dice);
          break;
        case 'move': {
          // 一步一步走；直接押去牢城营这种（只有一格且不相邻）就瞬移
          const d = (b.path[0] - this.shownPos[b.who] + BOARD.length) % BOARD.length;
          const far = b.path.length === 1 && d !== 1 && d !== BOARD.length - 1;
          for (const i of b.path) {
            const from = this.shownPos[b.who];
            if (!far && pace.step) {
              this.facing[b.who] = facingBetween(from, i);
              this.walk = { who: b.who, from, to: i, t0: performance.now(), ms: pace.step };
              this.follow(b.who, i);
              await sleep(pace.step);
            }
            this.walk = null;
            this.shownPos[b.who] = i;
            if (this.view === 'grid' && pace.step) this.render();
          }
          if (far) await sleep(pace.step * 2);
          break;
        }
        case 'card':
        {
          const deck = b.deck === 'jinnang' ? '锦囊' : '江湖传闻';
          this.logLines.push({ text: `【${deck}·${b.card.title}】${b.card.text}`, who: b.who });
          // 电脑抽的卡只记在日志里（负责人 2026-12-04）
          if (!g.s.players[b.who].human) {
            if (pace.log) this.render();
            await sleep(pace.log);
            break;
          }
          this.lastCard = { deck, title: b.card.title, text: b.card.text, who: b.who };
          this.tipsDue.add('cards');
          // 自己抽卡：先亮出一张合着的锦囊 / 传闻，点一下翻开（负责人 2026-12-04）
          await this.cardReveal(b.deck, deck, b.card.title, b.card.text);
          if (epoch !== this.epoch) return;
          this.render();
          break;
        }
        case 'event':
        {
            // 只在跟自己有关时弹：自己碰上的，或说的是自己
            const me = g.s.players.find((q) => q.human);
            const mine = g.s.players[b.who]?.human || (!!me && b.text.includes(me.name));
            const fest = b.title.includes(' · ');
            if (mine && b.title === '官差拿人') this.tipsDue.add('arrest');
            if (mine && /被劫$|保住了$|^七星聚义$/.test(b.title)) this.tipsDue.add('rob');
            if (mine && b.title.startsWith('拿人')) this.tipsDue.add('bounty');
            if (mine && /^劫了|守住了$/.test(b.title)) this.tipsDue.add('raid');
            if (fest && !b.title.endsWith('新玩法')) this.tipsDue.add('festival'); // 到了节令的月份
            // 电脑碰上、又没牵扯到自己的事只记在日志里（负责人 2026-12-04）
            if (!mine && !fest) {
              if (pace.log) this.render();
              await sleep(pace.log);
              break;
            }
            this.lastCard = { deck: fest ? '节令' : '江湖奇遇', title: b.title, text: b.text, who: fest ? null : b.who };
          }
          if (pace.card) sound.play('status');
          this.render();
          await sleep(pace.card);
          break;
        case 'fight':
          // 卷进去的是自己才放对决动画（负责人 2026-12-04）；电脑之间的直接过
          if ([...b.atk.ids, ...b.def.ids].some((k) => g.s.players[k].human)) {
            await this.duel(b.title, b.atk, b.def, b.atkWin);
            if (epoch !== this.epoch) return;
          }
          break;
        case 'cash':
          this.shownCash[b.who] += b.delta;
          if (b.delta < 0 && g.s.players[b.who].human) sound.play('hit');
          break;
        case 'log':
          this.logLines.push({ text: b.text, who: b.who });
          if (b.who !== undefined && g.s.players[b.who]?.human && b.text.includes('缺银子')) this.tipsDue.add('debt');
          if (pace.log) this.render();
          await sleep(pace.log);
          break;
      }
    }
    // 动画放完，显示和规则对齐
    this.walk = null;
    this.shownPos = g.s.players.map((p) => p.pos);
    this.shownCash = g.s.players.map((p) => p.cash);
    if (this.logLines.length > 80) this.logLines.splice(0, this.logLines.length - 80);
  }

  private act(f: (g: Fuweng) => boolean) {
    const g = this.g;
    if (!g || this.busy) return;
    sound.play('click');
    if (!f(g)) return;
    this.busy = true;
    const epoch = this.epoch;
    void this.play(g.take(), epoch).then(async () => {
      await this.tips(epoch);
      if (epoch !== this.epoch) return;
      this.busy = false;
      this.render();
      void this.loop();
    });
  }

  // ------------------------------------------------------------ 画面

  private render(dice?: number[]) {
    const g = this.g;
    if (!g || !this.side || !this.boardBox) return;
    this.root.style.setProperty('--n', String(boardSide() + 1));
    this.boardBox.classList.toggle('grid', this.view === 'grid');
    if (this.view === 'grid') {
      // 原来的格子棋盘：外圈一圈格子（小棋盘 8 × 8，大棋盘 11 × 11），操作区在当中
      this.boardBox.replaceChildren(this.gridBoard(dice));
      this.side.replaceChildren(this.playersPanel(), this.logPanel());
    } else {
      if (this.board.canvas.parentElement !== this.boardBox) this.boardBox.replaceChildren(this.board.canvas);
      this.side.replaceChildren(this.center(dice), this.playersPanel(), this.logPanel());
    }
    const log = this.side.querySelector('.fw-log');
    if (log) log.scrollTop = log.scrollHeight;
  }

  /** 格子棋盘（负责人 2026-12-04：保留原来的格子界面，能和地图切换） */
  private gridBoard(dice?: number[]) {
    const g = this.g!, s = g.s;
    const board = el('div', `fw-board${s.players.length > 4 ? ' many' : ''}`);
    const routes = this.routes();
    BOARD.forEach((t, i) => {
      const [r, c] = tileCell(i);
      const e = boardSide();
      const corner = (r === 0 || r === e) && (c === 0 || c === e);
      const cell = el('button', `fw-tile fw-k-${t.kind}${corner ? ' fw-corner' : ''}`);
      cell.type = 'button';
      cell.style.gridArea = `${r + 1} / ${c + 1}`;
      const o = s.owner[i];
      if (o !== null) {
        cell.style.setProperty('--own', SEAT_COLORS[o]);
        cell.classList.add('owned');
      }
      if (t.group !== undefined) cell.style.setProperty('--grp', GROUP_COLORS[t.group]);
      cell.append(el('span', 'fw-name', t.name));
      // 押运路线：路过的格子描一圈押运那家的虚线，目的地挂牌
      const rings: string[] = [];
      for (const r of routes) {
        if (r.path.includes(i)) rings.push(`inset 0 0 0 ${3 * (rings.length + 1)}px ${r.color}`);
        if (r.dest === i || r.via === i) {
          const tag = el('span', 'fw-route-tag', r.dest === i ? r.label.replace('·', ' ') : '先过此地');
          tag.style.background = r.color;
          cell.append(tag);
        }
      }
      if (rings.length) {
        // 几家的路线叠在同一格：一圈套一圈
        cell.classList.add('route');
        cell.style.boxShadow = rings.join(', '); // 先写的在上面：细的压在粗的上
      }
      if ((s.sealed?.[i] ?? 0) >= s.round) cell.append(el('span', 'fw-lv', '封'));
      if (s.level[i]) cell.append(el('span', 'fw-lv', levelName(i, s.level[i])));
      else if (t.price && o === null) cell.append(el('span', 'fw-price', `${t.price}`));
      else if (t.kind === 'pot' && s.pot) cell.append(el('span', 'fw-price', `${s.pot}`));
      const toks = el('span', 'fw-tokens');
      s.players.forEach((p, k) => {
        if (p.out || this.shownPos[k] !== i) return;
        const tok = el('span', `fw-token${k === s.turn && s.phase !== 'over' ? ' cur' : ''}`);
        tok.style.borderColor = SEAT_COLORS[k];
        tok.append(this.faceImg(heroOf(p.hero), 'fw-token-face'));
        const stars = g.wanted(k);
        if (stars) tok.append(el('span', 'fw-token-star', '★'.repeat(stars)));
        if (p.convoy) tok.append(el('span', 'fw-token-flag', MISSIONS[p.convoy.m].name[0]));
        toks.append(tok);
      });
      cell.append(toks);
      cell.onclick = () => this.select(this.info === i ? null : i);
      if (this.info === i) cell.classList.add('sel');
      if (this.landing() === i) cell.classList.add('target');
      board.append(cell);
    });
    board.append(this.center(dice));
    return board;
  }

  private center(dice?: number[]) {
    const g = this.g!, s = g.s, p = g.cur;
    const box = el('div', 'fw-center');
    const top = el('div', 'fw-top');
    const quit = el('button', this.quitArmed ? 'danger' : undefined, this.quitArmed ? '再点一下退出（这局会保存）' : `‹ ${this.o.from}`);
    quit.type = 'button';
    quit.onclick = () => this.quit();
    const skip = el('button', this.skipAi ? 'on' : undefined, this.skipAi ? '电脑快进：开' : '电脑快进：关');
    skip.type = 'button';
    skip.title = '开了以后电脑的回合不放动画，一下走完';
    skip.onclick = () => {
      this.skipAi = !this.skipAi;
      saveJson(PREFS_KEY, { ...loadJson<Prefs>(PREFS_KEY), skipAi: this.skipAi });
      this.render();
    };
    const view = el('button', undefined, this.view === 'map' ? '棋盘：地图' : '棋盘：格子');
    view.type = 'button';
    view.title = '在等距地图和原来的格子棋盘之间切换';
    view.onclick = () => {
      this.view = this.view === 'map' ? 'grid' : 'map';
      saveJson(PREFS_KEY, { ...loadJson<Prefs>(PREFS_KEY), view: this.view });
      this.render();
      // 切换后正在问你的事（劫不劫纲、帮哪边……）可能跑到屏幕外（手机上地图模式在棋盘下面），滚过去
      this.root?.querySelector('.fw-ask')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    const help = el('button', undefined, '玩法');
    help.type = 'button';
    help.onclick = () => void this.showTips(TIPS.map((t) => t.id), true);
    const tune = el('button', music.on ? 'on' : undefined, music.on ? '音乐：开' : '音乐：关');
    tune.type = 'button';
    tune.title = '背景音乐开关（和主游戏的「音乐」按钮是同一个）';
    tune.onclick = () => {
      music.toggle();
      this.render();
    };
    // 这几个不常用的按钮收进「更多」菜单，给界面省地方（负责人 2026-12-06）
    const more = el('button', this.moreOpen ? 'on' : undefined, this.moreOpen ? '收起 ▴' : '更多 ▾');
    more.type = 'button';
    more.onclick = () => {
      this.moreOpen = !this.moreOpen;
      this.render();
    };
    top.append(quit, el('span', 'fw-round', s.rounds ? `第 ${Math.min(s.round, s.rounds)} / ${s.rounds} 轮` : `第 ${s.round} / 96 轮`), more);
    box.append(top);
    if (this.moreOpen) {
      const tools = el('div', 'fw-tools');
      tools.append(help, view, skip, tune);
      box.append(tools);
    }
    // 年月、节令、盐引行价
    const cal = el('div', 'fw-cal');
    const fest = g.festival;
    cal.append(el('b', undefined, g.date));
    if (fest) cal.append(el('span', 'fw-fest', `${fest.name}：${fest.rule}`));
    cal.append(el('span', 'fw-salt', `盐引 ${s.salt} 两${g.priceK > 1 ? ` · 物价 ${Math.round(g.priceK * 100)}%` : ''}`));
    box.append(cal);
    // 谁在押运、送到哪
    s.players.forEach((q, k) => {
      if (!q.convoy || q.out) return;
      const m = MISSIONS[q.convoy.m];
      const line = el('div', 'fw-convoy', `🚩 ${q.name}押${m.name}：${m.via && !q.convoy.via ? `先过${m.via}，` : ''}送到${m.to}，剩 ${g.convoyLeft(k)} 回合${q.convoy.guard ? '，有镖师' : ''}`);
      line.style.borderLeftColor = SEAT_COLORS[k];
      box.append(line);
    });

    if (this.info !== null) {
      box.append(this.tileInfo(this.info));
      return box;
    }
    const d = dice ?? s.dice;
    if (s.phase === 'over') {
      const w = s.players[s.winner!];
      box.append(el('div', 'fw-turn', `${w.name}${w.human ? '（你）' : ''}赢了！`));
      const rank = s.players.map((_, k) => k).sort((a, b) => Number(s.players[a].out) - Number(s.players[b].out) || g.worth(b) - g.worth(a));
      const ol = el('ol', 'fw-rank');
      for (const k of rank) ol.append(el('li', undefined, `${s.players[k].name} ${s.players[k].out ? '出局' : `身家 ${g.worth(k)} 两`}`));
      box.append(ol);
      const acts = el('div', 'fw-actions');
      acts.append(this.btn('再来一局', () => this.setup(), true), this.btn(`回${this.o.from}`, () => this.close()));
      box.append(acts);
      return box;
    }
    box.append(el('div', 'fw-turn', `轮到 ${p.name}${p.human ? '（你）' : ''}${p.jail ? ' · 在牢城营' : ''}`));
    const ask = this.busy ? null : this.myPrompt();
    if (d.length) box.append(el('div', 'fw-dice', d.map((x) => DICE[x]).join(' ') + `  ${d.reduce((a, b) => a + b, 0)} 点`));
    const acts = el('div', 'fw-actions');
    box.append(acts);
    if (ask) {
      acts.classList.add('fw-choices');
      ask.options.forEach((o, k) => acts.append(this.btn(o.label, () => g.choose(k), k === 0)));
    } else if (p.human && !this.busy) {
      if (s.phase === 'start') {
        if (p.jail) {
          if (p.pardons) acts.append(this.btn('拿出柴大官人的书信出狱', () => g.bail()));
          else acts.append(this.btn(`打点差拨出狱（${g.bailCost()} 两）`, () => g.bail(), false, p.cash < g.bailCost()));
          acts.append(this.btn(`掷骰（${g.wanted(s.turn) > 1 ? `${g.wanted(s.turn)} 点以上的` : ''}对子出狱）`, () => this.rollNow(2), true));
          if (g.canBreakOut()) acts.append(this.btn(`砍出去（掷一颗骰子到 ${BREAK_NEED} 点，约 ${Math.round(g.breakOdds() * 100)}%，官府 -1）`, () => g.breakOut()));
        } else {
          const ch = g.diceChoices();
          if (this.fixOpen && g.canFixRoll()) {
            // 绿林 +4：自己定这一步走几点
            acts.classList.add('fw-choices');
            acts.append(el('span', 'fw-wait', '托绿林眼线探路（绿林 -1），这一步走几点：'));
            // 负责人 2026-12-06：每个点数写明走到哪一格
            for (let n = 2; n <= 12; n++) {
              const to = (p.pos + n) % BOARD.length, o = s.owner[to];
              const tag = o === null ? '' : o === s.turn ? '（自家）' : `（${s.players[o].name}的）`;
              acts.append(this.btn(`${n} 点 → ${BOARD[to].name}${tag}`, () => ((this.fixOpen = false), g.fixRoll(n))));
            }
            const back = el('button', undefined, '算了');
            back.type = 'button';
            back.onclick = () => ((this.fixOpen = false), this.render());
            acts.append(back);
          } else if (this.frameOpen && g.canFrame()) {
            // 官府 +4：陷害一家
            acts.classList.add('fw-choices');
            acts.append(el('span', 'fw-wait', `买通衙门陷害谁（官府 -${FRAME_COST}，对方官府 -${FRAME_HIT}）：`));
            s.players.forEach((q, k) => {
              if (k !== s.turn && !q.out) acts.append(this.btn(q.name, () => ((this.frameOpen = false), g.frame(k))));
            });
            const back = el('button', undefined, '算了');
            back.type = 'button';
            back.onclick = () => ((this.frameOpen = false), this.render());
            acts.append(back);
          } else {
            if (ch.length === 1) acts.append(this.btn('掷骰', () => this.rollNow(2), true));
            else for (const n of ch) acts.append(this.btn(`掷 ${n} 颗`, () => this.rollNow(n), n === 2));
            if (g.canFixRoll()) {
              const fx = el('button', undefined, '托眼线定点数（绿林 -1）');
              fx.type = 'button';
              fx.onclick = () => ((this.fixOpen = true), this.render());
              acts.append(fx);
            }
            if (g.canFrame()) {
              const fr = el('button', undefined, `陷害（官府 -${FRAME_COST}）`);
              fr.type = 'button';
              fr.onclick = () => ((this.frameOpen = true), this.render());
              acts.append(fr);
            }
          }
        }
      } else if (s.phase === 'rolled') {
        acts.append(this.btn(`走 ${s.dice.reduce((a, b) => a + b, 0)} 步到${BOARD[(p.pos + s.dice.reduce((a, b) => a + b, 0)) % BOARD.length].name}`, () => g.go(), true), this.btn(`重掷（还剩 ${p.rerolls} 次）`, () => g.reroll()));
      } else if (s.phase === 'buy') {
        const i = p.pos, t = BOARD[i];
        if (g.offer === 'buy') {
          acts.append(this.btn(`买下${t.name}（${g.priceFor(i)} 两）`, () => g.buy(true), true), this.btn('不买', () => g.buy(false)));
        } else {
          acts.append(this.btn(`${t.kind === 'town' ? '盖' : '扩建'}${levelName(i, s.level[i] + 1)}（${g.buildCost(i)} 两）`, () => g.buy(true), true), this.btn('不盖', () => g.buy(false)));
        }
      }
    } else if (s.phase === 'choice' && s.prompt) {
      acts.append(el('span', 'fw-wait', `${s.players[s.prompt.who].name}正在盘算…`));
    } else if (!p.human) {
      acts.append(el('span', 'fw-wait', `${p.name}正在盘算…`));
    }
    // 要你选：附上这件事的来由；买地 / 盖楼时附上这块地的说明；否则显示刚抽到的卡
    if (ask) {
      const c = el('div', 'fw-drawn fw-ask');
      c.append(el('b', undefined, ask.who === s.turn ? ask.title : `${ask.title}（问你）`), el('div', undefined, ask.text));
      box.insertBefore(c, acts);
    } else if (p.human && !this.busy && s.phase === 'buy') box.append(this.tileInfo(p.pos, true));
    else if (this.landing() !== null) {
      // 吴用看落点：带上那一格的说明（不要「收起」）
      const inf = this.tileInfo(this.landing()!, false);
      inf.querySelector(':scope > button')?.remove();
      box.append(inf);
    }
    else if (this.lastCard) {
      // 前面带上碰上这件事的好汉名字和本家颜色
      const lc = this.lastCard, c = el('div', 'fw-drawn');
      if (lc.who !== null) c.style.borderLeft = `6px solid ${SEAT_COLORS[lc.who]}`;
      const head = el('b', undefined, `${lc.deck} · ${lc.title}`);
      if (lc.who !== null) {
        const tag = el('span', 'fw-drawn-who', s.players[lc.who].name);
        tag.style.background = SEAT_COLORS[lc.who];
        head.prepend(tag);
      }
      c.append(head, el('div', undefined, lc.text));
      box.append(c);
    }
    return box;
  }

  /** 自己掷骰：视角回到自己身上，走动时跟着 */
  private rollNow(n: number): boolean {
    this.camLock = false;
    return this.g!.roll(n);
  }

  private btn(label: string, run: (() => boolean) | (() => void), primary = false, disabled = false) {
    const b = el('button', primary ? 'primary' : undefined, label);
    b.type = 'button';
    b.disabled = disabled;
    b.onclick = () => {
      if (this.g && this.g.s.phase !== 'over') this.act(() => run() !== false);
      else run();
    };
    return b;
  }

  /** 点格子看说明；compact = 买地 / 盖楼时附在按钮上面 */
  private tileInfo(i: number, compact = false) {
    const g = this.g!, s = g.s, t = BOARD[i];
    const box = el('div', 'fw-info');
    if (!compact) box.append(el('b', undefined, t.name));
    box.append(el('div', 'fw-note', t.note));
    const o = s.owner[i];
    if (t.price) {
      box.append(el('div', undefined, o === null ? `地价 ${t.price} 两，无主` : `主人：${s.players[o].name}${s.level[i] ? ` · ${levelName(i, s.level[i])}` : ''}`));
      if (g.isSealed(i)) box.append(el('div', 'fw-rent', `贴着官府的封条，到第 ${s.sealed[i]} 回合为止不收过路银`));
      if (t.kind === 'camp' || t.kind === 'inn') box.append(el('div', 'fw-rent', `可以扩建一次（${EXPAND_NAMES[t.kind]}，${g.inf(EXPAND_COST)} 两），过路银翻倍；停在自己的地上才能扩建`));
      if (t.kind === 'town') {
        const owner = o ?? s.turn;
        const save = s.level[i];
        const lines: string[] = [];
        for (let lv = 0; lv <= MAX_LEVEL; lv++) {
          s.level[i] = lv;
          const so = s.owner[i];
          s.owner[i] = owner;
          lines.push(`${lv ? LEVEL_NAMES[lv] : '空地'} ${g.rent(i)}`);
          s.owner[i] = so;
        }
        s.level[i] = save;
        box.append(el('div', 'fw-rent', `过路银：${lines.join(' · ')}${g.ownsGroup(owner, t.group!) ? '' : '（同色的地凑齐了，空地过路银翻倍）'}`), el('div', 'fw-rent', `每级加盖 ${BUILD_COST[t.group!]} 两，停在自己的地上才能盖`));
      }
    }
    if (t.kind === 'card') box.append(el('div', 'fw-rent', `共 ${CARDS[t.deck!].length} 张，抽完重洗`));
    for (const m of MISSIONS) {
      if (m.from === t.name) box.append(el('div', 'fw-rent', `接镖：${m.name}，送到${m.to}${m.via ? `（取道${m.via}）` : ''}，限 ${m.turns} 回合，赏银 ${g.inf(m.reward)} 两${m.yin ? `、盐引 ${m.yin} 张` : ''}`));
    }
    if (SALT_BUY_AT.includes(t.name)) box.append(el('div', 'fw-rent', `${SALT_BUY_NOTE[t.name]}：买盐引，每张 ${s.salt} 两`));
    if (SALT_SELL_AT.includes(t.name)) box.append(el('div', 'fw-rent', `${SALT_SELL_NOTE[t.name]}：盐引兑出每张 ${s.salt + SALT_PROFIT} 两（商帮 +2 以上再多 20 两）`));
    if (!compact) {
      const close = el('button', undefined, '收起');
      close.type = 'button';
      close.onclick = () => this.select(null);
      const acts = el('div', 'fw-actions');
      acts.append(close);
      box.append(acts);
    }
    return box;
  }

  private playersPanel() {
    const g = this.g!, s = g.s;
    const box = el('div', `fw-players${s.players.length > 4 ? ' many' : ''}`);
    s.players.forEach((p, k) => {
      const h = heroOf(p.hero);
      const open = this.expanded.has(k);
      const row = el('div', `fw-player${k === s.turn && s.phase !== 'over' ? ' cur' : ''}${p.out ? ' out' : ''}${open ? ' open' : ''}`);
      row.style.borderLeftColor = SEAT_COLORS[k];
      row.title = open ? '点一下收起' : '点一下看详细状态';
      row.onclick = () => {
        if (open) this.expanded.delete(k);
        else this.expanded.add(k);
        this.render();
      };
      const img = this.faceImg(h);
      const txt = el('div', 'fw-ptext');
      const cv = p.convoy ? MISSIONS[p.convoy.m] : null;
      const tags = [
        p.human ? '你' : '电脑',
        p.jail ? '坐牢' : '',
        cv ? `押${cv.name}→${cv.via && !p.convoy!.via ? `${cv.via}→` : ''}${cv.to}（剩 ${g.convoyLeft(k)} 回合${p.convoy!.guard ? '，有镖师' : ''}）` : '',
        p.out ? '' : `盐引 ${p.yin} 张`,
        p.pardons ? `书信 ×${p.pardons}` : '',
        p.rerolls ? `重掷 ×${p.rerolls}` : '',
        p.skip ? '昏睡' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const news = el('div', 'fw-news', this.news[k] || (p.out ? '' : '—'));
      news.title = this.news[k] ?? '';
      txt.append(el('div', undefined, `${h.name} `), el('div', 'fw-cash', p.out ? '出局' : `${this.shownCash[k]} 两`), news);
      // 详细状态点开才显示
      if (open) {
        txt.append(
          el('div', 'fw-tags', `${tags}${p.out ? '' : ` · 身家 ${g.worth(k)}`}`),
          this.repLine(p.rep, g.wanted(k)),
          el('div', 'fw-skill', `【${h.skill}】${h.text}`),
        );
      }
      txt.firstChild!.appendChild(el('span', 'fw-nick', `${h.nick}${p.human ? ' · 你' : ''}`));
      txt.firstChild!.appendChild(el('span', 'fw-more', open ? '▴' : '▾'));
      row.append(img, txt);
      box.append(row);
    });
    return box;
  }

  /** 三方关系：官府为负显示成通缉星 */
  private repLine(r: Record<Faction, number>, stars: number) {
    const line = el('div', 'fw-rep');
    const fmt = (n: number) => (n > 0 ? `+${n}` : `${n}`);
    for (const f of ['gov', 'lulin', 'shang'] as Faction[]) {
      const sp = el('span', r[f] > 0 ? 'good' : r[f] < 0 ? 'bad' : undefined, `${FACTION_SHORT[f]}${fmt(r[f])}`);
      sp.title = FACTION_NAMES[f];
      line.append(sp);
    }
    if (stars) line.append(el('span', 'wanted', `通缉${'★'.repeat(stars)}`));
    return line;
  }

  private logPanel() {
    const s = this.g!.s;
    const box = el('div', 'fw-log');
    // 负责人 2026-12-05：日志里的好汉名字用本家颜色、加框
    const names = s.players.map((p, i) => ({ name: p.name, i })).sort((a, b) => b.name.length - a.name.length);
    const re = names.length ? new RegExp(`(${names.map((n) => n.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`) : null;
    for (const l of this.logLines.slice(-40)) {
      const line = el('div');
      for (const part of re ? l.text.split(re) : [l.text]) {
        const hit = names.find((n) => n.name === part);
        if (!hit) {
          if (part) line.append(part);
          continue;
        }
        const tag = el('span', 'fw-logname', part);
        tag.style.color = tag.style.borderColor = SEAT_COLORS[hit.i];
        line.append(tag);
      }
      if (l.who !== undefined && s.players[l.who]) line.style.borderLeftColor = SEAT_COLORS[l.who];
      box.append(line);
    }
    return box;
  }
}
