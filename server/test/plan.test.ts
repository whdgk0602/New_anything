import type { Constraints } from '@idea/shared';
import { planOf } from '../src/flow/plan';

const c = (over: Partial<Constraints> = {}): Constraints => ({ periodWeeks: 8, budgetKrw: 0, skills: [], skillLevel: 'beginner', hoursPerWeek: 10, teamSize: 1, ...over });

test('시간, 인원, 수준에 맞춰 기능 수를 정한다', () => {
  expect(planOf(c())).toMatchObject({ totalHours: 80, maxFeatures: 2 });
  expect(planOf(c({ skillLevel: 'intermediate' })).maxFeatures).toBe(3);
  expect(planOf(c({ teamSize: 2 })).maxFeatures).toBe(4);
  expect(planOf(c({ periodWeeks: 1, hoursPerWeek: 3 })).maxFeatures).toBe(1); // 아무리 짧아도 하나는 만든다
  expect(planOf(c({ periodWeeks: 52, teamSize: 5 })).maxFeatures).toBe(5);
});

test('시간과 인원이 없는 옛 기록은 주 10시간, 1명으로 본다', () => {
  expect(planOf(c({ hoursPerWeek: undefined, teamSize: undefined })).totalHours).toBe(80);
});

test('단계는 기간 전체를 빈틈없이 채운다', () => {
  for (const n of [1, 2, 3, 4, 8, 12, 52]) {
    const { phases } = planOf(c({ periodWeeks: n }));
    expect(phases[0].from).toBe(1);
    expect(phases.at(-1)!.to).toBe(n);
    phases.slice(1).forEach((p, i) => expect(p.from).toBe(phases[i].to + 1));
    for (const p of phases) expect(p.to).toBeGreaterThanOrEqual(p.from);
  }
});
