// stage-kit 示例：在原版地图 N07 上摆一关「林中截杀」（演示用，不是正式关卡）。
// 运行：node --experimental-transform-types tools/stage-kit/example.ts   → 写到 extracted/stage-kit/example.json，打印检查结果
// 正式关卡把 save() 的 dir 去掉（默认写 packs/mainline/stages/<id>.json），再把 'mainline/<id>' 写进章节表 src/rules/chapters.ts。
import path from 'node:path';
import { AI, StageKit, narrate, say } from './kit.ts';

export function buildExample(): StageKit {
  const k = new StageKit({ id: 'kit-example', title: '林中截杀', map: { base: 'N07' }, bgm: ['tense'], dynamicLevels: true, rewards: { gold: 300 } });

  // 我方：宋江一行在左下角，朝着官军来的方向（右上）
  k.player('hero', 0, 8, 40, { face: [30, 12] });
  k.player('likui', 'likui', 9, 41, { face: [30, 12] });
  k.player('huarong', 'huarong', 7, 41, { face: [30, 12] });

  // 官军主阵：步兵 4 在前、弓手 2 在后、骑兵 2 在两翼，面朝我方，见人就打
  k.formation({ prefix: 'g', side: 'enemy', at: [28, 22], face: 'hero', ai: AI.default, name: '官军',
    front: { cls: 40, n: 4 }, back: { cls: 34, n: 2, name: '弓手' }, flanks: { cls: 43, n: 2, name: '马军' } });

  // 都头带两个亲兵，守在主阵后面
  k.enemy('dutou', 38, 33, 16, { face: 'hero', ai: AI.intercept, name: '都头', levelOffset: 1 });
  k.bodyguard('dutou', { prefix: 'qb', cls: 40, n: 2, name: '亲兵' });

  // 第 4 回合右下杀出一队伏兵，直扑宋江
  k.wave({ turn: 4, prefix: 'fb', side: 'enemy', at: [40, 40], face: 'hero', ai: AI.rush, target: 'hero', name: '伏兵',
    front: { cls: 40, n: 4 }, back: { cls: 34, n: 2 }, narrate: '林子里一声锣响，又杀出一队伏兵！', focus: true });

  // 开场对白、胜负
  k.block('start', [narrate('宋江一行取小路赶往江州，林子里撞见一队官军。'), say('likui', '哥哥站着，看铁牛砍翻这伙鸟人！'), ['objective', '打倒全部敌人']]);
  k.block('enemiesDefeated', [say('hero', '此地不宜久留，快走！'), ['victory', '杀退官军']]);
  return k;
}

if (import.meta.main ?? process.argv[1]?.endsWith('example.ts')) {
  const k = buildExample();
  const problems = k.check();
  for (const p of problems) console.log(`[${p.kind}] ${p.text}`);
  const file = k.save({ dir: path.resolve(import.meta.dirname, '../../extracted/stage-kit') });
  console.log(`写到 ${file}：${k.units.length} 人，${k.script.length} 个剧本区块`);
}
