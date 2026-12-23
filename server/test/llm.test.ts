import { z } from 'zod';
import { createOpenRouterClient } from '../src/llm/client';
import { LlmDailyLimitError, LlmUnavailableError } from '../src/errors';

type Fake = { status: number; body: unknown } | Error | 'hang' | 'hang-body';
type Call = { url: string; body: string; headers: Record<string, string> };

function mockFetch(...responses: Fake[]) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: String(init.body), headers: init.headers as Record<string, string> });
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    if (next instanceof Error) throw next;
    if (next === 'hang') {
      return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    }
    if (next === 'hang-body') return neverEndingBody();
    return new Response(JSON.stringify(next.body), { status: next.status });
  }) as unknown as typeof fetch & { calls: Call[] };
  f.calls = calls;
  return f;
}
/** 헤더(200)는 바로 오지만 본문이 끝나지 않는 응답. 느린 무료 모델이 실제로 이렇게 응답한다. */
function neverEndingBody(): Response {
  return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(' ')); } }), { status: 200 });
}
const ok = (content: string) => ({ status: 200, body: { choices: [{ message: { content } }] } });
const models = (f: { calls: Call[] }) => f.calls.map(x => JSON.parse(x.body).model);

const schema = z.object({ n: z.number() });
const ask = { system: 's', user: 'u', schema };

test('정상 응답을 schema로 파싱하고 OpenRouter 형식으로 요청한다', async () => {
  const f = mockFetch(ok('{"n":1}'));
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a'], fetchFn: f });
  await expect(c.completeJson(ask)).resolves.toEqual({ n: 1 });
  expect(f.calls[0].url).toBe('https://openrouter.ai/api/v1/chat/completions');
  expect(f.calls[0].headers.Authorization).toBe('Bearer k');
  const body = JSON.parse(f.calls[0].body);
  expect(body.model).toBe('a');
  expect(body.messages).toEqual([{ role: 'system', content: 's' }, { role: 'user', content: 'u' }]);
  expect(body.response_format).toEqual({ type: 'json_object' });
  expect(body.reasoning).toEqual({ enabled: false });
});

test('코드 펜스를 벗긴다', async () => {
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a'], fetchFn: mockFetch(ok('```json\n{"n":2}\n```')) });
  await expect(c.completeJson(ask)).resolves.toEqual({ n: 2 });
});

test('429면 다음 모델로 넘어간다', async () => {
  const f = mockFetch({ status: 429, body: {} }, ok('{"n":3}'));
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: f });
  await expect(c.completeJson(ask)).resolves.toEqual({ n: 3 });
  expect(models(f)).toEqual(['a', 'b']);
});

test('네트워크 오류면 다음 모델로 넘어간다', async () => {
  const f = mockFetch(new TypeError('fetch failed'), ok('{"n":5}'));
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: f });
  await expect(c.completeJson(ask)).resolves.toEqual({ n: 5 });
  expect(models(f)).toEqual(['a', 'b']);
});

test('응답이 시간 안에 오지 않으면 다음 모델로 넘어간다', async () => {
  const f = mockFetch('hang', ok('{"n":6}'));
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: f, timeoutMs: 20 });
  await expect(c.completeJson(ask)).resolves.toEqual({ n: 6 });
  expect(models(f)).toEqual(['a', 'b']);
});

test('헤더만 오고 본문이 시간 안에 끝나지 않아도 다음 모델로 넘어간다', async () => {
  const f = mockFetch('hang-body', ok('{"n":7}'));
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: f, timeoutMs: 50 });
  await expect(c.completeJson(ask)).resolves.toEqual({ n: 7 });
  expect(models(f)).toEqual(['a', 'b']);
});

test('모델이 실패하면 어떤 모델이 왜 실패했는지 서버 로그에 남긴다', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const f = mockFetch({ status: 429, body: {} }, ok('not json'), ok('still not json'), ok('{"n":8}'));
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b', 'c'], fetchFn: f });
  await expect(c.completeJson(ask)).resolves.toEqual({ n: 8 });
  const lines = warn.mock.calls.map(args => args.join(' '));
  expect(lines).toEqual([
    '[llm] a 실패: HTTP 429',
    '[llm] b 실패: 응답 형식 오류',
    '[llm] b 실패: 응답 형식 오류',
  ]);
  warn.mockRestore();
});

test('깨진 JSON이면 같은 모델로 1번 재시도한다', async () => {
  const f = mockFetch(ok('not json'), ok('{"n":4}'));
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: f });
  await expect(c.completeJson(ask)).resolves.toEqual({ n: 4 });
  expect(models(f)).toEqual(['a', 'a']);
});

test('schema가 두 번 틀리면 다음 모델로 넘어간다', async () => {
  const f = mockFetch(ok('{"n":"x"}'), ok('{"m":1}'), ok('{"n":7}'));
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: f });
  await expect(c.completeJson(ask)).resolves.toEqual({ n: 7 });
  expect(models(f)).toEqual(['a', 'a', 'b']);
});

test('모든 모델이 실패하면 LlmUnavailableError', async () => {
  const f = mockFetch({ status: 429, body: {} }, { status: 503, body: {} });
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: f });
  await expect(c.completeJson(ask)).rejects.toBeInstanceOf(LlmUnavailableError);
});

test('하루 한도를 다 썼으면 LlmDailyLimitError, 잠깐 붐비는 429와 구분한다', async () => {
  // 2026-12-23에 실제로 받은 응답의 문구
  const daily = { status: 429, body: { error: { message: 'Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day', code: 429 } } };
  const busy = { status: 429, body: { error: { message: 'Provider returned error', code: 429 } } };
  const run = (...r: Parameters<typeof mockFetch>) => createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: mockFetch(...r) }).completeJson(ask);
  await expect(run(daily, daily)).rejects.toBeInstanceOf(LlmDailyLimitError);
  await expect(run(busy, busy)).rejects.not.toBeInstanceOf(LlmDailyLimitError);
  await expect(run(daily, ok('{"n":1}'))).resolves.toEqual({ n: 1 });
});

test('답이 늦으면 다음 모델에도 묻고 먼저 온 답을 쓴다. 늦은 모델은 그만둔다', async () => {
  const f = mockFetch('hang', ok('{"n":9}'));
  const signals: (AbortSignal | null | undefined)[] = [];
  const spy = ((url: string, init: RequestInit) => { signals.push(init.signal); return f(url, init); }) as typeof fetch;
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: spy, timeoutMs: 5000, hedgeMs: 20 });
  await expect(c.completeJson(ask)).resolves.toEqual({ n: 9 });
  expect(models(f)).toEqual(['a', 'b']);
  expect(signals[0]?.aborted).toBe(true);
});

test('제때 답하면 다음 모델을 부르지 않는다', async () => {
  const f = mockFetch(ok('{"n":1}'), ok('{"n":2}'));
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: f, hedgeMs: 20 });
  await expect(c.completeJson(ask)).resolves.toEqual({ n: 1 });
  await new Promise(r => setTimeout(r, 50));
  expect(models(f)).toEqual(['a']);
});

test('정한 시간이 지나면 남은 모델이 있어도 포기한다', async () => {
  const f = mockFetch('hang', 'hang');
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: f, timeoutMs: 5000, hedgeMs: 5000, totalMs: 30 });
  await expect(c.completeJson(ask)).rejects.toBeInstanceOf(LlmUnavailableError);
  expect(models(f)).toEqual(['a']);
});

test('모델 목록이 비어 있으면 생성할 때 오류', () => {
  expect(() => createOpenRouterClient({ apiKey: 'k', models: [] })).toThrow('OPENROUTER_MODELS is empty');
});
