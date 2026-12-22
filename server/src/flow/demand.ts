import type { DemandAnswer, DemandResult, WouldUse } from '@idea/shared';

/** 이 수보다 응답이 적으면 수요 점수를 내지 않는다. 응답 1~2개로 순위가 뒤집히지 않게 하기 위해서다. */
export const DEMAND_MIN_RESPONSES = 3;

const WOULD_USE_POINTS: Record<WouldUse, number> = { yes: 1, maybe: 0.5, no: 0 };

/** 후보 하나의 응답을 센다. 점수 = 1 + 4 × 평균(쓰겠다 1, 아마도 0.5, 안 쓰겠다 0), 소수 첫째 자리 반올림. */
export function computeDemand(answers: DemandAnswer[]): DemandResult {
  const count = (w: WouldUse) => answers.filter(a => a.wouldUse === w).length;
  const responses = answers.length;
  const avg = responses === 0 ? 0 : answers.reduce((sum, a) => sum + WOULD_USE_POINTS[a.wouldUse], 0) / responses;
  return {
    responses,
    experienced: answers.filter(a => a.experienced).length,
    yes: count('yes'),
    maybe: count('maybe'),
    no: count('no'),
    score: responses >= DEMAND_MIN_RESPONSES ? Math.round((1 + 4 * avg) * 10) / 10 : null,
  };
}
