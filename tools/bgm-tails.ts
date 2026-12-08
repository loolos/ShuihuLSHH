// 量出每首背景音乐结尾的渐弱有多长，写进 gamedata/bgm/index.json 的 "tails"（文件名 → 秒）。
// 播放器（src/game/music.ts）离结尾还剩这么多秒时才接下一首：结尾有渐弱的曲子在渐弱里交叉淡化，
// 结尾不渐弱（满音量收住）的曲子放到最后才接，不会两首满音量叠着响（负责人 2026-12-08 反映三打祝家庄两首一起放）。
// 量法：每 0.25 秒算一次响度，取全曲中段的中位数当「正常响度」；最后一段不低于正常响度 −6 dB 的位置之后算渐弱。
// 用法：node --experimental-transform-types tools/bgm-tails.ts   需要 ffmpeg。加了新曲子后重跑。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIR = path.join(ROOT, 'gamedata/bgm');
const INDEX = path.join(DIR, 'index.json');
const RATE = 8000;
const WIN = 0.25;
/** 低于正常响度多少 dB 算进渐弱 */
const DROP = 6;
/** 只在最后这么多秒里找渐弱 */
const SEARCH = 15;

const index = JSON.parse(fs.readFileSync(INDEX, 'utf8')) as { tracks: Record<string, string>; stages?: unknown; tails?: Record<string, number> };

function tailOf(file: string): number {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(DIR, file), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength >> 2);
  const n = Math.floor(RATE * WIN);
  const db: number[] = [];
  for (let i = 0; i + n <= pcm.length; i += n) {
    let s = 0;
    for (let j = i; j < i + n; j++) s += pcm[j] * pcm[j];
    db.push(10 * Math.log10(s / n + 1e-12));
  }
  const dur = pcm.length / RATE;
  const mid = db.slice(Math.floor(db.length * 0.1), Math.ceil(db.length * 0.9)).sort((a, b) => a - b);
  const body = mid[mid.length >> 1] ?? -100;
  const from = Math.max(0, db.length - Math.round(SEARCH / WIN));
  let last = from;
  for (let k = from; k < db.length; k++) if (db[k] >= body - DROP) last = k;
  const fadeStart = (last + 1) * WIN;
  return Math.round(Math.max(0, dur - fadeStart) * 10) / 10;
}

const tails: Record<string, number> = {};
for (const file of [...new Set(Object.values(index.tracks))].sort()) {
  if (!fs.existsSync(path.join(DIR, file))) continue;
  tails[file] = tailOf(file);
  console.log(`${file.padEnd(18)} ${tails[file].toFixed(1)} 秒`);
}
index.tails = tails;
fs.writeFileSync(INDEX, JSON.stringify(index, null, 1) + '\n');
console.log(`→ ${path.relative(ROOT, INDEX)}`);
