import request from 'supertest';
import type { z } from 'zod';
import { openPglite, type DB } from '../src/db/db';
import { createApp, type Limits } from '../src/app';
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

export function fakeSearch(map: Record<string, SearchResult[]>, delayMs = 0): SearchProvider & { queries: string[] } {
  const queries: string[] = [];
  return {
    queries,
    async search(query: string, limit: number) {
      queries.push(query);
      if (delayMs) await new Promise(r => setTimeout(r, delayMs));
      const key = Object.keys(map).find(k => query.includes(k));
      return key ? map[key].slice(0, limit) : [];
    },
  };
}

// PGlite는 여는 데 몇 초가 걸린다. 테스트 파일마다 하나만 열어 두고, 테스트마다 표를 비워서 쓴다.
// sessions를 CASCADE로 비우면 외래 키로 이어진 모든 표(projects, candidates, …)가 함께 비워진다.
let shared: Promise<DB> | undefined;
beforeAll(async () => { await (shared ??= openPglite()); });
afterAll(async () => { if (shared) await (await shared).close(); shared = undefined; });

export async function freshDb(): Promise<DB> {
  const db = await (shared ??= openPglite());
  await db.query('TRUNCATE sessions CASCADE');
  return db;
}

export async function testApp(opts: { llm?: unknown[]; search?: Record<string, SearchResult[]>; searchDelayMs?: number; limits?: Partial<Limits> } = {}) {
  const db = await freshDb();
  const llm = fakeLlm(opts.llm ?? []);
  const search = fakeSearch(opts.search ?? {}, opts.searchDelayMs);
  // 기본 한도는 테스트가 걸리지 않을 만큼 크게 둔다. 한도를 검사하는 테스트만 limits를 넘긴다.
  const app = createApp({ db, llm, search }, { limits: { aiPerSession: 1000, aiPerIp: 1000, responses: 1000, ...opts.limits } });
  return { app, db, llm, search, agent: request.agent(app) };
}

/** 고른 후보를 모두 조사한다. */
export const researchAll = (agent: ReturnType<typeof request.agent>, id: string) => agent.post(`/api/projects/${id}/research`).expect(200);

type ResearchAnswer = { competitors: { url: string; summary: string }[]; differentiation: string };
/** 후보 순서대로 적은 조사 답을 AI 응답 하나로 묶는다. nos는 물어본 후보 번호(검색 결과가 없는 후보는 묻지 않는다). */
export const researchReply = (answers: ResearchAnswer[], nos = answers.map((_, i) => i + 1)) => ({ results: answers.map((a, i) => ({ no: nos[i], ...a })) });
