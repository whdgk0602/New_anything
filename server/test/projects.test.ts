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
