export type CriterionKey = 'feasibility' | 'differentiation' | 'interest';
export type CriterionScores = Record<CriterionKey, number>; // 1–5 정수
export type Weights = Record<CriterionKey, number>; // 0–5 정수
export type QuestionKey = 'recentHassle' | 'appRegret' | 'repeatInefficiency' | 'interests';

export type Constraints = {
  periodWeeks: number;
  budgetKrw: number;
  skills: string[];
  skillLevel: 'beginner' | 'intermediate' | 'advanced';
};

export type Profile = {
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

export type ValidationStatus = 'not_conducted';

export type Brief = {
  title: string;
  problem: string;
  target: string;
  differentiation: string;
  scope: string[];
  schedule: { week: number; task: string }[];
  evidence: { competitors: Competitor[]; validationStatus: ValidationStatus };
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

export type ProjectView = Project & { candidates: Candidate[] };
