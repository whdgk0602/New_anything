import { createWeeklyTopics, weekOf } from '../src/flow/topics';
import { fakeLlm, fakeSearch, freshDb, testApp } from './helpers';

const hits = [1, 2, 3].map(n => ({ title: `글${n}`, url: `https://${n}.com`, snippet: 's' }));
const search = () => fakeSearch({ 트렌드: hits, 취미: hits });
const names = ['러닝', '필사', '중고 거래'];
const answer = { topics: names.map((name, i) => ({ name, url: `https://${i + 1}.com` })) };
const thu = new Date('2026-12-24T03:00:00Z');

async function setup(llm: ReturnType<typeof fakeLlm>) {
  const db = await freshDb();
  await db.query('TRUNCATE weekly_topics');
  let now = thu;
  return { db, get: createWeeklyTopics({ db, llm, search: search(), now: () => now }), setNow: (d: string) => { now = new Date(d); } };
}

test('주는 한국 시간 월요일에 바뀐다', () => {
  expect(weekOf(thu)).toBe('2026-12-21');
  expect(weekOf(new Date('2026-12-27T14:59:00Z'))).toBe('2026-12-21');
  expect(weekOf(new Date('2026-12-27T15:00:00Z'))).toBe('2026-12-28');
});

test('그 주에 한 번만 뽑고, 다음 주에는 지난 것을 주면서 새로 뽑는다', async () => {
  const llm = fakeLlm([answer, answer]);
  const { get, setNow } = await setup(llm);
  expect(await get()).toBeNull(); // 기다리게 하지 않는다
  await get();
  await vi.waitFor(async () => expect(await get()).toEqual({ week: '2026-12-21', ...answer }));
  expect(llm.calls).toHaveLength(1);
  setNow('2026-12-28T03:00:00Z');
  expect((await get())!.week).toBe('2026-12-21');
  await vi.waitFor(async () => expect((await get())!.week).toBe('2026-12-28'));
  expect(llm.calls).toHaveLength(2);
});

test('검색 결과에 없는 출처가 있으면 저장하지 않고, 6시간 뒤에 다시 한다', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const llm = fakeLlm([{ topics: [...answer.topics.slice(0, 2), { name: '캠핑', url: 'https://fake.com' }] }, answer]);
  const { get, setNow } = await setup(llm);
  await get();
  await vi.waitFor(() => expect(warn).toHaveBeenCalled());
  expect(await get()).toBeNull();
  expect(llm.calls).toHaveLength(1);
  setNow('2026-12-24T09:00:00Z');
  await get();
  await vi.waitFor(async () => expect(await get()).not.toBeNull());
  warn.mockRestore();
});

test('GET /api/topics는 저장된 분야를 준다', async () => {
  const { agent, db } = await testApp();
  await db.query('TRUNCATE weekly_topics');
  await db.query('INSERT INTO weekly_topics (week, topics) VALUES ($1, $2)', [weekOf(new Date()), JSON.stringify(answer.topics)]);
  expect((await agent.get('/api/topics').expect(200)).body.topics).toEqual(answer.topics);
});
