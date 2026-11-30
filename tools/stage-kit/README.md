# stage-kit：关卡生成工具

用 TypeScript 写关卡生成脚本时用的公共积木（可维护性改进第 2 条，负责人 2026-11-29）。以前每个关卡生成脚本（项目文件 `shuihu-design/*-gen/*.py`）都各写一遍「找空格」「连通块」「摆阵」，地图通行还要先导出成文字格子；这里直接用游戏自己的 `Board`，「能不能站」「走不走得到」和游戏里一模一样。新关卡请用它写，生成脚本放进仓库 `tools/stages/<关卡>.ts`（旧的 Python 脚本不搬）。

```ts
import { AI, StageKit, narrate, say } from '../stage-kit/kit.ts';

const k = new StageKit({ id: 'linzhong', title: '林中截杀', map: { base: 'N07' }, bgm: ['tense'], dynamicLevels: true });
k.player('hero', 0, 8, 40, { face: [30, 12] });                       // 挪到最近的空格；face 写格子或单位 id
k.formation({ prefix: 'g', side: 'enemy', at: [28, 22], face: 'hero',  // 6–8 人、2–3 排
  front: { cls: 40, n: 4 }, back: { cls: 34, n: 2 }, flanks: { cls: 43, n: 2 } });
k.enemy('dutou', 38, 33, 16, { face: 'hero', ai: AI.intercept });
k.bodyguard('dutou', { prefix: 'qb', cls: 40, n: 2 });                // 保镖 AI，目标是头领
k.wave({ turn: 4, prefix: 'fb', side: 'enemy', at: [40, 40], face: 'hero', ai: AI.rush, target: 'hero',
  front: { cls: 40, n: 4 }, back: { cls: 34, n: 2 }, narrate: '又杀出一队伏兵！', focus: true });
k.block('start', [narrate('……'), say('hero', '……')]);
k.save();                                                               // 先 check()，有问题就报错；写 packs/mainline/stages/linzhong.json
```

完整示例：`tools/stage-kit/example.ts`（`node --experimental-transform-types tools/stage-kit/example.ts`，写到 `extracted/stage-kit/`）。

## 积木

| 方法 | 作用 |
|---|---|
| `new StageKit({ id, title, map, bgm, … })` | 关卡头（同关卡 JSON），按 `map`（含 `open` / `seal` / `crop` / 自拼地图）建棋盘 |
| `passable(x, y)` / `free(x, y)` | 能走 / 能走且没人 |
| `snap(x, y)` | 最近的空格：沿能走的格子往外找，不隔墙跳过去 |
| `ascii()` | 文字地图（`.` 能走、`#` 不能走、`@` 有人），定坐标时打印出来看 |
| `unit(id, 职业, 阵营, x, y, opts)`，`player` / `ally` / `enemy` | 加一个人；`exact: true` 一定站这一格；`face` 写朝向数字、格子或单位 id；其余字段照抄进 JSON |
| `formation({ prefix, side, at, face, front, back, rear, flanks, spacing, … })` | 摆阵：前排以 `at` 为中心横着排开，后排在身后，第三排再往后，骑兵在前排两头外侧往前探一格；同组朝向一致，人人带标签 `prefix`（剧本写 `"@prefix"` 点整组） |
| `wave({ turn, …阵型参数, narrate, focus, then, if, unless })` | 增援：照阵型摆好（隐藏），到回合整组登场（`["appear", "@prefix"]`）；`turn` 可写 `[从, 到]` 配 `if` 等条件 |
| `bodyguard(头领, { prefix, cls, n })` | 亲兵围在头领身边，AI 保镖（`bodyguard`），目标 = 头领 |
| `block(on, ops, { if, unless, repeat })` | 加剧本区块（写法同关卡 JSON，§15.2「剧本简写」也能用） |
| `staging([[谁, x, y, 朝向]...])` | 过场站位：每人走到一格（被占就走到最近的空格），都走完再转向 |
| `check(unreachableOk)` | 站位能走、不重叠、id 不重复、剧本能展开；每个敌人（含隐藏增援，按它自己的格子）走得到开场的我方或友军 |
| `save({ pack, dir, unreachableOk, force })` | 检查后写出 |
| `AI` | AI 模式的名字（`AI.rush` = `'rush'` 直扑目标……，全部见 `src/rules/ai-modes.ts`），JSON 里直接写名字 |
| `say` / `narrate` / `flag` / `setAi` / `focus` / `victory` / `defeat` | 剧本指令的小帮手 |

写出来的 JSON 照样受 `tests/stage-lint.test.ts` 检查；剧本里逐回合抄的区块可以再跑 `tools/compact-script.ts --write` 压缩。
