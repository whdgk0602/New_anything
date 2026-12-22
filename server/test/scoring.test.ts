import type { Candidate, DemandAnswer } from '@idea/shared';
import request from 'supertest';
import { researchAll, testApp } from './helpers';
import { pickShortlist, rankCandidates } from '../src/flow/scoring';

const W3 = { feasibility: 3, differentiation: 3, interest: 3, demand: 3 };

describe('rankCandidates', () => {
  test('가중 평균으로 순위를 매긴다', () => {
    const r = rankCandidates([
      { id: 'a', scores: { feasibility: 5, differentiation: 1, interest: 1 }, demand: null },
      { id: 'b', scores: { feasibility: 1, differentiation: 5, interest: 5 }, demand: null },
    ], { feasibility: 5, differentiation: 0, interest: 0, demand: 0 });
    expect(r).toEqual([{ id: 'a', total: 5 }, { id: 'b', total: 1 }]);
  });

  test('소수 둘째 자리에서 반올림한다', () => {
    const r = rankCandidates([{ id: 'a', scores: { feasibility: 5, differentiation: 4, interest: 4 }, demand: null }], W3);
    expect(r[0].total).toBe(4.33);
  });

  test('동점이면 관심도가 높은 쪽이 앞', () => {
    const r = rankCandidates([
      { id: 'a', scores: { feasibility: 4, differentiation: 4, interest: 2 }, demand: null },
      { id: 'b', scores: { feasibility: 2, differentiation: 4, interest: 4 }, demand: null },
    ], W3);
    expect(r.map(x => x.id)).toEqual(['b', 'a']);
  });

  test('완전히 같으면 입력 순서를 지킨다', () => {
    const s = { feasibility: 3, differentiation: 3, interest: 3 };
    expect(rankCandidates([{ id: 'x', scores: s, demand: null }, { id: 'y', scores: s, demand: null }], W3).map(r => r.id)).toEqual(['x', 'y']);
  });

  test('수요가 null인 후보는 수요 기준을 빼고 계산한다', () => {
    const s4 = { feasibility: 4, differentiation: 4, interest: 4 };
    const r = rankCandidates([{ id: 'a', scores: s4, demand: null }, { id: 'b', scores: s4, demand: 5 }], W3);
    expect(r).toEqual([{ id: 'b', total: 4.25 }, { id: 'a', total: 4 }]);
  });

  test('가중치가 모두 0이면 포함된 기준의 단순 평균(수요 포함)', () => {
    const r = rankCandidates([{ id: 'a', scores: { feasibility: 1, differentiation: 2, interest: 3 }, demand: 4 }], { feasibility: 0, differentiation: 0, interest: 0, demand: 0 });
    expect(r[0].total).toBe(2.5);
  });

  test('가중치가 모두 0이면 단순 평균', () => {
    expect(rankCandidates([{ id: 'a', scores: { feasibility: 1, differentiation: 2, interest: 3 }, demand: null }], { feasibility: 0, differentiation: 0, interest: 0, demand: 0 })[0].total).toBe(2);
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

  describe('수요 반영', () => {
    const yes = { experienced: true, wouldUse: 'yes' as const };
    const no = { experienced: false, wouldUse: 'no' as const };
    /** 링크를 만들고, 서로 다른 브라우저에서 같은 응답을 n번 넣는다. */
    async function surveyWith(t: Awaited<ReturnType<typeof setup>>, answers: Record<string, DemandAnswer>, n = 3) {
      const { body } = await t.agent.post(`/api/projects/${t.id}/survey`).expect(200);
      for (let i = 0; i < n; i++) await request(t.app).post(`/api/surveys/${body.survey.id}/responses`).send({ answers }).expect(201);
    }

    test('응답 3명 이상이면 순위에 수요가 들어가 상위 후보가 바뀌고, 최종 선택은 지킨다', async () => {
      const t = await setup();
      const { agent, id, ids } = t;
      const W = { ...W3, demand: 5 };
      const first = await agent.put(`/api/projects/${id}/scores`).send({ weights: W, scores: scoresFor(ids) }).expect(200);
      expect(first.body.ranking.map((r: { id: string }) => r.id)).toEqual(ids); // 아직 응답이 없어 수요는 빠진다
      await agent.post(`/api/projects/${id}/final`).send({ candidateId: ids[0] }).expect(200);

      await surveyWith(t, { [ids[0]]: yes, [ids[1]]: yes, [ids[2]]: no, [ids[3]]: yes });
      const res = await agent.put(`/api/projects/${id}/scores`).send({ weights: W, scores: scoresFor(ids) }).expect(200);
      // ids[2]: (9+9+9+5)/14=2.29, ids[3]: (3+3+3+25)/14=2.43 → 순서가 뒤집힌다
      expect(res.body.ranking).toEqual([
        { id: ids[0], total: 5 }, { id: ids[1], total: 4.36 }, { id: ids[3], total: 2.43 }, { id: ids[2], total: 2.29 },
      ]);
      const shortlisted = res.body.candidates.filter((c: Candidate) => c.shortlisted).map((c: Candidate) => c.id);
      expect(shortlisted).toEqual([ids[0], ids[1], ids[3]]);
      expect(res.body.finalCandidateId).toBe(ids[0]);
    });

    test('응답이 3명 미만이면 순위에 넣지 않는다', async () => {
      const t = await setup();
      await surveyWith(t, { [t.ids[0]]: no, [t.ids[1]]: no, [t.ids[2]]: no, [t.ids[3]]: yes }, 2);
      const res = await t.agent.put(`/api/projects/${t.id}/scores`).send({ weights: W3, scores: scoresFor(t.ids) }).expect(200);
      expect(res.body.ranking.map((r: { total: number }) => r.total)).toEqual([5, 4, 3, 1]);
    });

    test('링크에 없는 후보는 수요 없이 계산된다', async () => {
      const t = await setup();
      const { agent, id, ids, otherId } = t;
      await surveyWith(t, { [ids[0]]: yes, [ids[1]]: yes, [ids[2]]: yes, [ids[3]]: yes });
      // 링크를 만든 뒤 관심 후보를 바꾼다: ids[3] 대신 otherId
      await agent.patch(`/api/candidates/${ids[3]}`).send({ interested: false }).expect(200);
      await agent.patch(`/api/candidates/${otherId}`).send({ interested: true }).expect(200);
      await researchAll(agent, id);
      const scores = { [ids[0]]: s(1, 1, 1), [ids[1]]: s(1, 1, 1), [ids[2]]: s(1, 1, 1), [otherId]: s(3, 3, 3) };
      const res = await agent.put(`/api/projects/${id}/scores`).send({ weights: W3, scores }).expect(200);
      // 링크 후보는 수요 5가 더해져 (9+15)/12=2, otherId는 수요 없이 기존 세 기준만으로 3
      expect(res.body.ranking).toEqual([
        { id: otherId, total: 3 }, { id: ids[0], total: 2 }, { id: ids[1], total: 2 }, { id: ids[2], total: 2 },
      ]);
    });

    test('가중치에 demand가 빠지면 400', async () => {
      const { agent, id, ids } = await setup();
      const res = await agent.put(`/api/projects/${id}/scores`).send({ weights: { feasibility: 3, differentiation: 3, interest: 3 }, scores: scoresFor(ids) });
      expect(res.status).toBe(400);
    });
  });
});
