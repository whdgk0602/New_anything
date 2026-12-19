import { Router, type Request } from 'express';
import { z } from 'zod';
import { COPY, type ProjectView } from '@idea/shared';
import { createProject, getCandidateOwner, getProject, replaceCandidates, updateCandidate, updateProject } from '../db/repo';
import { ApiError } from '../errors';
import { inTransaction, type DB } from '../db/db';
import type { LlmClient } from '../llm/client';
import type { SearchProvider } from '../search/client';
import { generateCandidates, profileSchema } from '../flow/candidates';
import { researchCandidate } from '../flow/research';
import { pickShortlist, rankCandidates, scoresBodySchema } from '../flow/scoring';
import { briefDraftSchema, generateBrief } from '../flow/brief';

export type Deps = { db: DB; llm: LlmClient; search: SearchProvider };

const notFound = () => new ApiError(404, 'PROJECT_NOT_FOUND', COPY.projectNotFound);

/** 요청 body를 검증한다. 실패하면 첫 번째 오류 문구로 400을 던진다. */
function parseBody<T>(schema: z.ZodType<T>, body: unknown, code: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new ApiError(400, code, result.error.issues[0]?.message ?? '입력값을 확인해 주세요.');
  return result.data;
}

const interestedSchema = z.object({ interested: z.boolean({ message: '관심 표시 값이 올바르지 않아요.' }) });
const finalSchema = z.object({ candidateId: z.string() });
const INVALID_SCORES = () => new ApiError(400, 'INVALID_SCORES', '모든 후보에 1~5점을 매겨 주세요.');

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
    inTransaction(db, () => {
      replaceCandidates(db, project.id, drafts);
      updateProject(db, project.id, { step: 'candidates', finalCandidateId: null, brief: null });
    });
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

  router.put('/projects/:id/scores', (req, res) => {
    const project = loadProject(req);
    const interested = project.candidates.filter(c => c.interested);
    if (interested.length === 0 || interested.some(c => c.research === null)) {
      throw new ApiError(400, 'RESEARCH_REQUIRED', '먼저 비슷한 서비스를 찾아 주세요.');
    }
    const parsed = scoresBodySchema.safeParse(req.body);
    if (!parsed.success) throw INVALID_SCORES();
    const { weights, scores } = parsed.data;

    // 점수를 받은 후보 집합이 관심 후보 집합과 정확히 같아야 한다.
    const ids = new Set(interested.map(c => c.id));
    const keys = Object.keys(scores);
    if (keys.length !== ids.size || keys.some(k => !ids.has(k))) throw INVALID_SCORES();

    const ranking = rankCandidates(interested.map(c => ({ id: c.id, scores: scores[c.id] })), weights);
    const shortlist = new Set(pickShortlist(ranking));
    inTransaction(db, () => {
      for (const c of project.candidates) {
        updateCandidate(db, c.id, { scores: ids.has(c.id) ? scores[c.id] : null, shortlisted: shortlist.has(c.id) });
      }
      // 점수가 바뀌면 이전 최종 선택과 기획서는 근거가 달라지므로 비운다.
      updateProject(db, project.id, { weights, step: 'scoring', finalCandidateId: null, brief: null });
    });
    res.json({ ...view(req, project.id), ranking });
  });

  router.post('/projects/:id/final', (req, res) => {
    const project = loadProject(req);
    const { candidateId } = parseBody(finalSchema, req.body, 'INVALID_BODY');
    const candidate = project.candidates.find(c => c.id === candidateId);
    if (!candidate?.shortlisted) throw new ApiError(400, 'NOT_SHORTLISTED', '상위 후보 중에서 골라 주세요.');
    updateProject(db, project.id, { finalCandidateId: candidateId, step: 'brief' });
    res.json(view(req, project.id));
  });

  router.post('/projects/:id/brief/generate', async (req, res) => {
    const project = loadProject(req);
    if (!project.finalCandidateId) throw new ApiError(400, 'FINAL_REQUIRED', '먼저 아이디어 1개를 골라 주세요.');
    const brief = await generateBrief(project, llm);
    updateProject(db, project.id, { brief });
    res.json(view(req, project.id));
  });

  router.put('/projects/:id/brief', (req, res) => {
    const project = loadProject(req);
    if (!project.brief) throw new ApiError(400, 'BRIEF_REQUIRED', '먼저 기획서를 만들어 주세요.');
    // 본문만 받는다. 제목과 근거(경쟁 서비스, 검증 상태)는 서버에 저장된 값을 유지한다.
    const draft = parseBody(briefDraftSchema, req.body, 'INVALID_BRIEF');
    updateProject(db, project.id, { brief: { ...project.brief, ...draft } });
    res.json(view(req, project.id));
  });

  return router;
}
