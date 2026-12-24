import { z } from 'zod';
import type { Profile } from '@idea/shared';
import type { LlmClient } from '../llm/client';

const MAX_TEXT = 1000;
const text = z.string().trim().max(MAX_TEXT, `답변은 ${MAX_TEXT}자 이내로 적어 주세요.`);

export const profileSchema = z.object({
  wish: text.default(''),
  answers: z.object({ recentHassle: text, appRegret: text, repeatInefficiency: text, interests: text }),
  experience: text,
  constraints: z.object({
    periodWeeks: z.number().int().min(1, '기간은 1~52주로 적어 주세요.').max(52, '기간은 1~52주로 적어 주세요.'),
    budgetKrw: z.number().int().min(0, '예산은 0원 이상으로 적어 주세요.'),
    skills: z.array(z.string().trim().min(1).max(50)).max(20),
    skillLevel: z.enum(['beginner', 'intermediate', 'advanced']),
  }),
}).refine(p => [p.wish, ...Object.values(p.answers)].some(v => v.length > 0), {
  message: '질문 중 하나 이상에 답해 주세요.',
}) satisfies z.ZodType<Profile>;

const MAX_CHECKS = 2;
const MAX_CANDIDATES = 10;
const draftSchema = z.object({ title: z.string().min(1), problem: z.string().min(1), target: z.string().min(1), checks: z.array(z.string().trim()).optional() });
export type CandidateDraft = z.infer<typeof draftSchema>;

/**
 * 무료 모델은 개수나 표시를 자주 어긴다. 다음 단계에 필요한 3개만 넘으면 받는다.
 * 엄격하게 거르면 하루 50번뿐인 횟수만 쓰고 사용자는 아무 후보도 받지 못한다(2026-12-24에 실제로 겪었다).
 */
const draftsSchema = z.object({
  candidates: z.array(draftSchema.extend({ fromWish: z.boolean().catch(false) })).min(3),
});

const SYSTEM_PROMPT = `너는 대학생의 프로젝트 주제 선정을 돕는 기획자다. 반드시 한국어로 답한다.
규칙:
- 사용자의 답변에 나온 실제 불편과 경험에서 출발해 프로젝트 후보를 6~8개 만든다. 답변과 상관없는 유행 아이디어를 만들지 않는다.
- wish는 사용자가 직접 적은 해보고 싶은 것이다. 비어 있지 않으면 이것을 구체적으로 만든 후보를 1~3개 넣고, 그 후보만 fromWish를 true로 한다. 막연하면 다른 답변이나 대학생의 실제 불편과 이어 구체적으로 만든다. 조건에 비해 너무 크면 빼지 말고 핵심만 남겨 줄인다.
- 후보끼리 해결하는 문제가 서로 달라야 한다. 같은 소재(예: 러닝)는 최대 2개까지만 쓰고, 이름만 바꾼 비슷한 후보를 만들지 않는다.
- 사용자가 입력한 기간(periodWeeks), 예산(budgetKrw), 기술(skills, skillLevel)로 만들 수 없는 후보는 제외한다.
- 대학생 1명 또는 작은 팀이 기간 안에 동작하는 결과물을 낼 수 있는 규모로 만든다.
- checks: 만들기 전에 사용자가 직접 확인해야 할 것(외부 서비스 연동이 허용되는지, 데이터를 구할 수 있는지, 권한이나 비용)을 0~2개, 각각 짧은 한 문장으로 쓴다. 된다거나 안 된다고 단정하지 않는다. 없으면 빈 배열로 둔다.
- 한자를 쓰지 않는다.
- 각 후보는 title(서비스 이름 또는 한 줄 요약), problem(해결하려는 불편), target(주 사용자), fromWish(wish를 반영했는지)를 가진다.
- 출력은 {"candidates":[{"title":"","problem":"","target":"","checks":[""],"fromWish":false}]} 형식의 JSON만 쓴다.`;

export async function generateCandidates(profile: Profile, llm: LlmClient): Promise<CandidateDraft[]> {
  const { candidates } = await llm.completeJson({
    system: SYSTEM_PROMPT,
    user: `사용자 정보:\n${JSON.stringify(profile)}`,
    schema: draftsSchema,
  });
  // 직접 적은 것을 바로 찾을 수 있게 맨 앞에 둔다(나머지 순서는 그대로).
  return [...candidates.filter(c => c.fromWish), ...candidates.filter(c => !c.fromWish)]
    .slice(0, MAX_CANDIDATES)
    .map(({ title, problem, target, checks = [] }) => ({ title, problem, target, checks: checks.filter(Boolean).slice(0, MAX_CHECKS) }));
}
