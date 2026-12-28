import type { Candidate, Competitor, ProjectView, Research } from '@idea/shared';
import request from 'supertest';
import { updateCandidate, updateProject } from '../src/db/repo';
import { testApp } from './helpers';

const profile = {
  answers: { recentHassle: '알바 대타 구하기', appRegret: '', repeatInefficiency: '', interests: '' }, experience: '',
  constraints: { periodWeeks: 8, budgetKrw: 0, skills: ['React'], skillLevel: 'beginner' },
};
const drafts = Array.from({ length: 5 }, (_, i) => ({ title: `후보${i + 1}`, problem: `문제${i + 1}`, target: '대학생' }));
const app = (n: number): Competitor => ({ name: `앱${n}`, url: `https://${n}.com`, summary: 's' });
const research = (...n: number[]): Research => ({ competitors: n.map(app), differentiation: '원래 차이', searchedAt: 't' });
const variant = (n: number, checks: string[] = []) => ({ title: `변형${n}`, problem: `변형 문제${n}`, target: '알바생', before: `전${n}`, after: `달라진 점${n}`, how: `장면${n}`, result: `결과${n}`, checks });
const three = { variants: [variant(1, ['근무표를 구할 수 있는지']), variant(2), variant(3)] };
const scores = { feasibility: 3, differentiation: 3, interest: 3 };

/** 후보 5개 중 앞의 n개를 고르고 조사까지 마친 상태 */
async function setup(llm: unknown[], n = 3) {
  const t = await testApp({ llm: [{ candidates: drafts }, ...llm] });
  const { body: p } = await t.agent.post('/api/projects');
  await t.agent.put(`/api/projects/${p.id}/profile`).send(profile).expect(200);
  const { body } = await t.agent.post(`/api/projects/${p.id}/candidates/generate`).expect(200);
  const ids: string[] = body.candidates.map((c: Candidate) => c.id);
  for (let i = 0; i < n; i++) await updateCandidate(t.db, ids[i], { interested: true, research: research(i + 1, 9) });
  await updateProject(t.db, p.id, { step: 'research' });
  const post = (path: string, body?: object) => t.agent.post(`/api${path}`).send(body);
  const read = async (): Promise<ProjectView> => (await t.agent.get(`/api/projects/${p.id}`)).body;
  return { ...t, id: p.id as string, ids, post, read };
}

test('변형안 3개를 받아 저장하고, 아직 후보는 바꾸지 않는다', async () => {
  const { post, read, ids, llm } = await setup([three]);
  await post(`/candidates/${ids[0]}/variants`, { kind: 'narrow', note: '우리 매장만' }).expect(200);
  const p = await read();
  expect(p.step).toBe('refine');
  expect(p.candidates[0].title).toBe('후보1');
  expect(p.candidates[0].variants).toMatchObject({ kind: 'narrow', withId: null });
  expect(p.candidates[0].variants!.items).toHaveLength(3);
  const sent = llm.calls[1].user;
  for (const text of ['대상 좁히기', '후보1', '앱1', '우리 매장만', '"periodWeeks":8']) expect(sent).toContain(text);
  for (const way of ['사람:', '때와 장소:', '경험:']) expect(sent).toContain(way); // 안마다 다른 방향
  expect(sent).not.toContain('후보2');
});

test('변형안이 2개만 와도 받고, 없는 번호로는 바꿀 수 없다', async () => {
  const { post, read, ids } = await setup([{ variants: [variant(1), variant(2)] }]);
  await post(`/candidates/${ids[0]}/variants`, { kind: 'change' }).expect(200);
  await post(`/candidates/${ids[0]}/refine`, { index: 2 }).expect(400);
  expect((await read()).candidates[0]).toMatchObject({ title: '후보1', variants: { items: [{ title: '변형1' }, { title: '변형2' }] } });
});

test('변형안이 1개뿐이면 503이고 저장하지 않는다', async () => {
  const { post, read, ids } = await setup([{ variants: [variant(1)] }]);
  await post(`/candidates/${ids[0]}/variants`, { kind: 'change' }).expect(503);
  expect((await read()).candidates[0].variants).toBeNull();
});

test('바꾸면 내용이 바뀌고 조사 결과를 이어받으며, 점수·최종 선택·기획서는 지워진다', async () => {
  const { post, read, ids, db, id } = await setup([three]);
  await post(`/candidates/${ids[0]}/variants`, { kind: 'narrow' }).expect(200);
  for (const cid of ids.slice(0, 3)) await updateCandidate(db, cid, { scores, shortlisted: true });
  await updateProject(db, id, { step: 'brief', finalCandidateId: ids[1], brief: { title: 'x' } as never });
  await post(`/candidates/${ids[0]}/refine`, { index: 0 }).expect(200);
  const p = await read();
  expect(p).toMatchObject({ step: 'refine', finalCandidateId: null, brief: null });
  expect(p.candidates[0]).toMatchObject({
    title: '변형1', problem: '변형 문제1', target: '알바생', how: '장면1', scores: null, variants: null,
    research: { competitors: [app(1), app(9)], differentiation: '달라진 점1' },
    refinement: { original: { title: '후보1', research: { differentiation: '원래 차이' } }, kind: 'narrow', change: '달라진 점1', before: '전1', result: '결과1', checks: ['근무표를 구할 수 있는지'], merged: [] },
  });
  expect(p.candidates[1].scores).toEqual(scores);
  expect(p.candidates.some(c => c.shortlisted)).toBe(false);
});

test('변형안을 받기만 하면 기획서와 단계는 그대로다', async () => {
  const { post, read, ids, db, id } = await setup([three]);
  await updateProject(db, id, { step: 'brief', finalCandidateId: ids[1], brief: { title: 'x', evidence: {} } as never });
  await post(`/candidates/${ids[0]}/variants`, { kind: 'narrow' }).expect(200);
  expect(await read()).toMatchObject({ step: 'brief', finalCandidateId: ids[1], brief: { title: 'x' } });
});

test('합치면 상대 선택이 풀리고 비슷한 서비스를 겹치지 않게 모은다. 되돌리면 둘 다 돌아온다', async () => {
  const { post, read, ids, llm } = await setup([three]);
  await post(`/candidates/${ids[0]}/variants`, { kind: 'merge', withId: ids[1] }).expect(200);
  expect(llm.calls[1].user).toContain('후보2');
  await post(`/candidates/${ids[0]}/refine`, { index: 1 }).expect(200);
  let p = await read();
  expect(p.candidates.map(c => c.interested)).toEqual([true, false, true, false, false]);
  expect(p.candidates[0].research!.competitors.map(c => c.name)).toEqual(['앱1', '앱9', '앱2']);
  expect(p.candidates[0].refinement!.merged).toEqual([{ id: ids[1], title: '후보2' }]);
  await post(`/candidates/${ids[0]}/refine/undo`).expect(200);
  p = await read();
  expect(p.candidates.map(c => c.interested)).toEqual([true, true, true, false, false]);
  expect(p.candidates[0]).toMatchObject({ title: '후보1', problem: '문제1', target: '대학생', refinement: null, research: research(1, 9) });
});

test('여러 번 다듬어도 처음 내용은 맨 처음 것이다', async () => {
  const { post, read, ids } = await setup([three, three]);
  for (const index of [0, 2]) {
    await post(`/candidates/${ids[0]}/variants`, { kind: 'change' }).expect(200);
    await post(`/candidates/${ids[0]}/refine`, { index }).expect(200);
  }
  const c = (await read()).candidates[0];
  expect(c.title).toBe('변형3');
  expect(c.refinement!.original.title).toBe('후보1');
});

test('고른 후보가 2개면 합칠 수 없고, 자기 자신이나 고르지 않은 후보와도 합칠 수 없다', async () => {
  const two = await setup([three], 2);
  const few = await two.post(`/candidates/${two.ids[0]}/variants`, { kind: 'merge', withId: two.ids[1] });
  expect([few.status, few.body.code]).toEqual([400, 'TOO_FEW_TO_MERGE']);
  const { post, ids, llm } = await setup([three]);
  for (const withId of [ids[0], ids[4], undefined]) {
    const res = await post(`/candidates/${ids[0]}/variants`, { kind: 'merge', withId });
    expect([res.status, res.body.code]).toEqual([400, 'PARTNER_REQUIRED']);
  }
  expect(llm.calls).toHaveLength(1); // 후보 만들기만. 잘못된 요청에 AI 횟수를 쓰지 않는다
});

test('변형안을 받은 뒤 합칠 상대의 선택을 풀었으면 바꿀 수 없다', async () => {
  const { post, ids, agent, read } = await setup([three], 4);
  await post(`/candidates/${ids[0]}/variants`, { kind: 'merge', withId: ids[1] }).expect(200);
  await agent.patch(`/api/candidates/${ids[1]}`).send({ interested: false }).expect(200);
  await post(`/candidates/${ids[0]}/refine`, { index: 0 }).expect(400);
  expect((await read()).candidates[0].title).toBe('후보1');
});

test('응답 링크를 만들면 받기, 바꾸기, 되돌리기를 모두 막는다. 마감해도 풀리지 않는다', async () => {
  const { post, ids, id, read } = await setup([three, three]);
  await post(`/candidates/${ids[0]}/variants`, { kind: 'narrow' }).expect(200);
  await post(`/candidates/${ids[0]}/refine`, { index: 0 }).expect(200);
  await post(`/candidates/${ids[1]}/variants`, { kind: 'narrow' }).expect(200);
  await post(`/projects/${id}/survey`).expect(200);
  await post(`/projects/${id}/survey/close`).expect(200);
  for (const res of [
    await post(`/candidates/${ids[2]}/variants`, { kind: 'narrow' }),
    await post(`/candidates/${ids[1]}/refine`, { index: 0 }),
    await post(`/candidates/${ids[0]}/refine/undo`),
  ]) expect([res.status, res.body.code]).toEqual([409, 'SURVEY_LOCKED']);
  expect((await read()).candidates.slice(0, 2).map(c => c.title)).toEqual(['변형1', '후보2']);
});

test('남의 후보는 404, 조사하지 않은 후보는 400, 잘못된 값은 400', async () => {
  const { app: server, post, ids } = await setup([three]);
  for (const path of ['variants', 'refine', 'refine/undo'])
    await request(server).post(`/api/candidates/${ids[0]}/${path}`).send({ kind: 'narrow', index: 0 }).expect(404);
  await post(`/candidates/${ids[4]}/variants`, { kind: 'narrow' }).expect(400);
  await post(`/candidates/${ids[0]}/variants`, { kind: 'other' }).expect(400);
  await post(`/candidates/${ids[0]}/variants`, { kind: 'narrow', note: '가'.repeat(201) }).expect(400);
  await post(`/candidates/${ids[0]}/refine`, { index: 0 }).expect(400); // 받은 변형안이 없다
  await post(`/candidates/${ids[0]}/refine/undo`).expect(400);
});
