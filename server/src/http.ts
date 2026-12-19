/**
 * 시간 제한이 있는 fetch. 응답이 오거나 실패하면 타이머를 바로 해제한다.
 * (AbortSignal.timeout은 요청이 끝난 뒤에도 타이머가 남아 있어서 쓰지 않는다.)
 */
export async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
