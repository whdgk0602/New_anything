import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import { COPY, type Candidate, type ProjectView } from '@idea/shared';
import { archiveBrief, clearShortlist, closeSurvey, createProject, createSurvey, deleteSurvey, getCandidateOwner, getProject, listPastBriefs, listProjects, replaceCandidates, updateCandidate, updateProject } from '../db/repo';
import { ApiError } from '../errors';
import type { DB } from '../db/db';
import type { LlmClient } from '../llm/client';
import type { SearchProvider } from '../search/client';
import { generateCandidates, profileSchema } from '../flow/candidates';
import { researchCandidates } from '../flow/research';
import { applyBodySchema, generateVariants, refineCandidate, variantsBodySchema } from '../flow/refine';
import { pickShortlist, rankCandidates, scoresBodySchema } from '../flow/scoring';
import { briefDraftSchema, generateBrief } from '../flow/brief';
import { makeDecision, reasonSchema } from '../flow/decision';
import { chosenSchema, filledAnswers, generateReasons } from '../flow/reasons';
import { createWeeklyTopics } from '../flow/topics';
import { track } from '../events';
import { ensureSession } from '../session';

export type Deps = { db: DB; llm: LlmClient; search: SearchProvider };

const notFound = () => new ApiError(404, 'PROJECT_NOT_FOUND', COPY.projectNotFound);

/**
 * 기획서 근거의 수요 검증 결과를 최신 응답으로 채운다. 저장된 기획서는 바꾸지 않는다.
 * 그래서 기획서를 만든 뒤 늦게 들어온 응답도 근거에 보이고, 이미 내린 최종 선택은 그대로다.
 */
function withValidation(project: ProjectView): ProjectView {
  const result = project.finalCandidateId ? project.survey?.results[project.finalCandidateId] : undefined;
  if (!project.brief || !result || result.responses === 0) return project;
  const validation = { ...result, comments: project.survey!.comments.slice(0, 3) };
  return { ...project, brief: { ...project.brief, evidence: { ...project.brief.evidence, validationStatus: 'conducted', validation } } };
}

/** 요청 body를 검증한다. 실패하면 첫 번째 오류 문구로 400을 던진다. */
function parseBody<T>(schema: z.ZodType<T>, body: unknown, code: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new ApiError(400, code, result.error.issues[0]?.message ?? '입력값을 확인해 주세요.');
  return result.data;
}

const interestedSchema = z.object({ interested: z.boolean({ message: '관심 표시 값이 올바르지 않아요.' }) });
const candidatesBodySchema = z.object({ reasons: chosenSchema.optional() });
const finalSchema = z.object({ candidateId: z.string(), reason: reasonSchema.default('') });
const briefBodySchema = briefDraftSchema.extend({ reason: reasonSchema.optional() });
const INVALID_SCORES = () => new ApiError(400, 'INVALID_SCORES', '모든 후보에 1~5점을 매겨 주세요.');

export function projectRoutes(deps: Deps, opts: { aiLimit: RequestHandler; secureCookies: boolean }): Router {
  const { aiLimit, secureCookies } = opts;
  const { db, llm, search } = deps;
  const router = Router();
  const weeklyTopics = createWeeklyTopics(deps);
  /** 조사가 진행 중인 프로젝트. 같은 프로젝트를 동시에 조사해 무료 한도를 두 번 쓰지 않게 막는다. */
  const researching = new Set<string>();

  const view = async (req: Request, id: string): Promise<ProjectView> => {
    const project = req.sessionId ? await getProject(db, id, req.sessionId) : null;
    if (!project) throw notFound();
    req.res!.locals.projectId = id; // 단계별 기록(track)이 쓴다
    return withValidation(project);
  };
  const loadProject = (req: Request): Promise<ProjectView> => view(req, String(req.params.id));

  router.post('/projects', async (req, res) => {
    const project = await createProject(db, await ensureSession(db, req, res, secureCookies));
    res.status(201).json(await view(req, project.id));
  });

  // 첫 화면의 "이어서 하기". 처음 온 사람에게는 세션을 만들지 않고 빈 목록을 준다.
  router.get('/projects', async (req, res) => {
    res.json(req.sessionId ? await listProjects(db, req.sessionId) : []);
  });

  router.get('/projects/:id', async (req, res) => {
    res.json(await loadProject(req));
  });

  router.get('/topics', async (_req, res) => {
    res.json(await weeklyTopics());
  });

  // 분야를 눌렀다는 사실만 남긴다(track). 테스트에서 이 칸이 도움이 됐는지 보려는 것이다.
  router.post('/projects/:id/topic', track(db, 'topic'), async (req, res) => {
    await loadProject(req);
    res.json({ ok: true });
  });

  router.put('/projects/:id/profile', track(db, 'profile'), async (req, res) => {
    const project = await loadProject(req);
    const profile = parseBody(profileSchema, req.body, 'INVALID_PROFILE');
    // 답변이 그대로면 받아 둔 이유를 지켜 AI 횟수를 아낀다(이유는 조건을 보지 않는다). 이미 후보가 있으면 새로 받기 전까지 단계를 되돌리지 않는다.
    const same = project.profile !== null && JSON.stringify(filledAnswers(project.profile)) === JSON.stringify(filledAnswers(profile));
    await updateProject(db, project.id, { profile, ...(!same && { reasons: null }), ...(project.candidates.length === 0 && { step: 'reasons' }) });
    res.json(await view(req, project.id));
  });

  // 불편이 계속되는 이유의 가설. 이미 받았으면 AI를 다시 부르지 않는다.
  router.post('/projects/:id/reasons/generate', track(db, 'reasons'), aiLimit, async (req, res) => {
    const project = await loadProject(req);
    if (!project.profile) throw new ApiError(400, 'PROFILE_REQUIRED', '먼저 질문에 답해 주세요.');
    if (!project.reasons) await updateProject(db, project.id, { reasons: { items: await generateReasons(project.profile, llm), chosen: [] } });
    res.json(await view(req, project.id));
  });

  router.post('/projects/:id/candidates/generate', track(db, 'candidates'), aiLimit, async (req, res) => {
    const project = await loadProject(req);
    if (!project.profile) throw new ApiError(400, 'PROFILE_REQUIRED', '먼저 질문에 답해 주세요.');
    // reasons를 보내지 않으면(후보 다시 받기) 전에 고른 이유를 그대로 쓴다.
    const chosen = parseBody(candidatesBodySchema, req.body ?? {}, 'INVALID_REASONS').reasons ?? project.reasons?.chosen ?? [];
    // 고른 후보는 남긴다. 합치기로 숨은 상대도 남겨야 되돌리기가 된다.
    const picked = project.candidates.filter(c => c.interested);
    const partners = new Set(picked.flatMap(c => c.refinement?.merged.map(m => m.id) ?? []));
    const kept = project.candidates.filter(c => c.interested || partners.has(c.id));
    const keepIds = kept.map(c => c.id);
    const titles = (cs: Candidate[]) => cs.map(c => c.title);
    const drafts = await generateCandidates(project.profile, chosen, llm, { shown: titles(project.candidates), kept: titles(kept) }); // 실패하면 여기서 끝나서 아무것도 바뀌지 않는다
    await db.transaction(async tx => {
      await replaceCandidates(tx, project.id, drafts, keepIds);
      // 응답 링크에 있던 후보가 하나라도 사라지면 응답이 맞지 않는다. 그때만 링크와 응답을 함께 지운다.
      if (!project.survey?.candidateIds.every(cid => keepIds.includes(cid))) await deleteSurvey(tx, project.id);
      // 최종 아이디어를 남겼으면 기획서도 그대로다.
      const finalKept = project.finalCandidateId !== null && keepIds.includes(project.finalCandidateId);
      if (!finalKept) await archiveBrief(tx, project);
      await updateProject(tx, project.id, { ...(!finalKept && { step: 'candidates', finalCandidateId: null, brief: null }), ...(project.reasons && { reasons: { ...project.reasons, chosen } }) });
    });
    res.json(await view(req, project.id));
  });

  router.patch('/candidates/:candidateId', async (req, res) => {
    const owner = await getCandidateOwner(db, String(req.params.candidateId));
    if (!owner || owner.sessionId !== req.sessionId) throw notFound();
    const { interested } = parseBody(interestedSchema, req.body, 'INVALID_BODY');
    await updateCandidate(db, String(req.params.candidateId), { interested });
    res.json(await view(req, owner.projectId));
  });

  router.post('/projects/:id/research', track(db, 'research'), aiLimit, async (req, res) => {
    const project = await loadProject(req);
    const interested = project.candidates.filter(c => c.interested);
    if (interested.length < 1 || interested.length > 5) {
      throw new ApiError(400, 'SELECT_1_TO_5', '관심 있는 후보를 1~5개 골라 주세요.');
    }
    // 아직 조사하지 않은 후보만 한꺼번에 조사한다.
    if (researching.has(project.id)) {
      throw new ApiError(409, 'RESEARCH_IN_PROGRESS', '이미 비슷한 서비스를 찾고 있어요. 잠시만 기다려 주세요.');
    }
    const pending = interested.filter(c => c.research === null);
    if (pending.length > 0) {
      researching.add(project.id);
      try {
        const results = await researchCandidates(pending, { llm, search });
        await Promise.all(pending.map((c, i) => updateCandidate(db, c.id, { research: results[i] })));
      } finally {
        researching.delete(project.id);
      }
    }
    await updateProject(db, project.id, { step: 'research' });
    res.json(await view(req, project.id));
  });

  // ---- 다듬기 ----

  /** 다듬을 수 있는 내 후보를 읽는다. 응답 링크가 있으면 응답자가 본 내용과 달라지므로 막는다. */
  async function loadRefinable(req: Request): Promise<{ project: ProjectView; candidate: Candidate }> {
    const cid = String(req.params.candidateId);
    const owner = await getCandidateOwner(db, cid);
    if (!owner || owner.sessionId !== req.sessionId) throw notFound();
    const project = await view(req, owner.projectId);
    const candidate = project.candidates.find(c => c.id === cid);
    if (!candidate) throw notFound();
    if (project.survey) throw new ApiError(409, 'SURVEY_LOCKED', '응답 링크를 만든 뒤에는 바꿀 수 없어요. 응답한 사람이 본 아이디어와 달라지기 때문이에요.');
    if (!candidate.interested || !candidate.research) throw new ApiError(400, 'RESEARCH_REQUIRED', '먼저 비슷한 서비스를 찾아 주세요.');
    return { project, candidate };
  }

  /** 합칠 상대. 고르고 조사한 다른 후보여야 한다. */
  function findPartner(project: ProjectView, candidate: Candidate, withId: string | null | undefined): Candidate {
    const interested = project.candidates.filter(c => c.interested);
    const partner = interested.find(c => c.id === withId && c.id !== candidate.id && c.research);
    if (!partner) throw new ApiError(400, 'PARTNER_REQUIRED', '합칠 후보를 다시 골라 주세요.');
    return partner;
  }

  router.post('/candidates/:candidateId/variants', track(db, 'variants'), aiLimit, async (req, res) => {
    const { project, candidate } = await loadRefinable(req);
    const { kind, withId, note } = parseBody(variantsBodySchema, req.body, 'INVALID_BODY');
    const partner = kind === 'merge' ? findPartner(project, candidate, withId) : null;
    const items = await generateVariants({ candidate, partner, kind, note, profile: project.profile }, llm);
    await updateCandidate(db, candidate.id, { variants: { kind, withId: partner?.id ?? null, items } });
    // 변형안을 받기만 할 때는 점수나 기획서를 건드리지 않는다. 뒤 단계에 있던 기록을 앞으로 돌리지도 않는다.
    if (project.step === 'research') await updateProject(db, project.id, { step: 'refine' });
    res.json(await view(req, project.id));
  });

  /** 후보 내용이 바뀌면 그 후보의 점수와, 이전 점수로 내린 최종 선택과 기획서를 비운다. */
  async function saveRefined(project: ProjectView, candidate: Candidate, patch: Parameters<typeof updateCandidate>[2], partners: { id: string; interested: boolean }[]) {
    await db.transaction(async tx => {
      await clearShortlist(tx, project.id);
      await updateCandidate(tx, candidate.id, { ...patch, variants: null, scores: null });
      for (const p of partners) await updateCandidate(tx, p.id, { interested: p.interested });
      await archiveBrief(tx, project);
      await updateProject(tx, project.id, { step: 'refine', finalCandidateId: null, brief: null });
    });
  }

  router.post('/candidates/:candidateId/refine', track(db, 'refine'), async (req, res) => {
    const { project, candidate } = await loadRefinable(req);
    const { index } = parseBody(applyBodySchema, req.body, 'INVALID_BODY');
    const { variants } = candidate;
    if (!variants?.items[index]) throw new ApiError(400, 'VARIANTS_REQUIRED', '먼저 변형안을 받아 주세요.');
    const partner = variants.kind === 'merge' ? findPartner(project, candidate, variants.withId) : null;
    await saveRefined(project, candidate, refineCandidate(candidate, partner, variants.kind, variants.items[index]), partner ? [{ id: partner.id, interested: false }] : []);
    res.json(await view(req, project.id));
  });

  router.post('/candidates/:candidateId/refine/undo', async (req, res) => {
    const { project, candidate } = await loadRefinable(req);
    if (!candidate.refinement) throw new ApiError(400, 'NOT_REFINED', '아직 바꾸지 않은 아이디어예요.');
    const { original, merged } = candidate.refinement;
    await saveRefined(project, candidate, { ...original, refinement: null }, merged.map(m => ({ id: m.id, interested: true })));
    res.json(await view(req, project.id));
  });

  // 수요 검증 링크: 조사가 끝난 관심 후보 전부로 만든다. 프로젝트마다 하나라 다시 불러도 같은 링크다.
  router.post('/projects/:id/survey', track(db, 'survey'), async (req, res) => {
    const project = await loadProject(req);
    if (!project.survey) {
      const interested = project.candidates.filter(c => c.interested);
      if (interested.length === 0 || interested.some(c => c.research === null)) {
        throw new ApiError(400, 'RESEARCH_REQUIRED', '먼저 비슷한 서비스를 찾아 주세요.');
      }
      await createSurvey(db, project.id, interested.map(c => c.id));
    }
    res.json(await view(req, project.id));
  });

  router.post('/projects/:id/survey/close', async (req, res) => {
    const project = await loadProject(req);
    if (!project.survey) throw new ApiError(400, 'SURVEY_REQUIRED', '먼저 응답 링크를 만들어 주세요.');
    await closeSurvey(db, project.survey.id);
    res.json(await view(req, project.id));
  });

  router.put('/projects/:id/scores', track(db, 'scores'), async (req, res) => {
    const project = await loadProject(req);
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

    // 수요: 링크에 있는 후보만, 응답 3명 이상일 때만 점수가 있다. 볼 때마다 최신 응답으로 계산한다.
    const demandOf = (cid: string) => project.survey?.results[cid]?.score ?? null;
    const ranking = rankCandidates(interested.map(c => ({ id: c.id, scores: scores[c.id], demand: demandOf(c.id) })), weights);
    const shortlist = new Set(pickShortlist(ranking));

    // 가중치와 점수가 저장된 것과 같으면 순위만 다시 보는 것이다. 최종 선택과 기획서를 지운다면 사용자가 고친 기획서가 사라진다.
    const same = (a: object, b: object) => (Object.keys(a) as (keyof typeof a)[]).every(k => a[k] === b[k]);
    const unchanged = same(weights, project.weights) && interested.every(c => c.scores !== null && same(scores[c.id], c.scores));
    if (unchanged) {
      // 입력은 그대로지만 그 사이 들어온 응답으로 순위가 바뀌었을 수 있다. 상위 표시만 고치고 최종 선택과 기획서는 지킨다.
      for (const c of project.candidates) {
        if (c.shortlisted !== shortlist.has(c.id)) await updateCandidate(db, c.id, { shortlisted: shortlist.has(c.id) });
      }
      res.json({ ...(await view(req, project.id)), ranking });
      return;
    }
    await db.transaction(async tx => {
      for (const c of project.candidates) {
        await updateCandidate(tx, c.id, { scores: ids.has(c.id) ? scores[c.id] : null, shortlisted: shortlist.has(c.id) });
      }
      // 점수가 바뀌면 이전 최종 선택과 기획서는 근거가 달라지므로 비운다.
      await archiveBrief(tx, project);
      await updateProject(tx, project.id, { weights, step: 'scoring', finalCandidateId: null, brief: null });
    });
    res.json({ ...(await view(req, project.id)), ranking });
  });

  router.post('/projects/:id/final', track(db, 'final'), async (req, res) => {
    const project = await loadProject(req);
    const { candidateId, reason } = parseBody(finalSchema, req.body, 'INVALID_BODY');
    const candidate = project.candidates.find(c => c.id === candidateId);
    // 고른 후보가 하나뿐이면 비교할 것이 없으므로 점수 없이 정할 수 있다.
    const interested = project.candidates.filter(c => c.interested);
    const only = interested.length === 1 && interested[0].id === candidateId && interested[0].research !== null;
    if (!candidate?.shortlisted && !only) throw new ApiError(400, 'NOT_SHORTLISTED', '상위 후보 중에서 골라 주세요.');
    // 다른 아이디어로 바꾸면 이전 기획서를 비운다. 남겨 두면 새 초안을 만들다 실패했을 때 옛 기획서가 새 선택의 것처럼 보인다.
    const changed = candidateId !== project.finalCandidateId;
    await db.transaction(async tx => {
      if (changed) await archiveBrief(tx, project);
      await updateProject(tx, project.id, { finalCandidateId: candidateId, step: 'brief', decision: makeDecision(project, candidateId, reason), ...(changed && { brief: null }) });
    });
    res.json(await view(req, project.id));
  });

  router.post('/projects/:id/brief/generate', track(db, 'brief'), aiLimit, async (req, res) => {
    const project = await loadProject(req);
    if (!project.finalCandidateId) throw new ApiError(400, 'FINAL_REQUIRED', '먼저 아이디어 1개를 골라 주세요.');
    const brief = await generateBrief(project, llm);
    await db.transaction(async tx => {
      await archiveBrief(tx, project); // 새 초안이 나온 뒤에만 옮긴다. AI가 실패하면 지금 기획서가 그대로 남는다
      await updateProject(tx, project.id, { brief });
    });
    res.json(await view(req, project.id));
  });

  router.get('/projects/:id/past-briefs', async (req, res) => {
    const project = await loadProject(req);
    res.json(await listPastBriefs(db, project.id));
  });

  router.put('/projects/:id/brief', async (req, res) => {
    const project = await loadProject(req);
    if (!project.brief) throw new ApiError(400, 'BRIEF_REQUIRED', '먼저 기획서를 만들어 주세요.');
    // 본문만 받는다. 제목과 근거(경쟁 서비스, 검증 상태)는 서버에 저장된 값을 유지한다.
    const { reason, ...draft } = parseBody(briefBodySchema, req.body, 'INVALID_BRIEF');
    // 고른 이유만 고칠 수 있다. 그때의 점수와 순위는 그대로 둔다.
    const decision = reason !== undefined && project.decision ? { ...project.decision, reason } : undefined;
    await updateProject(db, project.id, { brief: { ...project.brief, ...draft }, ...(decision && { decision }) });
    res.json(await view(req, project.id));
  });

  return router;
}
