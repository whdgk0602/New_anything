import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { PublicSurvey } from '@idea/shared';
import type { DB } from '../db/db';
import { addResponse, getSurvey } from '../db/repo';
import { ApiError } from '../errors';

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const notFound = () => new ApiError(404, 'SURVEY_NOT_FOUND', '응답 링크를 찾을 수 없어요. 주소를 다시 확인해 주세요.');
const INVALID_RESPONSE = () => new ApiError(400, 'INVALID_RESPONSE', '모든 후보에 답해 주세요.');

const responseSchema = z.object({
  answers: z.record(z.string(), z.object({ experienced: z.boolean(), wouldUse: z.enum(['yes', 'maybe', 'no']) })),
  comment: z.string().trim().max(200, '한 줄 의견은 200자 이내로 적어 주세요.').optional(),
});

/** 응답 쿠키 이름. 같은 브라우저가 한 링크에 두 번 응답하지 못하게 한다. */
const respondedCookie = (surveyId: string) => `vr_${surveyId}`;

/**
 * 응답자용 공개 API. 로그인도 세션도 없다(세션 행을 만들지 않는다).
 * 응답자에게는 후보의 제목·문제·대상만 보여주고, 사용자의 프로필·점수·의견은 보내지 않는다.
 */
export function surveyRoutes(deps: { db: DB }, opts: { responseLimit: RequestHandler; secureCookies: boolean }): Router {
  const { db } = deps;
  const router = Router();

  router.get('/:surveyId', async (req, res) => {
    const survey = await getSurvey(db, String(req.params.surveyId));
    if (!survey) throw notFound();
    const rows = await db.query<{ id: string; title: string; problem: string; target: string }>(
      'SELECT id, title, problem, target FROM candidates WHERE id = ANY($1::text[])',
      [survey.candidate_ids],
    );
    const byId = new Map(rows.map(r => [r.id, r]));
    const body: PublicSurvey = {
      id: survey.id,
      closed: survey.closed,
      alreadyResponded: req.cookies?.[respondedCookie(survey.id)] === '1',
      // 링크를 만든 순서대로. 그 사이 후보가 지워졌으면(후보 다시 받기) 뺀다.
      candidates: survey.candidate_ids.flatMap(cid => {
        const c = byId.get(cid);
        return c ? [{ id: c.id, title: c.title, problem: c.problem, target: c.target }] : [];
      }),
    };
    res.json(body);
  });

  router.post('/:surveyId/responses', opts.responseLimit, async (req, res) => {
    const survey = await getSurvey(db, String(req.params.surveyId));
    if (!survey) throw notFound();
    if (survey.closed) throw new ApiError(409, 'SURVEY_CLOSED', '응답이 마감됐어요.');
    if (req.cookies?.[respondedCookie(survey.id)] === '1') {
      throw new ApiError(409, 'ALREADY_RESPONDED', '이미 응답했어요. 참여해 주셔서 고마워요.');
    }
    const parsed = responseSchema.safeParse(req.body);
    if (!parsed.success) {
      const commentIssue = parsed.error.issues.find(i => i.path[0] === 'comment');
      if (commentIssue) throw new ApiError(400, 'INVALID_RESPONSE', commentIssue.message);
      throw INVALID_RESPONSE();
    }
    // 링크의 후보 전부에, 그리고 그 후보에만 답해야 한다.
    const { answers, comment } = parsed.data;
    const expected = new Set(survey.candidate_ids);
    const keys = Object.keys(answers);
    if (keys.length !== expected.size || keys.some(k => !expected.has(k))) throw INVALID_RESPONSE();

    await addResponse(db, survey.id, answers, comment ? comment : null);
    res.cookie(respondedCookie(survey.id), '1', { httpOnly: true, sameSite: 'lax', secure: opts.secureCookies, maxAge: ONE_YEAR_MS });
    res.status(201).json({ ok: true });
  });

  return router;
}
