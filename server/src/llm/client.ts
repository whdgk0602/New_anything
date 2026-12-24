import type { z } from 'zod';
import { LlmDailyLimitError, LlmUnavailableError } from '../errors';
import { fetchTextWithTimeout, type TextResponse } from '../http';

export interface LlmClient {
  completeJson<T>(o: { system: string; user: string; schema: z.ZodType<T> }): Promise<T>;
}

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_TIMEOUT_MS = 45_000;
/** 이 시간 안에 답이 없으면 다음 모델에도 함께 물어본다. 보통은 이 안에 끝나므로 무료 한도(하루 50번)를 거의 더 쓰지 않는다. */
const DEFAULT_HEDGE_MS = 20_000;
/** 모델을 몇 개 쓰든 이 시간이 지나면 포기한다. 화면이 끝없이 기다리지 않게 한다. */
const DEFAULT_TOTAL_MS = 75_000;
const FORMAT_ERROR = '응답 형식 오류';
const DAILY_LIMIT = '하루 한도 초과';

/** 응답 텍스트에서 JSON만 꺼낸다. ```json ... ``` 코드 펜스가 있으면 벗긴다. */
function extractJson(content: string): unknown {
  const fenced = content.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return JSON.parse(fenced ? fenced[1] : content);
}

/** 모델 하나에 대한 한 번의 시도 결과. */
type Attempt<T> = { ok: true; value: T } | { ok: false; retrySameModel: boolean; reason: string };

export function createOpenRouterClient(o: {
  apiKey: string;
  models: string[];
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  hedgeMs?: number;
  totalMs?: number;
}): LlmClient {
  if (o.models.length === 0) throw new Error('OPENROUTER_MODELS is empty');
  const fetchFn = o.fetchFn ?? fetch;
  const { timeoutMs = DEFAULT_TIMEOUT_MS, hedgeMs = DEFAULT_HEDGE_MS, totalMs = DEFAULT_TOTAL_MS } = o;

  type Ask<T> = { system: string; user: string; schema: z.ZodType<T> };

  async function attempt<T>(model: string, { system, user, schema }: Ask<T>, signal: AbortSignal): Promise<Attempt<T>> {
    let res: TextResponse;
    try {
      res = await fetchTextWithTimeout(fetchFn, ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${o.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          response_format: { type: 'json_object' },
          reasoning: { enabled: false }, // 답하기 전 긴 생각을 끈다. 켜 두면 몇 배 느리다
        }),
      }, timeoutMs, signal);
    } catch {
      return { ok: false, retrySameModel: false, reason: '시간 초과 또는 네트워크 오류' }; // 본문까지 포함
    }
    // 429는 두 가지다. 모델이 잠깐 붐비는 것과, 계정의 무료 횟수를 다 쓴 것(본문에 free-models-per-day).
    if (res.status === 429 && res.text.includes('free-models-per-day')) return { ok: false, retrySameModel: false, reason: DAILY_LIMIT };
    if (!res.ok) return { ok: false, retrySameModel: false, reason: `HTTP ${res.status}` }; // 429, 5xx, 그 외 4xx

    try {
      const data = JSON.parse(res.text) as { choices?: { message?: { content?: string } }[] };
      const content = data.choices?.[0]?.message?.content ?? '';
      const parsed = schema.safeParse(extractJson(content));
      if (parsed.success) return { ok: true, value: parsed.data };
      const { path, message } = parsed.error.issues[0];
      return { ok: false, retrySameModel: true, reason: `${FORMAT_ERROR} (${path.join('.')}: ${message})` };
    } catch {
      return { ok: false, retrySameModel: true, reason: FORMAT_ERROR }; // 깨진 JSON
    }
  }

  /** 모델 하나에 묻는다. 형식만 틀렸으면 한 번 더 묻는다. */
  async function askModel<T>(model: string, ask: Ask<T>, signal: AbortSignal): Promise<Attempt<T>> {
    for (let retried = false; ; retried = true) {
      const result = await attempt(model, ask, signal);
      if (result.ok || signal.aborted) return result;
      console.warn(`[llm] ${model} 실패: ${result.reason}`);
      if (!result.retrySameModel || retried) return result;
    }
  }

  return {
    /** 앞 모델이 실패하거나 hedgeMs 안에 답하지 않으면 다음 모델에 묻고, 먼저 온 올바른 답을 쓴다. */
    completeJson<T>(ask: Ask<T>) {
      return new Promise<T>((resolve, reject) => {
        const controller = new AbortController();
        let next = 0;
        let running = 0;
        let dailyLimit = false;
        let hedge: ReturnType<typeof setTimeout> | undefined;
        const finish = (settle: () => void) => {
          clearTimeout(hedge);
          clearTimeout(total);
          settle();
          controller.abort(); // 아직 답하지 않은 모델은 그만 기다린다
        };
        const total = setTimeout(() => finish(() => reject(new LlmUnavailableError('timed out'))), totalMs);

        const startNext = () => {
          clearTimeout(hedge);
          if (next >= o.models.length) {
            if (running === 0) finish(() => reject(dailyLimit ? new LlmDailyLimitError('daily limit') : new LlmUnavailableError('all models failed')));
            return;
          }
          running += 1;
          void askModel(o.models[next++], ask, controller.signal).then(result => {
            running -= 1;
            if (controller.signal.aborted) return;
            if (result.ok) finish(() => resolve(result.value));
            else {
              if (result.reason === DAILY_LIMIT) dailyLimit = true;
              startNext();
            }
          });
          hedge = setTimeout(startNext, hedgeMs);
        };
        startNext();
      });
    },
  };
}
