import type { Candidate } from '@idea/shared';
import { fakeLlm, fakeSearch, researchReply, testApp } from './helpers';
import { isArticle, researchCandidates } from '../src/flow/research';
import { createTavilySearch } from '../src/search/client';
import { ApiError, LlmUnavailableError } from '../src/errors';

const cand: Candidate = { id: 'c1', projectId: 'p', title: '회비 정산', problem: '누가 냈는지 헷갈림', target: '동아리', interested: true, shortlisted: false, scores: null, research: null };

const researchOne = async (c: Candidate, deps: Parameters<typeof researchCandidates>[1]) => (await researchCandidates([c], deps))[0];

describe('researchCandidates', () => {
  test('검색 결과 0건이면 LLM을 부르지 않고 빈 목록', async () => {
    const llm = fakeLlm([]); const search = fakeSearch({});
    const r = await researchOne(cand, { llm, search, now: () => new Date('2026-12-19T00:00:00Z') });
    expect(r).toEqual({ competitors: [], differentiation: '', searchedAt: '2026-12-19T00:00:00.000Z' });
    expect(llm.calls).toHaveLength(0);
  });

  test('검색어는 후보 제목과 문제로 만든다', async () => {
    const search = fakeSearch({});
    await researchOne(cand, { llm: fakeLlm([]), search });
    expect(search.queries).toEqual(['회비 정산 누가 냈는지 헷갈림 서비스 앱']);
  });

  test('검색 결과에 없는 URL은 버리고 name은 검색 결과 title을 쓴다', async () => {
    const search = fakeSearch({ '회비 정산': [{ title: '모임통장앱', url: 'https://a.com', snippet: 's' }] });
    const llm = fakeLlm([researchReply([{ competitors: [{ url: 'https://a.com', summary: '회비 관리' }, { url: 'https://fake.com', summary: '지어냄' }], differentiation: '동아리 특화' }])]);
    const r = await researchOne(cand, { llm, search });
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
    const llm = fakeLlm([researchReply([{ competitors: [
      { url: 'javascript:alert(1)', summary: '1' }, { url: 'ftp://x.com/a', summary: '2' }, { url: 'HTTPS://ok.com', summary: '3' },
    ], differentiation: 'd' }])]);
    const r = await researchOne(cand, { llm, search });
    expect(r.competitors.map(c => c.url)).toEqual(['HTTPS://ok.com']);
  });

  test('기사, 블로그, 영상은 AI에 보내기 전에 뺀다', async () => {
    const urls = ['https://a.com', 'https://a.tistory.com/1', 'https://m.blog.naver.com/x', 'https://www.dailian.co.kr/news/view/1', 'https://x.com/news/articleView.html?idxno=1', 'https://youtu.be/1', 'https://newsletter.kr', 'https://play.google.com/store/apps/details?id=a'];
    expect(urls.filter(u => !isArticle(u))).toEqual(['https://a.com', 'https://newsletter.kr', 'https://play.google.com/store/apps/details?id=a']);
  });

  test('같은 URL을 두 번 주면 한 번만 남긴다', async () => {
    const search = fakeSearch({ '회비 정산': [{ title: 'A', url: 'https://a.com', snippet: 's' }] });
    const llm = fakeLlm([researchReply([{ competitors: [{ url: 'https://a.com', summary: '1' }, { url: 'https://a.com', summary: '2' }], differentiation: 'd' }])]);
    const r = await researchOne(cand, { llm, search });
    expect(r.competitors).toHaveLength(1);
  });

  test('여러 후보를 AI에 한 번만 묻고, 후보 순서대로 돌려준다', async () => {
    const hit = (n: number) => [{ title: `앱${n}`, url: `https://${n}.com`, snippet: 's' }];
    const search = fakeSearch({ 가: hit(1), 다: hit(3) }); // '나'는 검색 결과가 없다
    const llm = fakeLlm([{ results: [
      { no: 3, competitors: [{ url: 'https://3.com', summary: '셋' }, { url: 'https://1.com', summary: '다른 후보의 결과' }], differentiation: 'd3' },
      { no: 1, competitors: [{ url: 'https://1.com', summary: '하나' }], differentiation: 'd1' },
    ] }]);
    const r = await researchCandidates(['가', '나', '다'].map(title => ({ title, problem: 'p', target: 't' })), { llm, search });
    expect(llm.calls).toHaveLength(1);
    expect(r.map(x => x.competitors.map(c => c.name))).toEqual([['앱1'], [], ['앱3']]);
    expect(r.map(x => x.differentiation)).toEqual(['d1', '', 'd3']);
  });

  test('답에서 빠진 후보가 있으면 올바른 답으로 보지 않는다', async () => {
    const search = fakeSearch({ 가: [{ title: 'A', url: 'https://a.com', snippet: 's' }], 나: [{ title: 'B', url: 'https://b.com', snippet: 's' }] });
    const llm = fakeLlm([researchReply([{ competitors: [], differentiation: '' }])]);
    await expect(researchCandidates(['가', '나'].map(title => ({ title, problem: 'p', target: 't' })), { llm, search })).rejects.toBeInstanceOf(LlmUnavailableError);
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

test('이름에서 보이지 않는 글자를 뺀다', async () => {
  const url = 'https://a.com';
  const [r] = await researchCandidates([{ title: 't', problem: 'p', target: 't' }], {
    llm: { completeJson: async () => ({ results: [{ no: 1, competitors: [{ url, summary: 's' }], differentiation: '' }] }) } as never,
    search: { search: async () => [{ title: '\u200EFridgeTrack ', url, snippet: 's' }] },
  });
  expect(r.competitors[0].name).toBe('FridgeTrack');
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

  test('관심 후보가 없으면 400', async () => {
    const { agent, id } = await setup([], 0);
    const res = await agent.post(`/api/projects/${id}/research`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: 'SELECT_1_TO_5', message: '관심 있는 후보를 1~5개 골라 주세요.' });
  });

  test('하나만 골라도 조사하고, 점수 없이 최종으로 정할 수 있다. 둘 이상이면 점수가 있어야 한다', async () => {
    const { agent, id } = await setup([researchReply([answer(1)]), researchReply([answer(2)])], 1);
    const { body } = await agent.post(`/api/projects/${id}/research`).expect(200);
    const [a, b] = body.candidates;
    const done = await agent.post(`/api/projects/${id}/final`).send({ candidateId: a.id, reason: '바로 골랐다' }).expect(200);
    expect(done.body).toMatchObject({ step: 'brief', finalCandidateId: a.id, decision: { reason: '바로 골랐다', count: 1, total: null, others: [] } });
    await agent.post(`/api/projects/${id}/final`).send({ candidateId: b.id }).expect(400);
    await agent.patch(`/api/candidates/${b.id}`).send({ interested: true }).expect(200);
    await agent.post(`/api/projects/${id}/final`).send({ candidateId: a.id }).expect(400);
  });

  test('관심 후보가 6개면 400', async () => {
    const { agent, id } = await setup([], 6);
    expect((await agent.post(`/api/projects/${id}/research`)).status).toBe(400);
  });

  test('고른 후보를 한 번에 조사하고 research 단계가 된다. 다시 불러도 또 조사하지 않는다', async () => {
    const { agent, llm, search, id } = await setup([researchReply([answer(1), answer(2), answer(3)])], 3);
    const { body } = await agent.post(`/api/projects/${id}/research`).expect(200);
    expect(body.step).toBe('research');
    expect(body.candidates.slice(0, 3).map((c: Candidate) => c.research?.competitors[0].name)).toEqual(['서비스1', '서비스2', '서비스3']);
    expect(body.candidates.slice(3).every((c: Candidate) => c.research === null)).toBe(true);
    await agent.post(`/api/projects/${id}/research`).expect(200);
    expect(search.queries).toHaveLength(3);
    expect(llm.calls).toHaveLength(2); // 후보 만들기 1번, 조사 1번
  });

  test('나중에 고른 후보만 새로 조사한다', async () => {
    const { agent, search, id } = await setup([researchReply([answer(1), answer(2), answer(3)])], 3);
    const { body } = await agent.post(`/api/projects/${id}/research`).expect(200);
    await agent.patch(`/api/candidates/${body.candidates[3].id}`).send({ interested: true }).expect(200);
    const again = await agent.post(`/api/projects/${id}/research`).expect(200);
    expect(again.body.candidates[3].research).toMatchObject({ competitors: [] });
    expect(again.body.candidates[0].research.differentiation).toBe('차별1');
    expect(search.queries).toHaveLength(4);
  });

  test('실패하면 503이고 단계와 결과가 그대로라 다시 할 수 있다', async () => {
    const { agent, id } = await setup([new LlmUnavailableError('down'), researchReply([answer(1), answer(2), answer(3)])], 3);
    expect((await agent.post(`/api/projects/${id}/research`)).status).toBe(503);
    const mid = await agent.get(`/api/projects/${id}`);
    expect(mid.body.step).toBe('candidates');
    expect(mid.body.candidates[0].research).toBeNull();
    const retry = await agent.post(`/api/projects/${id}/research`).expect(200);
    expect(retry.body.step).toBe('research');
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
    expect(t.search.queries).toHaveLength(3);
  });
});
