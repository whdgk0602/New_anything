import { randomUUID } from 'node:crypto';
import { DEFAULT_WEIGHTS, type Candidate, type Project, type ProjectView } from '@idea/shared';

import { inTransaction, type DB } from './db';
import type { SQLInputValue } from 'node:sqlite';

type SQLValue = SQLInputValue;
type CandidateDraft = { title: string; problem: string; target: string };

const now = () => new Date().toISOString();
const parse = <T>(json: string | null): T | null => (json == null ? null : (JSON.parse(json) as T));
const json = (v: unknown) => (v == null ? null : JSON.stringify(v));

type ProjectRow = {
  id: string; step: Project['step']; profile_json: string | null; weights_json: string;
  final_candidate_id: string | null; brief_json: string | null; created_at: string; updated_at: string;
};
type CandidateRow = {
  id: string; project_id: string; title: string; problem: string; target: string;
  interested: number; shortlisted: number; scores_json: string | null; research_json: string | null;
};

function toProject(r: ProjectRow): Project {
  return {
    id: r.id,
    step: r.step,
    profile: parse(r.profile_json),
    weights: JSON.parse(r.weights_json),
    finalCandidateId: r.final_candidate_id,
    brief: parse(r.brief_json),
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
    interested: r.interested === 1,
    shortlisted: r.shortlisted === 1,
    scores: parse(r.scores_json),
    research: parse(r.research_json),
  };
}

export function createSession(db: DB): string {
  const id = randomUUID();
  db.prepare('INSERT INTO sessions (id, created_at) VALUES (?, ?)').run(id, now());
  return id;
}

export function sessionExists(db: DB, id: string): boolean {
  return db.prepare('SELECT 1 FROM sessions WHERE id = ?').get(id) !== undefined;
}

export function createProject(db: DB, sessionId: string): Project {
  const id = randomUUID();
  const t = now();
  db.prepare(
    `INSERT INTO projects (id, session_id, step, weights_json, created_at, updated_at)
     VALUES (?, ?, 'profile', ?, ?, ?)`,
  ).run(id, sessionId, JSON.stringify(DEFAULT_WEIGHTS), t, t);
  return toProject(db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow);
}

export function getProject(db: DB, id: string, sessionId: string): ProjectView | null {
  const row = db.prepare('SELECT * FROM projects WHERE id = ? AND session_id = ?').get(id, sessionId) as ProjectRow | undefined;
  if (!row) return null;
  const candidates = (db.prepare('SELECT * FROM candidates WHERE project_id = ? ORDER BY position').all(id) as CandidateRow[]).map(toCandidate);
  return { ...toProject(row), candidates };
}

const projectColumns = {
  step: 'step',
  profile: 'profile_json',
  weights: 'weights_json',
  finalCandidateId: 'final_candidate_id',
  brief: 'brief_json',
} as const;

export function updateProject(
  db: DB,
  id: string,
  patch: Partial<Pick<Project, 'step' | 'profile' | 'weights' | 'finalCandidateId' | 'brief'>>,
): void {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, col] of Object.entries(projectColumns) as [keyof typeof projectColumns, string][]) {
    if (!(key in patch)) continue;
    const v = patch[key];
    sets.push(`${col} = ?`);
    values.push(key === 'step' || key === 'finalCandidateId' ? (v ?? null) : json(v));
  }
  sets.push('updated_at = ?');
  values.push(now(), id);
  db.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`).run(...(values as SQLValue[]));
}

export function replaceCandidates(db: DB, projectId: string, drafts: CandidateDraft[]): Candidate[] {
  const insert = db.prepare(
    'INSERT INTO candidates (id, project_id, position, title, problem, target) VALUES (?, ?, ?, ?, ?, ?)',
  );
  inTransaction(db, () => {
    db.prepare('DELETE FROM candidates WHERE project_id = ?').run(projectId);
    drafts.forEach((d, i) => insert.run(randomUUID(), projectId, i, d.title, d.problem, d.target));
  });
  return (db.prepare('SELECT * FROM candidates WHERE project_id = ? ORDER BY position').all(projectId) as CandidateRow[]).map(toCandidate);
}

export function updateCandidate(
  db: DB,
  id: string,
  patch: Partial<Pick<Candidate, 'interested' | 'shortlisted' | 'scores' | 'research'>>,
): void {
  const sets: string[] = [];
  const values: unknown[] = [];
  if ('interested' in patch) { sets.push('interested = ?'); values.push(patch.interested ? 1 : 0); }
  if ('shortlisted' in patch) { sets.push('shortlisted = ?'); values.push(patch.shortlisted ? 1 : 0); }
  if ('scores' in patch) { sets.push('scores_json = ?'); values.push(json(patch.scores)); }
  if ('research' in patch) { sets.push('research_json = ?'); values.push(json(patch.research)); }
  if (sets.length === 0) return;
  values.push(id);
  db.prepare(`UPDATE candidates SET ${sets.join(', ')} WHERE id = ?`).run(...(values as SQLValue[]));
}

export function getCandidateOwner(db: DB, candidateId: string): { projectId: string; sessionId: string } | null {
  const row = db
    .prepare('SELECT c.project_id AS projectId, p.session_id AS sessionId FROM candidates c JOIN projects p ON p.id = c.project_id WHERE c.id = ?')
    .get(candidateId) as { projectId: string; sessionId: string } | undefined;
  return row ? { projectId: row.projectId, sessionId: row.sessionId } : null;
}
