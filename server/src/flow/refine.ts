import { z } from 'zod';
import type { Candidate, Profile, RefineKind, Research, Variant } from '@idea/shared';
import type { LlmClient } from '../llm/client';
import { dropForeign } from './text';

const VARIANT_COUNT = 3;
/** 무료 모델이 하나를 빠뜨려도 고를 수 있으면 받는다. 거르면 하루 횟수만 쓰고 아무것도 주지 못한다. */
const MIN_VARIANTS = 2;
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
    .array(z.object({
      title: text, problem: text, target: text, before: z.string().trim().nullish(), after: text,
      how: z.string().trim().nullish(), result: z.string().trim().nullish(), checks: z.array(z.string().trim()).default([]),
    }))
    .min(MIN_VARIANTS),
});

const HOW: Record<RefineKind, string> = {
  narrow: '대상 좁히기: 쓰는 사람이나 상황을 더 좁고 구체적으로 정해, 그 사람들에게 꼭 맞는 서비스로 바꾼다. 원래 대상의 일부여야 하고, 소재와 해결하려는 문제는 그대로 둔다. 대상의 이름만 바꾸면 안 된다. 그 사람들만 겪는 어려움을 하나 찾고, 그것을 푸는 새 동작을 하나 넣는다. after에는 대상이 아니라 그 새 동작을 쓴다. 예: "동아리 총무" → "회원이 50명 넘는 동아리의 총무", 새 동작은 "학년별로 나눠 부총무가 대신 확인한다". 예시의 말을 그대로 쓰지 않는다.',
  change: '방식 바꾸기: 대상과 문제는 유지하고, 기존 서비스와 다른 방식으로 해결하도록 바꾼다.',
  merge: '두 후보 합치기: 두 후보의 문제를 자연스럽게 함께 해결하는 서비스 하나로 만든다. 기능을 나란히 붙이기만 하지 않는다.',
};

/** "서로 다르게"라고만 하면 달라진 점이 똑같은 안이 나왔다. 그래서 안마다 바꾸는 방향을 코드가 정해 준다. */
const DIRECTIONS: Record<RefineKind, [string, string, string]> = {
  narrow: [
    '사람: 이 불편을 가장 크게 겪는 역할 하나로 좁히고, 그 사람이 혼자 떠맡던 일 하나를 덜어 주는 동작을 넣는다',
    '때와 장소: 이 불편이 가장 심한 순간 하나로 좁히고, 그 순간에 급한 것 하나만 먼저 처리하는 동작을 넣는다',
    '경험: 이 일을 처음 해 보는 사람으로 좁히고, 몰라서 막히는 결정 하나를 미리 채워 두어 고치기만 하게 한다',
  ],
  change: [
    '순서: 문제가 생긴 뒤가 아니라 생기기 전에, 또는 지금과 거꾸로 된 순서로 하게 한다',
    '하는 사람: 지금 애쓰는 사람 말고 다른 사람이 하거나 돌아가며 하게 한다',
    '덜기: 지금 하는 일 하나를 아예 없애거나, 할 수 있는 양이나 시간을 제한한다',
  ],
  merge: [
    '첫째 아이디어를 중심에 두고, 둘째의 방법으로 첫째의 약한 곳을 메운다',
    '둘째 아이디어를 중심에 두고, 첫째의 방법으로 둘째의 약한 곳을 메운다',
    '두 문제가 함께 생기는 원인 하나를 찾아 그것만 없앤다',
  ],
};

const SYSTEM_PROMPT = `너는 대학생의 프로젝트 아이디어를 함께 다듬는 기획자다. 반드시 한국어로 답한다.
사용자의 아이디어와 이미 있는 비슷한 서비스, 사용자의 조건, 바꿀 방법이 주어진다.
규칙:
- 바꿀 방법에 따라 변형안을 정확히 ${VARIANT_COUNT}개 만든다. directions의 방향 하나마다 변형안 하나씩, 순서대로 만든다. 원래 아이디어의 말만 바꾼 것이면 안 되고, 세 개는 사용자가 하는 일과 화면이 서로 달라야 한다.
- 원래 아이디어의 소재(예: 러닝)를 벗어나 다른 분야로 옮기지 않는다.
- 한자를 쓰지 않는다.
- 이미 있는 비슷한 서비스와 무엇이 다른지 드러나야 한다.
- note는 사용자가 원하는 방향이다. 비어 있지 않으면 세 개 모두 이 방향을 따른다.
- 가입자가 많이 모여야 쓸모가 생기는 서비스로 바꾸지 않는다. 사용자를 지금보다 더 번거롭게 만들지 않는다.
- 기간(periodWeeks), 한 사람의 주당 시간(hoursPerWeek), 인원(teamSize), 예산(budgetKrw), 기술(skills, skillLevel) 안에서 만들 수 있는 규모로 한다.
- 주어진 내용 밖의 사실(통계, 다른 서비스 이름 등)을 만들지 않는다.
- 먼저 hard에 이 방향에서 원래 아이디어로는 아직 풀리지 않는 어려움 하나를 구체적인 장면으로 쓴다. 나머지 칸은 그 어려움을 푸는 내용이어야 한다. 원래 아이디어에 이미 있는 동작을 after에 다시 쓰지 않는다.
- 처음 보는 사람도 "그래서 뭐가 어떻게 되는데?"를 바로 알 수 있게, 눈에 보이는 행동과 화면으로 쓴다. "효율적", "맞춤형", "간편하게", "최적화" 같은 막연한 말을 쓰지 않는다.
- title: 무엇을 하는지 바로 알 수 있는 쉬운 말로 25자 이내. problem: 누가 언제 왜 불편한지 한 문장. target: 주로 쓸 사람.
- before: 서비스가 없는 지금 모습이 아니라, 주어진 원래 아이디어에서는 어떻게 하는지 한 문장, 40자 이내.
- after: 이 변형안에서는 그것이 어떻게 바뀌는지 한 문장, 40자 이내. before와 짝이 맞아야 하고, 세 변형안의 after가 서로 달라야 한다.
- how: 사용자가 하는 일과 그때 화면에 나오는 것을 두 문장으로.
- result: 그래서 사용자에게 무엇이 좋아지는지 한 문장, 40자 이내. after를 되풀이하지 않는다. 숫자로 효과를 지어내지 않는다.
- checks: 만들기 전에 사용자가 직접 확인해야 할 것(외부 서비스 연동이 허용되는지, 데이터를 구할 수 있는지, 권한이나 비용)을 0~${MAX_CHECKS}개, 각각 한 문장으로 쓴다. 된다거나 안 된다고 단정하지 않는다. 확인할 것이 없으면 빈 배열로 둔다.
- 출력은 {"variants":[{"hard":"","title":"","problem":"","target":"","before":"","after":"","how":"","result":"","checks":[""]}]} 형식의 JSON만 쓴다.`;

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
      `directions:\n${JSON.stringify(DIRECTIONS[o.kind])}`,
      `아이디어:\n${JSON.stringify(idea(o.candidate))}`,
      ...(o.partner ? [`합칠 아이디어:\n${JSON.stringify(idea(o.partner))}`] : []),
      `사용자의 조건:\n${JSON.stringify(o.profile?.constraints ?? {})}`,
      `note:\n${JSON.stringify(o.note)}`,
    ].join('\n\n'),
    schema: answerSchema,
  });
  return dropForeign(variants, MIN_VARIANTS).slice(0, VARIANT_COUNT).map(({ after, before, how, result, checks, ...v }) => ({
    ...v, change: after, before: before || null, how: how || null, result: result || null,
    checks: checks.filter(Boolean).slice(0, MAX_CHECKS),
  }));
}

/**
 * 변형안을 골랐을 때 후보에 저장할 값. 다시 검색하지 않고 원래 조사 결과를 이어받는다.
 * 합치기면 두 후보의 비슷한 서비스를 겹치지 않게 모은다.
 */
export function refineCandidate(candidate: Candidate, partner: Candidate | null, kind: RefineKind, variant: Variant) {
  const { title, problem, target, change, before = null, result = null, how = null, checks } = variant;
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
    how,
    twist: null, // change가 대신한다
    refinement: {
      // 여러 번 다듬어도 "처음"은 맨 처음 내용이다.
      original: previous?.original ?? { title: candidate.title, problem: candidate.problem, target: candidate.target, how: candidate.how, twist: candidate.twist, research: base },
      kind, change, before, result, checks,
      merged: [...(previous?.merged ?? []), ...(partner ? [{ id: partner.id, title: partner.title }] : [])],
    },
  };
}
