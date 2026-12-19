import { ApiFailure, createProject, saveProfile } from '../src/api';

afterEach(() => vi.unstubAllGlobals());

test('성공하면 JSON을 돌려주고 같은 출처 쿠키를 보낸다', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 'p1' }), { status: 201 }));
  vi.stubGlobal('fetch', fetchMock);
  await expect(createProject()).resolves.toEqual({ id: 'p1' });
  expect(fetchMock).toHaveBeenCalledWith('/api/projects', expect.objectContaining({ method: 'POST', credentials: 'same-origin' }));
});

test('실패하면 서버 문구를 담은 ApiFailure를 던진다', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'INVALID_PROFILE', message: '질문 중 하나 이상에 답해 주세요.' }), { status: 400 })));
  const err = await saveProfile('p1', {} as never).catch(e => e);
  expect(err).toBeInstanceOf(ApiFailure);
  expect(err).toMatchObject({ status: 400, code: 'INVALID_PROFILE', message: '질문 중 하나 이상에 답해 주세요.' });
});

test('네트워크가 끊기면 연결 안내 문구', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
  const err = await createProject().catch(e => e);
  expect(err).toMatchObject({ status: 0, code: 'NETWORK', message: '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.' });
});
