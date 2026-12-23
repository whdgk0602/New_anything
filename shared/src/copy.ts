import type { CriterionKey, QuestionKey, RefineKind, Weights } from './types';

export const QUESTIONS: { key: QuestionKey; label: string }[] = [
  { key: 'recentHassle', label: '최근 한 달 동안 귀찮았던 일은?' },
  { key: 'appRegret', label: '자주 쓰는 앱에서 아쉬운 점은?' },
  { key: 'repeatInefficiency', label: '학교·동아리·알바에서 반복되는 비효율은?' },
  { key: 'interests', label: '요즘 관심 있는 분야나 취미는?' },
];

export const CRITERIA: { key: CriterionKey; label: string }[] = [
  { key: 'feasibility', label: '실현 가능성' },
  { key: 'differentiation', label: '차별성' },
  { key: 'interest', label: '본인 관심도' },
];

export const REFINE_KINDS: { key: RefineKind; label: string }[] = [
  { key: 'narrow', label: '대상 좁히기' },
  { key: 'change', label: '방식 바꾸기' },
  { key: 'merge', label: '다른 후보와 합치기' },
];

export const DEFAULT_WEIGHTS: Weights = { feasibility: 3, differentiation: 3, interest: 3, demand: 3 };

/** 수요는 사용자가 입력하지 않고 응답으로 계산하는 기준이다. */
export const DEMAND_LABEL = '수요';

export const COPY = {
  validationNotConducted: '실제 사용자 검증: 미실시',
  validationConducted: '실제 사용자 검증: 실시',
  aiUnavailable: 'AI 응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.',
  noCompetitors: '비슷한 서비스를 찾지 못했어요',
  projectNotFound: '진행 중인 기록을 찾을 수 없어요',
  rateLimited: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.',
} as const;
