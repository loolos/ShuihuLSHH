// 水浒大富翁（§15.42）：所有选择的规则汇总：Prompt.kind → PromptRule。少了哪一种编译就报错。
import { convoyPrompts } from './convoy.ts';
import { factionPrompts } from './factions.ts';
import { fxPrompts } from './fx.ts';
import { innPrompts } from './inns.ts';
import { lawPrompts } from './law.ts';
import { saltPrompts } from './salt.ts';
import { skillPrompts } from './skills.ts';
import { songjiangPrompts } from './songjiang.ts';
import { yangzhiPrompts } from './yangzhi.ts';
import { chaijinPrompts } from './chaijin.ts';
import { linchongPrompts } from './linchong.ts';
import { warPrompt } from './war-help.ts';
import { jinPrompt } from './war-rep.ts';
import type { PromptKind, PromptRule } from './types.ts';

export const PROMPTS: Record<PromptKind, PromptRule> = {
  ...fxPrompts,
  ...convoyPrompts,
  ...lawPrompts,
  ...saltPrompts,
  ...factionPrompts,
  ...skillPrompts,
  ...songjiangPrompts,
  ...yangzhiPrompts,
  ...chaijinPrompts,
  ...linchongPrompts,
  ...innPrompts,
  war: warPrompt,
  jin: jinPrompt,
} as Record<PromptKind, PromptRule>;

