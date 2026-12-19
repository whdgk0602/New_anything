import { z } from 'zod';
import type { Profile } from '@idea/shared';
import type { LlmClient } from '../llm/client';

const MAX_TEXT = 1000;
const text = z.string().trim().max(MAX_TEXT, `답변은 ${MAX_TEXT}자 이내로 적어 주세요.`);

export const profileSchema = z.object({
  answers: z
    .object({ recentHassle: text, appRegret: text, repeatInefficiency: text, interests: text })
    .refine(a => Object.values(a).some(v => v.length > 0), { message: '질문 중 하나 이상에 답해 주세요.' }),
  experience: text,
  constraints: z.object({
    periodWeeks: z.number().int().min(1, '기간은 1~52주로 적어 주세요.').max(52, '기간은 1~52주로 적어 주세요.'),
    budgetKrw: z.number().int().min(0, '예산은 0원 이상으로 적어 주세요.'),
    skills: z.array(z.string().trim().min(1).max(50)).max(20),
    skillLevel: z.enum(['beginner', 'intermediate', 'advanced']),
  }),
}) satisfies z.ZodType<Profile>;

export const candidateDraftsSchema = z.object({
  candidates: z
    .array(z.object({ title: z.string().min(1), problem: z.string().min(1), target: z.string().min(1) }))
    .min(5)
    .max(10),
});

export type CandidateDraft = z.infer<typeof candidateDraftsSchema>['candidates'][number];

const SYSTEM_PROMPT = `너는 대학생의 프로젝트 주제 선정을 돕는 기획자다. 반드시 한국어로 답한다.
규칙:
- 사용자의 답변에 나온 실제 불편과 경험에서 출발해 프로젝트 후보를 5~10개 만든다. 답변과 상관없는 유행 아이디어를 만들지 않는다.
- 사용자가 입력한 기간(periodWeeks), 예산(budgetKrw), 기술(skills, skillLevel)로 만들 수 없는 후보는 제외한다.
- 대학생 1명 또는 작은 팀이 기간 안에 동작하는 결과물을 낼 수 있는 규모로 만든다.
- 각 후보는 title(서비스 이름 또는 한 줄 요약), problem(해결하려는 불편), target(주 사용자)을 가진다.
- 출력은 {"candidates":[{"title":"","problem":"","target":""}]} 형식의 JSON만 쓴다.`;

export async function generateCandidates(profile: Profile, llm: LlmClient): Promise<CandidateDraft[]> {
  const { candidates } = await llm.completeJson({
    system: SYSTEM_PROMPT,
    user: `사용자 정보:\n${JSON.stringify(profile)}`,
    schema: candidateDraftsSchema,
  });
  return candidates;
}
