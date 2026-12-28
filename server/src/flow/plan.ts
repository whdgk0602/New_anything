import type { Constraints } from '@idea/shared';

/** 시간과 인원을 묻기 전에 저장한 기록에 쓰는 값. 화면의 기본값과 같다. */
const DEFAULT_HOURS = 10;
const DEFAULT_TEAM = 1;

/** 기능 하나를 쓸 만하게 만드는 데 드는 시간의 어림값. 실측이 아니라 범위를 줄이려는 기준이다. */
const HOURS_PER_FEATURE: Record<Constraints['skillLevel'], number> = { beginner: 20, intermediate: 15, advanced: 10 };
/** 전체 시간 중 기능을 만드는 데 쓰는 몫. 나머지는 설계, 확인, 테스트, 고치기에 쓴다. */
const BUILD_SHARE = 0.6;
const MAX_FEATURES = 5;

export type Phase = { from: number; to: number; goal: string };
export type Plan = { totalHours: number; maxFeatures: number; phases: Phase[] };

/** 가진 시간으로 만들 수 있는 기능 수와 주차별 단계를 정한다. AI에게 어림을 맡기면 늘 많이 잡는다. */
export function planOf(c: Constraints): Plan {
  const n = c.periodWeeks;
  const totalHours = n * (c.hoursPerWeek ?? DEFAULT_HOURS) * (c.teamSize ?? DEFAULT_TEAM);
  const maxFeatures = Math.min(MAX_FEATURES, Math.max(1, Math.floor((totalHours * BUILD_SHARE) / HOURS_PER_FEATURE[c.skillLevel])));
  const testWeeks = n >= 8 ? 2 : 1;
  const check = '가장 불확실한 것부터 직접 확인하고 화면을 정한다';
  const build = '핵심 기능부터 하나씩 만든다';
  const test = '새 기능을 더하지 않고, 실제 사용자 몇 명에게 써 보게 한 뒤 고친다';
  const phases =
    n === 1 ? [{ from: 1, to: 1, goal: `${check}. 핵심 기능 하나만 만들어 써 본다` }]
    : n === 2 ? [{ from: 1, to: 1, goal: `${check}. 핵심 기능을 만들기 시작한다` }, { from: 2, to: 2, goal: `기능을 마무리하고 써 보며 고친다` }]
    : [{ from: 1, to: 1, goal: check }, { from: 2, to: n - testWeeks, goal: build }, { from: n - testWeeks + 1, to: n, goal: test }];
  return { totalHours, maxFeatures, phases };
}
