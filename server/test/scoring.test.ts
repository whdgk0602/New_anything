import type { Candidate } from '@idea/shared';
import { researchAll, testApp } from './helpers';
import { pickShortlist, rankCandidates } from '../src/flow/scoring';

const W3 = { feasibility: 3, differentiation: 3, interest: 3 };

describe('rankCandidates', () => {
  test('가중 평균으로 순위를 매긴다', () => {
    const r = rankCandidates([
      { id: 'a', scores: { feasibility: 5, differentiation: 1, interest: 1 } },
      { id: 'b', scores: { feasibility: 1, differentiation: 5, interest: 5 } },
    ], { feasibility: 5, differentiation: 0, interest: 0 });
    expect(r).toEqual([{ id: 'a', total: 5 }, { id: 'b', total: 1 }]);
  });

  test('소수 둘째 자리에서 반올림한다', () => {
    const r = rankCandidates([{ id: 'a', scores: { feasibility: 5, differentiation: 4, interest: 4 } }], W3);
    expect(r[0].total).toBe(4.33);
  });

  test('동점이면 관심도가 높은 쪽이 앞', () => {
    const r = rankCandidates([
      { id: 'a', scores: { feasibility: 4, differentiation: 4, interest: 2 } },
      { id: 'b', scores: { feasibility: 2, differentiation: 4, interest: 4 } },
    ], W3);
    expect(r.map(x => x.id)).toEqual(['b', 'a']);
  });

  test('완전히 같으면 입력 순서를 지킨다', () => {
    const s = { feasibility: 3, differentiation: 3, interest: 3 };
    expect(rankCandidates([{ id: 'x', scores: s }, { id: 'y', scores: s }], W3).map(r => r.id)).toEqual(['x', 'y']);
  });

  test('가중치가 모두 0이면 단순 평균', () => {
    expect(rankCandidates([{ id: 'a', scores: { feasibility: 1, differentiation: 2, interest: 3 } }], { feasibility: 0, differentiation: 0, interest: 0 })[0].total).toBe(2);
  });
});

describe('pickShortlist: 관심 개수보다 1개 적게, 최소 2개 최대 3개', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1) }));
  test('3개면 2개만 남겨 반드시 하나는 줄인다', () => {
    expect(pickShortlist(ids(3))).toEqual(['1', '2']);
  });
  test('4개, 5개면 3개를 남긴다', () => {
    expect(pickShortlist(ids(4))).toEqual(['1', '2', '3']);
    expect(pickShortlist(ids(5))).toEqual(['1', '2', '3']);
  });
  test('2개 이하면 모두 남긴다', () => {
    expect(pickShortlist(ids(2))).toEqual(['1', '2']);
    expect(pickShortlist(ids(1))).toEqual(['1']);
  });
});

describe('점수와 최종 선택 API', () => {
  const profile = {
    answers: { recentHassle: '회비 정산', appRegret: '', repeatInefficiency: '', interests: '' },
    experience: '', constraints: { periodWeeks: 8, budgetKrw: 0, skills: [], skillLevel: 'beginner' },
  };
  const drafts = Array.from({ length: 6 }, (_, i) => ({ title: `후보${i + 1}`, problem: '문제', target: '대학생' }));

  /** 후보 6개 중 4개에 관심 표시. research=true면 조사까지(검색 결과 0건이라 AI 호출 없음). */
  async function setup({ research = true } = {}) {
    const t = await testApp({ llm: [{ candidates: drafts }] });
    const { body: p } = await t.agent.post('/api/projects');
    await t.agent.put(`/api/projects/${p.id}/profile`).send(profile).expect(200);
    const { body } = await t.agent.post(`/api/projects/${p.id}/candidates/generate`).expect(200);
    const ids: string[] = body.candidates.slice(0, 4).map((c: Candidate) => c.id);
    for (const cid of ids) await t.agent.patch(`/api/candidates/${cid}`).send({ interested: true });
    if (research) await researchAll(t.agent, p.id);
    return { ...t, id: p.id as string, ids, otherId: body.candidates[5].id as string };
  }
  const s = (f: number, d: number, i: number) => ({ feasibility: f, differentiation: d, interest: i });
  const scoresFor = (ids: string[]) => ({ [ids[0]]: s(5, 5, 5), [ids[1]]: s(4, 4, 4), [ids[2]]: s(3, 3, 3), [ids[3]]: s(1, 1, 1) });

  test('점수를 저장하면 순위와 상위 3개를 돌려준다', async () => {
    const { agent, id, ids } = await setup();
    const res = await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores: scoresFor(ids) });
    expect(res.status).toBe(200);
    expect(res.body.step).toBe('scoring');
    expect(res.body.ranking).toEqual([{ id: ids[0], total: 5 }, { id: ids[1], total: 4 }, { id: ids[2], total: 3 }, { id: ids[3], total: 1 }]);
    const shortlisted = res.body.candidates.filter((c: Candidate) => c.shortlisted).map((c: Candidate) => c.id);
    expect(shortlisted).toEqual(ids.slice(0, 3));
    expect(res.body.weights).toEqual(W3);
    expect(res.body.candidates[0].scores).toEqual(s(5, 5, 5));
  });

  test('점수가 빠진 후보가 있으면 400', async () => {
    const { agent, id, ids } = await setup();
    const scores = scoresFor(ids); delete scores[ids[3]];
    const res = await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: 'INVALID_SCORES', message: '모든 후보에 1~5점을 매겨 주세요.' });
  });

  test('관심 없는 후보에 점수를 주거나 범위를 벗어나면 400', async () => {
    const { agent, id, ids, otherId } = await setup();
    const extra = await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores: { ...scoresFor(ids), [otherId]: s(3, 3, 3) } });
    expect(extra.status).toBe(400);
    const outOfRange = await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores: { ...scoresFor(ids), [ids[0]]: s(6, 5, 5) } });
    expect(outOfRange.status).toBe(400);
    const badWeight = await agent.put(`/api/projects/${id}/scores`).send({ weights: { ...W3, interest: 9 }, scores: scoresFor(ids) });
    expect(badWeight.status).toBe(400);
  });

  test('조사 전에는 점수를 매길 수 없다', async () => {
    const { agent, id, ids } = await setup({ research: false });
    const res = await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores: scoresFor(ids) });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: 'RESEARCH_REQUIRED', message: '먼저 비슷한 서비스를 찾아 주세요.' });
  });

  test('상위 후보로 최종 선택하면 brief 단계가 된다', async () => {
    const { agent, id, ids } = await setup();
    await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores: scoresFor(ids) }).expect(200);
    const res = await agent.post(`/api/projects/${id}/final`).send({ candidateId: ids[1] });
    expect(res.status).toBe(200);
    expect(res.body.finalCandidateId).toBe(ids[1]);
    expect(res.body.step).toBe('brief');
  });

  test('압축 밖 후보로 final 하면 400', async () => {
    const { agent, id, ids } = await setup();
    await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores: scoresFor(ids) }).expect(200);
    const res = await agent.post(`/api/projects/${id}/final`).send({ candidateId: ids[3] });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: 'NOT_SHORTLISTED', message: '상위 후보 중에서 골라 주세요.' });
  });

  test('점수를 바꿔 다시 매기면 이전 최종 선택과 기획서를 비운다', async () => {
    const { agent, db, id, ids } = await setup();
    await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores: scoresFor(ids) }).expect(200);
    await agent.post(`/api/projects/${id}/final`).send({ candidateId: ids[0] }).expect(200);
    await db.query("UPDATE projects SET brief_json = '{}' WHERE id = $1", [id]);
    const changed = { ...scoresFor(ids), [ids[3]]: s(2, 2, 2) };
    const res = await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores: changed });
    expect(res.body.finalCandidateId).toBeNull();
    expect(res.body.brief).toBeNull();
    expect(res.body.step).toBe('scoring');
  });

  test('가중치만 바꿔도 이전 최종 선택과 기획서를 비운다', async () => {
    const { agent, db, id, ids } = await setup();
    await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores: scoresFor(ids) }).expect(200);
    await agent.post(`/api/projects/${id}/final`).send({ candidateId: ids[0] }).expect(200);
    await db.query("UPDATE projects SET brief_json = '{}' WHERE id = $1", [id]);
    const res = await agent.put(`/api/projects/${id}/scores`).send({ weights: { ...W3, interest: 5 }, scores: scoresFor(ids) });
    expect(res.body.finalCandidateId).toBeNull();
    expect(res.body.brief).toBeNull();
  });

  test('같은 점수로 순위만 다시 보면 최종 선택과 기획서를 지키고 순위를 돌려준다', async () => {
    const { agent, db, id, ids } = await setup();
    await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores: scoresFor(ids) }).expect(200);
    await agent.post(`/api/projects/${id}/final`).send({ candidateId: ids[0] }).expect(200);
    await db.query("UPDATE projects SET brief_json = '{\"title\":\"kept\"}' WHERE id = $1", [id]);
    const res = await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores: scoresFor(ids) });
    expect(res.status).toBe(200);
    expect(res.body.finalCandidateId).toBe(ids[0]);
    expect(res.body.brief).toEqual({ title: 'kept' });
    expect(res.body.step).toBe('brief');
    expect(res.body.ranking.map((r: { id: string }) => r.id)).toEqual(ids);
  });
});
