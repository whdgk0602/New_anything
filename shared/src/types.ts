export type CriterionKey = 'feasibility' | 'differentiation' | 'interest';
export type CriterionScores = Record<CriterionKey, number>; // 1–5 정수
/** 가중치 기준: 사용자가 점수를 매기는 세 기준 + 응답으로 계산하는 수요 */
export type WeightKey = CriterionKey | 'demand';
export type Weights = Record<WeightKey, number>; // 0–5 정수
export type QuestionKey = 'recentHassle' | 'appRegret' | 'repeatInefficiency' | 'interests';

export type Constraints = {
  periodWeeks: number;
  budgetKrw: number;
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

export type Competitor = { name: string; url: string; summary: string };
export type Research = { competitors: Competitor[]; differentiation: string; searchedAt: string };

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
};

export type ValidationStatus = 'not_conducted' | 'conducted';

export type Brief = {
  title: string;
  problem: string;
  target: string;
  differentiation: string;
  scope: string[];
  schedule: { week: number; task: string }[];
  evidence: {
    competitors: Competitor[];
    validationStatus: ValidationStatus;
    /** 실시했을 때만. 저장하지 않고 화면을 열 때 최신 응답으로 채운다. */
    validation?: DemandResult & { comments: string[] };
  };
};

export type ProjectStep = 'profile' | 'candidates' | 'research' | 'scoring' | 'brief';

export type Project = {
  id: string;
  step: ProjectStep;
  profile: Profile | null;
  weights: Weights;
  finalCandidateId: string | null;
  brief: Brief | null;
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
