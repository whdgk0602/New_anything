import { z } from 'zod';
import type { Candidate, Competitor, Research } from '@idea/shared';
import type { LlmClient } from '../llm/client';
import type { SearchProvider } from '../search/client';

const SEARCH_LIMIT = 6;

const researchAnswerSchema = z.object({
  competitors: z.array(z.object({ url: z.string(), summary: z.string() })),
  differentiation: z.string(),
});

const SYSTEM_PROMPT = `너는 서비스 기획자다. 반드시 한국어로 답한다.
사용자의 프로젝트 후보와 웹 검색 결과가 주어진다.
규칙:
- 검색 결과 중에서 이 후보와 실제로 비슷한 서비스만 고른다. 관련 없는 결과(뉴스, 블로그 글 등)는 고르지 않는다.
- 검색 결과에 없는 서비스를 만들지 않는다. url은 검색 결과의 url을 그대로 쓴다.
- summary는 그 서비스가 무엇을 하는지 한 문장으로 쓴다.
- differentiation은 이 후보가 기존 서비스와 다를 수 있는 지점을 1~3문장으로 쓴다. 비슷한 서비스가 없으면 빈 문자열로 둔다.
- 출력은 {"competitors":[{"url":"","summary":""}],"differentiation":""} 형식의 JSON만 쓴다.`;

export async function researchCandidate(
  c: Candidate,
  deps: { llm: LlmClient; search: SearchProvider; now?: () => Date },
): Promise<Research> {
  const searchedAt = (deps.now ?? (() => new Date()))().toISOString();
  const results = await deps.search.search(`${c.title} ${c.problem} 서비스 앱`, SEARCH_LIMIT);
  if (results.length === 0) return { competitors: [], differentiation: '', searchedAt };

  const answer = await deps.llm.completeJson({
    system: SYSTEM_PROMPT,
    user: `후보:\n${JSON.stringify({ title: c.title, problem: c.problem, target: c.target })}\n\n검색 결과:\n${JSON.stringify(results)}`,
    schema: researchAnswerSchema,
  });

  // AI가 고른 항목 중 실제 검색 결과에 있는 URL만 남긴다. 이름은 검색 결과의 제목을 쓴다.
  const byUrl = new Map(results.map(r => [r.url, r]));
  const competitors: Competitor[] = [];
  const seen = new Set<string>();
  for (const item of answer.competitors) {
    const source = byUrl.get(item.url);
    if (!source || seen.has(item.url) || !/^https?:\/\//i.test(source.url)) continue; // 링크로 열 수 있는 http(s)만 남긴다
    seen.add(item.url);
    competitors.push({ name: source.title, url: source.url, summary: item.summary });
  }
  return { competitors, differentiation: answer.differentiation, searchedAt };
}
