// 关卡天色滤镜（§15.15）：夜、雪、黄昏。只改画面（相机上加一个颜色矩阵），不改规则。
// 原版没有夜景、雪景图块，赤发鬼夜战、林冲雪夜这类关卡以前只能靠旁白交代。
import type Phaser from 'phaser';

export type StageTint = 'night' | 'snow' | 'dusk' | 'snownight';

/** 颜色矩阵 4×5（行 = 输出 R、G、B、A；第 5 列是偏移，按 0–255 写：Phaser 的 ColorMatrix.getData 会除以 255） */
const MATRIX: Record<StageTint, { saturate: number; m: number[] }> = {
  // 微暗、偏蓝。负责人 2026-11-16 嫌太暗，从 0.5 / 0.58 / 0.82 提亮到 0.72 / 0.78 / 0.95；2026-11-24 仍嫌暗，再提亮到 0.85 / 0.88 / 1
  night: { saturate: -0.15, m: [0.85, 0, 0, 0, 6, 0, 0.88, 0, 0, 10, 0, 0, 1, 0, 20, 0, 0, 0, 1, 0] },
  // 褪色、整体提亮发白，像落了一层雪
  snow: { saturate: -0.6, m: [0.72, 0, 0, 0, 62, 0, 0.74, 0, 0, 64, 0, 0, 0.76, 0, 72, 0, 0, 0, 1, 0] },
  // 雪夜【新】（负责人 2026-11-30，雪夜出沧州）：褪色发白（像 snow）又偏冷蓝、略暗（像 night，但比 night 亮），另外飘雪（snowfall）
  snownight: { saturate: -0.55, m: [0.74, 0, 0, 0, 26, 0, 0.8, 0, 0, 34, 0, 0, 0.92, 0, 54, 0, 0, 0, 1, 0] },
  // 偏暖、略暗
  dusk: { saturate: -0.15, m: [0.95, 0, 0, 0, 10, 0, 0.75, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0, 0, 1, 0] },
};

/** 加上天色滤镜；prev 是之前 applyTint 返回的滤镜，先摘掉（剧情里换天色，扩展包指令 tint）。返回新滤镜，没有天色返回 undefined */
export function applyTint(cam: Phaser.Cameras.Scene2D.Camera, tint: StageTint | undefined, prev?: Phaser.Filters.Controller): Phaser.Filters.Controller | undefined {
  if (prev) cam.filters.internal.remove(prev, true);
  if (!tint || !MATRIX[tint]) return undefined;
  const { saturate, m } = MATRIX[tint];
  const f = cam.filters.internal.addColorMatrix();
  f.colorMatrix.saturate(saturate);
  f.colorMatrix.multiply(m, true);
  return f;
}

export const isStageTint = (s: unknown): s is StageTint => typeof s === 'string' && s in MATRIX;

/** 这种天色要不要飘雪【新】 */
export const snowing = (t: StageTint | undefined) => t === 'snownight';

/**
 * 飘雪【新】（雪夜）：屏幕上一层不跟镜头走的雪花粒子，只是画面。返回粒子发射器，换天色时 destroy。
 * 深度在人物、地上物之上，飘字（100000 起）之下。
 */
export function snowfall(scene: Phaser.Scene): Phaser.GameObjects.Particles.ParticleEmitter {
  const key = 'snowflake';
  if (!scene.textures.exists(key)) {
    const g = scene.make.graphics({}, false);
    g.fillStyle(0xffffff, 0.55).fillCircle(4, 4, 4);
    g.fillStyle(0xffffff, 1).fillCircle(4, 4, 2.4);
    g.generateTexture(key, 8, 8);
    g.destroy();
  }
  const { width: w, height: h } = scene.scale;
  const e = scene.add.particles(0, 0, key, {
    x: { min: -w * 0.3, max: w * 1.3 },
    y: { min: -h * 0.3, max: -10 },
    lifespan: 9000,
    speedY: { min: 35, max: 85 },
    speedX: { min: -30, max: 5 },
    scale: { min: 0.35, max: 1 },
    alpha: { min: 0.45, max: 0.95 },
    frequency: 45,
    quantity: 1,
  });
  e.setScrollFactor(0).setDepth(90000);
  e.fastForward(8000);
  return e;
}
