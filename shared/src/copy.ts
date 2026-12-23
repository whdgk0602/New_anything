import type { CriterionKey, QuestionKey, RefineKind, Weights } from './types';

/** example은 빈칸에 보이는 예시다. 답의 주제를 정해 주지 않도록 질문마다 다른 상황을 쓴다. */
export const QUESTIONS: { key: QuestionKey; label: string; example: string }[] = [
  { key: 'recentHassle', label: '최근 한 달 동안 귀찮았던 일은?', example: '예: 자취방 관리비 영수증을 매달 사진첩에서 찾았어요.' },
  { key: 'appRegret', label: '자주 쓰는 앱에서 아쉬운 점은?', example: '예: 지도 앱에 저장한 식당이 너무 많아서 막상 고르기 어려워요.' },
  { key: 'repeatInefficiency', label: '학교·동아리·알바에서 반복되는 비효율은?', example: '예: 알바 근무표가 바뀔 때마다 단톡방을 다시 올려 봐요.' },
  { key: 'interests', label: '요즘 관심 있는 분야나 취미는?', example: '예: 러닝, 필름 카메라, 주식 공부' },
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
  aiDailyLimit: '오늘 쓸 수 있는 AI 횟수를 다 썼어요. 매일 오전 9시에 다시 채워져요.',
  noCompetitors: '비슷한 서비스를 찾지 못했어요',
  projectNotFound: '진행 중인 기록을 찾을 수 없어요',
  rateLimited: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.',
} as const;
