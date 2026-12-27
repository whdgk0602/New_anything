import { z } from 'zod';
import type { Brief, ProjectView } from '@idea/shared';
import type { LlmClient } from '../llm/client';

export const briefDraftSchema = z.object({
  problem: z.string().trim().min(1, '문제를 적어 주세요.'),
  target: z.string().trim().min(1, '타깃을 적어 주세요.'),
  differentiation: z.string().trim().min(1, '기존 서비스와의 차이를 적어 주세요.'),
  scope: z.array(z.string().trim().min(1)).min(1, '만들 기능을 1개 이상 적어 주세요.').max(7, '만들 기능은 7개 이내로 적어 주세요.'),
  schedule: z
    .array(z.object({ week: z.number().int().min(1), task: z.string().trim().min(1) }))
    .min(1, '일정을 1개 이상 적어 주세요.'),
});

export type BriefDraft = z.infer<typeof briefDraftSchema>;

const SYSTEM_PROMPT = `너는 대학생 프로젝트의 한 장짜리 기획서를 쓰는 기획자다. 반드시 한국어로 답한다.
사용자 정보와, 사용자가 최종으로 고른 아이디어(조사 결과와 점수 포함)가 주어진다.
규칙:
- 주어진 내용 밖의 사실(통계, 사용자 수, 다른 서비스 이름 등)을 만들지 않는다.
- problem: 해결하려는 문제를 2~3문장으로.
- target: 주 사용자와 그들이 겪는 상황을 1~2문장으로.
- differentiation: 조사된 기존 서비스와 다른 점을 1~3문장으로. twist(흔한 방법과 다른 점)가 있으면 이것을 중심으로 쓴다. 비슷한 서비스가 없었다면 그 점을 쓴다.
- scope: 기간 안에 만들 핵심 기능 3~7개. 각 항목은 한 줄.
- schedule: 1주차부터 periodWeeks주차 안에서 주차별 할 일. week는 숫자.
- 출력은 {"problem":"","target":"","differentiation":"","scope":[""],"schedule":[{"week":1,"task":""}]} 형식의 JSON만 쓴다.`;

/** 기획서 초안을 만든다. AI는 본문만 쓰고, 제목·근거·검증 상태는 저장된 데이터로 코드가 채운다. */
export async function generateBrief(project: ProjectView, llm: LlmClient): Promise<Brief> {
  const final = project.candidates.find(c => c.id === project.finalCandidateId);
  if (!final || !project.profile) throw new Error('generateBrief requires profile and final candidate');
  const periodWeeks = project.profile.constraints.periodWeeks;

  const draft = await llm.completeJson({
    system: SYSTEM_PROMPT,
    user: `사용자 정보:\n${JSON.stringify(project.profile)}\n\n최종 아이디어:\n${JSON.stringify({
      title: final.title,
      problem: final.problem,
      target: final.target,
      how: final.how ?? undefined,
      twist: final.twist ?? final.refinement?.change,
      research: final.research,
      scores: final.scores,
    })}`,
    schema: briefDraftSchema,
  });

  return {
    title: final.title,
    ...draft,
    schedule: draft.schedule.filter(s => s.week <= periodWeeks).sort((a, b) => a.week - b.week),
    evidence: { competitors: final.research?.competitors ?? [], validationStatus: 'not_conducted' },
  };
}
