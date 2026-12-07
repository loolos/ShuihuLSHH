// 画面外不画【新】（2026-12-07，三打祝家庄等大地图卡顿）：Phaser 不按镜头剔除，整张地图的图块（64×64 的图有五千多块）
// 每帧都要排进绘制批次。这里给不会动的图（地表、地上物、迷雾黑块、宝箱、封路物件）记下包围盒，镜头一动就把
// 镜头外（留一圈余量）的打上 CULL_FLAG：renderFlags 只要不等于 RENDER_MASK（15）就不画，
// 这一位和 visible / alpha 等自带的位互不影响，所以别处照常 setVisible、setAlpha。

import Phaser from 'phaser';

/** 不在 Phaser 自带 renderFlags（1/2/4/8）里的一位 */
export const CULL_FLAG = 16;
/** 镜头外多留的一圈（世界像素）：镜头平移、震动时边上不露空 */
const MARGIN = 160;

interface Entry {
  o: Phaser.GameObjects.Image;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export class StaticCuller {
  private items: Entry[] = [];
  private sig = '';

  /** 登记一张不会移动的图（之后要移动、放进容器，先 release） */
  add(o: Phaser.GameObjects.Image) {
    const b = o.getBounds();
    this.items.push({ o, x0: b.x, y0: b.y, x1: b.right, y1: b.bottom });
    this.sig = '';
    return o;
  }

  /** 不再剔除（要拿去做动画、放进容器的图） */
  release(objs: Iterable<Phaser.GameObjects.Image>) {
    const set = new Set(objs);
    if (!set.size) return;
    for (const o of set) o.renderFlags &= ~CULL_FLAG;
    this.items = this.items.filter((e) => !set.has(e.o));
  }

  clear() {
    this.items = [];
    this.sig = '';
  }

  get size() {
    return this.items.length;
  }

  /** 每帧调用：镜头范围变了才重算 */
  update(cam: Phaser.Cameras.Scene2D.Camera) {
    const z = cam.zoom || 1;
    const w = cam.width / z, h = cam.height / z;
    // 和 Camera.preRender 算 worldView 的方法一样（这时镜头可能刚被补间动画移过，worldView 还是上一帧的）
    const x = cam.scrollX + cam.width * cam.originX - w * cam.originX;
    const y = cam.scrollY + cam.height * cam.originY - h * cam.originY;
    const sig = `${Math.round(x)},${Math.round(y)},${Math.round(w)},${Math.round(h)},${this.items.length}`;
    if (sig === this.sig) return;
    this.sig = sig;
    const l = x - MARGIN, t = y - MARGIN, r = x + w + MARGIN, b = y + h + MARGIN;
    let dead = 0;
    for (const e of this.items) {
      const o = e.o;
      if (!o.scene) {
        dead++;
        continue;
      }
      if (e.x1 < l || e.x0 > r || e.y1 < t || e.y0 > b) o.renderFlags |= CULL_FLAG;
      else o.renderFlags &= ~CULL_FLAG;
    }
    // 已销毁的（迷雾探开、宝箱拾起）攒多了再清
    if (dead > 256) this.items = this.items.filter((e) => e.o.scene);
  }
}
