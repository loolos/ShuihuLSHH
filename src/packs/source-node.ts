// Node（工具、测试）里从磁盘读扩展包：packs/<包名>/（格式见 source.ts）。浏览器里由 src/game/packs.ts 从打包的 JSON 读。
import fs from 'node:fs';
import path from 'node:path';
import { resolvePack, type PackSource } from './source.ts';

export const PACKS_DIR = path.resolve(import.meta.dirname, '../../packs');

/** 启用的包（packs/index.json） */
export const packIds = (): string[] => JSON.parse(fs.readFileSync(path.join(PACKS_DIR, 'index.json'), 'utf8'));

export function readPackDir(id: string, root = PACKS_DIR): PackSource {
  const dir = path.join(root, id);
  return resolvePack(
    (rel) => {
      const f = path.join(dir, rel);
      return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : undefined;
    },
    () => (fs.existsSync(path.join(dir, 'stages')) ? fs.readdirSync(path.join(dir, 'stages')).filter((f) => f.endsWith('.json')).map((f) => `stages/${f}`) : []),
  );
}
