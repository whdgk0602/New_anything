import type { z } from 'zod';
import { LlmUnavailableError } from '../errors';
import { fetchWithTimeout } from '../http';

export interface LlmClient {
  completeJson<T>(o: { system: string; user: string; schema: z.ZodType<T> }): Promise<T>;
}

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_TIMEOUT_MS = 45_000;

/** 응답 텍스트에서 JSON만 꺼낸다. ```json ... ``` 코드 펜스가 있으면 벗긴다. */
function extractJson(content: string): unknown {
  const fenced = content.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return JSON.parse(fenced ? fenced[1] : content);
}

/** 모델 하나에 대한 한 번의 시도 결과. */
type Attempt<T> = { ok: true; value: T } | { ok: false; retrySameModel: boolean };

export function createOpenRouterClient(o: {
  apiKey: string;
  models: string[];
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): LlmClient {
  if (o.models.length === 0) throw new Error('OPENROUTER_MODELS is empty');
  const fetchFn = o.fetchFn ?? fetch;
  const timeoutMs = o.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function attempt<T>(model: string, system: string, user: string, schema: z.ZodType<T>): Promise<Attempt<T>> {
    let res: Response;
    try {
      res = await fetchWithTimeout(fetchFn, ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${o.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          response_format: { type: 'json_object' },
        }),
      }, timeoutMs);
    } catch {
      return { ok: false, retrySameModel: false }; // 네트워크 오류, 시간 초과
    }
    if (!res.ok) return { ok: false, retrySameModel: false }; // 429, 5xx, 그 외 4xx

    try {
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = data.choices?.[0]?.message?.content ?? '';
      const parsed = schema.safeParse(extractJson(content));
      return parsed.success ? { ok: true, value: parsed.data } : { ok: false, retrySameModel: true };
    } catch {
      return { ok: false, retrySameModel: true }; // 깨진 JSON
    }
  }

  return {
    async completeJson({ system, user, schema }) {
      for (const model of o.models) {
        let result = await attempt(model, system, user, schema);
        if (!result.ok && result.retrySameModel) result = await attempt(model, system, user, schema);
        if (result.ok) return result.value;
      }
      throw new LlmUnavailableError('all models failed');
    },
  };
}
