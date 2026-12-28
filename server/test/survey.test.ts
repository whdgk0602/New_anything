import request from 'supertest';
import type { Candidate, WouldUse } from '@idea/shared';
import { researchAll, testApp } from './helpers';
import { computeDemand } from '../src/flow/demand';

describe('computeDemand', () => {
  const a = (w: WouldUse, e = true) => ({ experienced: e, wouldUse: w });

  test('3명 미만이면 점수 없음', () => {
    expect(computeDemand([a('yes'), a('no')])).toEqual({ responses: 2, experienced: 2, yes: 1, maybe: 0, no: 1, score: null });
    expect(computeDemand([]).score).toBeNull();
  });

  test('3명 이상이면 1 + 4 × 평균(쓰겠다 1, 아마도 0.5, 안 쓰겠다 0), 소수 첫째 자리', () => {
    expect(computeDemand([a('yes'), a('maybe'), a('no', false)])).toEqual({ responses: 3, experienced: 2, yes: 1, maybe: 1, no: 1, score: 3 });
    expect(computeDemand([a('yes'), a('yes'), a('maybe')]).score).toBe(4.3);
    expect(computeDemand([a('no'), a('no'), a('no')]).score).toBe(1);
  });
});

describe('응답 링크 API', () => {
  const profile = {
    answers: { recentHassle: '회비 정산', appRegret: '', repeatInefficiency: '', interests: '' },
    experience: '', constraints: { periodWeeks: 8, budgetKrw: 0, skills: [], skillLevel: 'beginner' },
  };
  const drafts = Array.from({ length: 5 }, (_, i) => ({ title: `후보${i + 1}`, problem: `문제${i + 1}`, target: '대학생' }));

  /** 후보 5개 중 3개에 관심 표시. research=true면 조사까지(검색 결과 0건이라 AI 호출 없음). */
  async function setup({ research = true, limits, moreLlm = [] }: { research?: boolean; limits?: { ai: number; responses: number }; moreLlm?: unknown[] } = {}) {
    const t = await testApp({ llm: [{ candidates: drafts }, ...moreLlm], limits });
    const { body: p } = await t.agent.post('/api/projects');
    await t.agent.put(`/api/projects/${p.id}/profile`).send(profile).expect(200);
    const { body } = await t.agent.post(`/api/projects/${p.id}/candidates/generate`).expect(200);
    const ids: string[] = body.candidates.slice(0, 3).map((c: Candidate) => c.id);
    for (const cid of ids) await t.agent.patch(`/api/candidates/${cid}`).send({ interested: true }).expect(200);
    if (research) await researchAll(t.agent, p.id);
    return { ...t, id: p.id as string, ids, otherId: body.candidates[4].id as string };
  }
  async function withSurvey(opts?: Parameters<typeof setup>[0]) {
    const t = await setup(opts);
    const { body } = await t.agent.post(`/api/projects/${t.id}/survey`).expect(200);
    return { ...t, surveyId: body.survey.id as string };
  }
  const yes = { experienced: true, wouldUse: 'yes' as const };
  const no = { experienced: false, wouldUse: 'no' as const };
  /** 새 브라우저(쿠키가 따로)에서 응답한다. */
  const respond = (app: Parameters<typeof request>[0], surveyId: string, body: object) =>
    request(app).post(`/api/surveys/${surveyId}/responses`).send(body);

  test('프로젝트 처음에는 링크가 없다', async () => {
    const { agent, id } = await setup({ research: false });
    expect((await agent.get(`/api/projects/${id}`)).body.survey).toBeNull();
  });

  test('조사 전에는 링크를 만들 수 없다', async () => {
    const { agent, id } = await setup({ research: false });
    const res = await agent.post(`/api/projects/${id}/survey`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: 'RESEARCH_REQUIRED', message: '먼저 비슷한 서비스를 찾아 주세요.' });
  });

  test('링크를 만들면 관심 후보로 고정되고, 다시 불러도 같은 링크', async () => {
    const { agent, id, ids } = await setup();
    const first = await agent.post(`/api/projects/${id}/survey`).expect(200);
    expect(first.body.survey).toMatchObject({ closed: false, candidateIds: ids, respondents: 0, comments: [] });
    expect(first.body.survey.results[ids[0]]).toEqual({ responses: 0, experienced: 0, yes: 0, maybe: 0, no: 0, score: null });
    const again = await agent.post(`/api/projects/${id}/survey`).expect(200);
    expect(again.body.survey.id).toBe(first.body.survey.id);
    // 나중에 관심을 바꿔도 링크의 후보 목록은 그대로다.
    await agent.patch(`/api/candidates/${ids[0]}`).send({ interested: false }).expect(200);
    expect((await agent.get(`/api/projects/${id}`)).body.survey.candidateIds).toEqual(ids);
  });

  test('공개 조회는 후보의 제목·문제·대상만 준다', async () => {
    const { app, surveyId, ids } = await withSurvey();
    const res = await request(app).get(`/api/surveys/${surveyId}`).expect(200);
    expect(Object.keys(res.body).sort()).toEqual(['alreadyResponded', 'candidates', 'closed', 'id']);
    expect(res.body).toMatchObject({ id: surveyId, closed: false, alreadyResponded: false });
    expect(res.body.candidates.map((c: { id: string }) => c.id)).toEqual(ids);
    expect(res.body.candidates[0]).toEqual({ id: ids[0], title: '후보1', problem: '문제1', target: '대학생' });
  });

  test('없는 링크는 404 SURVEY_NOT_FOUND이고 세션 행을 만들지 않는다', async () => {
    const t = await testApp();
    const res = await t.agent.get('/api/surveys/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'SURVEY_NOT_FOUND', message: '응답 링크를 찾을 수 없어요. 주소를 다시 확인해 주세요.' });
    await respond(t.app, 'nope', { answers: {} }).expect(404);
    expect(await t.db.query('SELECT * FROM sessions')).toHaveLength(0);
  });

  test('응답을 제출하면 소유자 화면에 응답 수, 결과, 의견이 보인다', async () => {
    const { app, agent, id, ids, surveyId } = await withSurvey();
    const answers = { [ids[0]]: yes, [ids[1]]: no, [ids[2]]: yes };
    const res = await respond(app, surveyId, { answers, comment: '  첫 번째가 좋아요  ' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ ok: true });
    await respond(app, surveyId, { answers, comment: '' }).expect(201);
    await respond(app, surveyId, { answers: { ...answers, [ids[0]]: { experienced: false, wouldUse: 'maybe' } }, comment: '두 번째 의견' }).expect(201);

    const { body } = await agent.get(`/api/projects/${id}`);
    expect(body.survey.respondents).toBe(3);
    expect(body.survey.results[ids[0]]).toEqual({ responses: 3, experienced: 2, yes: 2, maybe: 1, no: 0, score: 4.3 });
    expect(body.survey.results[ids[1]].score).toBe(1);
    expect(body.survey.comments).toEqual(['두 번째 의견', '첫 번째가 좋아요']); // 빈 의견은 빼고 최신순
  });

  test('링크 밖 후보가 있거나 빠지거나 값이 틀리면 400이고 저장하지 않는다', async () => {
    const { app, agent, id, ids, otherId, surveyId } = await withSurvey();
    const full = { [ids[0]]: yes, [ids[1]]: yes, [ids[2]]: yes };
    const missing = { [ids[0]]: yes, [ids[1]]: yes };
    const INVALID = { code: 'INVALID_RESPONSE', message: '모든 후보에 답해 주세요.' };
    expect((await respond(app, surveyId, { answers: missing })).body).toEqual(INVALID);
    expect((await respond(app, surveyId, { answers: { ...full, [otherId]: yes } })).body).toEqual(INVALID);
    expect((await respond(app, surveyId, { answers: { ...full, [ids[0]]: { experienced: true, wouldUse: 'sure' } } })).status).toBe(400);
    const long = await respond(app, surveyId, { answers: full, comment: '가'.repeat(201) });
    expect(long.status).toBe(400);
    expect(long.body.message).toBe('한 줄 의견은 200자 이내로 적어 주세요.');
    expect((await agent.get(`/api/projects/${id}`)).body.survey.respondents).toBe(0);
  });

  test('같은 브라우저는 두 번 응답할 수 없다', async () => {
    const { app, ids, surveyId } = await withSurvey();
    const browser = request.agent(app);
    const answers = { [ids[0]]: yes, [ids[1]]: yes, [ids[2]]: yes };
    await browser.post(`/api/surveys/${surveyId}/responses`).send({ answers }).expect(201);
    const again = await browser.post(`/api/surveys/${surveyId}/responses`).send({ answers });
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ code: 'ALREADY_RESPONDED', message: '이미 응답했어요. 참여해 주셔서 고마워요.' });
    expect((await browser.get(`/api/surveys/${surveyId}`)).body.alreadyResponded).toBe(true);
  });

  test('마감하면 응답을 받지 않는다', async () => {
    const { app, agent, id, ids, surveyId } = await withSurvey();
    const closed = await agent.post(`/api/projects/${id}/survey/close`).expect(200);
    expect(closed.body.survey.closed).toBe(true);
    const res = await respond(app, surveyId, { answers: { [ids[0]]: yes, [ids[1]]: yes, [ids[2]]: yes } });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ code: 'SURVEY_CLOSED', message: '응답이 마감됐어요.' });
    expect((await request(app).get(`/api/surveys/${surveyId}`)).body.closed).toBe(true);
  });

  test('링크에 있던 후보를 빼고 다시 받으면 링크와 응답은 없어진다', async () => {
    const { app, agent, id, ids, surveyId, db } = await withSurvey({ moreLlm: [{ candidates: drafts }] });
    await respond(app, surveyId, { answers: { [ids[0]]: yes, [ids[1]]: yes, [ids[2]]: yes } }).expect(201);
    await agent.patch(`/api/candidates/${ids[0]}`).send({ interested: false }).expect(200);
    const res = await agent.post(`/api/projects/${id}/candidates/generate`).expect(200);
    expect(res.body.survey).toBeNull();
    await request(app).get(`/api/surveys/${surveyId}`).expect(404);
    expect(await db.query('SELECT * FROM responses')).toHaveLength(0);
  });

  test('후보 다시 받기가 실패하면 링크는 그대로다', async () => {
    const { app, agent, id, surveyId } = await withSurvey(); // 두 번째 AI 응답이 없어 503
    await agent.post(`/api/projects/${id}/candidates/generate`).expect(503);
    expect((await agent.get(`/api/projects/${id}`)).body.survey.id).toBe(surveyId);
    await request(app).get(`/api/surveys/${surveyId}`).expect(200);
  });

  test('링크 없이 마감하면 400', async () => {
    const { agent, id } = await setup();
    const res = await agent.post(`/api/projects/${id}/survey/close`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: 'SURVEY_REQUIRED', message: '먼저 응답 링크를 만들어 주세요.' });
  });

  test('다른 세션은 남의 프로젝트 링크를 만들거나 마감할 수 없다', async () => {
    const { app, id } = await withSurvey();
    const stranger = request.agent(app);
    await stranger.post('/api/projects').expect(201);
    await stranger.post(`/api/projects/${id}/survey`).expect(404);
    await stranger.post(`/api/projects/${id}/survey/close`).expect(404);
  });

  test('응답 제출은 IP마다 한도를 넘으면 429', async () => {
    const { app, ids, surveyId } = await withSurvey({ limits: { ai: 1000, responses: 1 } });
    const answers = { [ids[0]]: yes, [ids[1]]: yes, [ids[2]]: yes };
    await respond(app, surveyId, { answers }).expect(201);
    const res = await respond(app, surveyId, { answers });
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('RATE_LIMITED');
  });
});
