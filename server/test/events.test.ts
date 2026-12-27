import { readFileSync } from 'node:fs';
import { LlmDailyLimitError } from '../src/errors';
import { testApp } from './helpers';

const profile = {
  answers: { recentHassle: '비밀 내용', appRegret: '', repeatInefficiency: '', interests: '' },
  experience: '', constraints: { periodWeeks: 8, budgetKrw: 0, skills: [], skillLevel: 'beginner' },
};
const drafts = { candidates: Array.from({ length: 5 }, (_, i) => ({ title: `후보${i}`, problem: 'p', target: 't' })) };

test('단계, 결과, 걸린 시간을 남기고, 정리용 SQL이 사람 수와 실패 이유를 센다', async () => {
  const { agent, db } = await testApp({ llm: [new LlmDailyLimitError('x'), drafts] });
  const { body: p } = await agent.post('/api/projects');
  await agent.put(`/api/projects/${p.id}/profile`).send(profile).expect(200);
  const failed = await agent.post(`/api/projects/${p.id}/candidates/generate`).expect(503);
  expect(failed.body).toEqual({ code: 'AI_DAILY_LIMIT', message: '오늘 쓸 수 있는 AI 횟수를 다 썼어요. 매일 오전 9시에 다시 채워져요.' });
  await agent.post(`/api/projects/${p.id}/candidates/generate`).expect(200);

  // 기록은 응답을 보낸 뒤에 저장된다
  await vi.waitFor(async () => expect(await db.query('SELECT 1 FROM events')).toHaveLength(3));
  const rows = await db.query('SELECT project_id, kind, status, code FROM events ORDER BY id');
  expect(rows).toEqual([
    { project_id: p.id, kind: 'profile', status: 200, code: null },
    { project_id: p.id, kind: 'candidates', status: 503, code: 'AI_DAILY_LIMIT' },
    { project_id: p.id, kind: 'candidates', status: 200, code: null },
  ]);
  expect(JSON.stringify(await db.query('SELECT * FROM events'))).not.toContain('비밀');

  const sql = readFileSync(new URL('../../docs/planning/student-test.sql', import.meta.url), 'utf8');
  const [funnel, reasons] = sql.split(/;\s*$/m).filter(q => q.trim());
  const steps = await db.query<Record<string, unknown>>(funnel);
  expect(steps).toHaveLength(12);
  expect(steps.slice(0, 6).map(r => r['사람 수'])).toEqual([1, 0, 1, 0, 1, 0]);
  expect((await db.query<Record<string, unknown>>(reasons)).map(r => [r['단계'], r.code, r['횟수']])).toEqual([
    ['candidates', null, 1], ['candidates', 'AI_DAILY_LIMIT', 1], ['profile', null, 1],
  ]);
});

test('기록을 저장하지 못해도 요청은 성공한다', async () => {
  const { agent, db } = await testApp();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { body: p } = await agent.post('/api/projects');
  await db.query('ALTER TABLE events RENAME TO events_off');
  try {
    await agent.put(`/api/projects/${p.id}/profile`).send(profile).expect(200);
    await vi.waitFor(() => expect(warn).toHaveBeenCalledWith('[events] 저장 실패:', expect.any(String)));
  } finally {
    await db.query('ALTER TABLE events_off RENAME TO events');
    warn.mockRestore();
  }
});
