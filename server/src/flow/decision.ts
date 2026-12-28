import { z } from 'zod';
import type { Decision, ProjectView, WeightKey } from '@idea/shared';
import { rankCandidates } from './scoring';

const MAX_REASON = 200;
export const reasonSchema = z.string().trim().max(MAX_REASON, `고른 이유는 ${MAX_REASON}자 이내로 적어 주세요.`);

/** 화면에 나오는 순서. 약한 기준이 완전히 같을 때 앞선 것을 고른다. */
const ORDER: WeightKey[] = ['feasibility', 'differentiation', 'interest', 'demand'];

/**
 * 고른 순간의 점수로 결정 기록을 만든다. 나중에 응답이 들어와도 바뀌지 않게 값으로 저장한다.
 * AI를 쓰지 않는다. 고르지 않은 후보의 약점은 실제 점수에서만 찾고, 총점이 같거나 높으면 약점을 적지 않는다.
 */
export function makeDecision(project: ProjectView, finalId: string, reason: string): Decision {
  const scored = project.candidates.flatMap(c =>
    c.scores && (c.interested || c.id === finalId)
      ? [{ id: c.id, title: c.title, scores: c.scores, demand: project.survey?.results[c.id]?.score ?? null }]
      : [],
  );
  // 고른 후보가 하나면 비교한 것이 없으므로 순위와 점수를 남기지 않는다
  if (scored.length <= 1) return { reason, rank: 1, count: 1, total: null, others: [] };
  const ranking = rankCandidates(scored, project.weights);
  const rank = ranking.findIndex(r => r.id === finalId) + 1;
  const { total } = ranking[rank - 1];

  return {
    reason,
    rank,
    count: ranking.length,
    total,
    others: ranking.filter(r => r.id !== finalId).map(r => {
      const c = scored.find(s => s.id === r.id)!;
      const scores = ORDER.flatMap(key => {
        const score = key === 'demand' ? c.demand : c.scores[key];
        return score === null ? [] : [{ key, score }];
      });
      // 점수가 있는 기준의 가중치가 모두 0이면 순위 계산(rankCandidates)도 모든 기준을 똑같이 본다
      const weighted = scores.filter(v => project.weights[v.key] > 0);
      const values = weighted.length > 0 ? weighted : scores;
      values.sort((a, b) => a.score - b.score || project.weights[b.key] - project.weights[a.key]);
      return { title: c.title, total: r.total, weakest: r.total < total ? (values[0] ?? null) : null };
    }),
  };
}
