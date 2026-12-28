import { randomUUID } from 'node:crypto';
import { DEFAULT_WEIGHTS, type Candidate, type DemandAnswer, type PastBrief, type Project, type ProjectSummary, type ProjectView, type SurveyView } from '@idea/shared';

import type { Queryable } from './db';
import { computeDemand } from '../flow/demand';

type CandidateDraft = Pick<Candidate, 'title' | 'problem' | 'target' | 'checks' | 'twist' | 'how'>;

const now = () => new Date().toISOString();
/** JSONB 컬럼에 넣을 값. 드라이버가 문자열을 JSONB로 바꿔 저장하고, 읽을 때는 객체로 돌려준다. */
const json = (v: unknown) => (v == null ? null : JSON.stringify(v));

type ProjectRow = {
  id: string; step: Project['step']; profile_json: Project['profile']; weights_json: Project['weights'];
  final_candidate_id: string | null; brief_json: Project['brief']; decision_json: Project['decision']; reasons_json: Project['reasons']; created_at: string; updated_at: string;
};
type CandidateRow = {
  id: string; project_id: string; title: string; problem: string; target: string;
  interested: boolean; shortlisted: boolean; scores_json: Candidate['scores']; research_json: Candidate['research'];
  refinement_json: Candidate['refinement']; variants_json: Candidate['variants']; checks_json: string[] | null; twist: string | null; how: string | null;
};

function toProject(r: ProjectRow): Project {
  return {
    id: r.id,
    step: r.step,
    profile: r.profile_json,
    reasons: r.reasons_json,
    weights: r.weights_json,
    finalCandidateId: r.final_candidate_id,
    brief: r.brief_json,
    decision: r.final_candidate_id ? r.decision_json : null, // 선택을 비우면 그때의 기록도 뜻이 없다
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toCandidate(r: CandidateRow): Candidate {
  return {
    id: r.id,
    projectId: r.project_id,
    title: r.title,
    problem: r.problem,
    target: r.target,
    interested: r.interested,
    shortlisted: r.shortlisted,
    scores: r.scores_json,
    research: r.research_json,
    refinement: r.refinement_json,
    variants: r.variants_json,
    checks: r.checks_json,
    twist: r.twist,
    how: r.how,
  };
}

const listCandidates = async (q: Queryable, projectId: string) =>
  (await q.query<CandidateRow>('SELECT * FROM candidates WHERE project_id = $1 ORDER BY position', [projectId])).map(toCandidate);

export async function createSession(q: Queryable): Promise<string> {
  const id = randomUUID();
  await q.query('INSERT INTO sessions (id, created_at) VALUES ($1, $2)', [id, now()]);
  return id;
}

export async function sessionExists(q: Queryable, id: string): Promise<boolean> {
  return (await q.query('SELECT 1 FROM sessions WHERE id = $1', [id])).length > 0;
}

export async function createProject(q: Queryable, sessionId: string): Promise<Project> {
  const id = randomUUID();
  const t = now();
  const [row] = await q.query<ProjectRow>(
    `INSERT INTO projects (id, session_id, step, weights_json, created_at, updated_at)
     VALUES ($1, $2, 'profile', $3, $4, $5) RETURNING *`,
    [id, sessionId, json(DEFAULT_WEIGHTS), t, t],
  );
  return toProject(row);
}

export async function getProject(q: Queryable, id: string, sessionId: string): Promise<ProjectView | null> {
  // 거의 모든 요청이 거치는 길이라, 서로 기다릴 필요 없는 조회는 동시에 한다(DB까지 한 번 다녀오는 데 약 0.15초).
  const [[row], candidates, survey] = await Promise.all([
    q.query<ProjectRow>('SELECT * FROM projects WHERE id = $1 AND session_id = $2', [id, sessionId]),
    listCandidates(q, id),
    getSurveyByProject(q, id).then(s => s && toSurveyView(q, s)),
  ]);
  return row ? { ...toProject(row), candidates, survey } : null;
}

/**
 * 이 세션에서 하던 기록을 최근 것부터 돌려준다. 질문에 답하지 않고 나간 빈 기록은 뺀다.
 * 이름은 최종 아이디어 제목이고, 아직 고르지 않았으면 처음 적은 답이다.
 */
export async function listProjects(q: Queryable, sessionId: string): Promise<ProjectSummary[]> {
  const rows = await q.query<{ id: string; step: Project['step']; profile_json: NonNullable<Project['profile']>; final_title: string | null; respondents: number }>(
    `SELECT p.id, p.step, p.profile_json, c.title AS final_title,
            (SELECT count(*)::int FROM responses r JOIN surveys s ON s.id = r.survey_id WHERE s.project_id = p.id) AS respondents
     FROM projects p LEFT JOIN candidates c ON c.id = p.final_candidate_id
     WHERE p.session_id = $1 AND p.profile_json IS NOT NULL
     ORDER BY p.updated_at DESC LIMIT 20`,
    [sessionId],
  );
  return rows.map(r => ({
    id: r.id,
    step: r.step,
    title: r.final_title ?? [r.profile_json.wish ?? '', ...Object.values(r.profile_json.answers)].find(a => a.trim() !== '')?.slice(0, 60) ?? '',
    respondents: r.respondents,
  }));
}

const projectColumns = {
  step: 'step',
  profile: 'profile_json',
  reasons: 'reasons_json',
  weights: 'weights_json',
  finalCandidateId: 'final_candidate_id',
  brief: 'brief_json',
  decision: 'decision_json',
} as const;

export async function updateProject(
  q: Queryable,
  id: string,
  patch: Partial<Pick<Project, 'step' | 'profile' | 'reasons' | 'weights' | 'finalCandidateId' | 'brief' | 'decision'>>,
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  const param = (v: unknown) => { values.push(v); return `$${values.length}`; };
  for (const [key, col] of Object.entries(projectColumns) as [keyof typeof projectColumns, string][]) {
    if (!(key in patch)) continue;
    const v = patch[key];
    sets.push(`${col} = ${param(key === 'step' || key === 'finalCandidateId' ? (v ?? null) : json(v))}`);
  }
  sets.push(`updated_at = ${param(now())}`);
  await q.query(`UPDATE projects SET ${sets.join(', ')} WHERE id = ${param(id)}`, values);
}

/** 후보를 통째로 바꾼다. 지우기와 넣기를 함께 묶으려면 호출하는 쪽에서 트랜잭션으로 감싼다. */
/** keep에 있는 후보는 내용과 조사 결과를 그대로 두고 맨 앞으로 옮긴다. 나머지는 새 후보로 바꾼다. */
export async function replaceCandidates(q: Queryable, projectId: string, drafts: CandidateDraft[], keep: string[] = []): Promise<Candidate[]> {
  await q.query('DELETE FROM candidates WHERE project_id = $1 AND NOT (id = ANY($2::text[]))', [projectId, keep]);
  for (const [i, id] of keep.entries()) await q.query('UPDATE candidates SET position = $1 WHERE id = $2', [i, id]);
  for (const [i, d] of drafts.entries()) {
    await q.query(
      'INSERT INTO candidates (id, project_id, position, title, problem, target, checks_json, twist, how) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
      [randomUUID(), projectId, keep.length + i, d.title, d.problem, d.target, json(d.checks ?? []), d.twist ?? null, d.how ?? null],
    );
  }
  return listCandidates(q, projectId);
}

export async function updateCandidate(
  q: Queryable,
  id: string,
  patch: Partial<Pick<Candidate, 'title' | 'problem' | 'target' | 'twist' | 'how' | 'interested' | 'shortlisted' | 'scores' | 'research' | 'refinement' | 'variants'>>,
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  const set = (col: string, v: unknown) => { values.push(v); sets.push(`${col} = $${values.length}`); };
  for (const key of ['title', 'problem', 'target'] as const) if (patch[key] !== undefined) set(key, patch[key]);
  if ('twist' in patch) set('twist', patch.twist ?? null);
  if ('how' in patch) set('how', patch.how ?? null);
  if ('interested' in patch) set('interested', !!patch.interested);
  if ('shortlisted' in patch) set('shortlisted', !!patch.shortlisted);
  if ('scores' in patch) set('scores_json', json(patch.scores));
  if ('research' in patch) set('research_json', json(patch.research));
  if ('refinement' in patch) set('refinement_json', json(patch.refinement));
  if ('variants' in patch) set('variants_json', json(patch.variants));
  if (sets.length === 0) return;
  values.push(id);
  await q.query(`UPDATE candidates SET ${sets.join(', ')} WHERE id = $${values.length}`, values);
}

/** 후보 내용이 바뀌면 이전 순위로 정한 상위 표시는 맞지 않는다. */
export async function clearShortlist(q: Queryable, projectId: string): Promise<void> {
  await q.query('UPDATE candidates SET shortlisted = false WHERE project_id = $1', [projectId]);
}

export async function getCandidateOwner(q: Queryable, candidateId: string): Promise<{ projectId: string; sessionId: string } | null> {
  const [row] = await q.query<{ project_id: string; session_id: string }>(
    'SELECT c.project_id, p.session_id FROM candidates c JOIN projects p ON p.id = c.project_id WHERE c.id = $1',
    [candidateId],
  );
  return row ? { projectId: row.project_id, sessionId: row.session_id } : null;
}

// ---- 수요 검증 링크 ----

export type SurveyRow = { id: string; project_id: string; candidate_ids: string[]; closed: boolean; created_at: string };
type ResponseRow = { answers: Record<string, DemandAnswer>; comment: string | null };

export async function createSurvey(q: Queryable, projectId: string, candidateIds: string[]): Promise<string> {
  const id = randomUUID();
  await q.query('INSERT INTO surveys (id, project_id, candidate_ids, created_at) VALUES ($1, $2, $3, $4)', [id, projectId, json(candidateIds), now()]);
  return id;
}

export async function getSurveyByProject(q: Queryable, projectId: string): Promise<SurveyRow | null> {
  return (await q.query<SurveyRow>('SELECT * FROM surveys WHERE project_id = $1', [projectId]))[0] ?? null;
}

export async function getSurvey(q: Queryable, surveyId: string): Promise<SurveyRow | null> {
  return (await q.query<SurveyRow>('SELECT * FROM surveys WHERE id = $1', [surveyId]))[0] ?? null;
}

/** 응답은 외래 키 CASCADE로 함께 지워진다. */
export async function deleteSurvey(q: Queryable, projectId: string): Promise<void> {
  await q.query('DELETE FROM surveys WHERE project_id = $1', [projectId]);
}

export async function closeSurvey(q: Queryable, surveyId: string): Promise<void> {
  await q.query('UPDATE surveys SET closed = true WHERE id = $1', [surveyId]);
}

export async function addResponse(q: Queryable, surveyId: string, answers: Record<string, DemandAnswer>, comment: string | null): Promise<void> {
  await q.query('INSERT INTO responses (id, survey_id, answers, comment, created_at) VALUES ($1, $2, $3, $4, $5)', [randomUUID(), surveyId, json(answers), comment, now()]);
}

/** 최신 응답이 앞에 온다. */
export async function listResponses(q: Queryable, surveyId: string): Promise<ResponseRow[]> {
  return q.query<ResponseRow>('SELECT answers, comment FROM responses WHERE survey_id = $1 ORDER BY seq DESC', [surveyId]);
}

/** 응답을 후보별로 집계한다. 저장하지 않고 볼 때마다 계산하므로 늦게 들어온 응답도 바로 반영된다. */
async function toSurveyView(q: Queryable, survey: SurveyRow): Promise<SurveyView> {
  const responses = await listResponses(q, survey.id);
  const results = Object.fromEntries(survey.candidate_ids.map(cid => [
    cid,
    computeDemand(responses.map(r => r.answers[cid]).filter((a): a is DemandAnswer => a !== undefined)),
  ]));
  return {
    id: survey.id,
    closed: survey.closed,
    candidateIds: survey.candidate_ids,
    respondents: responses.length,
    results,
    comments: responses.map(r => r.comment).filter((c): c is string => !!c),
  };
}

/** 보관하는 이전 기획서 수. 넘으면 오래된 것부터 지운다. */
const MAX_PAST_BRIEFS = 10;

/** 지금 기획서를 이전 기획서로 옮겨 적는다. 기획서를 비우거나 새로 만들기 직전에, 같은 트랜잭션에서 부른다. */
export async function archiveBrief(q: Queryable, project: ProjectView): Promise<void> {
  if (!project.brief) return;
  const chosen = project.candidates.find(c => c.id === project.finalCandidateId);
  const content = {
    brief: project.brief,
    decision: project.decision ?? null,
    refinement: chosen?.refinement ?? null,
    checks: chosen?.refinement?.checks ?? chosen?.checks ?? [],
  };
  await q.query('INSERT INTO past_briefs (id, project_id, content, created_at) VALUES ($1, $2, $3, $4)', [randomUUID(), project.id, json(content), new Date().toISOString()]);
  await q.query(
    'DELETE FROM past_briefs WHERE project_id = $1 AND id NOT IN (SELECT id FROM past_briefs WHERE project_id = $1 ORDER BY seq DESC LIMIT $2)',
    [project.id, MAX_PAST_BRIEFS],
  );
}

/** 최근에 바뀐 것부터. */
export async function listPastBriefs(q: Queryable, projectId: string): Promise<PastBrief[]> {
  const rows = await q.query<{ id: string; created_at: string; content: Omit<PastBrief, 'id' | 'createdAt'> }>(
    'SELECT id, created_at, content FROM past_briefs WHERE project_id = $1 ORDER BY seq DESC', [projectId],
  );
  return rows.map(r => ({ id: r.id, createdAt: r.created_at, ...r.content }));
}
