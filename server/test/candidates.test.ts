import { testApp } from './helpers';
import request from 'supertest';

const validProfile = {
  answers: { recentHassle: '동아리 회비 정산할 때 누가 냈는지 헷갈림', appRegret: '', repeatInefficiency: '', interests: '' },
  experience: 'React로 팀 프로젝트 1번',
  constraints: { periodWeeks: 8, budgetKrw: 0, skills: ['React'], skillLevel: 'intermediate' },
};
const drafts = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `후보${i + 1}`, problem: '문제', target: '대학생' }));

async function withProfile(llm: unknown[]) {
  const t = await testApp({ llm });
  const { body: p } = await t.agent.post('/api/projects');
  await t.agent.put(`/api/projects/${p.id}/profile`).send(validProfile).expect(200);
  return { ...t, id: p.id as string };
}

test('답이 모두 비어 있으면 400', async () => {
  const { agent } = await testApp(); const { body: p } = await agent.post('/api/projects');
  const bad = { ...validProfile, answers: { recentHassle: ' ', appRegret: '', repeatInefficiency: '', interests: '' } };
  const res = await agent.put(`/api/projects/${p.id}/profile`).send(bad);
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ code: 'INVALID_PROFILE', message: '질문 중 하나 이상에 답해 주세요.' });
});

test('기간이 범위를 벗어나면 400', async () => {
  const { agent } = await testApp(); const { body: p } = await agent.post('/api/projects');
  const bad = { ...validProfile, constraints: { ...validProfile.constraints, periodWeeks: 0 } };
  const res = await agent.put(`/api/projects/${p.id}/profile`).send(bad);
  expect(res.status).toBe(400);
  expect(res.body.code).toBe('INVALID_PROFILE');
});

test('프로필을 저장하면 candidates 단계가 되고 답변은 앞뒤 공백이 정리된다', async () => {
  const { agent } = await testApp(); const { body: p } = await agent.post('/api/projects');
  const res = await agent.put(`/api/projects/${p.id}/profile`)
    .send({ ...validProfile, answers: { ...validProfile.answers, interests: '  게임  ' } });
  expect(res.status).toBe(200);
  expect(res.body.step).toBe('candidates');
  expect(res.body.profile.answers.interests).toBe('게임');
});

test('프로필 저장 후 후보 5~10개를 생성하고 프롬프트에 제약을 넣는다', async () => {
  const { agent, llm, id } = await withProfile([{ candidates: drafts(6) }]);
  const res = await agent.post(`/api/projects/${id}/candidates/generate`);
  expect(res.status).toBe(200);
  expect(res.body.candidates).toHaveLength(6);
  expect(llm.calls[0].user).toContain('"periodWeeks":8');
  expect(llm.calls[0].user).toContain('동아리 회비 정산');
});

test('프로필 없이 후보를 생성하면 400', async () => {
  const { agent } = await testApp(); const { body: p } = await agent.post('/api/projects');
  const res = await agent.post(`/api/projects/${p.id}/candidates/generate`);
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ code: 'PROFILE_REQUIRED', message: '먼저 질문에 답해 주세요.' });
});

test('LLM이 후보 2개만 주면 저장하지 않고 503', async () => {
  const { agent, id } = await withProfile([{ candidates: drafts(2) }]);
  const res = await agent.post(`/api/projects/${id}/candidates/generate`);
  expect(res.status).toBe(503);
  expect(res.body.message).toBe('AI 응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.');
  const after = await agent.get(`/api/projects/${id}`);
  expect(after.body.candidates).toEqual([]);
  expect(after.body.profile.answers.recentHassle).toBe(validProfile.answers.recentHassle);
});

test('LLM이 실패하면 기존 후보를 지우지 않는다', async () => {
  const { agent, id } = await withProfile([{ candidates: drafts(5) }]);
  await agent.post(`/api/projects/${id}/candidates/generate`).expect(200);
  await agent.post(`/api/projects/${id}/candidates/generate`).expect(503);
  const after = await agent.get(`/api/projects/${id}`);
  expect(after.body.candidates).toHaveLength(5);
});

test('후보를 다시 만들면 이전 최종 선택과 기획서를 비운다', async () => {
  const { agent, db, id } = await withProfile([{ candidates: drafts(5) }, { candidates: drafts(7) }]);
  await agent.post(`/api/projects/${id}/candidates/generate`).expect(200);
  await db.query("UPDATE projects SET step = 'brief', final_candidate_id = 'x', brief_json = '{}' WHERE id = $1", [id]);
  const res = await agent.post(`/api/projects/${id}/candidates/generate`);
  expect(res.body.candidates).toHaveLength(7);
  expect(res.body.step).toBe('candidates');
  expect(res.body.finalCandidateId).toBeNull();
  expect(res.body.brief).toBeNull();
});

test('관심 표시는 자기 세션 후보만 바꿀 수 있다', async () => {
  const { app, agent, id } = await withProfile([{ candidates: drafts(5) }]);
  const { body } = await agent.post(`/api/projects/${id}/candidates/generate`);
  const cid = body.candidates[0].id;
  const other = await request(app).patch(`/api/candidates/${cid}`).send({ interested: true });
  expect(other.status).toBe(404);
  const mine = await agent.patch(`/api/candidates/${cid}`).send({ interested: true });
  expect(mine.status).toBe(200);
  expect(mine.body.candidates[0].interested).toBe(true);
});

test('관심 표시 값이 boolean이 아니면 400', async () => {
  const { agent, id } = await withProfile([{ candidates: drafts(5) }]);
  const { body } = await agent.post(`/api/projects/${id}/candidates/generate`);
  const res = await agent.patch(`/api/candidates/${body.candidates[0].id}`).send({ interested: 'yes' });
  expect(res.status).toBe(400);
  expect(res.body.code).toBe('INVALID_BODY');
});

describe('해보고 싶은 것', () => {
  const noAnswers = { recentHassle: '', appRegret: '', repeatInefficiency: '', interests: '' };
  const onlyWish = { ...validProfile, wish: ' 러닝 기록으로 뭔가 만들기 ', answers: noAnswers };
  async function generateWith(profile: object, llm: unknown[]) {
    const t = await testApp({ llm });
    const { body: p } = await t.agent.post('/api/projects');
    await t.agent.put(`/api/projects/${p.id}/profile`).send(profile).expect(200);
    return { ...t, id: p.id as string, res: await t.agent.post(`/api/projects/${p.id}/candidates/generate`) };
  }

  test('이 칸만 채워도 후보를 받고, 반영한 후보가 맨 앞에 온다', async () => {
    const candidates = drafts(5).map((d, i) => ({ ...d, fromWish: i === 3 }));
    const { res, llm, agent } = await generateWith(onlyWish, [{ candidates }]);
    expect(res.status).toBe(200);
    expect(res.body.candidates.map((c: { title: string }) => c.title)).toEqual(['후보4', '후보1', '후보2', '후보3', '후보5']);
    expect(llm.calls[0].user).toContain('"wish":"러닝 기록으로 뭔가 만들기"');
    expect((await agent.get('/api/projects')).body[0].title).toBe('러닝 기록으로 뭔가 만들기');
  });

  test('반영한 후보를 표시하지 않았거나 개수가 어긋나도 받은 후보는 준다', async () => {
    const few = await generateWith(onlyWish, [{ candidates: drafts(3).map(d => ({ ...d, fromWish: 'yes' })) }]);
    expect(few.res.body.candidates).toHaveLength(3);
    const many = await generateWith(onlyWish, [{ candidates: drafts(12) }]);
    expect(many.res.body.candidates).toHaveLength(10);
  });

  test('확인할 것을 함께 저장한다', async () => {
    const { res } = await generateWith(onlyWish, [{ candidates: drafts(5).map((d, i) => (i === 0 ? { ...d, checks: ['', '가', '나', '다'] } : d)) }]);
    expect(res.body.candidates[0].checks).toEqual(['가', '나']);
    expect(res.body.candidates[1].checks).toEqual([]);
  });

  test('1000자를 넘으면 400', async () => {
    const { agent } = await testApp(); const { body: p } = await agent.post('/api/projects');
    const res = await agent.put(`/api/projects/${p.id}/profile`).send({ ...onlyWish, wish: '가'.repeat(1001) });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('답변은 1000자 이내로 적어 주세요.');
  });
});
