/** 한자나 일본어 글자. 쓰지 말라고 해도 무료 모델이 가끔 섞는다(2026-12-28 배포 주소에서 겪었다). */
const FOREIGN = /[\u3040-\u30ff\u3400-\u9fff]/;

/** 외국 글자가 섞인 것을 뺀다. 남는 것이 min개보다 적으면 고를 거리가 없으므로 그대로 둔다. */
export function dropForeign<T>(items: T[], min: number): T[] {
  const clean = items.filter(i => !FOREIGN.test(JSON.stringify(i)));
  return clean.length >= min ? clean : items;
}
