/**
 * 手机横竖屏切换后点击不准（lolo 2026-12-08）。
 *
 * Phaser 把触点换成画布坐标用的是 `pageX - canvasBounds.left`，canvasBounds 是缓存的画布位置
 * （连同当时的 pageXOffset），只在 resize / 转屏事件和每 500ms 一次的轮询里更新。手机转屏时
 * 浏览器先发事件、过一会儿才排好版（iOS 还会顺手把页面卷动一段、地址栏收起放下），缓存的位置、
 * 大小常常是转到一半时的，之后的点击整体偏一截，要等下一次 resize 才对。
 *
 * 这里两件事：
 * 1. 每次换算触点 / 鼠标坐标前，按画布当前的位置重新量一次（getBoundingClientRect，很便宜）；
 *    画布大小和容器对不上时立刻让 Phaser 重新排版。这样不管事件来得早还是晚，点下去那一刻都是对的。
 * 2. 转屏、窗口或可视区域变化后，在之后几帧里再补几次：页面卷回顶上（这页本不该卷动），
 *    重新量容器、刷新画布。
 */
import type Phaser from 'phaser';

let installed = false;

/** 让 Phaser 的画布大小、缓存位置跟上页面现在的样子 */
export function syncCanvas(game: Phaser.Game, force = false) {
  const scale = game.scale;
  if (!scale?.canvas) return;
  if (force || scale.getParentBounds()) {
    scale.refresh();
    return;
  }
  scale.updateBounds();
  const b = scale.canvasBounds;
  if (b.width > 0 && b.height > 0) scale.displayScale.set(scale.baseSize.width / b.width, scale.baseSize.height / b.height);
}

export function installViewportFix(game: Phaser.Game) {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  // 1. 换算坐标前现量画布位置
  const manager = game.input as unknown as {
    transformPointer: (pointer: Phaser.Input.Pointer, pageX: number, pageY: number, wasMove: boolean) => void;
  };
  const transform = manager.transformPointer.bind(manager);
  manager.transformPointer = (pointer, pageX, pageY, wasMove) => {
    syncCanvas(game);
    transform(pointer, pageX, pageY, wasMove);
  };

  // 2. 转屏 / 尺寸变化后在随后几帧补刷新（各浏览器排好版的时机不一样）
  const timers: number[] = [];
  const settle = () => {
    for (const t of timers.splice(0)) clearTimeout(t);
    const run = () => {
      if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
      syncCanvas(game, true);
    };
    requestAnimationFrame(run);
    for (const ms of [100, 300, 700, 1500]) timers.push(window.setTimeout(run, ms));
  };
  window.addEventListener('resize', settle);
  window.addEventListener('orientationchange', settle);
  screen.orientation?.addEventListener?.('change', settle);
  window.visualViewport?.addEventListener('resize', settle);
  // 页面本不该卷动：iOS 转屏后偶尔停在卷开一段的位置，触点的 pageY 就带上了这段偏移
  window.addEventListener('scroll', () => {
    if (window.scrollX || window.scrollY) settle();
  });
}
