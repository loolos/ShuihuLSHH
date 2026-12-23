// 水浒大富翁界面（§15.42）：棋盘画面：画地图、落点、押运路线；放大缩小、拖动、跟着人走。
// 这些方法装到 FuwengUI.prototype 上（ui.ts 末尾），this 就是界面；拆文件只是为了好找。
import { BOARD, missionOf } from '../../rules/fuweng/index.ts';
import { type RouteView, type TokenView } from './board.ts';
import { SPOTS } from './board-layout.ts';
import { SEAT_COLORS } from './common.ts';
import type { FuwengUI } from './ui.ts';

export const cameraMethods = {
  select(this: FuwengUI, i: number | null) {
    this.info = i;
    this.board.selected = i;
    this.render();
  },

  /** 画布在页面上的宽度 = 底宽 × 缩放 */
  boardWidth(this: FuwengUI): number {
    return this.baseWidth() * this.zoom;
  },

  /** 不缩放时的宽度：电脑上占满左边但不超过窗口高度，手机上至少 560 像素宽（左右卷动看） */
  baseWidth(this: FuwengUI): number {
    const box = this.boardBox!;
    const ratio = this.board.canvas.height && this.board.canvas.width ? this.board.canvas.height / this.board.canvas.width : 0.61;
    const narrow = window.innerWidth <= 760 || window.innerWidth / window.innerHeight < 1.25;
    if (narrow) return Math.max(box.clientWidth, 560);
    return Math.min(box.clientWidth, (window.innerHeight - 20) / ratio);
  },

  /**
   * 地图上高亮谁（负责人 2026-12-06）：正在行动的人；开着「电脑快进」时电脑的回合一闪而过，
   * 就一直高亮真人玩家（几个真人时高亮下一个轮到的）。没有就是 -1。
   */
  focusSeat(this: FuwengUI): number {
    const s = this.g!.s;
    if (s.phase === 'over') return -1;
    if (!this.skipAi || s.players[s.turn].human) return s.turn;
    const n = s.players.length;
    for (let d = 1; d <= n; d++) {
      const k = (s.turn + d) % n;
      if (s.players[k].human && !s.players[k].out) return k;
    }
    return s.turn;
  },

  drawBoard(this: FuwengUI, now: number) {
    // 读档换了棋盘（小 → 大）时先重排格子：不然 SPOTS 还是上一张棋盘的，站在第 28 格以后的人会让这一帧出错、地图再也画不出来
    this.board.relayout();
    const g = this.g!, s = g.s, focus = this.focusSeat();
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
        current: k === focus,
        out: p.out,
        stars: g.stars(k),
        jinStars: g.jinStars(k),
        jailTag: g.jailTag(k),
        flag: p.convoy ? missionOf(g.s, p.convoy.m).name[0] : undefined,
        me: p.human && !p.out ? this.meLabel(k) : undefined,
      };
    });
    const cssW = this.boardWidth();
    this.board.canvas.style.width = `${cssW}px`;
    // 视角框的高度按不缩放时的棋盘定，放大了在框里拖着看
    const boxH = `${Math.round(this.boxHeight())}px`;
    if (this.boardBox!.style.height !== boxH) this.boardBox!.style.height = boxH;
    this.board.target = this.landing();
    this.board.draw(s, tokens, SEAT_COLORS, cssW, now, this.routes());
  },

  /** 自己掷完、还能重掷（吴用）时，这一步会落到哪一格；否则 null */
  landing(this: FuwengUI): number | null {
    const g = this.g;
    if (!g || this.busy) return null;
    const s = g.s, p = g.cur;
    if (s.phase !== 'rolled' || !p.human || p.rerolls <= 0) return null;
    return (p.pos + s.dice.reduce((a, b) => a + b, 0)) % BOARD.length;
  },

  /** 各家押运的路线：从棋子现在的格子往前走到目的地（生辰纲先到黄泥冈） */
  routes(this: FuwengUI): RouteView[] {
    const s = this.g!.s, at = (name: string) => BOARD.findIndex((t) => t.name === name);
    const out: RouteView[] = [];
    s.players.forEach((p, k) => {
      if (!p.convoy || p.out) return;
      const m = missionOf(this.g!.s, p.convoy.m);
      const via = m.via && !p.convoy.via ? at(m.via) : null, dest = at(m.to);
      const path = [this.shownPos[k]];
      let i = path[0];
      for (const stop of via !== null ? [via, dest] : [dest]) {
        while (i !== stop) {
          i = (i + 1) % BOARD.length;
          path.push(i);
        }
      }
      out.push({ color: SEAT_COLORS[k], path, via, dest, label: `${p.name}·${this.g!.mName(m)}终点` });
    });
    return out;
  },

  /**
   * 视角框的高度：电脑上按不缩放时的棋盘；手机上按缩到整张看得见时的棋盘，最高半屏
   * （负责人 2026-12-10：手机上地图太大、上下有黑边，下面显示不全）
   */
  boxHeight(this: FuwengUI): number {
    const a = this.board.aspect(), full = this.baseWidth() * a;
    const narrow = window.innerWidth <= 760 || window.innerWidth / window.innerHeight < 1.25;
    if (!narrow) return full;
    return Math.min(full, this.boardBox!.clientWidth * a, window.innerHeight * 0.48);
  },

  /** 缩放范围：最小能看到整张棋盘（宽或高放得下），最大 3 倍 */
  zoomRange(this: FuwengUI): [number, number] {
    const box = this.boardBox!, base = this.baseWidth();
    return [Math.min(1, box.clientWidth / base, this.boxHeight() / (base * this.board.aspect())), 3];
  },

  /** 缩放；(cx, cy) 是视角框里不动的那一点（默认正中） */
  setZoom(this: FuwengUI, z: number, cx?: number, cy?: number) {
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
  },

  /** 把视角对准第 i 块地上站的人 */
  focusTile(this: FuwengUI, i: number, smooth: boolean) {
    const box = this.boardBox;
    if (!box || this.view !== 'map') return;
    const w = this.board.canvas.getBoundingClientRect().width;
    const { x, y } = this.board.standAt(i, w);
    const left = x - box.clientWidth / 2, top = y - box.clientHeight * 0.55;
    box.scrollTo({ left, top, behavior: smooth ? 'smooth' : 'auto' });
  },

  /** 焦点默认在自己身上（负责人 2026-12-06） */
  focusSelf(this: FuwengUI, smooth: boolean) {
    const g = this.g;
    if (!g) return;
    const me = this.meSeat();
    if (me >= 0) {
      this.camOn = me;
      this.focusTile(this.shownPos[me], smooth);
    }
  },

  /** 镜头跟谁走：自己；没开电脑快进时也跟着正在行动的电脑（负责人 2026-12-06） */
  camFollows(this: FuwengUI, who: number): boolean {
    const p = this.g?.s.players[who];
    return !!p && (p.human || !this.skipAi);
  },

  /** 轮到这一家时镜头转过去（自己拖过视角就不转） */
  focusTurn(this: FuwengUI, who: number) {
    if (who === this.camOn || this.camLock || this.view !== 'map' || !this.camFollows(who)) return;
    this.camOn = who;
    this.focusTile(this.shownPos[who], true);
  },

  /** 走动时：棋子在视角外就跟过去（自己拖过视角就不跟） */
  follow(this: FuwengUI, who: number, i: number) {
    const box = this.boardBox, g = this.g;
    if (!box || !g || this.view !== 'map' || this.camLock || !this.camFollows(who)) return;
    if (box.scrollWidth <= box.clientWidth + 4 && box.scrollHeight <= box.clientHeight + 4) return;
    const w = this.board.canvas.getBoundingClientRect().width;
    const { x, y } = this.board.standAt(i, w);
    const dx = x - box.scrollLeft - box.clientWidth / 2, dy = y - box.scrollTop - box.clientHeight / 2;
    if (Math.abs(dx) > box.clientWidth * 0.3 || Math.abs(dy) > box.clientHeight * 0.3) this.focusTile(i, true);
  },

  /** 拖动看棋盘、滚轮 / 双指缩放 */
  bindCamera(this: FuwengUI) {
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
  },
};
