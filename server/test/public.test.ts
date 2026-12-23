import express from 'express';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { fakeLlm, fakeSearch, freshDb, testApp } from './helpers';
import { createApp, type Limits } from '../src/app';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPages } from '../src/page';
import { rateLimit } from '../src/rateLimit';
import { errorHandler } from '../src/errors';

const profile = {
  answers: { recentHassle: '회비 정산', appRegret: '', repeatInefficiency: '', interests: '' },
  experience: '', constraints: { periodWeeks: 8, budgetKrw: 0, skills: [], skillLevel: 'beginner' },
};
const RATE_LIMITED = { code: 'RATE_LIMITED', message: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.' };

describe('세션은 프로젝트를 만들 때만 생긴다', () => {
  test('쿠키 없이 조회하면 404이고 세션 행을 만들지 않는다', async () => {
    const t = await testApp();
    await t.agent.get('/api/projects/nope').expect(404);
    await t.agent.post('/api/projects/nope/research').expect(404);
    expect(await t.db.query('SELECT * FROM sessions')).toHaveLength(0);
    expect(t.agent.jar.getCookie('sid', { path: '/', domain: '127.0.0.1', secure: false, script: false })).toBeUndefined();
  });

  test('프로젝트를 만들면 세션이 하나 생기고, 같은 쿠키로 또 만들어도 늘지 않는다', async () => {
    const t = await testApp();
    await t.agent.post('/api/projects').expect(201);
    await t.agent.post('/api/projects').expect(201);
    expect(await t.db.query('SELECT * FROM sessions')).toHaveLength(1);
  });
});

describe('요청 수 제한', () => {
  async function ready(limits: Partial<Limits>) {
    const t = await testApp({ limits });
    const { body: p } = await t.agent.post('/api/projects').set('X-Forwarded-For', '1.1.1.1');
    await t.agent.put(`/api/projects/${p.id}/profile`).set('X-Forwarded-For', '1.1.1.1').send(profile).expect(200);
    return { ...t, id: p.id as string };
  }

  test('AI 요청은 한 사람이 한도를 넘으면 429', async () => {
    const { agent, id } = await ready({ aiPerSession: 2 });
    const gen = () => agent.post(`/api/projects/${id}/candidates/generate`).set('X-Forwarded-For', '1.1.1.1');
    expect((await gen()).status).not.toBe(429); // AI 응답이 없어 503이지만 한도 안이다
    expect((await gen()).status).not.toBe(429);
    const third = await gen();
    expect(third.status).toBe(429);
    expect(third.body).toEqual(RATE_LIMITED);
  });

  test('다른 IP는 따로 센다', async () => {
    const { agent, id } = await ready({ aiPerIp: 1 });
    await agent.post(`/api/projects/${id}/candidates/generate`).set('X-Forwarded-For', '1.1.1.1');
    const other = await agent.post(`/api/projects/${id}/candidates/generate`).set('X-Forwarded-For', '2.2.2.2');
    expect(other.status).not.toBe(429);
  });

  test('같은 IP라도 다른 사람은 따로 세고, IP 한도는 함께 센다', async () => {
    const { app, agent, id } = await ready({ aiPerSession: 1, aiPerIp: 2 });
    const gen = (a: typeof agent, pid: string) => a.post(`/api/projects/${pid}/candidates/generate`).set('X-Forwarded-For', '1.1.1.1');
    const join = async () => {
      const a = request.agent(app);
      const { body } = await a.post('/api/projects').expect(201);
      return { a, pid: body.id as string };
    };
    await gen(agent, id);
    const second = await join();
    expect((await gen(second.a, second.pid)).status).not.toBe(429);
    const third = await join();
    expect((await gen(third.a, third.pid)).status).toBe(429);
  });

  test('AI를 부르지 않는 요청에는 한도가 걸리지 않는다', async () => {
    const { agent, id } = await ready({ aiPerSession: 1, aiPerIp: 1 });
    for (let i = 0; i < 3; i++) await agent.get(`/api/projects/${id}`).set('X-Forwarded-For', '1.1.1.1').expect(200);
  });

  test('rateLimit은 시간 창이 지나면 다시 허용한다', async () => {
    let t = 0;
    const app = express();
    app.set('trust proxy', 1);
    app.get('/x', rateLimit({ windowMs: 1000, max: 1, now: () => t }), (_req, res) => { res.json({ ok: true }); });
    app.use(errorHandler);
    await request(app).get('/x').expect(200);
    await request(app).get('/x').expect(429);
    t = 1000;
    await request(app).get('/x').expect(200);
  });
});

test('health는 세션 없이 200 ok', async () => {
  const t = await testApp();
  const res = await t.agent.get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ ok: true });
  expect(await t.db.query('SELECT * FROM sessions')).toHaveLength(0);
});

describe('배포: 화면 함께 제공, 쿠키, 없는 API', () => {
  function webDir() {
    const dir = mkdtempSync(join(tmpdir(), 'web-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>아이디어 공책</title>');
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
    return dir;
  }
  async function appWith(opts: Parameters<typeof createApp>[1]) {
    return createApp({ db: await freshDb(), llm: fakeLlm([]), search: fakeSearch({}) }, opts);
  }

  test('staticDir가 있으면 화면 주소에 index.html을, 파일 주소에 파일을 준다', async () => {
    const app = await appWith({ staticDir: webDir() });
    for (const path of ['/', '/p/x/brief', '/v/abc']) {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
      expect(res.text).toContain('<title>아이디어 공책</title>');
    }
    const js = await request(app).get('/assets/app.js');
    expect(js.status).toBe(200);
    expect(js.text).toBe('console.log(1)');
  });

  test('응답 링크의 미리보기는 제목과 설명이 다르고, 그림은 전체 주소다', async () => {
    const dir = webDir();
    writeFileSync(join(dir, 'index.html'), readFileSync(fileURLToPath(new URL('../../web/index.html', import.meta.url)), 'utf8'));
    const app = await appWith({ staticDir: dir, publicUrl: 'https://idea.test' });
    const home = (await request(app).get('/')).text;
    const survey = (await request(app).get('/v/abc').expect('Content-Type', /html/)).text;
    expect(home).toContain('property="og:title" content="아이디어 공책"');
    expect(survey).toContain('property="og:title" content="이런 서비스, 필요할까요?"');
    expect(survey).toMatch(/property="og:description" content="친구가 만들 프로젝트 아이디어예요/);
    for (const html of [home, survey]) expect(html).toContain('property="og:image" content="https://idea.test/og.png"');
    expect(loadPages(dir).home).toContain('content="/og.png"');
  });

  test('/api/없는주소는 화면이 아니라 JSON 404', async () => {
    const app = await appWith({ staticDir: webDir() });
    const res = await request(app).get('/api/nope/deeper');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'NOT_FOUND', message: '없는 주소예요.' });
  });

  test('secureCookies면 프로젝트 쿠키에 Secure가 붙고, 기본은 붙지 않는다', async () => {
    const secure = await request(await appWith({ secureCookies: true })).post('/api/projects').expect(201);
    expect(String(secure.headers['set-cookie'])).toMatch(/; Secure/);
    const plain = await request(await appWith({})).post('/api/projects').expect(201);
    expect(String(plain.headers['set-cookie'])).not.toMatch(/Secure/);
  });
});
