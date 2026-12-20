import { ApiError } from '../errors';
import { fetchTextWithTimeout } from '../http';

export type SearchResult = { title: string; url: string; snippet: string };

export interface SearchProvider {
  search(query: string, limit: number): Promise<SearchResult[]>;
}

const TAVILY_ENDPOINT = 'https://api.tavily.com/search';
const DEFAULT_TIMEOUT_MS = 20_000;

const unavailable = () =>
  new ApiError(503, 'SEARCH_UNAVAILABLE', '검색이 잠시 안 되고 있어요. 잠시 후 다시 시도해 주세요.');

export function createTavilySearch(o: { apiKey: string; fetchFn?: typeof fetch; timeoutMs?: number }): SearchProvider {
  const fetchFn = o.fetchFn ?? fetch;
  return {
    async search(query, limit) {
      try {
        const res = await fetchTextWithTimeout(fetchFn, TAVILY_ENDPOINT, {
          method: 'POST',
          headers: { Authorization: `Bearer ${o.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, max_results: limit }),
        }, o.timeoutMs ?? DEFAULT_TIMEOUT_MS);
        if (!res.ok) throw unavailable();
        const data = JSON.parse(res.text) as { results?: { title: string; url: string; content: string }[] };
        return (data.results ?? []).map(r => ({ title: r.title, url: r.url, snippet: r.content }));
      } catch (e) {
        throw e instanceof ApiError ? e : unavailable();
      }
    },
  };
}
