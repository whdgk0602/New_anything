import { z } from 'zod';
import type { CriterionKey, CriterionScores, Weights } from '@idea/shared';

const KEYS: CriterionKey[] = ['feasibility', 'differentiation', 'interest'];
const SHORTLIST_MIN = 2;
const SHORTLIST_MAX = 3;

const score = z.number().int().min(1).max(5);
const weight = z.number().int().min(0).max(5);

export const scoresBodySchema = z.object({
  weights: z.object({ feasibility: weight, differentiation: weight, interest: weight, demand: weight }),
  scores: z.record(z.string(), z.object({ feasibility: score, differentiation: score, interest: score })),
});

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * 가중 평균 점수로 내림차순 정렬한다. 동점이면 관심도가 높은 쪽, 그래도 같으면 입력 순서.
 * demand(수요)가 null인 후보(응답 3명 미만, 링크에 없음)는 수요 기준을 빼고 나머지 기준만으로 평균을 낸다.
 */
export function rankCandidates(
  items: { id: string; scores: CriterionScores; demand: number | null }[],
  weights: Weights,
): { id: string; total: number }[] {
  const scored = items.map((item, index) => {
    const parts: { weight: number; value: number }[] = KEYS.map(k => ({ weight: weights[k], value: item.scores[k] }));
    if (item.demand !== null) parts.push({ weight: weights.demand, value: item.demand });
    const weightSum = parts.reduce((sum, p) => sum + p.weight, 0);
    const raw =
      weightSum === 0
        ? parts.reduce((sum, p) => sum + p.value, 0) / parts.length
        : parts.reduce((sum, p) => sum + p.weight * p.value, 0) / weightSum;
    return { id: item.id, total: round2(raw), interest: item.scores.interest, index };
  });
  scored.sort((a, b) => b.total - a.total || b.interest - a.interest || a.index - b.index);
  return scored.map(({ id, total }) => ({ id, total }));
}

/** 관심 개수보다 1개 적게(최소 2개, 최대 3개) 남겨, 비교 단계에서 항상 후보가 줄어들게 한다. */
export function pickShortlist(ranked: { id: string }[]): string[] {
  const size = Math.min(Math.max(ranked.length - 1, SHORTLIST_MIN), SHORTLIST_MAX);
  return ranked.slice(0, size).map(r => r.id);
}
