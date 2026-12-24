import { z } from 'zod';
import type { WeeklyTopics } from '@idea/shared';
import type { DB } from '../db/db';
import type { LlmClient } from '../llm/client';
import type { SearchProvider } from '../search/client';

const COUNT = 3;
const RETRY_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const KST_MS = 9 * 60 * 60 * 1000;

/** 그 주 월요일의 날짜(한국 시간). 예: 2026-12-24(목) → 2026-12-21 */
export function weekOf(now: Date): string {
  const kst = new Date(now.getTime() + KST_MS);
  const sinceMonday = (kst.getUTCDay() + 6) % 7;
  return new Date(kst.getTime() - sinceMonday * DAY_MS).toISOString().slice(0, 10);
}

const answerSchema = z.object({ topics: z.array(z.object({ name: z.string().trim().min(2).max(12), url: z.string() })).min(COUNT) });

const SYSTEM_PROMPT = `최근 웹 검색 결과에서 대학생이 관심을 가질 만한 생활 분야를 고른다. 반드시 한국어로 답한다.
규칙:
- 검색 결과에 실제로 나온 분야만 ${COUNT}개 고른다. 서로 달라야 한다.
- name은 2~10자. "AI", "건강", "트렌드"처럼 넓은 말 대신 "러닝", "중고 거래"처럼 직접 해 볼 수 있는 구체적인 것으로 쓴다.
- url은 그 분야가 나온 검색 결과의 url을 그대로 쓴다.
- 출력은 {"topics":[{"name":"","url":""}]} 형식의 JSON만 쓴다.`;

/** 최근 기사에서 분야를 고른다. 출처가 실제 검색 결과에 없는 분야는 버리고, 3개가 안 되면 실패로 본다. */
export async function findTopics(deps: { llm: LlmClient; search: SearchProvider }, now: Date): Promise<WeeklyTopics> {
  const kst = new Date(now.getTime() + KST_MS);
  const year = kst.getUTCFullYear();
  const queries = [`${year}년 ${kst.getUTCMonth() + 1}월 대학생 요즘 관심사 트렌드`, `20대 요즘 유행하는 취미 ${year}`, `${year} MZ세대 소비 생활 트렌드`];
  const results = (await Promise.all(queries.map(q => deps.search.search(q, 5)))).flat();
  const answer = await deps.llm.completeJson({ system: SYSTEM_PROMPT, user: JSON.stringify(results), schema: answerSchema });
  const urls = new Set(results.map(r => r.url).filter(u => /^https?:\/\//i.test(u)));
  const names = new Set<string>();
  const topics = answer.topics.filter(t => urls.has(t.url) && !names.has(t.name) && names.add(t.name)).slice(0, COUNT);
  if (topics.length < COUNT) throw new Error('출처가 있는 분야가 부족하다');
  return { week: weekOf(now), topics };
}

/**
 * 매주 한 번 분야를 새로 뽑아 모든 사용자가 함께 쓴다.
 * 무료 서버는 접속이 없으면 잠들어 정해진 시각에 작업을 돌릴 수 없다. 그래서 그 주에 처음 온 요청이 갱신을 시작한다.
 * 갱신은 뒤에서 하고 요청에는 저장된 것을 바로 준다. 실패하면 6시간 동안 다시 하지 않아 무료 AI 횟수를 아낀다.
 */
export function createWeeklyTopics(deps: { db: DB; llm: LlmClient; search: SearchProvider; now?: () => Date }) {
  const now = deps.now ?? (() => new Date());
  let lastTry = -Infinity;

  async function refresh() {
    try {
      const { week, topics } = await findTopics(deps, now());
      await deps.db.query('INSERT INTO weekly_topics (week, topics) VALUES ($1, $2) ON CONFLICT (week) DO NOTHING', [week, JSON.stringify(topics)]);
    } catch (e) {
      console.warn('[topics] 갱신 실패:', e instanceof Error ? e.message : e);
    }
  }

  return async (): Promise<WeeklyTopics | null> => {
    const [latest] = await deps.db.query<WeeklyTopics>('SELECT week, topics FROM weekly_topics ORDER BY week DESC LIMIT 1');
    if (latest?.week !== weekOf(now()) && now().getTime() - lastTry >= RETRY_MS) {
      lastTry = now().getTime();
      void refresh();
    }
    return latest ?? null;
  };
}
