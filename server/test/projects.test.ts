import request from 'supertest';
import { testApp } from './helpers';

test('POST /api/projects는 sid 쿠키를 주고 프로젝트를 만든다', async () => {
  const { app } = await testApp();
  const res = await request(app).post('/api/projects');
  expect(res.status).toBe(201);
  expect(res.headers['set-cookie'][0]).toMatch(/sid=.*HttpOnly/);
  expect(res.body.step).toBe('profile');
});

test('같은 쿠키로는 다시 읽을 수 있다', async () => {
  const { agent } = await testApp();
  const { body } = await agent.post('/api/projects');
  const res = await agent.get(`/api/projects/${body.id}`);
  expect(res.status).toBe(200);
  expect(res.body.id).toBe(body.id);
});

test('쿠키가 다르거나 없으면 404와 한국어 문구', async () => {
  const { app, agent } = await testApp();
  const { body } = await agent.post('/api/projects');
  const res = await request(app).get(`/api/projects/${body.id}`);
  expect(res.status).toBe(404);
  expect(res.body).toEqual({ code: 'PROJECT_NOT_FOUND', message: '진행 중인 기록을 찾을 수 없어요' });
});

test('DB에 없는 sid 쿠키는 새 세션으로 바꾼다', async () => {
  const { app } = await testApp();
  const res = await request(app).post('/api/projects').set('Cookie', 'sid=forged');
  expect(res.status).toBe(201);
  expect(res.headers['set-cookie'][0]).toMatch(/sid=/);
  expect(res.headers['set-cookie'][0]).not.toMatch(/sid=forged/);
});

describe('이어서 하기 목록', () => {
  const profile = (recentHassle: string) => ({
    answers: { recentHassle: '', appRegret: recentHassle, repeatInefficiency: '', interests: '' }, experience: '',
    constraints: { periodWeeks: 8, budgetKrw: 0, skills: [], skillLevel: 'beginner' },
  });

  test('질문에 답한 내 기록만 최근 것부터 보여준다', async () => {
    const { agent, app } = await testApp();
    const { body: a } = await agent.post('/api/projects');
    const { body: b } = await agent.post('/api/projects');
    await agent.post('/api/projects'); // 답하지 않은 빈 기록
    await agent.put(`/api/projects/${b.id}/profile`).send(profile('두 번째')).expect(200);
    await new Promise(r => setTimeout(r, 5));
    await agent.put(`/api/projects/${a.id}/profile`).send(profile('첫 번째')).expect(200);
    const { body } = await agent.get('/api/projects').expect(200);
    expect(body).toEqual([
      { id: a.id, step: 'candidates', title: '첫 번째', respondents: 0 },
      { id: b.id, step: 'candidates', title: '두 번째', respondents: 0 },
    ]);
    const other = request.agent(app);
    await other.post('/api/projects');
    expect((await other.get('/api/projects')).body).toEqual([]);
  });

  test('처음 온 사람에게는 빈 목록을 주고 세션을 만들지 않는다', async () => {
    const { agent, db } = await testApp();
    const res = await agent.get('/api/projects').expect(200);
    expect(res.body).toEqual([]);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await db.query('SELECT 1 FROM sessions')).toHaveLength(0);
  });
});
