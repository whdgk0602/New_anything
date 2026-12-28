import { dropCliches, dropRepeats } from '../src/flow/candidates';
import { updateCandidate, updateProject } from '../src/db/repo';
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

test('프로필을 저장하면 reasons 단계가 되고 답변은 앞뒤 공백이 정리된다', async () => {
  const { agent } = await testApp(); const { body: p } = await agent.post('/api/projects');
  const res = await agent.put(`/api/projects/${p.id}/profile`)
    .send({ ...validProfile, answers: { ...validProfile.answers, interests: '  게임  ' } });
  expect(res.status).toBe(200);
  expect(res.body.step).toBe('reasons');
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

describe('나머지만 다시 받기', () => {
  const named = (...titles: string[]) => ({ candidates: titles.map(title => ({ title, problem: 'p', target: 't' })) });
  const first = named('냉장고 재료로 저녁', '회비 걷는 순서', '신발 바꿀 때', '대타 카드');
  const next = named('회비 걷는 순서', '빨래 돌리는 날', '약 먹을 시간', '택배 받는 사람', '대타 카드');
  async function setup() {
    const t = await withProfile([first, next]);
    const { body } = await t.agent.post(`/api/projects/${t.id}/candidates/generate`).expect(200);
    const ids: string[] = body.candidates.map((c: { id: string }) => c.id);
    return { ...t, ids, again: () => t.agent.post(`/api/projects/${t.id}/candidates/generate`).expect(200) };
  }

  test('고른 후보는 조사 결과까지 남고 앞에 온다. 이미 본 후보는 다시 나오지 않는다', async () => {
    const { db, ids, llm, again } = await setup();
    const research = { competitors: [], differentiation: 'd', searchedAt: 't' };
    await updateCandidate(db, ids[2], { interested: true, research });
    const { body } = await again();
    expect(body.candidates.map((c: { title: string }) => c.title)).toEqual(['신발 바꿀 때', '빨래 돌리는 날', '약 먹을 시간', '택배 받는 사람']);
    expect(body.candidates[0]).toMatchObject({ id: ids[2], interested: true, research });
    expect(JSON.parse(llm.calls[1].user).avoid).toHaveLength(4);
  });

  test('최종 아이디어를 남기면 기획서도 남고, 고르지 않았으면 비운다', async () => {
    for (const keep of [true, false]) {
      const { db, id, ids, again } = await setup();
      await updateCandidate(db, ids[0], { interested: keep });
      await updateProject(db, id, { step: 'brief', finalCandidateId: ids[0], brief: { title: 'x', evidence: {} } as never });
      const { body } = await again();
      expect([body.step, body.finalCandidateId, body.brief?.title]).toEqual(keep ? ['brief', ids[0], 'x'] : ['candidates', null, undefined]);
    }
  });

  test('응답 링크의 후보를 모두 남기면 응답도 남는다', async () => {
    for (const keep of [true, false]) {
      const { agent, db, id, ids, again } = await setup();
      for (const cid of ids.slice(0, 2)) await updateCandidate(db, cid, { interested: true, research: { competitors: [], differentiation: '', searchedAt: 't' } });
      await agent.post(`/api/projects/${id}/survey`).expect(200);
      if (!keep) await updateCandidate(db, ids[1], { interested: false });
      expect((await again()).body.survey === null).toBe(!keep);
    }
  });

  test('합치기로 숨은 상대도 남아 되돌릴 수 있다', async () => {
    const { db, ids, again } = await setup();
    const research = { competitors: [], differentiation: 'd', searchedAt: 't' };
    await updateCandidate(db, ids[0], { interested: true, research, refinement: { original: { title: 'o', problem: 'p', target: 't', research }, kind: 'merge', change: 'c', checks: [], merged: [{ id: ids[1], title: '회비' }] } });
    const { body } = await again();
    expect(body.candidates.slice(0, 2).map((c: { id: string }) => c.id)).toEqual([ids[0], ids[1]]);
  });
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

  test('이 칸만 채워도 후보를 받는다. 개수가 어긋나도 3개만 넘으면 받는다', async () => {
    const { res, llm, agent } = await generateWith(onlyWish, [{ candidates: drafts(3) }]);
    expect(res.body.candidates).toHaveLength(3);
    expect(JSON.parse(llm.calls[0].user).items).toEqual([{ answer: '러닝 기록으로 뭔가 만들기', reason: '', slots: expect.any(Array) }]);
    expect(JSON.parse(llm.calls[0].user).items[0].slots).toHaveLength(6);
    expect((await agent.get('/api/projects')).body[0].title).toBe('러닝 기록으로 뭔가 만들기');
    expect((await generateWith(onlyWish, [{ candidates: drafts(12) }])).res.body.candidates).toHaveLength(10);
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

describe('진짜 이유', () => {
  const answer = validProfile.answers.recentHassle;
  const reply = { items: [{ no: 1, reasons: ['민망해서 미룬다', '총무만 손해 본다', '민망해서 미룬다', ''] }] };

  test('답변마다 이유를 받고, 답변이 그대로면 다시 부르지 않는다. 바뀌면 비운다', async () => {
    const { agent, llm, id } = await withProfile([reply]);
    const url = `/api/projects/${id}`;
    const { body } = await agent.post(`${url}/reasons/generate`).expect(200);
    expect(body.reasons).toEqual({ items: [{ answer, options: ['민망해서 미룬다', '총무만 손해 본다'] }], chosen: [] });
    await agent.put(`${url}/profile`).send(validProfile).expect(200);
    await agent.post(`${url}/reasons/generate`).expect(200);
    expect(llm.calls).toHaveLength(1);
    const changed = await agent.put(`${url}/profile`).send({ ...validProfile, wish: '러닝' }).expect(200);
    expect(changed.body.reasons).toBeNull();
  });

  test('고른 이유마다 따로 묻고 번갈아 섞는다. 다시 받을 때도 그 이유를 쓰고, 하나가 실패해도 나머지로 준다', async () => {
    const group = (name: string) => ({ candidates: drafts(3).map((d, i) => ({ ...d, title: `${name}${i}`, how: '누른다. 보인다.', twist: '보통은 A지만, 이건 B' })) });
    const { agent, llm, id } = await withProfile([reply, group('가'), group('나'), group('다')]);
    const url = `/api/projects/${id}`;
    await agent.post(`${url}/reasons/generate`).expect(200);
    const reasons = [{ answer, reason: '직접 적은 이유' }, { answer, reason: '민망해서 미룬다' }];
    const { body } = await agent.post(`${url}/candidates/generate`).send({ reasons }).expect(200);
    expect(body.candidates.map((c: { title: string }) => c.title)).toEqual(['가0', '나0', '가1', '나1', '가2', '나2']);
    expect(body.candidates[0]).toMatchObject({ how: '누른다. 보인다.', twist: '보통은 A지만, 이건 B' });
    expect(body.reasons.chosen).toEqual(reasons);
    const again = await agent.post(`${url}/candidates/generate`).expect(200);
    expect(again.body.candidates).toHaveLength(3);
    expect(llm.calls.slice(1).map(c => JSON.parse(c.user).items)).toEqual([...reasons, ...reasons].map(r => [{ ...r, slots: expect.any(Array) }]));
  });

  test('이유를 5개 골라도 세 번만 묻고, 이유가 모두 들어간다', async () => {
    const { agent, llm, id } = await withProfile(Array(3).fill({ candidates: drafts(4) }));
    const reasons = [1, 2, 3, 4, 5].map(n => ({ answer, reason: `이유${n}` }));
    await agent.post(`/api/projects/${id}/candidates/generate`).send({ reasons }).expect(200);
    const asks = llm.calls.map(c => JSON.parse(c.user).items as { reason: string; slots: unknown[] }[]);
    expect(asks).toHaveLength(3);
    expect(asks.flat().map(i => i.reason).sort()).toEqual(reasons.map(r => r.reason));
    for (const items of asks) expect(items.reduce((n, i) => n + i.slots.length, 0)).toBe(4);
  });

  test('한자나 일본어가 섞인 이유와 후보는 뺀다', async () => {
    const { agent, id } = await withProfile([{ items: [{ no: 1, reasons: ['어디 있는지分から서 연다', '민망해서 미룬다'] }] }, { candidates: [...drafts(3), { ...drafts(4)[3], how: '나머지旧 버전' }] }]);
    const { body } = await agent.post(`/api/projects/${id}/reasons/generate`).expect(200);
    expect(body.reasons.items[0].options).toEqual(['민망해서 미룬다']);
    const made = await agent.post(`/api/projects/${id}/candidates/generate`).expect(200);
    expect(made.body.candidates).toHaveLength(3);
  });

  test('이유가 하나면 서로 다른 관점으로 두 번 묻는다', async () => {
    const { agent, llm, id } = await withProfile([{ candidates: drafts(4) }, { candidates: drafts(4) }]);
    await agent.post(`/api/projects/${id}/candidates/generate`).send({ reasons: [{ answer, reason: '민망해서 미룬다' }] }).expect(200);
    const angles = llm.calls.flatMap(c => JSON.parse(c.user).items[0].slots.map((s: { angle: string }) => s.angle));
    expect(new Set(angles).size).toBe(8);
  });

  test('말만 바꾼 제목은 하나만 남긴다', () => {
    const t = (...titles: string[]) => titles.map(title => ({ title }));
    expect(dropRepeats(t('질문 받을 사람을 먼저 고르고 내용 쓰기', '재료로 저녁 정하기', '질문 받을 사람을 고르면 창 열림', '신발 바꿀 때 정하기'))).toEqual(t('질문 받을 사람을 먼저 고르고 내용 쓰기', '재료로 저녁 정하기', '신발 바꿀 때 정하기'));
    expect(dropRepeats(t('같은 제목', '같은 제목', '같은 제목'))).toHaveLength(3);
  });

  test('뻔한 제목은 빼되 5개는 남긴다', () => {
    const t = (...titles: string[]) => titles.map(title => ({ title }));
    expect(dropCliches(t('가', '대타 매칭', '나', '다', '라', '마', '기록 공유'))).toEqual(t('가', '나', '다', '라', '마'));
    expect(dropCliches(t('가', '대타 매칭', '재료 알림', '나', '다', '회비 게시판'))).toEqual(t('가', '나', '다', '대타 매칭', '재료 알림'));
  });

  test('이유는 5개까지, 100자까지', async () => {
    const { agent, id } = await withProfile([]);
    const send = (reasons: unknown) => agent.post(`/api/projects/${id}/candidates/generate`).send({ reasons });
    expect((await send(Array(6).fill({ answer, reason: 'x' }))).status).toBe(400);
    expect((await send([{ answer, reason: '가'.repeat(101) }])).status).toBe(400);
  });

  test('후보가 있으면 답변을 고쳐도 단계를 되돌리지 않는다', async () => {
    const { agent, id } = await withProfile([{ candidates: drafts(5) }]);
    await agent.post(`/api/projects/${id}/candidates/generate`).expect(200);
    const { body } = await agent.put(`/api/projects/${id}/profile`).send({ ...validProfile, wish: '러닝' }).expect(200);
    expect(body.step).toBe('candidates');
  });
});
