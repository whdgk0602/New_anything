export type CriterionKey = 'feasibility' | 'differentiation' | 'interest';
export type CriterionScores = Record<CriterionKey, number>; // 1–5 정수
/** 가중치 기준: 사용자가 점수를 매기는 세 기준 + 응답으로 계산하는 수요 */
export type WeightKey = CriterionKey | 'demand';
export type Weights = Record<WeightKey, number>; // 0–5 정수
export type QuestionKey = 'recentHassle' | 'appRegret' | 'repeatInefficiency' | 'interests';

export type Constraints = {
  periodWeeks: number;
  budgetKrw: number;
  /** 한 사람이 일주일에 쓸 수 있는 시간과 함께할 인원. 묻기 전에 저장한 기록에는 없다. */
  hoursPerWeek?: number;
  teamSize?: number;
  skills: string[];
  skillLevel: 'beginner' | 'intermediate' | 'advanced';
};

export type Profile = {
  /** 해보고 싶은 것(자유 입력). 이 칸이 생기기 전에 저장한 기록에는 없다. */
  wish?: string;
  answers: Record<QuestionKey, string>;
  experience: string;
  constraints: Constraints;
};

/** 답변 하나와, 그 불편이 계속되는 이유의 가설(AI). */
export type ReasonItem = { answer: string; options: string[] };
/** 사용자가 고르거나 직접 적은 이유. */
export type ChosenReason = { answer: string; reason: string };
export type Reasons = { items: ReasonItem[]; chosen: ChosenReason[] };

export type Competitor = { name: string; url: string; summary: string };
export type Research = { competitors: Competitor[]; differentiation: string; searchedAt: string };

/** 다듬는 방법: 대상 좁히기, 방식 바꾸기, 다른 후보와 합치기 */
export type RefineKind = 'narrow' | 'change' | 'merge';
/** 바꾸기 전과 후의 모습. after는 change와 같아 따로 두지 않는다. 이 칸이 생기기 전에 저장한 기록에는 없다. */
export type ChangeDetail = { before?: string | null; result?: string | null };
/** AI가 낸 변형안. change는 바꾼 뒤의 모습, how는 쓰는 장면, checks는 만들기 전에 직접 확인할 것(AI의 추측) */
export type Variant = ChangeDetail & { title: string; problem: string; target: string; change: string; how?: string | null; checks: string[] };
/** 아직 고르지 않은 변형안. withId는 합칠 상대 후보 */
export type Variants = { kind: RefineKind; withId: string | null; items: Variant[] };
/** 다듬은 기록. 되돌릴 수 있게 맨 처음 내용을 함께 둔다. */
export type Refinement = ChangeDetail & {
  original: { title: string; problem: string; target: string; how?: string | null; twist?: string | null; research: Research };
  kind: RefineKind;
  change: string;
  checks: string[];
  merged: { id: string; title: string }[];
};

export type Candidate = {
  id: string;
  projectId: string;
  title: string;
  problem: string;
  target: string;
  interested: boolean;
  shortlisted: boolean;
  scores: CriterionScores | null;
  research: Research | null;
  /** 쓰는 모습 두 문장. 다듬으면 변형안의 것으로 바뀐다. */
  how?: string | null;
  /** 흔한 방법과 다른 점. 다듬은 후보는 refinement.change가 대신한다. */
  twist?: string | null;
  /** 만들기 전에 확인할 것(AI가 짚은 것). 다듬은 후보는 refinement.checks를 쓴다. */
  checks?: string[] | null;
  /** 다듬지 않았으면 없다. */
  refinement?: Refinement | null;
  variants?: Variants | null;
};

export type ValidationStatus = 'not_conducted' | 'conducted';

export type Brief = {
  title: string;
  problem: string;
  target: string;
  differentiation: string;
  scope: string[];
  schedule: { week: number; task: string }[];
  /** 아래 세 칸은 나중에 생겼다. 전에 만든 기획서에는 없다. */
  /** 이번에는 만들지 않고 미룬 기능 */
  later?: string[];
  risks?: { risk: string; plan: string }[];
  /** 일정을 짤 때의 조건 */
  basis?: { hoursPerWeek: number; teamSize: number };
  evidence: {
    competitors: Competitor[];
    validationStatus: ValidationStatus;
    /** 실시했을 때만. 저장하지 않고 화면을 열 때 최신 응답으로 채운다. */
    validation?: DemandResult & { comments: string[] };
  };
};

/** 새 기획서로 바뀌기 전의 기획서. 그때의 후보가 지워졌을 수 있어 보여 줄 것을 함께 담는다. */
export type PastBrief = { id: string; createdAt: string; brief: Brief; decision: Decision | null; refinement: Refinement | null; checks: string[] };

export type ProjectStep = 'profile' | 'reasons' | 'candidates' | 'research' | 'refine' | 'scoring' | 'brief';

/** 최종 아이디어를 고른 순간의 기록. others는 점수가 높은 순서이고, weakest는 가장 낮은 기준(총점이 같거나 더 높았으면 null). */
export type Decision = {
  reason: string;
  rank: number;
  count: number;
  /** 후보가 하나라 점수로 비교하지 않았으면 null */
  total: number | null;
  others: { title: string; total: number; weakest: { key: WeightKey; score: number } | null }[];
};

export type Project = {
  id: string;
  step: ProjectStep;
  profile: Profile | null;
  /** 답변이 바뀌면 비운다. */
  reasons?: Reasons | null;
  weights: Weights;
  finalCandidateId: string | null;
  brief: Brief | null;
  /** 최종 아이디어가 없거나, 이 기록이 생기기 전에 골랐으면 없다. */
  decision?: Decision | null;
  createdAt: string;
  updatedAt: string;
};

/** 수요 검증 응답자가 후보 하나에 답한 내용 */
export type WouldUse = 'yes' | 'maybe' | 'no';
export type DemandAnswer = { experienced: boolean; wouldUse: WouldUse };
/** 후보 하나의 응답 집계. score는 응답 3명 이상일 때만 1~5, 아니면 null(순위에 반영하지 않음). */
export type DemandResult = { responses: number; experienced: number; yes: number; maybe: number; no: number; score: number | null };

/** 소유자가 보는 응답 링크 상태 */
export type SurveyView = {
  id: string;
  closed: boolean;
  candidateIds: string[];
  respondents: number;
  results: Record<string, DemandResult>;
  comments: string[];
};

/** 응답자가 보는 화면. 사용자의 프로필·점수·의견은 담지 않는다. */
export type PublicSurvey = {
  id: string;
  closed: boolean;
  alreadyResponded: boolean;
  candidates: { id: string; title: string; problem: string; target: string }[];
};

export type ResponseBody = { answers: Record<string, DemandAnswer>; comment?: string };

export type ProjectView = Project & { candidates: Candidate[]; survey: SurveyView | null };

/** 첫 화면 "이어서 하기"에 보여줄 기록 하나 */
export type ProjectSummary = { id: string; step: ProjectStep; title: string; respondents: number };

/** 요즘 관심이 많은 분야. week는 그 주 월요일(YYYY-MM-DD). */
export type WeeklyTopics = { week: string; topics: { name: string; url: string }[] };
