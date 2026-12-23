import type { Candidate, CriterionScores, ProjectView, Weights } from '@idea/shared';
import { makeDecision } from '../src/flow/decision';
import { updateCandidate, updateProject } from '../src/db/repo';
import { testApp } from './helpers';

const s = (feasibility: number, differentiation: number, interest: number): CriterionScores => ({ feasibility, differentiation, interest });
const W: Weights = { feasibility: 3, differentiation: 3, interest: 3, demand: 3 };
const cand = (id: string, scores: CriterionScores | null, interested = true) =>
  ({ id, title: `후보${id}`, interested, scores }) as Candidate;
const project = (candidates: Candidate[], weights = W, demand: Record<string, number | null> = {}) =>
  ({ candidates, weights, survey: { results: Object.fromEntries(Object.entries(demand).map(([k, score]) => [k, { score }])) } }) as unknown as ProjectView;

test('순위와 총점, 고르지 않은 후보의 가장 낮은 기준을 남긴다', () => {
  const d = makeDecision(project([cand('a', s(5, 4, 5)), cand('b', s(4, 2, 4)), cand('c', s(1, 2, 3)), cand('d', null, false)]), 'a', '매주 겪어서');
  expect(d).toEqual({
    reason: '매주 겪어서', rank: 1, count: 3, total: 4.67,
    others: [
      { title: '후보b', total: 3.33, weakest: { key: 'differentiation', score: 2 } },
      { title: '후보c', total: 2, weakest: { key: 'feasibility', score: 1 } },
    ],
  });
});

test('총점이 같거나 더 높은 후보에는 약점을 적지 않는다', () => {
  const d = makeDecision(project([cand('a', s(3, 3, 3)), cand('b', s(5, 1, 5)), cand('c', s(3, 3, 3))]), 'a', '');
  expect(d.rank).toBe(2);
  expect(d.others.map(o => o.weakest)).toEqual([null, null]);
});

test('가중치가 0인 기준은 빼고, 같으면 가중치가 큰 기준을, 그래도 같으면 앞선 기준을 쓴다', () => {
  const weakest = (scores: CriterionScores, w: Partial<Weights>) =>
    makeDecision(project([cand('a', s(5, 5, 5)), cand('b', scores)], { ...W, ...w }), 'a', '').others[0].weakest!.key;
  expect(weakest(s(1, 2, 3), { feasibility: 0 })).toBe('differentiation');
  expect(weakest(s(2, 2, 4), { differentiation: 5 })).toBe('differentiation');
  expect(weakest(s(4, 2, 2), {})).toBe('differentiation');
  expect(weakest(s(2, 3, 4), { feasibility: 0, differentiation: 0, interest: 0 })).toBe('feasibility'); // 응답이 없어 수요 가중치만 남은 경우
  expect(weakest(s(2, 3, 4), { feasibility: 0, differentiation: 0, interest: 0, demand: 0 })).toBe('feasibility');
});

test('응답이 충분한 수요도 약점이 될 수 있고, 부족하면 뺀다', () => {
  const at = (score: number | null) => makeDecision(project([cand('a', s(5, 5, 5)), cand('b', s(3, 3, 3))], W, { b: score }), 'a', '').others[0].weakest!.key;
  expect(at(1.5)).toBe('demand');
  expect(at(null)).toBe('feasibility');
});

describe('API', () => {
  const draft = { problem: 'p', target: 't', differentiation: 'd', scope: ['f'], schedule: [{ week: 1, task: 't' }] };
  async function setup() {
    const t = await testApp({ llm: [{ candidates: Array.from({ length: 5 }, (_, i) => ({ title: `후보${i}`, problem: 'p', target: 't' })) }, draft] });
    const { body: p } = await t.agent.post('/api/projects');
    await t.agent.put(`/api/projects/${p.id}/profile`).send({
      answers: { recentHassle: 'x', appRegret: '', repeatInefficiency: '', interests: '' }, experience: '',
      constraints: { periodWeeks: 8, budgetKrw: 0, skills: [], skillLevel: 'beginner' },
    }).expect(200);
    const { body } = await t.agent.post(`/api/projects/${p.id}/candidates/generate`).expect(200);
    const ids: string[] = body.candidates.map((c: Candidate) => c.id);
    for (const [i, cid] of ids.slice(0, 3).entries())
      await updateCandidate(t.db, cid, { interested: true, shortlisted: i < 2, scores: s(5 - i, 5 - i, 5 - i), research: { competitors: [], differentiation: '', searchedAt: 't' } });
    const url = `/api/projects/${p.id}`;
    return { ...t, id: p.id as string, ids, url };
  }

  test('정할 때 기록하고, 기획서를 고칠 때 이유만 바꿀 수 있다', async () => {
    const { agent, ids, url } = await setup();
    const { body } = await agent.post(`${url}/final`).send({ candidateId: ids[1], reason: ' 바로 써 볼 수 있어서 ' }).expect(200);
    expect(body.decision).toMatchObject({ reason: '바로 써 볼 수 있어서', rank: 2, count: 3, total: 4 });
    await agent.post(`${url}/brief/generate`).expect(200);
    const kept = await agent.put(`${url}/brief`).send(draft).expect(200);
    expect(kept.body.decision.reason).toBe('바로 써 볼 수 있어서');
    const edited = await agent.put(`${url}/brief`).send({ ...draft, reason: '고친 이유', decision: { rank: 1 } }).expect(200);
    expect(edited.body.decision).toEqual({ ...body.decision, reason: '고친 이유' });
    expect(edited.body.brief).not.toHaveProperty('reason');
    await agent.post(`${url}/final`).send({ candidateId: ids[1], reason: '가'.repeat(201) }).expect(400);
  });

  test('최종 선택을 비우면 기록도 보이지 않는다', async () => {
    const { agent, db, id, ids, url } = await setup();
    await agent.post(`${url}/final`).send({ candidateId: ids[0] }).expect(200);
    await updateProject(db, id, { finalCandidateId: null });
    expect((await agent.get(url)).body.decision).toBeNull();
  });
});
