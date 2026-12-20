export type TextResponse = { ok: boolean; status: number; text: string };

/**
 * 시간 제한이 있는 fetch. 헤더뿐 아니라 본문을 다 읽을 때까지를 시간 안에 끝내야 한다.
 * (OpenRouter는 헤더 200을 먼저 보내고 모델이 답을 다 쓸 때까지 연결을 붙잡아 두므로,
 *  헤더까지만 재면 느린 모델에서 끝없이 기다린다.)
 * 끝나거나 실패하면 타이머를 바로 해제한다. (AbortSignal.timeout은 타이머가 남아서 쓰지 않는다.)
 */
export async function fetchTextWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<TextResponse> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      (async () => {
        const res = await fetchFn(url, { ...init, signal: controller.signal });
        return { ok: res.ok, status: res.status, text: await res.text() };
      })(),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
