import type { DB } from '../src/db/db';
import { createSession, createProject, getProject, replaceCandidates, updateCandidate, getCandidateOwner, sessionExists } from '../src/db/repo';
import { freshDb } from './helpers';

let d: DB;
beforeEach(async () => { d = await freshDb(); });

test('createProject는 기본 가중치와 profile 단계로 시작한다', async () => {
  const sid = await createSession(d);
  const p = await createProject(d, sid);
  expect(p.step).toBe('profile');
  expect(p.weights).toEqual({ feasibility: 3, differentiation: 3, interest: 3, demand: 3 });
  expect((await getProject(d, p.id, sid))!.candidates).toEqual([]);
});

test('다른 세션으로는 프로젝트를 읽을 수 없다', async () => {
  const p = await createProject(d, await createSession(d));
  expect(await getProject(d, p.id, await createSession(d))).toBeNull();
});

test('replaceCandidates는 순서를 지키고 기존 후보를 지운다', async () => {
  const sid = await createSession(d); const p = await createProject(d, sid);
  await replaceCandidates(d, p.id, [{ title: 'A', problem: 'p', target: 't' }]);
  await replaceCandidates(d, p.id, [{ title: 'B', problem: 'p', target: 't' }, { title: 'C', problem: 'p', target: 't' }]);
  expect((await getProject(d, p.id, sid))!.candidates.map(c => c.title)).toEqual(['B', 'C']);
});

test('updateCandidate는 scores와 research를 JSON으로 왕복한다', async () => {
  const sid = await createSession(d); const p = await createProject(d, sid);
  const [c] = await replaceCandidates(d, p.id, [{ title: 'A', problem: 'p', target: 't' }]);
  const research = { competitors: [{ name: 'X', url: 'https://x.com', summary: 's' }], differentiation: 'd', searchedAt: '2026-12-18T00:00:00Z' };
  await updateCandidate(d, c.id, { interested: true, scores: { feasibility: 5, differentiation: 4, interest: 3 }, research });
  const got = (await getProject(d, p.id, sid))!.candidates[0];
  expect(got.interested).toBe(true);
  expect(got.scores).toEqual({ feasibility: 5, differentiation: 4, interest: 3 });
  expect(got.research).toEqual(research);
});

test('getCandidateOwner는 후보의 프로젝트와 세션을 돌려준다', async () => {
  const sid = await createSession(d); const p = await createProject(d, sid);
  const [c] = await replaceCandidates(d, p.id, [{ title: 'A', problem: 'p', target: 't' }]);
  expect(await getCandidateOwner(d, c.id)).toEqual({ projectId: p.id, sessionId: sid });
  expect(await getCandidateOwner(d, 'nope')).toBeNull();
});

test('sessionExists', async () => {
  const sid = await createSession(d);
  expect(await sessionExists(d, sid)).toBe(true);
  expect(await sessionExists(d, 'nope')).toBe(false);
});

describe('트랜잭션 안의 후보 교체', () => {
  test('교체 뒤 오류가 나면 기존 후보가 그대로 남는다', async () => {
    const sid = await createSession(d); const p = await createProject(d, sid);
    await replaceCandidates(d, p.id, [{ title: '기존', problem: 'p', target: 't' }]);
    await expect(d.transaction(async tx => {
      await replaceCandidates(tx, p.id, [{ title: '새것', problem: 'p', target: 't' }]);
      throw new Error('boom');
    })).rejects.toThrow('boom');
    expect((await getProject(d, p.id, sid))!.candidates.map(c => c.title)).toEqual(['기존']);
  });

  test('성공하면 반영하고 결과를 돌려준다', async () => {
    const sid = await createSession(d); const p = await createProject(d, sid);
    const out = await d.transaction(tx => replaceCandidates(tx, p.id, [{ title: 'A', problem: 'p', target: 't' }]));
    expect(out).toHaveLength(1);
    expect((await getProject(d, p.id, sid))!.candidates).toHaveLength(1);
  });
});
