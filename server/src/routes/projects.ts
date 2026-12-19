import { Router, type Request } from 'express';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { COPY, type ProjectView } from '@idea/shared';
import { createProject, getCandidateOwner, getProject, replaceCandidates, updateCandidate, updateProject } from '../db/repo';
import { ApiError } from '../errors';
import type { LlmClient } from '../llm/client';
import type { SearchProvider } from '../search/client';
import { generateCandidates, profileSchema } from '../flow/candidates';
import { researchCandidate } from '../flow/research';

export type Deps = { db: Database.Database; llm: LlmClient; search: SearchProvider };

const notFound = () => new ApiError(404, 'PROJECT_NOT_FOUND', COPY.projectNotFound);

/** 요청 body를 검증한다. 실패하면 첫 번째 오류 문구로 400을 던진다. */
function parseBody<T>(schema: z.ZodType<T>, body: unknown, code: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new ApiError(400, code, result.error.issues[0]?.message ?? '입력값을 확인해 주세요.');
  return result.data;
}

const interestedSchema = z.object({ interested: z.boolean({ message: '관심 표시 값이 올바르지 않아요.' }) });

export function projectRoutes(deps: Deps): Router {
  const { db, llm, search } = deps;
  const router = Router();

  const view = (req: Request, id: string): ProjectView => {
    const project = getProject(db, id, req.sessionId);
    if (!project) throw notFound();
    return project;
  };
  const loadProject = (req: Request): ProjectView => view(req, String(req.params.id));

  router.post('/projects', (req, res) => {
    const project = createProject(db, req.sessionId);
    res.status(201).json(view(req, project.id));
  });

  router.get('/projects/:id', (req, res) => {
    res.json(loadProject(req));
  });

  router.put('/projects/:id/profile', (req, res) => {
    const project = loadProject(req);
    const profile = parseBody(profileSchema, req.body, 'INVALID_PROFILE');
    updateProject(db, project.id, { profile, step: 'candidates' });
    res.json(view(req, project.id));
  });

  router.post('/projects/:id/candidates/generate', async (req, res) => {
    const project = loadProject(req);
    if (!project.profile) throw new ApiError(400, 'PROFILE_REQUIRED', '먼저 질문에 답해 주세요.');
    const drafts = await generateCandidates(project.profile, llm); // 실패하면 여기서 끝나서 아무것도 바뀌지 않는다
    db.transaction(() => {
      replaceCandidates(db, project.id, drafts);
      updateProject(db, project.id, { step: 'candidates', finalCandidateId: null, brief: null });
    })();
    res.json(view(req, project.id));
  });

  router.patch('/candidates/:candidateId', (req, res) => {
    const owner = getCandidateOwner(db, String(req.params.candidateId));
    if (!owner || owner.sessionId !== req.sessionId) throw notFound();
    const { interested } = parseBody(interestedSchema, req.body, 'INVALID_BODY');
    updateCandidate(db, String(req.params.candidateId), { interested });
    res.json(view(req, owner.projectId));
  });

  router.post('/projects/:id/research', async (req, res) => {
    const project = loadProject(req);
    const interested = project.candidates.filter(c => c.interested);
    if (interested.length < 3 || interested.length > 5) {
      throw new ApiError(400, 'SELECT_3_TO_5', '관심 있는 후보를 3~5개 골라 주세요.');
    }
    // 한 후보씩 조사하고 바로 저장한다. 중간에 실패해도 앞선 결과는 남고, 다시 누르면 남은 후보만 조사한다.
    for (const candidate of interested.filter(c => c.research === null)) {
      const research = await researchCandidate(candidate, { llm, search });
      updateCandidate(db, candidate.id, { research });
    }
    updateProject(db, project.id, { step: 'research' });
    res.json(view(req, project.id));
  });

  return router;
}
