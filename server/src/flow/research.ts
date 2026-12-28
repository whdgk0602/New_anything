import { z } from 'zod';
import type { Candidate, Competitor, Research } from '@idea/shared';
import type { LlmClient } from '../llm/client';
import type { SearchProvider, SearchResult } from '../search/client';

/** 기사와 블로그 글을 빼고도 남도록 넉넉히 받는다. 검색 비용은 개수와 상관없이 같다. */
const SEARCH_LIMIT = 10;

const ARTICLE_HOST = /(^|\.)(tistory\.com|brunch\.co\.kr|velog\.io|medium\.com|youtube\.com|youtu\.be|namu\.wiki|wikipedia\.org|instagram\.com|facebook\.com|threads\.(com|net)|reddit\.com|dcinside\.com|cafe\.naver\.com|post\.naver\.com|kin\.naver\.com)$|^(m\.)?(blog|news)\./i;
const ARTICLE_PATH = /\/(news|articles?|articleview|blog|posts?)(\/|\.|$)/i;

/** 서비스가 아니라 서비스를 설명하는 글(기사, 블로그, 영상, 백과)인지 주소로 판단한다. AI에게 맡기면 자주 섞여 나온다. */
export function isArticle(url: string): boolean {
  if (!URL.canParse(url)) return true;
  const { hostname, pathname } = new URL(url);
  return ARTICLE_HOST.test(hostname) || ARTICLE_PATH.test(pathname);
}

/** 물어본 후보 번호가 모두 있어야 올바른 답이다. 하나라도 빠지면 형식 오류로 보고 다시 묻는다. */
const answerSchema = (nos: number[]) =>
  z
    .object({
      results: z.array(z.object({
        no: z.number(),
        competitors: z.array(z.object({ url: z.string(), summary: z.string() })),
        differentiation: z.string(),
      })),
    })
    .refine(a => nos.every(no => a.results.some(r => r.no === no)));

const SYSTEM_PROMPT = `너는 서비스 기획자다. 반드시 한국어로 답한다.
사용자의 프로젝트 후보와 후보마다의 웹 검색 결과가 주어진다. 후보마다 따로 판단한다.
규칙:
- 그 후보의 검색 결과 중에서 이 후보와 실제로 비슷한 서비스의 페이지만 고른다. 서비스를 소개하거나 추천하는 글(뉴스, 블로그, 모음 글)과 관련 없는 결과는 고르지 않는다.
- 검색 결과에 없는 서비스를 만들지 않는다. url은 검색 결과의 url을 그대로 쓴다.
- summary는 그 서비스가 무엇을 하는지 한 문장으로 쓴다.
- differentiation은 이 후보가 기존 서비스와 다를 수 있는 지점을 1~3문장으로 쓴다. 비슷한 서비스가 없으면 빈 문자열로 둔다.
- 주어진 모든 후보에 대해, 후보의 no를 그대로 적어 하나씩 답한다.
- 출력은 {"results":[{"no":1,"competitors":[{"url":"","summary":""}],"differentiation":""}]} 형식의 JSON만 쓴다.`;

/**
 * 후보들을 한꺼번에 조사한다. 검색은 후보마다 동시에 하고, AI에는 한 번만 묻는다.
 * 무료 AI는 하루 50번까지라, 후보마다 따로 물으면 느릴 뿐 아니라 하루에 쓸 수 있는 사람 수도 줄어든다.
 * 결과는 candidates와 같은 순서다.
 */
export async function researchCandidates(
  candidates: Pick<Candidate, 'title' | 'problem' | 'target'>[],
  deps: { llm: LlmClient; search: SearchProvider; now?: () => Date },
): Promise<Research[]> {
  const searchedAt = (deps.now ?? (() => new Date()))().toISOString();
  const found = await Promise.all(candidates.map(async (c, i) => ({
    no: i + 1,
    candidate: { title: c.title, problem: c.problem, target: c.target },
    results: (await deps.search.search(`${c.title} ${c.problem} 서비스 앱`, SEARCH_LIMIT)).filter(r => !isArticle(r.url)),
  })));

  const asked = found.filter(f => f.results.length > 0); // 검색 결과가 없으면 판단할 것도 없다
  const answers = asked.length === 0 ? [] : (await deps.llm.completeJson({
    system: SYSTEM_PROMPT,
    user: asked.map(f => `후보:\n${JSON.stringify({ no: f.no, ...f.candidate })}\n검색 결과:\n${JSON.stringify(f.results)}`).join('\n\n'),
    schema: answerSchema(asked.map(f => f.no)),
  })).results;

  return found.map(f => {
    const answer = answers.find(a => a.no === f.no);
    if (f.results.length === 0 || !answer) return { competitors: [], differentiation: '', searchedAt };
    return { competitors: pickReal(answer.competitors, f.results), differentiation: answer.differentiation, searchedAt };
  });
}

/** AI가 고른 항목 중 그 후보의 실제 검색 결과에 있는 URL만 남긴다. 이름은 검색 결과의 제목을 쓴다. */
function pickReal(picked: { url: string; summary: string }[], results: SearchResult[]): Competitor[] {
  const byUrl = new Map(results.map(r => [r.url, r]));
  const competitors: Competitor[] = [];
  const seen = new Set<string>();
  for (const item of picked) {
    const source = byUrl.get(item.url);
    if (!source || seen.has(item.url) || !/^https?:\/\//i.test(source.url)) continue; // 링크로 열 수 있는 http(s)만 남긴다
    seen.add(item.url);
    // 검색 제목에는 글자 방향 표시처럼 보이지 않는 글자가 섞여 온다
    competitors.push({ name: source.title.replace(/\p{Cf}/gu, '').trim(), url: source.url, summary: item.summary });
  }
  return competitors;
}
