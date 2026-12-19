import request from 'supertest';
import type { z } from 'zod';
import { openDb } from '../src/db/db';
import { createApp } from '../src/app';
import { LlmUnavailableError } from '../src/errors';
import type { LlmClient } from '../src/llm/client';
import type { SearchProvider, SearchResult } from '../src/search/client';

export function fakeLlm(responses: unknown[]): LlmClient & { calls: { system: string; user: string }[] } {
  const queue = [...responses];
  const calls: { system: string; user: string }[] = [];
  return {
    calls,
    async completeJson<T>(o: { system: string; user: string; schema: z.ZodType<T> }): Promise<T> {
      calls.push({ system: o.system, user: o.user });
      if (queue.length === 0) throw new LlmUnavailableError('fake llm: no responses left');
      const next = queue.shift();
      if (next instanceof Error) throw next;
      const parsed = o.schema.safeParse(next);
      if (!parsed.success) throw new LlmUnavailableError('fake llm: schema mismatch');
      return parsed.data;
    },
  };
}

export function fakeSearch(map: Record<string, SearchResult[]>): SearchProvider & { queries: string[] } {
  const queries: string[] = [];
  return {
    queries,
    async search(query: string, limit: number) {
      queries.push(query);
      const key = Object.keys(map).find(k => query.includes(k));
      return key ? map[key].slice(0, limit) : [];
    },
  };
}

// 테스트마다 연 DB를 기록해 두었다가 테스트가 끝나면 닫는다.
const openDbs: ReturnType<typeof openDb>[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

export function testApp(opts: { llm?: unknown[]; search?: Record<string, SearchResult[]> } = {}) {
  const db = openDb(':memory:');
  openDbs.push(db);
  const llm = fakeLlm(opts.llm ?? []);
  const search = fakeSearch(opts.search ?? {});
  const app = createApp({ db, llm, search });
  return { app, db, llm, search, agent: request.agent(app) };
}
