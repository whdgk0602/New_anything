import { openDb } from '../src/db/db';
import { createSession, createProject, getProject, replaceCandidates, updateCandidate, getCandidateOwner, sessionExists } from '../src/db/repo';

const db = () => openDb(':memory:');

test('createProject는 기본 가중치와 profile 단계로 시작한다', () => {
  const d = db(); const sid = createSession(d);
  const p = createProject(d, sid);
  expect(p.step).toBe('profile');
  expect(p.weights).toEqual({ feasibility: 3, differentiation: 3, interest: 3 });
  expect(getProject(d, p.id, sid)!.candidates).toEqual([]);
});

test('다른 세션으로는 프로젝트를 읽을 수 없다', () => {
  const d = db(); const p = createProject(d, createSession(d));
  expect(getProject(d, p.id, createSession(d))).toBeNull();
});

test('replaceCandidates는 순서를 지키고 기존 후보를 지운다', () => {
  const d = db(); const sid = createSession(d); const p = createProject(d, sid);
  replaceCandidates(d, p.id, [{ title: 'A', problem: 'p', target: 't' }]);
  replaceCandidates(d, p.id, [{ title: 'B', problem: 'p', target: 't' }, { title: 'C', problem: 'p', target: 't' }]);
  expect(getProject(d, p.id, sid)!.candidates.map(c => c.title)).toEqual(['B', 'C']);
});

test('updateCandidate는 scores와 research를 JSON으로 왕복한다', () => {
  const d = db(); const sid = createSession(d); const p = createProject(d, sid);
  const [c] = replaceCandidates(d, p.id, [{ title: 'A', problem: 'p', target: 't' }]);
  const research = { competitors: [{ name: 'X', url: 'https://x.com', summary: 's' }], differentiation: 'd', searchedAt: '2026-12-18T00:00:00Z' };
  updateCandidate(d, c.id, { interested: true, scores: { feasibility: 5, differentiation: 4, interest: 3 }, research });
  const got = getProject(d, p.id, sid)!.candidates[0];
  expect(got.interested).toBe(true);
  expect(got.scores).toEqual({ feasibility: 5, differentiation: 4, interest: 3 });
  expect(got.research).toEqual(research);
});

test('getCandidateOwner는 후보의 프로젝트와 세션을 돌려준다', () => {
  const d = db(); const sid = createSession(d); const p = createProject(d, sid);
  const [c] = replaceCandidates(d, p.id, [{ title: 'A', problem: 'p', target: 't' }]);
  expect(getCandidateOwner(d, c.id)).toEqual({ projectId: p.id, sessionId: sid });
  expect(getCandidateOwner(d, 'nope')).toBeNull();
});

test('sessionExists', () => {
  const d = db(); const sid = createSession(d);
  expect(sessionExists(d, sid)).toBe(true);
  expect(sessionExists(d, 'nope')).toBe(false);
});
