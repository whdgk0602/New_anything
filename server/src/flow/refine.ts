import { z } from 'zod';
import type { Candidate, Profile, RefineKind, Research, Variant } from '@idea/shared';
import type { LlmClient } from '../llm/client';

const VARIANT_COUNT = 3;
const MAX_CHECKS = 3;
const MAX_NOTE = 200;

export const variantsBodySchema = z.object({
  kind: z.enum(['narrow', 'change', 'merge'], { message: '바꿀 방법을 골라 주세요.' }),
  withId: z.string().optional(),
  note: z.string().trim().max(MAX_NOTE, `방향은 ${MAX_NOTE}자 이내로 적어 주세요.`).default(''),
});
export const applyBodySchema = z.object({
  index: z.number().int().min(0).max(VARIANT_COUNT - 1),
});

const text = z.string().trim().min(1);
const answerSchema = z.object({
  variants: z
    .array(z.object({ title: text, problem: text, target: text, change: text, checks: z.array(z.string().trim()).default([]) }))
    .length(VARIANT_COUNT),
});

const HOW: Record<RefineKind, string> = {
  narrow: '대상 좁히기: 쓰는 사람이나 상황을 더 좁고 구체적으로 정해, 그 사람들에게 꼭 맞는 서비스로 바꾼다. 원래 대상의 일부여야 하고, 소재와 해결하려는 문제는 그대로 둔다. 예: "동아리 총무" → "회원이 50명 넘는 동아리의 총무". 예시의 말을 그대로 쓰지 않는다.',
  change: '방식 바꾸기: 대상과 문제는 유지하고, 기존 서비스와 다른 방식으로 해결하도록 바꾼다.',
  merge: '두 후보 합치기: 두 후보의 문제를 자연스럽게 함께 해결하는 서비스 하나로 만든다. 기능을 나란히 붙이기만 하지 않는다.',
};

const SYSTEM_PROMPT = `너는 대학생의 프로젝트 아이디어를 함께 다듬는 기획자다. 반드시 한국어로 답한다.
사용자의 아이디어와 이미 있는 비슷한 서비스, 사용자의 조건, 바꿀 방법이 주어진다.
규칙:
- 바꿀 방법에 따라 변형안을 정확히 ${VARIANT_COUNT}개 만든다. 세 개는 서로 분명히 달라야 하고, 원래 아이디어의 말만 바꾼 것이면 안 된다.
- 원래 아이디어의 소재(예: 러닝)를 벗어나 다른 분야로 옮기지 않는다.
- 한자를 쓰지 않는다.
- 이미 있는 비슷한 서비스와 무엇이 다른지 드러나야 한다.
- note는 사용자가 원하는 방향이다. 비어 있지 않으면 세 개 모두 이 방향을 따른다.
- 기간(periodWeeks), 예산(budgetKrw), 기술(skills, skillLevel) 안에서 만들 수 있는 규모로 한다.
- 주어진 내용 밖의 사실(통계, 다른 서비스 이름 등)을 만들지 않는다.
- title(서비스 이름 또는 한 줄 요약), problem(해결하려는 불편), target(주 사용자), change(원래와 달라진 점 한 문장)를 쓴다.
- checks: 만들기 전에 사용자가 직접 확인해야 할 것(외부 서비스 연동이 허용되는지, 데이터를 구할 수 있는지, 권한이나 비용)을 0~${MAX_CHECKS}개, 각각 한 문장으로 쓴다. 된다거나 안 된다고 단정하지 않는다. 확인할 것이 없으면 빈 배열로 둔다.
- 출력은 {"variants":[{"title":"","problem":"","target":"","change":"","checks":[""]}]} 형식의 JSON만 쓴다.`;

const idea = (c: Candidate) => ({
  title: c.title,
  problem: c.problem,
  target: c.target,
  how: c.how ?? undefined,
  twist: c.twist ?? undefined,
  similarServices: (c.research?.competitors ?? []).map(({ name, summary }) => ({ name, summary })),
});

export async function generateVariants(
  o: { candidate: Candidate; partner: Candidate | null; kind: RefineKind; note: string; profile: Profile | null },
  llm: LlmClient,
): Promise<Variant[]> {
  const { variants } = await llm.completeJson({
    system: SYSTEM_PROMPT,
    user: [
      `바꿀 방법:\n${HOW[o.kind]}`,
      `아이디어:\n${JSON.stringify(idea(o.candidate))}`,
      ...(o.partner ? [`합칠 아이디어:\n${JSON.stringify(idea(o.partner))}`] : []),
      `사용자의 조건:\n${JSON.stringify(o.profile?.constraints ?? {})}`,
      `note:\n${JSON.stringify(o.note)}`,
    ].join('\n\n'),
    schema: answerSchema,
  });
  return variants.map(v => ({ ...v, checks: v.checks.filter(Boolean).slice(0, MAX_CHECKS) }));
}

/**
 * 변형안을 골랐을 때 후보에 저장할 값. 다시 검색하지 않고 원래 조사 결과를 이어받는다.
 * 합치기면 두 후보의 비슷한 서비스를 겹치지 않게 모은다.
 */
export function refineCandidate(candidate: Candidate, partner: Candidate | null, kind: RefineKind, variant: Variant) {
  const { title, problem, target, change, checks } = variant;
  const base = candidate.research!;
  const seen = new Set<string>();
  const research: Research = {
    ...base,
    competitors: [...base.competitors, ...(partner?.research?.competitors ?? [])].filter(c => !seen.has(c.url) && seen.add(c.url)),
    differentiation: change,
  };
  const previous = candidate.refinement;
  return {
    title, problem, target, research,
    how: null,
    twist: null, // change가 대신한다
    refinement: {
      // 여러 번 다듬어도 "처음"은 맨 처음 내용이다.
      original: previous?.original ?? { title: candidate.title, problem: candidate.problem, target: candidate.target, how: candidate.how, twist: candidate.twist, research: base },
      kind, change, checks,
      merged: [...(previous?.merged ?? []), ...(partner ? [{ id: partner.id, title: partner.title }] : [])],
    },
  };
}
