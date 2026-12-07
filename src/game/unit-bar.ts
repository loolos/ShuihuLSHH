// 头顶状态条【新】的画法（2026-12-07，大地图卡顿）：原来每人一个 Graphics，Graphics 和图片不是同一种绘制批次，
// 人物和状态条按深度交错，每个状态条都要打断一次批次（三打祝家庄场上 170 人 → 每帧多出约 150 次绘制）。
// 这里改成几张 1×1 白色纹理拉伸、染色的图片，和人物、图块同一种批次。接口照 Graphics 里用到的几个方法写，
// drawBar 的画法不用改。

import Phaser from 'phaser';
import { textureFor } from './sprites.ts';

const WHITE = 'px:white';
/** 同一个状态条里后画的盖在先画的上面（同深度时 Phaser 的排序不保证先后） */
const STEP = 1e-4;

export class UnitBar {
  private imgs: Phaser.GameObjects.Image[] = [];
  private used = 0;
  private fill = { color: 0xffffff, alpha: 1 };
  private line = { width: 1, color: 0xffffff, alpha: 1 };
  private _depth = 0;
  private _visible = true;

  constructor(private scene: Phaser.Scene) {}

  get depth() {
    return this._depth;
  }

  get visible() {
    return this._visible;
  }

  clear() {
    for (let i = 0; i < this.used; i++) this.imgs[i].setVisible(false);
    this.used = 0;
    return this;
  }

  fillStyle(color: number, alpha = 1) {
    this.fill = { color, alpha };
    return this;
  }

  lineStyle(width: number, color: number, alpha = 1) {
    this.line = { width, color, alpha };
    return this;
  }

  fillRect(x: number, y: number, w: number, h: number) {
    if (w > 0 && h > 0) this.rect(x, y, w, h, this.fill.color, this.fill.alpha);
    return this;
  }

  /** 线宽骑在边上（和 Graphics.strokeRect 一样） */
  strokeRect(x: number, y: number, w: number, h: number) {
    const { width: lw, color, alpha } = this.line;
    const o = lw / 2;
    this.rect(x - o, y - o, w + lw, lw, color, alpha);
    this.rect(x - o, y + h - o, w + lw, lw, color, alpha);
    this.rect(x - o, y + o, lw, h - lw, color, alpha);
    this.rect(x + w - o, y + o, lw, h - lw, color, alpha);
    return this;
  }

  setDepth(d: number) {
    if (d === this._depth) return this; // 设深度会让整个场景重新排序，没变就不设
    this._depth = d;
    for (let i = 0; i < this.imgs.length; i++) this.imgs[i].setDepth(d + i * STEP);
    return this;
  }

  setVisible(v: boolean) {
    if (v === this._visible) return this;
    this._visible = v;
    for (let i = 0; i < this.used; i++) this.imgs[i].setVisible(v);
    return this;
  }

  destroy() {
    for (const i of this.imgs) i.destroy();
    this.imgs = [];
    this.used = 0;
  }

  private rect(x: number, y: number, w: number, h: number, color: number, alpha: number) {
    if (h <= 0 || w <= 0) return;
    let img = this.imgs[this.used];
    if (!img) {
      const key = textureFor(this.scene, WHITE, () => {
        const c = document.createElement('canvas');
        c.width = c.height = 1;
        const g = c.getContext('2d')!;
        g.fillStyle = '#fff';
        g.fillRect(0, 0, 1, 1);
        return c;
      });
      img = this.scene.add.image(0, 0, key).setOrigin(0, 0).setDepth(this._depth + this.imgs.length * STEP);
      this.imgs.push(img);
    }
    this.used++;
    img.setPosition(x, y).setDisplaySize(w, h).setTint(color).setAlpha(alpha).setVisible(this._visible);
  }
}
