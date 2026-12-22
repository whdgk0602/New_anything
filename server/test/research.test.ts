import type { Candidate } from '@idea/shared';
import { fakeLlm, fakeSearch, testApp } from './helpers';
import { researchCandidate } from '../src/flow/research';
import { createTavilySearch } from '../src/search/client';
import { ApiError, LlmUnavailableError } from '../src/errors';

const cand: Candidate = { id: 'c1', projectId: 'p', title: '회비 정산', problem: '누가 냈는지 헷갈림', target: '동아리', interested: true, shortlisted: false, scores: null, research: null };

describe('researchCandidate', () => {
  test('검색 결과 0건이면 LLM을 부르지 않고 빈 목록', async () => {
    const llm = fakeLlm([]); const search = fakeSearch({});
    const r = await researchCandidate(cand, { llm, search, now: () => new Date('2026-12-19T00:00:00Z') });
    expect(r).toEqual({ competitors: [], differentiation: '', searchedAt: '2026-12-19T00:00:00.000Z' });
    expect(llm.calls).toHaveLength(0);
  });

  test('검색어는 후보 제목과 문제로 만든다', async () => {
    const search = fakeSearch({});
    await researchCandidate(cand, { llm: fakeLlm([]), search });
    expect(search.queries).toEqual(['회비 정산 누가 냈는지 헷갈림 서비스 앱']);
  });

  test('검색 결과에 없는 URL은 버리고 name은 검색 결과 title을 쓴다', async () => {
    const search = fakeSearch({ '회비 정산': [{ title: '모임통장앱', url: 'https://a.com', snippet: 's' }] });
    const llm = fakeLlm([{ competitors: [{ url: 'https://a.com', summary: '회비 관리' }, { url: 'https://fake.com', summary: '지어냄' }], differentiation: '동아리 특화' }]);
    const r = await researchCandidate(cand, { llm, search });
    expect(r.competitors).toEqual([{ name: '모임통장앱', url: 'https://a.com', summary: '회비 관리' }]);
    expect(r.differentiation).toBe('동아리 특화');
    expect(llm.calls[0].user).toContain('https://a.com');
  });

  test('http(s)가 아닌 링크는 검색 결과에 있어도 버린다', async () => {
    const search = fakeSearch({ '회비 정산': [
      { title: '나쁜 링크', url: 'javascript:alert(1)', snippet: 's' },
      { title: 'FTP', url: 'ftp://x.com/a', snippet: 's' },
      { title: '좋은 링크', url: 'HTTPS://ok.com', snippet: 's' },
    ] });
    const llm = fakeLlm([{ competitors: [
      { url: 'javascript:alert(1)', summary: '1' }, { url: 'ftp://x.com/a', summary: '2' }, { url: 'HTTPS://ok.com', summary: '3' },
    ], differentiation: 'd' }]);
    const r = await researchCandidate(cand, { llm, search });
    expect(r.competitors.map(c => c.url)).toEqual(['HTTPS://ok.com']);
  });

  test('같은 URL을 두 번 주면 한 번만 남긴다', async () => {
    const search = fakeSearch({ '회비 정산': [{ title: 'A', url: 'https://a.com', snippet: 's' }] });
    const llm = fakeLlm([{ competitors: [{ url: 'https://a.com', summary: '1' }, { url: 'https://a.com', summary: '2' }], differentiation: 'd' }]);
    const r = await researchCandidate(cand, { llm, search });
    expect(r.competitors).toHaveLength(1);
  });
});

describe('createTavilySearch', () => {
  test('Tavily 형식으로 요청하고 결과를 변환한다', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ results: [{ title: 'T', url: 'https://t.com', content: 'C', score: 0.9 }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const s = createTavilySearch({ apiKey: 'tk', fetchFn });
    await expect(s.search('q', 6)).resolves.toEqual([{ title: 'T', url: 'https://t.com', snippet: 'C' }]);
    expect(calls[0].url).toBe('https://api.tavily.com/search');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tk');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ query: 'q', max_results: 6 });
  });

  test('실패하면 SEARCH_UNAVAILABLE 503', async () => {
    const fetchFn = (async () => new Response('{}', { status: 432 })) as unknown as typeof fetch;
    const err = await createTavilySearch({ apiKey: 'tk', fetchFn }).search('q', 6).catch(e => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 503, code: 'SEARCH_UNAVAILABLE', message: '검색이 잠시 안 되고 있어요. 잠시 후 다시 시도해 주세요.' });
  });

  test('헤더만 오고 본문이 시간 안에 끝나지 않으면 SEARCH_UNAVAILABLE', async () => {
    const fetchFn = (async () =>
      new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(' ')); } }), { status: 200 })) as unknown as typeof fetch;
    const err = await createTavilySearch({ apiKey: 'tk', fetchFn, timeoutMs: 50 }).search('q', 6).catch(e => e);
    expect(err).toMatchObject({ status: 503, code: 'SEARCH_UNAVAILABLE' });
  }, 2000);
});

describe('POST /api/projects/:id/research', () => {
  const profile = {
    answers: { recentHassle: '회비 정산', appRegret: '', repeatInefficiency: '', interests: '' },
    experience: '', constraints: { periodWeeks: 8, budgetKrw: 0, skills: [], skillLevel: 'beginner' },
  };
  const drafts = Array.from({ length: 6 }, (_, i) => ({ title: `후보${i + 1}`, problem: '문제', target: '대학생' }));
  const found = (n: number) => ({ [`후보${n}`]: [{ title: `서비스${n}`, url: `https://s${n}.com`, snippet: 's' }] });
  const answer = (n: number) => ({ competitors: [{ url: `https://s${n}.com`, summary: '요약' }], differentiation: `차별${n}` });

  async function setup(llmAfterCandidates: unknown[], interestedCount: number) {
    const t = await testApp({ llm: [{ candidates: drafts }, ...llmAfterCandidates], search: { ...found(1), ...found(2), ...found(3) } });
    const { body: p } = await t.agent.post('/api/projects');
    await t.agent.put(`/api/projects/${p.id}/profile`).send(profile).expect(200);
    const { body } = await t.agent.post(`/api/projects/${p.id}/candidates/generate`).expect(200);
    for (const c of body.candidates.slice(0, interestedCount)) await t.agent.patch(`/api/candidates/${c.id}`).send({ interested: true });
    return { ...t, id: p.id as string };
  }

  test('관심 후보가 2개면 400', async () => {
    const { agent, id } = await setup([], 2);
    const res = await agent.post(`/api/projects/${id}/research`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: 'SELECT_3_TO_5', message: '관심 있는 후보를 3~5개 골라 주세요.' });
  });

  test('관심 후보가 6개면 400', async () => {
    const { agent, id } = await setup([], 6);
    expect((await agent.post(`/api/projects/${id}/research`)).status).toBe(400);
  });

  test('요청 한 번에 후보 하나씩 조사하고, 다 끝나면 research 단계가 된다', async () => {
    const { agent, search, id } = await setup([answer(1), answer(2), answer(3)], 3);
    const first = await agent.post(`/api/projects/${id}/research`).expect(200);
    expect(first.body.remaining).toBe(2);
    expect(first.body.step).toBe('candidates');
    expect(first.body.candidates[0].research.competitors[0].name).toBe('서비스1');
    expect(first.body.candidates[1].research).toBeNull();
    expect(search.queries).toHaveLength(1);
    await agent.post(`/api/projects/${id}/research`).expect(200);
    const last = await agent.post(`/api/projects/${id}/research`).expect(200);
    expect(last.body.remaining).toBe(0);
    expect(last.body.step).toBe('research');
    expect(last.body.candidates.slice(3).every((c: Candidate) => c.research === null)).toBe(true);
    const again = await agent.post(`/api/projects/${id}/research`).expect(200);
    expect(again.body.remaining).toBe(0);
    expect(search.queries).toHaveLength(3);
  });

  test('중간에 실패하면 앞선 결과는 남고, 다시 하면 남은 후보만 조사한다', async () => {
    const { agent, search, id } = await setup([answer(1), new LlmUnavailableError('down'), answer(2), answer(3)], 3);
    await agent.post(`/api/projects/${id}/research`).expect(200);
    const failed = await agent.post(`/api/projects/${id}/research`);
    expect(failed.status).toBe(503);
    const mid = await agent.get(`/api/projects/${id}`);
    expect(mid.body.candidates[0].research).not.toBeNull();
    expect(mid.body.candidates[1].research).toBeNull();
    await agent.post(`/api/projects/${id}/research`).expect(200);
    const last = await agent.post(`/api/projects/${id}/research`).expect(200);
    expect(last.body.remaining).toBe(0);
    expect(search.queries).toHaveLength(4); // 1, 2(실패), 2, 3
  });

  test('같은 프로젝트의 조사가 진행 중이면 두 번째 요청은 409', async () => {
    const t = await testApp({ llm: [{ candidates: drafts }], searchDelayMs: 100 });
    const { body: p } = await t.agent.post('/api/projects');
    await t.agent.put(`/api/projects/${p.id}/profile`).send(profile).expect(200);
    const { body } = await t.agent.post(`/api/projects/${p.id}/candidates/generate`).expect(200);
    for (const c of body.candidates.slice(0, 3)) await t.agent.patch(`/api/candidates/${c.id}`).send({ interested: true });
    const [a, b] = await Promise.all([t.agent.post(`/api/projects/${p.id}/research`), t.agent.post(`/api/projects/${p.id}/research`)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((a.status === 409 ? a : b).body).toEqual({ code: 'RESEARCH_IN_PROGRESS', message: '이미 비슷한 서비스를 찾고 있어요. 잠시만 기다려 주세요.' });
    expect(t.search.queries).toHaveLength(1);
    const after = await t.agent.post(`/api/projects/${p.id}/research`).expect(200);
    expect(after.body.remaining).toBe(1);
  });
});
