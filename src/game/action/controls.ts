// 同步即时（§15.44）的操作：手机左下浮动摇杆 + 右下按钮，电脑键盘（按钮也能用鼠标点）。
// 只记录「现在按着什么、刚按了什么」，由 ActionScene 每拍来读。

/** 屏幕上四个斜方向对应的格子方向（DIRS 下标）：0 = −y 右上，3 = +x 右下，2 = +y 左下，1 = −x 左上 */
const SCREEN_DIRS: { dir: number; x: number; y: number }[] = [
  { dir: 0, x: 0.89, y: -0.46 },
  { dir: 3, x: 0.89, y: 0.46 },
  { dir: 2, x: -0.89, y: 0.46 },
  { dir: 1, x: -0.89, y: -0.46 },
];
/** 摇杆方向（屏幕像素向量）→ 格子方向 */
export function screenDir(x: number, y: number): number {
  let best = 0, bv = -Infinity;
  for (const d of SCREEN_DIRS) {
    const v = d.x * x + d.y * y;
    if (v > bv) [bv, best] = [v, d.dir];
  }
  return best;
}

/** 摇杆区里拖开多远才出摇杆（px） */
const STICK_DRAG_PX = 12;
/** 按下到抬起不超过这么久、也没拖开，算点地图 */
const TAP_MS = 400;

const KEY_DIR: Record<string, number> = { KeyW: 0, ArrowUp: 0, KeyD: 3, ArrowRight: 3, KeyS: 2, ArrowDown: 2, KeyA: 1, ArrowLeft: 1 };

export type ActionKey = { kind: 'skill'; slot: number } | { kind: 'charge' } | { kind: 'potion' };

const CSS = `
body.action-mode #bottom, body.action-mode #cmd-float, body.action-mode #minimap, body.action-mode #end-turn,
body.action-mode #rewind, body.action-mode #team-exp, body.action-mode #objective-btn, body.action-mode #zoom-in, body.action-mode #zoom-out { display: none !important; }
#action-ui { position: fixed; inset: 0; pointer-events: none; z-index: 5; font-family: serif; user-select: none; -webkit-user-select: none; }
#action-ui .stick-zone { position: absolute; left: 0; bottom: 0; width: 45%; height: 60%; pointer-events: auto; touch-action: none; }
#action-ui .stick-base { position: absolute; width: 120px; height: 120px; margin: -60px 0 0 -60px; border-radius: 50%; border: 2px solid #f1e6d077; background: #00000044; display: block; }
#action-ui .stick-base.idle { left: 14px !important; top: auto !important; bottom: 18px; margin: 0; opacity: .55; }
#action-ui .stick-knob { position: absolute; left: 50%; top: 50%; width: 52px; height: 52px; margin: -26px 0 0 -26px; border-radius: 50%; background: #f1e6d0aa; }
#action-ui .stick-arrow { position: absolute; width: 0; height: 0; border: 7px solid transparent; opacity: .45; }
#action-ui .stick-arrow.on { opacity: 1; }
#action-ui .btns { position: absolute; right: 0; bottom: 0; width: 300px; height: 300px; pointer-events: auto; touch-action: none;
  background: #0000004d; clip-path: circle(308px at 100% 100%); }
#action-ui .btn { position: absolute; pointer-events: auto; touch-action: none; border-radius: 50%; border: 2px solid #f1e6d0aa; background: #2a1d12cc; color: #f1e6d0;
  display: flex; align-items: center; justify-content: center; text-align: center; font-size: 13px; line-height: 1.1; padding: 4px; box-sizing: border-box; cursor: pointer; }
#action-ui .btn.attack { font-size: 26px; background: #6e2a1acc; }
#action-ui .btn.off { opacity: .4; }
#action-ui .btn.down { background: #a8642acc; }
#action-ui .btn .key { position: absolute; right: 50%; bottom: -15px; transform: translateX(50%); font-size: 10px; color: #f1e6d0aa; }
#action-ui .btn .mp { display: block; font-size: 10px; color: #e0c040; }
#action-ui .stats { pointer-events: auto; position: absolute; left: 8px; top: calc(var(--hud-h, 40px) + 6px); background: #000000aa; color: #f1e6d0; padding: 6px 10px; border-radius: 6px; font-size: 14px; min-width: 190px; }
#action-ui .bar { height: 8px; background: #333; margin-top: 3px; border-radius: 2px; overflow: hidden; }
#action-ui .bar > i { display: block; height: 100%; }
#action-ui .intro { position: absolute; left: 50%; top: calc(var(--hud-h, 40px) + 8px); transform: translateX(-50%); max-width: min(560px, 60vw); background: #000000bb; color: #f1e6d0;
  padding: 8px 12px; border-radius: 6px; font-size: 14px; line-height: 1.5; transition: opacity .6s; }
#action-ui .still { color: #9fd0ff; margin-left: 6px; }
@media (pointer: fine) { #action-ui .stick-zone { width: 300px; height: 280px; } }
@media (max-width: 700px), (max-height: 500px) {
  #action-ui .btns { transform: scale(.82); transform-origin: right bottom; }
  #action-ui .intro { font-size: 12px; max-width: 46vw; left: auto; right: 8px; transform: none; }
  #action-ui .stats { font-size: 12px; min-width: 150px; }
}
`;

export interface ButtonSpec {
  name: string;
  mp: number;
}

export class ActionControls {
  readonly root: HTMLDivElement;
  /** 摇杆或方向键正指着的格子方向（null = 没按） */
  private stickDir: number | null = null;
  private keyDirs: number[] = [];
  /** 按着的按钮 / 键（技能按住连发） */
  private held = new Set<string>();
  /** 刚按下、还没被读走的 */
  private queued: ActionKey[] = [];
  private skillBtns: HTMLElement[] = [];
  private style: HTMLStyleElement;
  private statsEl: HTMLElement;
  private introEl: HTMLElement;
  private arrows: HTMLElement[] = [];
  private offs: (() => void)[] = [];

  /** 在摇杆区里轻点（没拖动）：当成点地图，屏幕坐标 */
  onTap?: (clientX: number, clientY: number) => void;

  constructor(heroName: string, skills: ButtonSpec[], intro: string) {
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.append(this.style);
    document.body.classList.add('action-mode');
    const root = (this.root = document.createElement('div'));
    root.id = 'action-ui';
    root.innerHTML = `<div class="stick-zone"><div class="stick-base idle"><div class="stick-knob"></div></div></div><div class="btns"></div>
      <div class="stats"><b class="name"></b><span class="still"></span><div class="bar"><i class="hp" style="background:#6fbf5a"></i></div><div class="bar"><i class="mp" style="background:#e0c040"></i></div><small class="info"></small></div>
      <div class="intro"></div>`;
    document.body.append(root);
    (root.querySelector('.name') as HTMLElement).textContent = heroName;
    this.statsEl = root.querySelector('.stats')!;
    this.introEl = root.querySelector('.intro')!;
    this.introEl.textContent = intro;
    this.setupStick(root.querySelector('.stick-zone')!, root.querySelector('.stick-base')!);
    this.setupButtons(root.querySelector('.btns')!, skills);
    this.setupKeys();
  }

  private setupStick(zone: HTMLElement, base: HTMLElement) {
    const knob = base.querySelector('.stick-knob') as HTMLElement;
    // 四个方向的小箭头（右上、右下、左下、左上）
    for (const d of SCREEN_DIRS) {
      const a = document.createElement('div');
      a.className = 'stick-arrow';
      const cx = 60 + d.x * 52, cy = 60 + d.y * 52;
      a.style.left = `${cx - 7}px`;
      a.style.top = `${cy - 7}px`;
      a.style.transform = `rotate(${Math.atan2(d.y, d.x)}rad)`;
      a.style.borderLeftColor = '#f1e6d0';
      a.dataset.dir = String(d.dir);
      base.append(a);
      this.arrows.push(a);
    }
    let id: number | null = null;
    let ox = 0, oy = 0;
    // 按下后先不出摇杆：拖开一点才算用摇杆；没拖就抬起 = 点地图（负责人 2026-12-17：点地图时别弹出摇杆）
    let pending = false;
    let downAt = 0;
    const show = () => {
      pending = false;
      const r = zone.getBoundingClientRect();
      base.classList.remove('idle');
      base.style.left = `${ox - r.left}px`;
      base.style.top = `${oy - r.top}px`;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      if (pending) {
        if (Math.hypot(e.clientX - ox, e.clientY - oy) < STICK_DRAG_PX) return;
        show();
      }
      let dx = e.clientX - ox, dy = e.clientY - oy;
      const len = Math.hypot(dx, dy);
      const max = 44;
      if (len > max) [dx, dy] = [(dx / len) * max, (dy / len) * max];
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.stickDir = len > 14 ? screenDir(dx, dy) : null;
      this.showArrows();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      if (pending && e.type === 'pointerup' && performance.now() - downAt < TAP_MS) this.onTap?.(e.clientX, e.clientY);
      pending = false;
      this.stickDir = null;
      knob.style.transform = '';
      base.classList.add('idle');
      base.style.left = base.style.top = '';
      this.showArrows();
    };
    zone.addEventListener('pointerdown', (e) => {
      // 上一根手指的抬起没收到（iOS 偶尔会丢）：新按下的直接接管，不然摇杆就再也用不了
      id = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      ox = e.clientX;
      oy = e.clientY;
      pending = true;
      downAt = performance.now();
      e.preventDefault();
    });
    zone.addEventListener('pointermove', move);
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
    zone.addEventListener('lostpointercapture', up);
  }

  private showArrows() {
    const d = this.dir();
    for (const a of this.arrows) a.classList.toggle('on', Number(a.dataset.dir) === d);
  }

  private setupButtons(box: HTMLElement, skills: ButtonSpec[]) {
    // 「攻」在右下角；技能沿它左上方的弧排开；回气、药在更外一圈
    const cx = 300 - 70, cy = 300 - 70;
    const mk = (label: string, key: string, size: number, x: number, y: number, act: ActionKey, cls = '') => {
      const b = document.createElement('div');
      b.className = `btn ${cls}`;
      b.style.width = b.style.height = `${size}px`;
      b.style.left = `${x - size / 2}px`;
      b.style.top = `${y - size / 2}px`;
      b.innerHTML = `<span>${label}</span><span class="key">${key}</span>`;
      const tag = actKey(act);
      const down = (e: PointerEvent) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        b.classList.add('down');
        if (act.kind !== 'potion') this.held.add(tag); // 药一次吃一个，按住不连吃
        this.queued.push(act);
      };
      const release = () => {
        b.classList.remove('down');
        this.held.delete(tag);
      };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      b.addEventListener('lostpointercapture', release);
      box.append(b);
      return b;
    };
    this.skillBtns.push(mk('攻', 'J', 92, cx, cy, { kind: 'skill', slot: 0 }, 'attack'));
    const n = skills.length;
    skills.forEach((s, i) => {
      const ang = Math.PI - (n === 1 ? 0.5 : i / (n - 1)) * (Math.PI / 2); // 从正左到正上
      const r = 102;
      this.skillBtns.push(mk(`${s.name}<span class="mp">气 ${s.mp}</span>`, String(i + 1), 64, cx + Math.cos(ang) * r, cy - Math.sin(ang) * r, { kind: 'skill', slot: i + 1 }));
    });
    mk('回气', '空格', 56, cx - 190, cy + 20, { kind: 'charge' });
    mk('药', 'Q', 50, cx + 22, cy - 178, { kind: 'potion' });
  }

  private setupKeys() {
    const down = (e: KeyboardEvent) => {
      if (e.repeat && !(e.code in KEY_DIR)) return;
      const d = KEY_DIR[e.code];
      if (d !== undefined) {
        this.keyDirs = [...this.keyDirs.filter((x) => x !== d), d];
        this.showArrows();
        e.preventDefault();
        return;
      }
      const act: ActionKey | null =
        e.code === 'KeyJ' || e.code === 'KeyK' ? { kind: 'skill', slot: 0 }
        : /^Digit[1-9]$/.test(e.code) ? { kind: 'skill', slot: Number(e.code.slice(5)) }
        : e.code === 'Space' ? { kind: 'charge' }
        : e.code === 'KeyQ' ? { kind: 'potion' }
        : null;
      if (!act) return;
      e.preventDefault();
      if (e.repeat) return;
      if (act.kind !== 'potion') this.held.add(actKey(act));
      this.queued.push(act);
    };
    const up = (e: KeyboardEvent) => {
      const d = KEY_DIR[e.code];
      if (d !== undefined) {
        this.keyDirs = this.keyDirs.filter((x) => x !== d);
        this.showArrows();
        return;
      }
      for (const k of [...this.held]) if (keyOf(k) === e.code || (k === 'skill0' && (e.code === 'KeyJ' || e.code === 'KeyK'))) this.held.delete(k);
    };
    const blur = () => {
      this.keyDirs = [];
      this.held.clear();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    this.offs.push(() => window.removeEventListener('keydown', down), () => window.removeEventListener('keyup', up), () => window.removeEventListener('blur', blur));
  }

  /** 摇杆、方向键、按钮有没有在动（点地图走路时有就停下） */
  busy(): boolean {
    return this.dir() !== null || this.queued.length > 0 || this.held.size > 0;
  }

  /** 正在指的方向（摇杆优先，键盘取后按的） */
  dir(): number | null {
    return this.stickDir ?? this.keyDirs[this.keyDirs.length - 1] ?? null;
  }

  /** 这一拍要做的按钮动作：先读刚按下的，再看按着不放的 */
  take(): ActionKey | null {
    const q = this.queued.shift();
    if (q) return q;
    for (const k of this.held) return parseKey(k);
    return null;
  }

  update(s: { hp: number; maxHp: number; mp: number; maxMp: number; potions: number; beat: number; still: boolean; usable: boolean[]; enemies: number }) {
    (this.statsEl.querySelector('.hp') as HTMLElement).style.width = `${(100 * s.hp) / Math.max(1, s.maxHp)}%`;
    (this.statsEl.querySelector('.mp') as HTMLElement).style.width = `${(100 * s.mp) / Math.max(1, s.maxMp)}%`;
    (this.statsEl.querySelector('.info') as HTMLElement).textContent = `体 ${s.hp}/${s.maxHp}　气 ${s.mp}/${s.maxMp}　药 ×${s.potions}　第 ${s.beat} 拍　敌 ${s.enemies}`;
    (this.statsEl.querySelector('.still') as HTMLElement).textContent = s.still ? '静' : '';
    this.skillBtns.forEach((b, i) => b.classList.toggle('off', !s.usable[i]));
  }

  hideIntro() {
    this.introEl.style.opacity = '0';
  }

  destroy() {
    for (const f of this.offs) f();
    this.root.remove();
    this.style.remove();
    document.body.classList.remove('action-mode');
  }
}

const actKey = (a: ActionKey) => (a.kind === 'skill' ? `skill${a.slot}` : a.kind);
const parseKey = (k: string): ActionKey => (k.startsWith('skill') ? { kind: 'skill', slot: Number(k.slice(5)) } : ({ kind: k } as ActionKey));
const keyOf = (k: string) => (k === 'charge' ? 'Space' : k === 'potion' ? 'KeyQ' : k.startsWith('skill') ? `Digit${k.slice(5)}` : '');
