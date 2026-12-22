import { randomUUID } from 'node:crypto';
import { DEFAULT_WEIGHTS, type Candidate, type Project, type ProjectView } from '@idea/shared';

import type { Queryable } from './db';

type CandidateDraft = { title: string; problem: string; target: string };

const now = () => new Date().toISOString();
/** JSONB 컬럼에 넣을 값. 드라이버가 문자열을 JSONB로 바꿔 저장하고, 읽을 때는 객체로 돌려준다. */
const json = (v: unknown) => (v == null ? null : JSON.stringify(v));

type ProjectRow = {
  id: string; step: Project['step']; profile_json: Project['profile']; weights_json: Project['weights'];
  final_candidate_id: string | null; brief_json: Project['brief']; created_at: string; updated_at: string;
};
type CandidateRow = {
  id: string; project_id: string; title: string; problem: string; target: string;
  interested: boolean; shortlisted: boolean; scores_json: Candidate['scores']; research_json: Candidate['research'];
};

function toProject(r: ProjectRow): Project {
  return {
    id: r.id,
    step: r.step,
    profile: r.profile_json,
    weights: r.weights_json,
    finalCandidateId: r.final_candidate_id,
    brief: r.brief_json,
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
  const [row] = await q.query<ProjectRow>('SELECT * FROM projects WHERE id = $1 AND session_id = $2', [id, sessionId]);
  if (!row) return null;
  return { ...toProject(row), candidates: await listCandidates(q, id) };
}

const projectColumns = {
  step: 'step',
  profile: 'profile_json',
  weights: 'weights_json',
  finalCandidateId: 'final_candidate_id',
  brief: 'brief_json',
} as const;

export async function updateProject(
  q: Queryable,
  id: string,
  patch: Partial<Pick<Project, 'step' | 'profile' | 'weights' | 'finalCandidateId' | 'brief'>>,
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
export async function replaceCandidates(q: Queryable, projectId: string, drafts: CandidateDraft[]): Promise<Candidate[]> {
  await q.query('DELETE FROM candidates WHERE project_id = $1', [projectId]);
  for (const [i, d] of drafts.entries()) {
    await q.query(
      'INSERT INTO candidates (id, project_id, position, title, problem, target) VALUES ($1, $2, $3, $4, $5, $6)',
      [randomUUID(), projectId, i, d.title, d.problem, d.target],
    );
  }
  return listCandidates(q, projectId);
}

export async function updateCandidate(
  q: Queryable,
  id: string,
  patch: Partial<Pick<Candidate, 'interested' | 'shortlisted' | 'scores' | 'research'>>,
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  const set = (col: string, v: unknown) => { values.push(v); sets.push(`${col} = $${values.length}`); };
  if ('interested' in patch) set('interested', !!patch.interested);
  if ('shortlisted' in patch) set('shortlisted', !!patch.shortlisted);
  if ('scores' in patch) set('scores_json', json(patch.scores));
  if ('research' in patch) set('research_json', json(patch.research));
  if (sets.length === 0) return;
  values.push(id);
  await q.query(`UPDATE candidates SET ${sets.join(', ')} WHERE id = $${values.length}`, values);
}

export async function getCandidateOwner(q: Queryable, candidateId: string): Promise<{ projectId: string; sessionId: string } | null> {
  const [row] = await q.query<{ project_id: string; session_id: string }>(
    'SELECT c.project_id, p.session_id FROM candidates c JOIN projects p ON p.id = c.project_id WHERE c.id = $1',
    [candidateId],
  );
  return row ? { projectId: row.project_id, sessionId: row.session_id } : null;
}
