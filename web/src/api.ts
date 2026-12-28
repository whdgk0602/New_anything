import type { WeeklyTopics, Brief, ChosenReason, CriterionScores, Profile, PastBrief, ProjectSummary, ProjectView, PublicSurvey, RefineKind, ResponseBody, Weights } from '@idea/shared';

/** 서버가 돌려준 오류. message는 화면에 그대로 보여줄 한국어 문구다. */
export class ApiFailure extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiFailure(0, 'NETWORK', '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiFailure(res.status, data?.code ?? 'UNKNOWN', data?.message ?? '알 수 없는 오류가 발생했어요.');
  }
  return data as T;
}

export type Ranking = { id: string; total: number }[];
export type BriefBody = Pick<Brief, 'problem' | 'target' | 'differentiation' | 'scope' | 'schedule' | 'later' | 'risks'> & { reason?: string };

export const createProject = () => request<ProjectView>('POST', '/projects');
export const listProjects = () => request<ProjectSummary[]>('GET', '/projects');
export const getProject = (id: string) => request<ProjectView>('GET', `/projects/${id}`);
export const getTopics = () => request<WeeklyTopics | null>('GET', '/topics');
export const logTopic = (id: string) => request<{ ok: true }>('POST', `/projects/${id}/topic`);
export const saveProfile = (id: string, profile: Profile) => request<ProjectView>('PUT', `/projects/${id}/profile`, profile);
/** 불편이 계속되는 이유의 가설을 받는다. */
export const generateReasons = (id: string) => request<ProjectView>('POST', `/projects/${id}/reasons/generate`);
/** reasons를 생략하면 전에 고른 이유로 다시 받는다. */
export const generateCandidates = (id: string, reasons?: ChosenReason[]) =>
  request<ProjectView>('POST', `/projects/${id}/candidates/generate`, reasons && { reasons });
export const setInterested = (candidateId: string, interested: boolean) =>
  request<ProjectView>('PATCH', `/candidates/${candidateId}`, { interested });
/** 관심 후보 중 아직 조사하지 않은 것을 한꺼번에 조사한다. */
export const runResearch = (id: string) => request<ProjectView>('POST', `/projects/${id}/research`);
// 다듬기
export const createVariants = (candidateId: string, body: { kind: RefineKind; withId?: string; note: string }) =>
  request<ProjectView>('POST', `/candidates/${candidateId}/variants`, body);
export const applyVariant = (candidateId: string, index: number) => request<ProjectView>('POST', `/candidates/${candidateId}/refine`, { index });
export const undoRefine = (candidateId: string) => request<ProjectView>('POST', `/candidates/${candidateId}/refine/undo`);

export const saveScores = (id: string, body: { weights: Weights; scores: Record<string, CriterionScores> }) =>
  request<ProjectView & { ranking: Ranking }>('PUT', `/projects/${id}/scores`, body);
export const chooseFinal = (id: string, candidateId: string, reason: string) => request<ProjectView>('POST', `/projects/${id}/final`, { candidateId, reason });
export const generateBrief = (id: string) => request<ProjectView>('POST', `/projects/${id}/brief/generate`);
export const getPastBriefs = (id: string) => request<PastBrief[]>('GET', `/projects/${id}/past-briefs`);
export const saveBrief = (id: string, body: BriefBody) => request<ProjectView>('PUT', `/projects/${id}/brief`, body);

// 수요 검증 링크
export const createSurvey = (id: string) => request<ProjectView>('POST', `/projects/${id}/survey`);
export const closeSurvey = (id: string) => request<ProjectView>('POST', `/projects/${id}/survey/close`);
export const getSurvey = (surveyId: string) => request<PublicSurvey>('GET', `/surveys/${surveyId}`);
export const submitResponse = (surveyId: string, body: ResponseBody) => request<{ ok: true }>('POST', `/surveys/${surveyId}/responses`, body);
