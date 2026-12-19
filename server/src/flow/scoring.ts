import { z } from 'zod';
import type { CriterionKey, CriterionScores, Weights } from '@idea/shared';

const KEYS: CriterionKey[] = ['feasibility', 'differentiation', 'interest'];
const SHORTLIST_SIZE = 3;

const score = z.number().int().min(1).max(5);
const weight = z.number().int().min(0).max(5);

export const scoresBodySchema = z.object({
  weights: z.object({ feasibility: weight, differentiation: weight, interest: weight }),
  scores: z.record(z.string(), z.object({ feasibility: score, differentiation: score, interest: score })),
});

const round2 = (n: number) => Math.round(n * 100) / 100;

/** 가중 평균 점수로 내림차순 정렬한다. 동점이면 관심도가 높은 쪽, 그래도 같으면 입력 순서. */
export function rankCandidates(
  items: { id: string; scores: CriterionScores }[],
  weights: Weights,
): { id: string; total: number }[] {
  const weightSum = KEYS.reduce((sum, k) => sum + weights[k], 0);
  const scored = items.map((item, index) => {
    const raw =
      weightSum === 0
        ? KEYS.reduce((sum, k) => sum + item.scores[k], 0) / KEYS.length
        : KEYS.reduce((sum, k) => sum + weights[k] * item.scores[k], 0) / weightSum;
    return { id: item.id, total: round2(raw), interest: item.scores.interest, index };
  });
  scored.sort((a, b) => b.total - a.total || b.interest - a.interest || a.index - b.index);
  return scored.map(({ id, total }) => ({ id, total }));
}

export function pickShortlist(ranked: { id: string }[]): string[] {
  return ranked.slice(0, SHORTLIST_SIZE).map(r => r.id);
}
