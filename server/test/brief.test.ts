import type { Candidate, DemandAnswer } from '@idea/shared';
import request from 'supertest';
import { archiveBrief } from '../src/db/repo';
import { researchAll, testApp } from './helpers';

const profile = {
  answers: { recentHassle: '동아리 회비 정산이 헷갈림', appRegret: '', repeatInefficiency: '', interests: '' },
  experience: 'React 경험', constraints: { periodWeeks: 8, budgetKrw: 0, skills: ['React'], skillLevel: 'intermediate' },
};
const drafts = Array.from({ length: 6 }, (_, i) => ({ title: `후보${i + 1}`, problem: `문제${i + 1}`, target: '대학생' }));
const W3 = { feasibility: 3, differentiation: 3, interest: 3, demand: 3 };
const goodBrief = { problem: 'p', target: 't', differentiation: 'd', scope: ['기능1'], schedule: [{ week: 1, task: '설계' }] };

/** 프로필 → 후보 6개 → 관심 3개 → 조사(후보1만 검색 결과 1건) → 점수 → 후보1 최종 선택 */
async function projectAtFinal(briefResponse: unknown, { final = true } = {}) {
  const t = await testApp({
    llm: [{ candidates: drafts }, { results: [{ no: 1, competitors: [{ url: 'https://moim.app', summary: '모임 회비 관리' }], differentiation: '동아리 특화' }] }, briefResponse],
    search: { '후보1': [{ title: '모임앱', url: 'https://moim.app', snippet: 's' }] },
  });
  const { body: p } = await t.agent.post('/api/projects');
  await t.agent.put(`/api/projects/${p.id}/profile`).send(profile).expect(200);
  const { body } = await t.agent.post(`/api/projects/${p.id}/candidates/generate`).expect(200);
  const ids: string[] = body.candidates.slice(0, 3).map((c: Candidate) => c.id);
  for (const cid of ids) await t.agent.patch(`/api/candidates/${cid}`).send({ interested: true });
  await researchAll(t.agent, p.id);
  const scores = { [ids[0]]: { feasibility: 5, differentiation: 5, interest: 5 }, [ids[1]]: { feasibility: 3, differentiation: 3, interest: 3 }, [ids[2]]: { feasibility: 1, differentiation: 1, interest: 1 } };
  await t.agent.put(`/api/projects/${p.id}/scores`).send({ weights: W3, scores }).expect(200);
  if (final) await t.agent.post(`/api/projects/${p.id}/final`).send({ candidateId: ids[0] }).expect(200);
  return { ...t, id: p.id as string, ids };
}

test('근거와 검증 상태는 코드가 채우고 제목은 최종 후보 제목이다', async () => {
  const { agent, id } = await projectAtFinal(goodBrief);
  const res = await agent.post(`/api/projects/${id}/brief/generate`);
  expect(res.status).toBe(200);
  const final = res.body.candidates.find((c: Candidate) => c.id === res.body.finalCandidateId);
  expect(res.body.brief.title).toBe('후보1');
  expect(res.body.brief.evidence).toEqual({ competitors: final.research.competitors, validationStatus: 'not_conducted' });
  expect(res.body.brief.evidence.competitors).toEqual([{ name: '모임앱', url: 'https://moim.app', summary: '모임 회비 관리' }]);
  expect(res.body.brief.problem).toBe('p');
});

test('AI에는 최종 후보와 프로필만 보낸다', async () => {
  const { agent, llm, id } = await projectAtFinal(goodBrief);
  await agent.post(`/api/projects/${id}/brief/generate`).expect(200);
  const user = llm.calls[llm.calls.length - 1].user;
  expect(user).toContain('후보1');
  expect(user).toContain('동아리 특화');
  expect(user).toContain('"periodWeeks":8');
  expect(user).not.toContain('후보2');
});

test('기간을 넘는 주차 일정은 버리고, 빠진 첫 주와 마지막 주를 채워 주차 순으로 정렬한다', async () => {
  const { agent, id } = await projectAtFinal({ ...goodBrief, schedule: [{ week: 8, task: 'x' }, { week: 9, task: 'y' }, { week: 2, task: 'z' }] });
  const res = await agent.post(`/api/projects/${id}/brief/generate`);
  expect(res.body.brief.schedule).toEqual([{ week: 1, task: expect.stringContaining('확인') }, { week: 2, task: 'z' }, { week: 8, task: 'x' }]);
});

test('가진 시간보다 많은 기능은 나중에 만들 것으로 옮긴다', async () => {
  // 8주 × 10시간, 프로젝트 경험 있음 → 3개
  const { agent, id, llm } = await projectAtFinal({ ...goodBrief, scope: ['a', 'b', 'c', 'd'], later: ['e'] });
  const { body } = await agent.post(`/api/projects/${id}/brief/generate`).expect(200);
  expect(body.brief).toMatchObject({ scope: ['a', 'b', 'c'], later: ['d', 'e'] });
  expect(llm.calls.at(-1)!.user).toContain('"maxFeatures":3');
});

test('AI가 빠뜨린 확인할 것도 위험과 대비에 들어간다', async () => {
  const t = await projectAtFinal({ ...goodBrief, risks: [{ no: 2, risk: '알림이 막힐 수 있다', plan: '1주차에 보내 본다' }] });
  await t.db.query('UPDATE candidates SET checks_json = $1 WHERE id = $2', [JSON.stringify(['입금 내역을 받을 수 있는지', '알림을 보낼 수 있는지']), t.ids[0]]);
  const { body } = await t.agent.post(`/api/projects/${t.id}/brief/generate`).expect(200);
  expect(body.brief.risks).toEqual([
    { risk: '입금 내역을 받을 수 있는지', plan: expect.stringContaining('1주차') },
    { risk: '알림이 막힐 수 있다', plan: '1주차에 보내 본다' },
  ]);
  const risks = [{ risk: '고친 위험', plan: '고친 대비' }];
  const saved = await t.agent.put(`/api/projects/${t.id}/brief`).send({ ...goodBrief, risks, later: [] }).expect(200);
  expect(saved.body.brief).toMatchObject({ risks, later: [] });
});

test('AI 형식이 틀리면 503이고 기획서는 비어 있다', async () => {
  const { agent, id } = await projectAtFinal({ problem: 'p' });
  const res = await agent.post(`/api/projects/${id}/brief/generate`);
  expect(res.status).toBe(503);
  expect((await agent.get(`/api/projects/${id}`)).body.brief).toBeNull();
});

test('final 없이 생성하면 400', async () => {
  const { agent, id } = await projectAtFinal(goodBrief, { final: false });
  const res = await agent.post(`/api/projects/${id}/brief/generate`);
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ code: 'FINAL_REQUIRED', message: '먼저 아이디어 1개를 골라 주세요.' });
});

test('PUT brief는 내용을 바꾸지만 제목과 근거는 바꾸지 못한다', async () => {
  const { agent, id } = await projectAtFinal(goodBrief);
  const { body: before } = await agent.post(`/api/projects/${id}/brief/generate`).expect(200);
  const res = await agent.put(`/api/projects/${id}/brief`).send({
    ...goodBrief, problem: '고친 문제', title: '바꾼 제목',
    evidence: { competitors: [], validationStatus: 'conducted' },
  });
  expect(res.status).toBe(200);
  expect(res.body.brief.problem).toBe('고친 문제');
  expect(res.body.brief.title).toBe('후보1');
  expect(res.body.brief.evidence).toEqual(before.brief.evidence);
});

test('기획서가 없으면 PUT은 400, 형식이 틀리면 400', async () => {
  const { agent, id } = await projectAtFinal(goodBrief);
  const none = await agent.put(`/api/projects/${id}/brief`).send(goodBrief);
  expect(none.status).toBe(400);
  expect(none.body).toEqual({ code: 'BRIEF_REQUIRED', message: '먼저 기획서를 만들어 주세요.' });
  await agent.post(`/api/projects/${id}/brief/generate`).expect(200);
  const bad = await agent.put(`/api/projects/${id}/brief`).send({ ...goodBrief, scope: [] });
  expect(bad.status).toBe(400);
  expect(bad.body.code).toBe('INVALID_BRIEF');
});

describe('수요 검증 결과', () => {
  type T = Awaited<ReturnType<typeof projectAtFinal>>;
  const yes = { experienced: true, wouldUse: 'yes' as const };
  const maybe = { experienced: false, wouldUse: 'maybe' as const };
  /** 서로 다른 브라우저에서 응답한다. 최종 후보(ids[0])에는 first, 나머지에는 yes. */
  async function respond(t: T, first: DemandAnswer[], comments: string[] = []) {
    const { body } = await t.agent.post(`/api/projects/${t.id}/survey`).expect(200);
    for (const [i, a] of first.entries()) {
      await request(t.app).post(`/api/surveys/${body.survey.id}/responses`)
        .send({ answers: { [t.ids[0]]: a, [t.ids[1]]: yes, [t.ids[2]]: yes }, comment: comments[i] ?? '' }).expect(201);
    }
  }

  test('최종 후보에 응답이 있으면 근거가 실시로 바뀌고 숫자와 최신 의견 3개를 보여준다', async () => {
    const t = await projectAtFinal(goodBrief);
    await respond(t, [yes, yes, maybe, yes], ['의견1', '의견2', '', '의견4']);
    const res = await t.agent.post(`/api/projects/${t.id}/brief/generate`).expect(200);
    expect(res.body.brief.evidence.validationStatus).toBe('conducted');
    expect(res.body.brief.evidence.validation).toEqual({
      responses: 4, experienced: 3, yes: 3, maybe: 1, no: 0, score: 4.5, comments: ['의견4', '의견2', '의견1'],
    });
  });

  test('기획서를 만든 뒤 들어온 응답도 근거에 반영되고, 저장된 기획서와 최종 선택은 그대로다', async () => {
    const t = await projectAtFinal(goodBrief);
    const made = await t.agent.post(`/api/projects/${t.id}/brief/generate`).expect(200);
    expect(made.body.brief.evidence.validationStatus).toBe('not_conducted');
    await respond(t, [yes]);
    const res = await t.agent.get(`/api/projects/${t.id}`).expect(200);
    expect(res.body.brief.evidence.validationStatus).toBe('conducted');
    expect(res.body.brief.evidence.validation.responses).toBe(1);
    expect(res.body.finalCandidateId).toBe(t.ids[0]);
    const [row] = await t.db.query<{ brief_json: { evidence: unknown } }>('SELECT brief_json FROM projects WHERE id = $1', [t.id]);
    expect(row.brief_json.evidence).toEqual({ competitors: made.body.brief.evidence.competitors, validationStatus: 'not_conducted' });
  });

  test('링크는 있지만 응답이 없으면 미실시 그대로', async () => {
    const t = await projectAtFinal(goodBrief);
    await respond(t, []);
    const res = await t.agent.post(`/api/projects/${t.id}/brief/generate`).expect(200);
    expect(res.body.brief.evidence).toEqual({ competitors: expect.any(Array), validationStatus: 'not_conducted' });
  });
});

test('다른 아이디어로 바꾸면 이전 기획서를 비우고, 같은 아이디어면 그대로 둔다', async () => {
  const { agent, id } = await projectAtFinal(goodBrief);
  const { body: made } = await agent.post(`/api/projects/${id}/brief/generate`).expect(200);
  const same = await agent.post(`/api/projects/${id}/final`).send({ candidateId: made.finalCandidateId }).expect(200);
  expect(same.body.brief).not.toBeNull();
  const other = made.candidates.find((c: Candidate) => c.shortlisted && c.id !== made.finalCandidateId);
  const changed = await agent.post(`/api/projects/${id}/final`).send({ candidateId: other.id }).expect(200);
  expect(changed.body.brief).toBeNull();
});

describe('이전 기획서', () => {
  type T = Awaited<ReturnType<typeof projectAtFinal>>;
  const past = async (t: T) => (await t.agent.get(`/api/projects/${t.id}/past-briefs`).expect(200)).body;
  async function made() {
    const t = await projectAtFinal(goodBrief);
    await t.agent.post(`/api/projects/${t.id}/brief/generate`).expect(200);
    await t.agent.put(`/api/projects/${t.id}/brief`).send({ ...goodBrief, problem: '고친 문제' }).expect(200);
    return t;
  }

  test('점수를 바꾸면 고친 내용과 고른 기록까지 그대로 옮겨진다. 수정만으로는 쌓이지 않는다', async () => {
    const t = await made();
    expect(await past(t)).toEqual([]);
    const s = { feasibility: 2, differentiation: 2, interest: 2 };
    const { body } = await t.agent.put(`/api/projects/${t.id}/scores`).send({ weights: W3, scores: Object.fromEntries(t.ids.map(i => [i, s])) }).expect(200);
    expect(body.brief).toBeNull();
    expect(await past(t)).toMatchObject([{ brief: { title: '후보1', problem: '고친 문제' }, decision: { rank: 1, count: 3 }, refinement: null }]);
  });

  test('새 초안이 나오면 옮기고, AI가 실패하면 지금 기획서가 그대로 남는다', async () => {
    const t = await made();
    await t.agent.post(`/api/projects/${t.id}/brief/generate`).expect(503);
    expect(await past(t)).toEqual([]);
    expect((await t.agent.get(`/api/projects/${t.id}`)).body.brief.problem).toBe('고친 문제');
  });

  test('다른 아이디어로 정하거나 후보를 다시 받아도 남고, 남의 것은 볼 수 없다', async () => {
    const t = await made();
    await t.agent.post(`/api/projects/${t.id}/final`).send({ candidateId: t.ids[1] }).expect(200);
    expect(await past(t)).toHaveLength(1);
    await request(t.app).get(`/api/projects/${t.id}/past-briefs`).expect(404);
  });

  test('최근 10개만 보관한다', async () => {
    const t = await made();
    const project = (await t.agent.get(`/api/projects/${t.id}`)).body;
    for (let i = 0; i < 12; i++) await archiveBrief(t.db, { ...project, brief: { ...project.brief, problem: `${i}` } });
    expect((await past(t)).map((p: { brief: { problem: string } }) => p.brief.problem)).toEqual(['11', '10', '9', '8', '7', '6', '5', '4', '3', '2']);
  });
});
