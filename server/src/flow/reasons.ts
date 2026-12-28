import { z } from 'zod';
import type { Profile, ReasonItem } from '@idea/shared';
import type { LlmClient } from '../llm/client';
import { dropForeign } from './text';

const MAX_REASON = 100;
export const MAX_CHOSEN = 5;

export const chosenSchema = z
  .array(z.object({
    answer: z.string().max(1000),
    reason: z.string().trim().min(1, '이유를 적어 주세요.').max(MAX_REASON, `이유는 ${MAX_REASON}자 이내로 적어 주세요.`),
  }))
  .max(MAX_CHOSEN, `이유는 ${MAX_CHOSEN}개까지 고를 수 있어요.`);

/** 비어 있지 않은 답변. 해보고 싶은 것을 맨 앞에 둔다. */
export const filledAnswers = (p: Profile): string[] => [p.wish ?? '', ...Object.values(p.answers)].map(a => a.trim()).filter(Boolean);

const answerSchema = z.object({
  items: z.array(z.object({ no: z.number(), reasons: z.array(z.string().trim()) })).min(1),
});

const SYSTEM_PROMPT = `너는 대학생을 인터뷰하는 기획자다. 한국어로, 한자 없이 답한다.
사용자의 답변(no로 구분)마다 "왜 이 불편이 계속되는가"에 대한 가설을 3개씩 쓴다. 사용자는 그중 자기 이야기와 맞는 것을 고른다.
- 첫째는 마음(미안함, 눈치, 귀찮음, 불안), 둘째는 사람 사이(누가 떠맡는지, 누가 손해 보는지), 셋째는 과정(미리 정해 두지 않은 것, 끝난 뒤 남지 않는 것)에서 찾는다. 다만 답변의 상황에서 실제로 일어날 만한 것만 쓴다. 답변에 없는 일(제보, 질문 등)을 지어내지 않는다.
- 사용자가 직접 말하듯 "~한다"로 끝나는 완전한 문장 하나로 쓴다. 15~40자. 무엇을 하다가 그런지 장면이 보여야 한다.
- 한 문장 안에 "무엇 때문에"와 "그래서 어떻게 된다"가 모두 있어야 한다. "서로 주저한다", "습관이 없다"처럼 막연하게 끝내지 않는다.
- 답변이 관심사나 만들어 보고 싶은 것이면, 만드는 일이 아니라 그 활동(예: 러닝, 필름 카메라)을 하는 사람이 아쉬워지는 순간을 쓴다. 예) 러닝 → "기록은 쌓이는데 다시 볼 일이 없어 나아지는지 모른다"
- 해결책, 앱, 서비스 이야기를 쓰지 않는다. 답변을 그대로 되풀이하지 않는다.
예) 답변 "동아리 회비 걷기가 귀찮다" → "친한 사이에 돈 얘기를 꺼내기 민망해서 자꾸 미룬다", "총무만 자기 돈으로 먼저 메우고 기다린다", "누가 냈는지 적어 두는 곳이 없어 매번 통장을 뒤진다"
출력은 {"items":[{"no":1,"reasons":["","",""]}]} 형식의 JSON만 쓴다.`;

/** 답변마다 불편이 계속되는 이유의 가설을 만든다. 맞는지는 사용자가 고른다. */
export async function generateReasons(profile: Profile, llm: LlmClient): Promise<ReasonItem[]> {
  const answers = filledAnswers(profile);
  const { items } = await llm.completeJson({
    system: SYSTEM_PROMPT,
    user: JSON.stringify(answers.map((text, i) => ({ no: i + 1, text }))),
    schema: answerSchema,
  });
  // AI가 빠뜨린 답변도 직접 적을 수 있게 빈 목록으로 남긴다.
  return answers.map((answer, i) => ({
    answer,
    options: dropForeign([...new Set(items.find(x => x.no === i + 1)?.reasons.filter(r => r && r.length <= MAX_REASON) ?? [])], 1).slice(0, 3),
  }));
}
