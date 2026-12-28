import { z } from 'zod';
import type { Brief, ProjectView } from '@idea/shared';
import type { LlmClient } from '../llm/client';
import { planOf } from './plan';

const line = z.string().trim().min(1);
export const briefDraftSchema = z.object({
  problem: z.string().trim().min(1, '문제를 적어 주세요.'),
  target: z.string().trim().min(1, '타깃을 적어 주세요.'),
  differentiation: z.string().trim().min(1, '기존 서비스와의 차이를 적어 주세요.'),
  scope: z.array(z.string().trim().min(1)).min(1, '만들 기능을 1개 이상 적어 주세요.').max(7, '만들 기능은 7개 이내로 적어 주세요.'),
  schedule: z
    .array(z.object({ week: z.number().int().min(1), task: z.string().trim().min(1) }))
    .min(1, '일정을 1개 이상 적어 주세요.'),
  later: z.array(line).max(7, '나중에 만들 것은 7개 이내로 적어 주세요.').optional(),
  risks: z.array(z.object({ risk: line, plan: line })).max(7, '위험과 대비는 7개 이내로 적어 주세요.').optional(),
});

/** AI의 답. 개수는 코드가 맞추므로 많아도 받는다. 거르면 하루 횟수만 쓴다. no는 확인할 것의 번호. */
const answerSchema = briefDraftSchema.extend({
  scope: z.array(line).min(1),
  later: z.array(z.string().trim()).default([]),
  risks: z.array(z.object({ no: z.number().nullish(), risk: line, plan: line })).default([]),
});
const MAX_LATER = 4;
const MAX_RISKS = 4;

const SYSTEM_PROMPT = `너는 대학생 프로젝트의 한 장짜리 기획서를 쓰는 기획자다. 반드시 한국어로 답한다.
사용자 정보와, 사용자가 최종으로 고른 아이디어(조사 결과와 점수 포함)가 주어진다.
규칙:
- A4 한 장에 들어가야 하므로 글자 수를 지키고, 같은 말을 되풀이하지 않는다.
- 주어진 내용 밖의 사실(통계, 사용자 수, 다른 서비스 이름 등)을 만들지 않는다.
- problem: 해결하려는 문제를 2문장, 100자 이내로.
- target: 주 사용자와 그들이 겪는 상황을 한 문장, 60자 이내로.
- differentiation: 조사된 기존 서비스와 다른 점을 1~2문장, 120자 이내로. twist(흔한 방법과 다른 점)가 있으면 이것을 중심으로 쓴다. 비슷한 서비스가 없었다면 그 점을 쓴다.
- scope: 꼭 필요한 핵심 기능만 최대 maxFeatures개, 중요한 순서로. 각 항목은 30자 이내이고, 사용자가 무엇을 할 수 있는지 쓴다. 한 줄에 여러 기능을 묶지 않는다. 로그인, 관리자 화면처럼 없어도 써 볼 수 있는 것은 넣지 않는다.
- later: 하고 싶지만 이번에는 만들지 않을 것 1~3개. 각각 15자 이내.
- schedule: 1주차부터 periodWeeks주차까지 주차마다 할 일 하나. week는 숫자. phases의 단계와 목표를 그대로 따른다. scope에 있는 기능만 만든다. 할 일은 끝났는지 확인할 수 있게 구체적으로, 30자 이내로 쓴다(예: "냉장고 사진 올리기 만들기").
- risks: 이 프로젝트가 실패할 수 있는 이유와 대비를 중요한 순서로 2~3개. risk는 무엇이 안 될 수 있는지, plan은 언제 무엇을 확인하고 안 되면 무엇으로 바꿀지 각각 한 문장. risk는 30자, plan은 60자 이내. checks가 있으면 그것부터 다루고 no에 그 번호를 쓴다. checks에 없는 위험이면 no는 0. "열심히 한다", "주의한다" 같은 막연한 대비를 쓰지 않는다. 된다고 단정하지 않는다.
- 출력은 {"problem":"","target":"","differentiation":"","scope":[""],"schedule":[{"week":1,"task":""}],"later":[""],"risks":[{"no":1,"risk":"","plan":""}]} 형식의 JSON만 쓴다.`;

/** 기획서 초안을 만든다. AI는 본문만 쓰고, 제목·근거·검증 상태는 저장된 데이터로 코드가 채운다. */
export async function generateBrief(project: ProjectView, llm: LlmClient): Promise<Brief> {
  const final = project.candidates.find(c => c.id === project.finalCandidateId);
  if (!final || !project.profile) throw new Error('generateBrief requires profile and final candidate');
  const { constraints } = project.profile;
  const { periodWeeks, hoursPerWeek, teamSize } = constraints;
  const plan = planOf(constraints);
  const checks = final.refinement?.checks ?? final.checks ?? [];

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
      checks: checks.map((text, i) => ({ no: i + 1, text })),
    })}\n\n계획의 한도:\n${JSON.stringify(plan)}`,
    schema: answerSchema,
  });

  // 가진 시간보다 많은 기능은 버리지 않고 나중에 만들 것으로 옮긴다.
  const scope = draft.scope.slice(0, plan.maxFeatures);
  const later = [...draft.scope.slice(plan.maxFeatures), ...draft.later.filter(Boolean)].slice(0, MAX_LATER);
  // AI가 다루지 않은 확인할 것은 빠지지 않게 직접 넣는다.
  const covered = new Set(draft.risks.map(r => r.no));
  const missed = checks.filter((_, i) => !covered.has(i + 1)).map(risk => ({ risk, plan: '1주차에 직접 확인하고, 안 되면 이 부분을 빼거나 직접 입력하게 바꾼다.' }));
  const risks = [...missed, ...draft.risks.map(({ risk, plan }) => ({ risk, plan }))].slice(0, Math.max(MAX_RISKS, checks.length));
  // 첫 주의 확인과 마지막 주의 테스트가 빠지면 채운다.
  const schedule = draft.schedule.filter(s => s.week <= periodWeeks);
  for (const [week, phase] of [[1, plan.phases[0]], [periodWeeks, plan.phases[plan.phases.length - 1]]] as const) {
    if (!schedule.some(s => s.week === week)) schedule.push({ week, task: phase.goal });
  }

  return {
    title: final.title,
    problem: draft.problem,
    target: draft.target,
    differentiation: draft.differentiation,
    scope,
    schedule: schedule.sort((a, b) => a.week - b.week),
    later,
    risks,
    ...(hoursPerWeek && teamSize && { basis: { hoursPerWeek, teamSize } }),
    evidence: { competitors: final.research?.competitors ?? [], validationStatus: 'not_conducted' },
  };
}
