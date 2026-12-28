import { z } from 'zod';
import type { ChosenReason, Profile } from '@idea/shared';
import type { LlmClient } from '../llm/client';
import { filledAnswers } from './reasons';
import { dropForeign } from './text';

const MAX_TEXT = 1000;
const text = z.string().trim().max(MAX_TEXT, `답변은 ${MAX_TEXT}자 이내로 적어 주세요.`);

export const profileSchema = z.object({
  wish: text.default(''),
  answers: z.object({ recentHassle: text, appRegret: text, repeatInefficiency: text, interests: text }),
  experience: text,
  constraints: z.object({
    periodWeeks: z.number().int().min(1, '기간은 1~52주로 적어 주세요.').max(52, '기간은 1~52주로 적어 주세요.'),
    budgetKrw: z.number().int().min(0, '예산은 0원 이상으로 적어 주세요.'),
    hoursPerWeek: z.number().int().min(1, '시간은 1~80시간으로 적어 주세요.').max(80, '시간은 1~80시간으로 적어 주세요.').optional(),
    teamSize: z.number().int().min(1, '인원은 1~10명으로 적어 주세요.').max(10, '인원은 1~10명으로 적어 주세요.').optional(),
    skills: z.array(z.string().trim().min(1).max(50)).max(20),
    skillLevel: z.enum(['beginner', 'intermediate', 'advanced']),
  }),
}).refine(p => [p.wish, ...Object.values(p.answers)].some(v => v.length > 0), {
  message: '질문 중 하나 이상에 답해 주세요.',
}) satisfies z.ZodType<Profile>;

const MAX_CHECKS = 2;
const MAX_CANDIDATES = 10;
const draftSchema = z.object({
  title: z.string().min(1), problem: z.string().min(1), target: z.string().min(1),
  how: z.string().trim().nullish(), twist: z.string().trim().nullish(), checks: z.array(z.string().trim()).optional(),
});
export type CandidateDraft = z.infer<typeof draftSchema>;

/**
 * 무료 모델은 개수를 자주 어긴다. 다음 단계에 필요한 3개만 넘으면 받는다.
 * 엄격하게 거르면 하루 50번뿐인 횟수만 쓰고 사용자는 아무 후보도 받지 못한다(2026-12-24에 실제로 겪었다).
 */
const draftsSchema = z.object({ candidates: z.array(draftSchema).min(3) });

/**
 * 적은 불편에 바로 도구를 붙이면 "~게시판", "~매칭"만 나온다. 그래서 다른 분야에서 같은 이유를 해결한 규칙을 먼저 쓰게 하고(from),
 * 그 규칙을 옮기게 한다. from은 생각하는 순서를 잡는 용도라 저장하지 않는다. 지시문 여러 벌을 실제 AI로 비교해 골랐다(2026-12-27).
 */
const SYSTEM_PROMPT = `너는 뻔한 아이디어를 싫어하는 서비스 기획자다. 한국어로, 한자 없이 답한다. 대학생이 쓴 답변(answer)과 그 불편이 계속되는 진짜 이유(reason)를 보고, 그 이유를 없애는 프로젝트 후보를 만든다.
- 겉의 불편이 아니라 이유 자체를 없앤다. 그 이유가 사라지는 장면이 떠올라야 한다.
- reason은 사용자가 직접 고른 것이라 그대로 믿는다. 비어 있으면 answer 밑에 있을 만한 이유를 스스로 하나 정하고 시작한다.
- 항목의 slots 하나마다 후보를 하나씩, 순서대로 만든다. slot의 angle이 그 후보가 이유를 없애는 방법이고, field에서 같은 이유를 이미 해결한 규칙을 하나 빌려온다. 후보끼리 사용자가 하는 일과 화면이 분명히 달라야 하고, 말만 바꾼 후보를 만들지 않는다. 먼저 from에 "분야: 그 규칙과 그것이 통하는 까닭"을 쓰고, 그 규칙을 이 상황에 옮긴다. 이름이나 겉모습만 흉내 내면 안 된다.
- avoid는 이미 보여 준 후보의 제목이다. 이것과 하는 일이 비슷한 후보를 만들지 않는다.
- 게시판, 매칭, 기록 공유, 단순 알림, 현황판, 목록 만들기는 금지다. 서로 다른 항목을 억지로 섞지 않는다.
- 조건(기간 periodWeeks, 한 사람의 주당 시간 hoursPerWeek, 인원 teamSize, 예산 budgetKrw, 기술 skills와 skillLevel) 안에서 핵심 기능 하나로 만들 수 있어야 한다. 실제 돈이나 쿠폰 지급, 제휴, 센서, 구할 수 없는 데이터에 기대지 않는다.
- 가입자가 많이 모여야 쓸모가 생기는 서비스는 금지다. 혼자나 이미 아는 한 팀만 써도 첫날부터 쓸모가 있어야 한다. 사용자를 벌주거나 지금보다 더 번거롭게 만들지 않는다.
- title은 무엇을 하는지 바로 알 수 있는 쉬운 말로, 규칙이 드러나게 25자 이내로 쓴다(예: "산 지 사흘째 재료로 저녁 정하기"). 빌려온 분야의 이름을 넣지 않는다. problem은 누가 언제 왜 불편한지 한 문장. target은 주로 쓸 사람. how는 사용자가 하는 일과 화면에 나오는 것을 두 문장으로. twist는 "보통은 ~하지만, 이건 ~한다".
- checks: 만들기 전에 사용자가 직접 확인해야 할 것(연동이 허용되는지, 데이터를 구할 수 있는지, 권한이나 비용)을 0~2개, 각각 짧은 한 문장으로. 된다거나 안 된다고 단정하지 않는다.
출력은 {"candidates":[{"from":"","title":"","problem":"","target":"","how":"","twist":"","checks":[""]}]} 형식의 JSON만 쓴다.`;

/** 금지했는데도 섞여 나오는 뻔한 후보. 제목으로 알아볼 수 있는 것만 거른다. */
const CLICHE = /게시판|매칭|현황판|공유|알림|추천|목록|플랫폼|챗봇|커뮤니티|(신청|확인|안내|모집)판/;
const MIN_LEFT = 5;
const SAME_TITLE = 0.5;

/** 글자를 두 개씩 끊어 겹치는 비율(0~1). 낱말 순서만 바꾼 제목을 알아본다. */
function similarity(a: string, b: string): number {
  const pairs = (s: string) => { const t = s.replace(/[^가-힣a-z0-9]/gi, ''); return new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2))); };
  const [x, y] = [pairs(a), pairs(b)];
  if (x.size === 0 || y.size === 0) return 0;
  return [...x].filter(p => y.has(p)).length / Math.min(x.size, y.size);
}

/** 거의 같은 제목은 앞의 것만 남긴다. 뒤 단계에 필요한 3개보다 적어지면 그대로 둔다. */
export function dropRepeats<T extends { title: string }>(drafts: T[]): T[] {
  const kept: T[] = [];
  for (const d of drafts) if (!kept.some(k => similarity(k.title, d.title) >= SAME_TITLE)) kept.push(d);
  return kept.length >= 3 ? kept : drafts;
}

/** 이미 보여 준 후보와 비슷한 것을 뺀다. 새로 볼 것이 3개보다 적으면 남겨 둔 후보와만 겹치지 않게 한다. */
function dropSeen<T extends { title: string }>(drafts: T[], seen: string[], kept: string[]): T[] {
  const without = (titles: string[]) => drafts.filter(d => !titles.some(t => similarity(t, d.title) >= SAME_TITLE));
  return [without(seen), without(kept)].find(left => left.length >= 3) ?? drafts;
}

/** 뻔한 제목을 뺀다. 남는 것이 5개보다 적으면 고를 거리가 없으므로 뺀 것에서 앞에서부터 채운다. */
export function dropCliches<T extends { title: string }>(drafts: T[]): T[] {
  const fresh = drafts.filter(d => !CLICHE.test(d.title));
  const fill = new Set(drafts.filter(d => CLICHE.test(d.title)).slice(0, Math.max(0, MIN_LEFT - fresh.length)));
  return [...fresh, ...drafts.filter(d => fill.has(d))];
}

type Slot = { angle: string; field: string };
/** "서로 다르게"라고만 하면 한 이유에서 같은 후보가 여러 번 나왔다. 그래서 후보마다 관점과 분야를 코드가 정해 준다. */
const SLOTS: Slot[] = [
  { angle: '일이 생기기 전에 미리 정해 두게 한다', field: '보험' },
  { angle: '반대편 사람(부탁받는 사람, 받는 사람)이 먼저 움직이게 한다', field: '병원' },
  { angle: '하는 순서를 거꾸로 바꾼다', field: '공연' },
  { angle: '끝난 뒤 남는 것을 다음에 쓰이게 한다', field: '스포츠' },
  { angle: '한 번에 할 수 있는 양이나 시간을 일부러 제한한다', field: '도서관' },
  { angle: '귀찮은 일을 짧은 놀이로 바꾼다', field: '게임' },
  { angle: '여럿이 돌아가며 맡게 해 한 사람에게 쏠리지 않게 한다', field: '학교' },
  { angle: '아예 하지 않아도 저절로 되게 기본값을 바꾼다', field: '은행' },
];

type Ask = { answer: string; reason: string; slots: Slot[] }[];
/** 하루에 쓸 수 있는 횟수가 적어, 이유를 많이 골라도 이보다 많이 부르지 않는다. */
const MAX_ASKS = 3;
const PER_ASK = 4;
/**
 * 고른 이유마다 후보 4개를 따로 묻는다. 이유가 하나뿐이면 관점을 나눠 두 번 묻는다.
 * 이유가 4~5개면 둘씩 묶어 2개씩 묻고, 고르지 않았으면 답변 전체를 한 번에 묻는다.
 * shift는 다시 받을 때 관점과 분야의 짝을 바꿔, 같은 이유에서도 다른 후보가 나오게 한다.
 */
function planAsks(answers: string[], chosen: ChosenReason[], shift: number): Ask[] {
  const slot = (n: number): Slot => ({ angle: SLOTS[n % SLOTS.length].angle, field: SLOTS[(n + shift) % SLOTS.length].field });
  if (chosen.length === 0) {
    const per = Math.max(2, Math.ceil(6 / answers.length));
    return [answers.map((answer, i) => ({ answer, reason: '', slots: Array.from({ length: per }, (_, k) => slot(i * per + k)) }))];
  }
  const items = chosen.length === 1 ? [chosen[0], chosen[0]] : chosen;
  const groups: ChosenReason[][] = Array.from({ length: Math.min(items.length, MAX_ASKS) }, () => []);
  items.forEach((c, i) => groups[i % groups.length].push(c));
  return groups.map((group, g) => {
    const per = PER_ASK / group.length;
    return group.map((c, i) => ({ ...c, slots: Array.from({ length: per }, (_, k) => slot(g * PER_ASK + i * per + k)) }));
  });
}

/** 여러 묶음에서 하나씩 번갈아 꺼낸다. 앞쪽만 보고 골라도 한 이유에 쏠리지 않는다. */
const interleave = <T>(groups: T[][]): T[] =>
  Array.from({ length: Math.max(...groups.map(g => g.length)) }, (_, i) => groups.flatMap(g => g.slice(i, i + 1))).flat();

/**
 * 사용자가 고른 이유마다 따로, 동시에 묻는다. 한 번에 여러 이유를 맡기면 후보가 얕아졌다(2026-12-27 비교).
 * 하나가 실패해도 나머지로 후보를 준다.
 * shown은 이미 보여 준 후보(다시 받을 때), kept는 그중 사용자가 골라 남겨 둘 후보의 제목이다.
 */
export async function generateCandidates(profile: Profile, chosen: ChosenReason[], llm: LlmClient, { shown = [], kept = [] }: { shown?: string[]; kept?: string[] } = {}): Promise<CandidateDraft[]> {
  const asks = planAsks(filledAnswers(profile), chosen, shown.length > 0 ? 1 + Math.floor(Math.random() * (SLOTS.length - 1)) : 0);
  const settled = await Promise.allSettled(asks.map(items => llm.completeJson({
    system: SYSTEM_PROMPT,
    user: JSON.stringify({ items, ...(shown.length > 0 && { avoid: shown }), experience: profile.experience, constraints: profile.constraints }),
    schema: draftsSchema,
  })));
  const groups = settled.flatMap(r => (r.status === 'fulfilled' ? [r.value.candidates] : []));
  if (groups.length === 0) throw (settled[0] as PromiseRejectedResult).reason;
  const fresh = dropSeen(dropRepeats(dropForeign(interleave(groups), 3)), shown, kept);
  return dropCliches(fresh).slice(0, Math.max(3, MAX_CANDIDATES - kept.length)).map(({ title, problem, target, how, twist, checks = [] }) => ({
    title, problem, target, how: how || null, twist: twist || null, checks: checks.filter(Boolean).slice(0, MAX_CHECKS),
  }));
}
