# 메인 흐름 (질문형 시작 → 기획서) Implementation Plan

**Goal:** 로그인 없는 사용자가 질문에 답하고 → AI 후보 5~10개를 받고 → 3~5개를 실제 웹 검색으로 조사하고 → 점수로 2~3개로 좁혀 1개를 고르고 → 한 장짜리 기획서를 받아 인쇄/PDF로 내보내는 웹 서비스를 만든다.

**Architecture:** npm workspaces 모노레포. `server/`는 Express + better-sqlite3 API로, LLM(OpenRouter)과 검색(Tavily)을 인터페이스 뒤에 두고 `createApp(deps)`로 주입해 테스트에서는 가짜를 쓴다. `web/`은 React + Vite SPA로 단계별 페이지를 가진다. `shared/`는 두 쪽이 같이 쓰는 타입과 고정 문구를 가진다.

**Tech Stack:** Node.js 20+, TypeScript, Express 4, better-sqlite3, zod, cookie-parser, Vitest, supertest, React 18, Vite, React Router 6, @testing-library/react, tsx

**Spec:** `docs/planning/design.md`

## 전체 로드맵 (이 계획의 위치)

| 주차 | 내용 | 계획 |
|---|---|---|
| 1~2주 | 기획: 대학생 5명 이상 인터뷰, 기존 서비스 조사표 정리, 흐름도·와이어프레임, 성공 지표 정의 → `docs/planning/`에 문서로 남김 (포트폴리오 핵심 자료) | 코드 없음 |
| 3~5주 | **이 계획: 메인 흐름** | 이 문서 |
| 5~6주 | 수요 검증 링크 + 배포 | 별도 계획 (이 계획 완료 후 작성) |
| 6주 | 불편 수집함 (로그인 포함) — 시간 부족 시 축소/제외 | 별도 계획 |
| 7주 | 대학생 10명 이상 테스트 | 코드 없음 |
| 8주 | 개선, 포트폴리오 문서 정리 | 코드 없음 |

와이어프레임에서 화면 구성이 바뀌면 Task 8~11의 화면 배치는 바꿔도 된다. API와 데이터 구조(Task 1~7)는 이 계획대로 간다.

## Global Constraints

- 메인 흐름 전체가 로그인 없이 동작한다. 익명 세션은 `sid` 쿠키(httpOnly, sameSite=lax)로 식별한다.
- 다른 세션의 프로젝트에 접근하면 404를 돌려준다 (존재 여부도 숨김).
- 비용 0원: LLM은 OpenRouter 무료 모델, 검색은 Tavily 무료 제공량. 모델은 `OPENROUTER_MODELS` 환경변수(쉼표 구분, 앞에서부터 시도)만 바꿔 교체한다. 코드에 모델 이름을 박지 않는다.
- AI 후보 수: 5~10개.
- 웹 검색 대상: 사용자가 관심 표시한 후보 3~5개만.
- 최종 후보 압축: 점수 상위 2~3개.
- 평가 기준 키와 표시 이름: `feasibility`=실현 가능성, `differentiation`=차별성, `interest`=본인 관심도. 점수는 1~5 정수, 가중치는 0~5 정수, 기본 가중치는 모두 3.
- 경쟁 서비스 항목은 반드시 실제 검색 결과의 URL만 쓴다. 검색 결과에 없는 URL은 버린다.
- 기획서는 앞 단계에 저장된 데이터만으로 만든다. 경쟁 서비스 근거와 검증 상태는 코드가 채우고 LLM이 쓰지 않는다.
- 수요 검증은 이 계획 범위 밖이므로 모든 기획서의 검증 상태는 `not_conducted`, 화면 문구는 정확히 **"실제 사용자 검증: 미실시"**.
- 질문형 시작의 질문 (정확한 문구, `shared/src/copy.ts`):
  1. `recentHassle`: "최근 한 달 동안 귀찮았던 일은?"
  2. `appRegret`: "자주 쓰는 앱에서 아쉬운 점은?"
  3. `repeatInefficiency`: "학교·동아리·알바에서 반복되는 비효율은?"
  4. `interests`: "요즘 관심 있는 분야나 취미는?"
  네 개 중 최소 1개는 비어 있지 않아야 한다.
- AI 장애 시 사용자 문구: "AI 응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요." (HTTP 503, code `AI_UNAVAILABLE`). 입력한 내용은 그대로 보존된다.
- 모든 API 오류 응답 형식: `{ "code": string, "message": string }` (message는 한국어 사용자 문구).

## Review Focus

1. **무료 모델이 전부 한도 초과(429)** → 503 `AI_UNAVAILABLE`과 한국어 문구, 프로젝트 상태 보존. (Task 3, Task 4에 테스트)
2. **LLM이 깨진 JSON이나 후보 4개 이하를 반환** → 같은 모델로 1번 재시도 후 다음 모델, 끝내 실패하면 503. 잘못된 결과를 저장하지 않음. (Task 3, Task 4)
3. **검색 결과 0건인 후보** → LLM을 부르지 않고 경쟁 서비스 빈 목록 + 화면에 "비슷한 서비스를 찾지 못했어요"; 지어낸 항목 없음. (Task 5, Task 9)
4. **LLM이 검색 결과에 없는 URL의 경쟁 서비스를 만듦** → 그 항목 제거. (Task 5)
5. **쿠키를 잃었거나 남의 프로젝트 URL을 연 경우** → 404, 화면에서 "새로 시작하기" 안내. (Task 2, Task 8)

---

## 파일 구조

```
package.json                    # workspaces: shared, server, web
.gitignore  .env.example
shared/
  package.json                  # name: @idea/shared, main: src/index.ts
  src/index.ts                  # re-export
  src/types.ts                  # 도메인 타입
  src/copy.ts                   # 고정 문구, 질문, 기준 이름
server/
  package.json  tsconfig.json  vitest.config.ts
  src/index.ts                  # 진입점: env 읽고 createApp + listen
  src/app.ts                    # createApp(deps)
  src/errors.ts                 # ApiError, LlmUnavailableError, errorHandler
  src/db/schema.sql
  src/db/db.ts                  # openDb
  src/db/repo.ts                # 저장소 함수
  src/session.ts                # sessionMiddleware
  src/llm/client.ts             # LlmClient 인터페이스 + OpenRouter 구현
  src/search/client.ts          # SearchProvider 인터페이스 + Tavily 구현
  src/flow/candidates.ts        # 후보 생성
  src/flow/research.ts          # 경쟁 서비스 조사
  src/flow/scoring.ts           # 순위, 압축
  src/flow/brief.ts             # 기획서 생성
  src/routes/projects.ts        # 모든 /api 라우트
  test/helpers.ts               # fakeLlm, fakeSearch, testApp
  test/*.test.ts
web/
  package.json  vite.config.ts  tsconfig.json  index.html
  src/main.tsx  src/App.tsx     # 라우터
  src/api.ts                    # fetch 래퍼
  src/components/ErrorBox.tsx
  src/pages/Landing.tsx  ProfilePage.tsx  CandidatesPage.tsx
  src/pages/ResearchPage.tsx  ScoringPage.tsx  BriefPage.tsx
  src/print.css
  test/*.test.tsx
```

---

### Task 1: 모노레포 뼈대, 공유 타입, DB

**Files:**
- Create: `package.json`, `.gitignore`, `.env.example`, `shared/**`, `server/package.json`, `server/tsconfig.json`, `server/vitest.config.ts`, `server/src/db/schema.sql`, `server/src/db/db.ts`, `server/src/db/repo.ts`
- Test: `server/test/repo.test.ts`

**Interfaces:**
- Produces (`shared/src/types.ts`):
```ts
export type CriterionKey = 'feasibility' | 'differentiation' | 'interest';
export type CriterionScores = Record<CriterionKey, number>; // 1–5 정수
export type Weights = Record<CriterionKey, number>;         // 0–5 정수
export type QuestionKey = 'recentHassle' | 'appRegret' | 'repeatInefficiency' | 'interests';
export type Constraints = { periodWeeks: number; budgetKrw: number; skills: string[]; skillLevel: 'beginner' | 'intermediate' | 'advanced' };
export type Profile = { answers: Record<QuestionKey, string>; experience: string; constraints: Constraints };
export type Competitor = { name: string; url: string; summary: string };
export type Research = { competitors: Competitor[]; differentiation: string; searchedAt: string };
export type Candidate = { id: string; projectId: string; title: string; problem: string; target: string;
  interested: boolean; shortlisted: boolean; scores: CriterionScores | null; research: Research | null };
export type ValidationStatus = 'not_conducted';
export type Brief = { title: string; problem: string; target: string; differentiation: string; scope: string[];
  schedule: { week: number; task: string }[]; evidence: { competitors: Competitor[]; validationStatus: ValidationStatus } };
export type ProjectStep = 'profile' | 'candidates' | 'research' | 'scoring' | 'brief';
export type Project = { id: string; step: ProjectStep; profile: Profile | null; weights: Weights;
  finalCandidateId: string | null; brief: Brief | null; createdAt: string; updatedAt: string };
export type ProjectView = Project & { candidates: Candidate[] };
```
- Produces (`shared/src/copy.ts`): `QUESTIONS: { key: QuestionKey; label: string }[]` (Global Constraints 문구 그대로), `CRITERIA: { key: CriterionKey; label: string }[]`, `DEFAULT_WEIGHTS: Weights = { feasibility: 3, differentiation: 3, interest: 3 }`, `COPY = { validationNotConducted: '실제 사용자 검증: 미실시', aiUnavailable: 'AI 응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.', noCompetitors: '비슷한 서비스를 찾지 못했어요', projectNotFound: '진행 중인 기록을 찾을 수 없어요' }`
- Produces (`server/src/db/db.ts`): `openDb(path: string): Database.Database` — schema.sql 실행, `PRAGMA foreign_keys = ON`.
- Produces (`server/src/db/repo.ts`), 모든 함수 첫 인자 `db`:
  - `createSession(db): string`
  - `sessionExists(db, id: string): boolean`
  - `createProject(db, sessionId: string): Project`
  - `getProject(db, id: string, sessionId: string): ProjectView | null` — 세션이 다르면 null
  - `updateProject(db, id: string, patch: Partial<Pick<Project, 'step' | 'profile' | 'weights' | 'finalCandidateId' | 'brief'>>): void`
  - `replaceCandidates(db, projectId: string, drafts: { title: string; problem: string; target: string }[]): Candidate[]` — 기존 후보 삭제 후 삽입
  - `updateCandidate(db, id: string, patch: Partial<Pick<Candidate, 'interested' | 'shortlisted' | 'scores' | 'research'>>): void`
  - `getCandidateOwner(db, candidateId: string): { projectId: string; sessionId: string } | null`
- 테이블: `sessions(id, created_at)`, `projects(id, session_id FK, step, profile_json, weights_json, final_candidate_id, brief_json, created_at, updated_at)`, `candidates(id, project_id FK ON DELETE CASCADE, position, title, problem, target, interested, shortlisted, scores_json, research_json)`. id는 `crypto.randomUUID()`. 후보 목록은 `position` 순.

- [ ] **Step 1:** `git init`. 루트 `package.json`에 `"private": true, "workspaces": ["shared","server","web"]`, 스크립트 `"test": "npm test -w server && npm test -w web"`, `"dev": "npm run dev -w server & npm run dev -w web"`. `.gitignore`에 `node_modules`, `dist`, `.env`, `server/data/`. `.env.example`:
```
OPENROUTER_API_KEY=
OPENROUTER_MODELS=          # 쉼표 구분 무료 모델 id, 예: 모델A:free,모델B:free
TAVILY_API_KEY=
DB_PATH=./data/app.db
PORT=3001
```
- [ ] **Step 2:** `shared/` 작성 (위 Interfaces 그대로). `server/`에 의존성 설치: `express cookie-parser better-sqlite3 zod dotenv` / dev: `typescript tsx vitest supertest @types/express @types/cookie-parser @types/better-sqlite3 @types/supertest`, `@idea/shared` workspace 의존. 스크립트 `"test": "vitest run"`, `"dev": "tsx watch src/index.ts"`.
- [ ] **Step 3: Write the failing test** `server/test/repo.test.ts`:
```ts
const db = () => openDb(':memory:');
test('createProject는 기본 가중치와 profile 단계로 시작한다', () => {
  const d = db(); const sid = createSession(d);
  const p = createProject(d, sid);
  expect(p.step).toBe('profile');
  expect(p.weights).toEqual({ feasibility: 3, differentiation: 3, interest: 3 });
  expect(getProject(d, p.id, sid)!.candidates).toEqual([]);
});
test('다른 세션으로는 프로젝트를 읽을 수 없다', () => {
  const d = db(); const p = createProject(d, createSession(d));
  expect(getProject(d, p.id, createSession(d))).toBeNull();
});
test('replaceCandidates는 순서를 지키고 기존 후보를 지운다', () => {
  const d = db(); const sid = createSession(d); const p = createProject(d, sid);
  replaceCandidates(d, p.id, [{ title: 'A', problem: 'p', target: 't' }]);
  replaceCandidates(d, p.id, [{ title: 'B', problem: 'p', target: 't' }, { title: 'C', problem: 'p', target: 't' }]);
  expect(getProject(d, p.id, sid)!.candidates.map(c => c.title)).toEqual(['B', 'C']);
});
test('updateCandidate는 scores와 research를 JSON으로 왕복한다', () => {
  const d = db(); const sid = createSession(d); const p = createProject(d, sid);
  const [c] = replaceCandidates(d, p.id, [{ title: 'A', problem: 'p', target: 't' }]);
  const research = { competitors: [{ name: 'X', url: 'https://x.com', summary: 's' }], differentiation: 'd', searchedAt: '2026-12-18T00:00:00Z' };
  updateCandidate(d, c.id, { interested: true, scores: { feasibility: 5, differentiation: 4, interest: 3 }, research });
  const got = getProject(d, p.id, sid)!.candidates[0];
  expect(got.interested).toBe(true);
  expect(got.scores).toEqual({ feasibility: 5, differentiation: 4, interest: 3 });
  expect(got.research).toEqual(research);
});
```
- [ ] **Step 4:** `npm test -w server` → FAIL (모듈 없음)
- [ ] **Step 5:** `schema.sql`, `db.ts`, `repo.ts` 구현.
- [ ] **Step 6:** `npm test -w server` → 4 passed
- [ ] **Step 7: Commit** `git add -A && git commit -m "chore: scaffold monorepo, shared types, sqlite repo"`

---

### Task 2: 앱 팩토리, 익명 세션, 프로젝트 API

**Files:**
- Create: `server/src/errors.ts`, `server/src/session.ts`, `server/src/app.ts`, `server/src/routes/projects.ts`, `server/src/index.ts`, `server/test/helpers.ts`
- Test: `server/test/projects.test.ts`

**Interfaces:**
- Consumes: Task 1 repo 함수, `LlmClient`/`SearchProvider` 타입 (Task 3·5에서 정의 — 이 Task에서는 `server/src/llm/client.ts`, `server/src/search/client.ts`에 인터페이스만 먼저 만든다:
  `interface LlmClient { completeJson<T>(o: { system: string; user: string; schema: z.ZodType<T> }): Promise<T> }`,
  `type SearchResult = { title: string; url: string; snippet: string }`, `interface SearchProvider { search(query: string, limit: number): Promise<SearchResult[]> }`)
- Produces:
  - `createApp(deps: { db: Database.Database; llm: LlmClient; search: SearchProvider }): express.Express` — `express.json()`, `cookieParser()`, `/api` 아래에 `sessionMiddleware`와 라우터, 마지막에 `errorHandler`.
  - `class ApiError extends Error { constructor(status: number, code: string, message: string) }`, `class LlmUnavailableError extends Error`, `errorHandler` — ApiError → 해당 status, LlmUnavailableError → 503 `{ code: 'AI_UNAVAILABLE', message: COPY.aiUnavailable }`, 그 외 → 500 `{ code: 'INTERNAL', message: '알 수 없는 오류가 발생했어요.' }`.
  - `sessionMiddleware(db)` — 유효한 `sid` 쿠키가 없으면 새 세션을 만들고 쿠키 설정. `req.sessionId: string` (Express Request 타입 확장).
  - 라우트 내부 헬퍼 `loadProject(req): ProjectView` — 없으면 `ApiError(404, 'PROJECT_NOT_FOUND', COPY.projectNotFound)`.
  - `POST /api/projects` → 201 `ProjectView`
  - `GET /api/projects/:id` → 200 `ProjectView`
  - `test/helpers.ts`: `fakeLlm(responses: unknown[]): LlmClient & { calls: { system: string; user: string }[] }` — 호출마다 다음 응답을 `schema.parse` 해서 반환; 응답이 `Error` 인스턴스면 throw; parse 실패나 응답 소진 시 `LlmUnavailableError` throw (실제 클라이언트가 재시도 후 그렇게 하므로); `fakeSearch(map: Record<string, SearchResult[]>): SearchProvider & { queries: string[] }` — 쿼리에 key가 포함되면 그 결과, 없으면 `[]`; `testApp(opts?) : { app, db, llm, search, agent }` — `agent`는 쿠키를 유지하는 `supertest.agent(app)`.
  - `server/src/index.ts`: dotenv 로드, `openDb(DB_PATH)` (디렉터리 없으면 생성), 실제 클라이언트로 `createApp` 후 `PORT` listen. (실제 클라이언트 생성은 Task 3·5 이후 연결; 그 전까지는 이 파일을 테스트하지 않는다.)

- [ ] **Step 1: Write the failing test** `server/test/projects.test.ts`:
```ts
test('POST /api/projects는 sid 쿠키를 주고 프로젝트를 만든다', async () => {
  const { app } = testApp();
  const res = await request(app).post('/api/projects');
  expect(res.status).toBe(201);
  expect(res.headers['set-cookie'][0]).toMatch(/sid=.*HttpOnly/);
  expect(res.body.step).toBe('profile');
});
test('같은 쿠키로는 다시 읽을 수 있다', async () => {
  const { agent } = testApp();
  const { body } = await agent.post('/api/projects');
  const res = await agent.get(`/api/projects/${body.id}`);
  expect(res.status).toBe(200);
  expect(res.body.id).toBe(body.id);
});
test('쿠키가 다르거나 없으면 404와 한국어 문구', async () => {
  const { app, agent } = testApp();
  const { body } = await agent.post('/api/projects');
  const res = await request(app).get(`/api/projects/${body.id}`);
  expect(res.status).toBe(404);
  expect(res.body).toEqual({ code: 'PROJECT_NOT_FOUND', message: '진행 중인 기록을 찾을 수 없어요' });
});
```
- [ ] **Step 2:** `npm test -w server -- projects` → FAIL
- [ ] **Step 3:** errors, session, app, routes, helpers 구현.
- [ ] **Step 4:** `npm test -w server` → 전부 PASS
- [ ] **Step 5: Commit** `git commit -am "feat(server): anonymous sessions and project API"` (새 파일은 `git add` 먼저)

---

### Task 3: OpenRouter LLM 클라이언트 (모델 순차 대체)

**Files:**
- Modify: `server/src/llm/client.ts`
- Test: `server/test/llm.test.ts`

**Interfaces:**
- Consumes: `LlmUnavailableError` (Task 2)
- Produces: `createOpenRouterClient(o: { apiKey: string; models: string[]; fetchFn?: typeof fetch }): LlmClient`
  - POST `https://openrouter.ai/api/v1/chat/completions`, 헤더 `Authorization: Bearer <apiKey>`, body `{ model, messages: [{role:'system',content:system},{role:'user',content:user}], response_format: { type: 'json_object' } }`.
  - 응답 `choices[0].message.content`에서 JSON 추출: 앞뒤 ```json 코드 펜스가 있으면 벗긴다 → `JSON.parse` → `schema.parse`.
  - 모델별 시도 규칙: HTTP 429/5xx/네트워크 오류 → 즉시 다음 모델. JSON 파싱 또는 schema 실패 → 같은 모델 1회 재시도 후 다음 모델. 그 외 4xx → 다음 모델. 모든 모델 실패 → `LlmUnavailableError`.
  - `models`가 비어 있으면 생성 시점에 `Error('OPENROUTER_MODELS is empty')`.

- [ ] **Step 1: Write the failing test** — `fetchFn`을 응답 큐로 흉내 내는 `mockFetch(...responses)` 헬퍼를 테스트 파일 안에 둔다 (`{status, body}` → `new Response(JSON.stringify(body), {status})`, `ok(content)` = 200 `{choices:[{message:{content}}]}`).
```ts
const schema = z.object({ n: z.number() });
test('정상 응답을 schema로 파싱한다', async () => {
  const f = mockFetch(ok('{"n":1}'));
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a'], fetchFn: f });
  await expect(c.completeJson({ system: 's', user: 'u', schema })).resolves.toEqual({ n: 1 });
  expect(JSON.parse(f.calls[0].body).model).toBe('a');
});
test('코드 펜스를 벗긴다', async () => {
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a'], fetchFn: mockFetch(ok('```json\n{"n":2}\n```')) });
  await expect(c.completeJson({ system: 's', user: 'u', schema })).resolves.toEqual({ n: 2 });
});
test('429면 다음 모델로 넘어간다', async () => {
  const f = mockFetch({ status: 429, body: {} }, ok('{"n":3}'));
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: f });
  await expect(c.completeJson({ system: 's', user: 'u', schema })).resolves.toEqual({ n: 3 });
  expect(f.calls.map(x => JSON.parse(x.body).model)).toEqual(['a', 'b']);
});
test('깨진 JSON이면 같은 모델로 1번 재시도한다', async () => {
  const f = mockFetch(ok('not json'), ok('{"n":4}'));
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: f });
  await expect(c.completeJson({ system: 's', user: 'u', schema })).resolves.toEqual({ n: 4 });
  expect(f.calls.map(x => JSON.parse(x.body).model)).toEqual(['a', 'a']);
});
test('모든 모델이 실패하면 LlmUnavailableError', async () => {
  const f = mockFetch({ status: 429, body: {} }, { status: 503, body: {} });
  const c = createOpenRouterClient({ apiKey: 'k', models: ['a', 'b'], fetchFn: f });
  await expect(c.completeJson({ system: 's', user: 'u', schema })).rejects.toBeInstanceOf(LlmUnavailableError);
});
```
- [ ] **Step 2:** `npm test -w server -- llm` → FAIL
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npm test -w server` → PASS
- [ ] **Step 5: Commit** `feat(server): OpenRouter client with model fallback`

---

### Task 4: 프로필 입력과 후보 생성

**Files:**
- Create: `server/src/flow/candidates.ts`
- Modify: `server/src/routes/projects.ts`
- Test: `server/test/candidates.test.ts`

**Interfaces:**
- Consumes: `LlmClient`, repo, `QUESTIONS`
- Produces:
  - `profileSchema: z.ZodType<Profile>` — answers 네 키 모두 string(trim), 최소 1개 비어 있지 않음(refine, 메시지 "질문 중 하나 이상에 답해 주세요."); `periodWeeks` 1~52 정수; `budgetKrw` 0 이상 정수; `skills` string 배열; `skillLevel` enum.
  - `candidateDraftsSchema` = `z.object({ candidates: z.array(z.object({ title: z.string().min(1), problem: z.string().min(1), target: z.string().min(1) })).min(5).max(10) })`
  - `generateCandidates(profile: Profile, llm: LlmClient): Promise<{ title: string; problem: string; target: string }[]>` — 시스템 프롬프트 요지: 한국어로, 사용자의 답변에 나온 실제 불편에서 출발, 입력한 기간·예산·기술로 만들 수 없는 후보는 제외, 대학생 프로젝트 규모. user 메시지에 프로필 JSON 포함.
  - `PUT /api/projects/:id/profile` body `Profile` → 검증 실패 시 400 `{ code: 'INVALID_PROFILE', message: <첫 zod 메시지> }`; 성공 시 저장, `step='candidates'`, 200 `ProjectView`.
  - `POST /api/projects/:id/candidates/generate` → profile 없으면 400 `PROFILE_REQUIRED` "먼저 질문에 답해 주세요."; 성공 시 `replaceCandidates`, 200 `ProjectView`. LLM 실패 시 기존 후보와 profile은 바뀌지 않는다.
  - `PATCH /api/candidates/:candidateId` body `{ interested: boolean }` → 후보가 요청 세션의 프로젝트 소속이 아니면 404 `PROJECT_NOT_FOUND`; 200 `ProjectView`.

- [ ] **Step 1: Write the failing test** (`validProfile` 픽스처: answers.recentHassle만 채움, periodWeeks 8, budgetKrw 0, skills ['React'], skillLevel 'intermediate'; `drafts(n)` = n개 후보 배열 생성 헬퍼)
```ts
test('답이 모두 비어 있으면 400', async () => {
  const { agent } = testApp(); const { body: p } = await agent.post('/api/projects');
  const bad = { ...validProfile, answers: { recentHassle: ' ', appRegret: '', repeatInefficiency: '', interests: '' } };
  const res = await agent.put(`/api/projects/${p.id}/profile`).send(bad);
  expect(res.status).toBe(400);
  expect(res.body.message).toBe('질문 중 하나 이상에 답해 주세요.');
});
test('프로필 저장 후 후보 5~10개를 생성하고 프롬프트에 제약을 넣는다', async () => {
  const { agent, llm } = testApp({ llm: [{ candidates: drafts(6) }] });
  const { body: p } = await agent.post('/api/projects');
  await agent.put(`/api/projects/${p.id}/profile`).send(validProfile).expect(200);
  const res = await agent.post(`/api/projects/${p.id}/candidates/generate`);
  expect(res.status).toBe(200);
  expect(res.body.candidates).toHaveLength(6);
  expect(llm.calls[0].user).toContain('"periodWeeks":8');
});
test('LLM이 후보 4개만 주면 저장하지 않고 503', async () => {
  const { agent } = testApp({ llm: [{ candidates: drafts(4) }] }); // fakeLlm의 schema.parse 실패 → LlmUnavailableError
  const { body: p } = await agent.post('/api/projects');
  await agent.put(`/api/projects/${p.id}/profile`).send(validProfile);
  const res = await agent.post(`/api/projects/${p.id}/candidates/generate`);
  expect(res.status).toBe(503);
  expect(res.body.message).toBe('AI 응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.');
  const after = await agent.get(`/api/projects/${p.id}`);
  expect(after.body.candidates).toEqual([]);
  expect(after.body.profile.answers.recentHassle).toBe(validProfile.answers.recentHassle);
});
test('관심 표시는 자기 세션 후보만 바꿀 수 있다', async () => { /* 다른 agent로 PATCH → 404, 본인 → interested true */ });
```- [ ] **Step 2:** `npm test -w server -- candidates` → FAIL
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npm test -w server` → PASS
- [ ] **Step 5: Commit** `feat(server): profile input and AI candidate generation`

---

### Task 5: 검색 클라이언트와 경쟁 서비스 조사

**Files:**
- Modify: `server/src/search/client.ts`
- Create: `server/src/flow/research.ts`
- Modify: `server/src/routes/projects.ts`
- Test: `server/test/research.test.ts`

**Interfaces:**
- Produces:
  - `createTavilySearch(o: { apiKey: string; fetchFn?: typeof fetch }): SearchProvider` — POST `https://api.tavily.com/search`, 헤더 `Authorization: Bearer <apiKey>`, body `{ query, max_results: limit }`, `results[]`의 `{title,url,content}` → `{title,url,snippet:content}`. 실패 시 `ApiError(503, 'SEARCH_UNAVAILABLE', '검색이 잠시 안 되고 있어요. 잠시 후 다시 시도해 주세요.')`.
  - `researchCandidate(c: Candidate, deps: { llm: LlmClient; search: SearchProvider; now?: () => Date }): Promise<Research>`:
    1. 쿼리 = `${c.title} ${c.problem} 서비스 앱`, `limit` 6.
    2. 결과 0건 → LLM 호출 없이 `{ competitors: [], differentiation: '', searchedAt }`.
    3. 아니면 LLM에 검색 결과만 주고 schema `{ competitors: {url, summary}[], differentiation: string }` 요청 (프롬프트: 주어진 결과 중 실제로 비슷한 서비스만 고르고, 없는 서비스를 만들지 말 것, differentiation은 이 후보가 기존 서비스와 다를 수 있는 지점 1~3문장).
    4. 결과 URL 집합에 없는 항목은 버리고, `name`은 해당 검색 결과의 `title`로 채운다.
  - `POST /api/projects/:id/research` → interested 후보 수가 3~5가 아니면 400 `SELECT_3_TO_5` "관심 있는 후보를 3~5개 골라 주세요."; interested 후보마다 순차로 `researchCandidate` → `updateCandidate(research)`; `step='research'`로 설정; 200 `ProjectView`. 중간 실패 시 이미 조사한 후보의 결과는 저장된 채로 남는다 (다시 누르면 research가 null인 후보만 조사).

- [ ] **Step 1: Write the failing test**
```ts
const cand = { id: 'c1', projectId: 'p', title: '회비 정산', problem: '누가 냈는지 헷갈림', target: '동아리', interested: true, shortlisted: false, scores: null, research: null };
test('검색 결과 0건이면 LLM을 부르지 않고 빈 목록', async () => {
  const llm = fakeLlm([]); const search = fakeSearch({});
  const r = await researchCandidate(cand, { llm, search });
  expect(r.competitors).toEqual([]);
  expect(llm.calls).toHaveLength(0);
});
test('검색 결과에 없는 URL은 버리고 name은 검색 결과 title을 쓴다', async () => {
  const search = fakeSearch({ '회비 정산': [{ title: '모임통장앱', url: 'https://a.com', snippet: 's' }] });
  const llm = fakeLlm([{ competitors: [{ url: 'https://a.com', summary: '회비 관리' }, { url: 'https://fake.com', summary: '지어냄' }], differentiation: '동아리 특화' }]);
  const r = await researchCandidate(cand, { llm, search });
  expect(r.competitors).toEqual([{ name: '모임통장앱', url: 'https://a.com', summary: '회비 관리' }]);
  expect(r.differentiation).toBe('동아리 특화');
});
test('관심 후보가 2개면 400', async () => { /* 후보 6개 생성, 2개 interested → 400 SELECT_3_TO_5 */ });
test('관심 후보 3개만 검색하고 나머지는 research null', async () => { /* search.queries 길이 3, 비관심 후보 research === null, step === 'research' */ });
```
- [ ] **Step 2:** `npm test -w server -- research` → FAIL
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npm test -w server` → PASS
- [ ] **Step 5: Commit** `feat(server): web search competitor research`

---

### Task 6: 점수, 순위, 최종 선택

**Files:**
- Create: `server/src/flow/scoring.ts`
- Modify: `server/src/routes/projects.ts`
- Test: `server/test/scoring.test.ts`

**Interfaces:**
- Produces:
  - `rankCandidates(items: { id: string; scores: CriterionScores }[], weights: Weights): { id: string; total: number }[]` — total = Σ(w·s)/Σw (Σw=0이면 단순 평균), 소수 둘째 자리 반올림, 내림차순; 동점이면 `interest` 높은 순, 그래도 같으면 입력 순서.
  - `pickShortlist(ranked: { id: string }[]): string[]` — 상위 3개 (항목이 2개면 2개).
  - `PUT /api/projects/:id/scores` body `{ weights: Weights; scores: Record<string, CriterionScores> }` → scores의 키가 interested 후보 id 집합과 정확히 같아야 하고 값은 1~5 정수, weights 0~5 정수; 아니면 400 `INVALID_SCORES` "모든 후보에 1~5점을 매겨 주세요."; 저장 후 모든 후보 `shortlisted` 재계산, `step='scoring'`; 200 `ProjectView & { ranking: { id: string; total: number }[] }`.
  - `POST /api/projects/:id/final` body `{ candidateId: string }` → shortlisted가 아니면 400 `NOT_SHORTLISTED` "상위 후보 중에서 골라 주세요."; 저장 `finalCandidateId`, `step='brief'`; 200 `ProjectView`.

- [ ] **Step 1: Write the failing test**
```ts
test('가중 평균으로 순위를 매긴다', () => {
  const r = rankCandidates([
    { id: 'a', scores: { feasibility: 5, differentiation: 1, interest: 1 } },
    { id: 'b', scores: { feasibility: 1, differentiation: 5, interest: 5 } },
  ], { feasibility: 5, differentiation: 0, interest: 0 });
  expect(r).toEqual([{ id: 'a', total: 5 }, { id: 'b', total: 1 }]);
});
test('동점이면 관심도가 높은 쪽이 앞', () => {
  const r = rankCandidates([
    { id: 'a', scores: { feasibility: 4, differentiation: 4, interest: 2 } },
    { id: 'b', scores: { feasibility: 2, differentiation: 4, interest: 4 } },
  ], { feasibility: 3, differentiation: 3, interest: 3 });
  expect(r.map(x => x.id)).toEqual(['b', 'a']);
});
test('가중치가 모두 0이면 단순 평균', () => {
  expect(rankCandidates([{ id: 'a', scores: { feasibility: 1, differentiation: 2, interest: 3 } }], { feasibility: 0, differentiation: 0, interest: 0 })[0].total).toBe(2);
});
test('pickShortlist는 최대 3개', () => {
  expect(pickShortlist([{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }])).toEqual(['1', '2', '3']);
  expect(pickShortlist([{ id: '1' }, { id: '2' }])).toEqual(['1', '2']);
});
test('점수가 빠진 후보가 있으면 400, 압축 밖 후보로 final 하면 400', async () => { /* API 흐름 */ });
```
- [ ] **Step 2:** `npm test -w server -- scoring` → FAIL
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npm test -w server` → PASS
- [ ] **Step 5: Commit** `feat(server): weighted scoring, shortlist, final pick`

---

### Task 7: 기획서 생성과 수정

**Files:**
- Create: `server/src/flow/brief.ts`
- Modify: `server/src/routes/projects.ts`, `server/src/index.ts` (실제 클라이언트 연결)
- Test: `server/test/brief.test.ts`

**Interfaces:**
- Produces:
  - `briefDraftSchema` = `z.object({ problem, target, differentiation: z.string().min(1), scope: z.array(z.string().min(1)).min(1).max(7), schedule: z.array(z.object({ week: z.number().int().min(1), task: z.string().min(1) })).min(1) })`
  - `generateBrief(project: ProjectView, llm: LlmClient): Promise<Brief>` — LLM user 메시지에 profile, 최종 후보(title/problem/target/research/scores)만 넣는다. 프롬프트: 주어진 내용 밖의 사실을 만들지 말 것, 일정은 `periodWeeks`주 안에서. 결과 조립은 코드가: `title` = 최종 후보 title, `schedule`은 `week <= periodWeeks`인 항목만, `evidence = { competitors: 최종 후보 research?.competitors ?? [], validationStatus: 'not_conducted' }`.
  - `POST /api/projects/:id/brief/generate` → finalCandidateId 없으면 400 `FINAL_REQUIRED` "먼저 아이디어 1개를 골라 주세요."; 200 `ProjectView`.
  - `PUT /api/projects/:id/brief` body `Pick<Brief, 'problem' | 'target' | 'differentiation' | 'scope' | 'schedule'>` → `title`과 `evidence`는 서버 값 유지 (클라이언트가 보내도 무시); 200 `ProjectView`.
  - `server/src/index.ts`: `createOpenRouterClient({ apiKey, models: OPENROUTER_MODELS.split(',').map(s=>s.trim()).filter(Boolean) })`, `createTavilySearch({ apiKey: TAVILY_API_KEY })` 연결.

- [ ] **Step 1: Write the failing test** (헬퍼 `projectAtFinal(llmBriefResponse)` — 프로필→후보 6개→관심 3개→조사(첫 후보 검색 결과 1건)→점수→final까지 진행시킨 agent와 projectId 반환)
```ts
test('근거와 검증 상태는 코드가 채운다', async () => {
  const { agent, id } = await projectAtFinal({ problem: 'p', target: 't', differentiation: 'd', scope: ['기능1'], schedule: [{ week: 1, task: '설계' }] });
  const res = await agent.post(`/api/projects/${id}/brief/generate`);
  expect(res.body.brief.evidence.validationStatus).toBe('not_conducted');
  expect(res.body.brief.evidence.competitors).toEqual(res.body.candidates.find((c: any) => c.id === res.body.finalCandidateId).research.competitors);
});
test('기간을 넘는 주차 일정은 버린다', async () => {
  const { agent, id } = await projectAtFinal({ problem: 'p', target: 't', differentiation: 'd', scope: ['a'], schedule: [{ week: 8, task: 'x' }, { week: 9, task: 'y' }] }); // periodWeeks 8
  const res = await agent.post(`/api/projects/${id}/brief/generate`);
  expect(res.body.brief.schedule).toEqual([{ week: 8, task: 'x' }]);
});
test('PUT brief는 evidence를 바꾸지 못한다', async () => { /* evidence.validationStatus를 다른 값으로 보내도 'not_conducted' 유지, problem은 바뀜 */ });
test('final 없이 생성하면 400', async () => { /* FINAL_REQUIRED */ });
```
- [ ] **Step 2:** `npm test -w server -- brief` → FAIL
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npm test -w server` → 전체 PASS
- [ ] **Step 5: Commit** `feat(server): brief generation from stored data`

---

### Task 8: 웹 뼈대, API 래퍼, 시작·질문 페이지

**Files:**
- Create: `web/package.json`, `web/vite.config.ts`, `web/tsconfig.json`, `web/index.html`, `web/src/main.tsx`, `web/src/App.tsx`, `web/src/api.ts`, `web/src/components/ErrorBox.tsx`, `web/src/pages/Landing.tsx`, `web/src/pages/ProfilePage.tsx`
- Test: `web/test/profile.test.tsx`

**Interfaces:**
- Consumes: 서버 API (Task 2~7), `@idea/shared`
- Produces:
  - `vite.config.ts`: dev server `/api` → `http://localhost:3001` 프록시. Vitest 환경 jsdom.
  - `api.ts`: `class ApiFailure extends Error { status: number; code: string }` (message = 서버 message); 함수 `createProject(): Promise<ProjectView>`, `getProject(id)`, `saveProfile(id, profile: Profile)`, `generateCandidates(id)`, `setInterested(candidateId, interested: boolean)`, `runResearch(id)`, `saveScores(id, body: { weights: Weights; scores: Record<string, CriterionScores> }): Promise<ProjectView & { ranking: { id: string; total: number }[] }>`, `chooseFinal(id, candidateId)`, `generateBrief(id)`, `saveBrief(id, body)`. 모두 `credentials: 'same-origin'`, 실패 시 `ApiFailure` throw.
  - 라우트: `/` Landing, `/p/:id/profile`, `/p/:id/candidates`, `/p/:id/research`, `/p/:id/scoring`, `/p/:id/brief`.
  - `ErrorBox({ error, onRetry? })`: `ApiFailure`면 message 표시; status 404면 "새로 시작하기" 링크(`/`).
  - Landing: 한 줄 소개 + "시작하기" 버튼 → `createProject` → `/p/:id/profile`로 이동.
  - ProfilePage: `QUESTIONS` 네 개 textarea(라벨 = 질문 문구), 경험 textarea, 기간(주)·예산(원)·기술(쉼표 입력)·수준 select. "후보 받기" 버튼 → `saveProfile` → `generateCandidates` → `/p/:id/candidates`. 진행 중 버튼 비활성 + "AI가 후보를 만들고 있어요…". 실패 시 ErrorBox, 입력값 유지.

- [ ] **Step 1:** web 의존성: `react react-dom react-router-dom` / dev: `vite @vitejs/plugin-react typescript vitest jsdom @testing-library/react @testing-library/user-event @testing-library/jest-dom`. 스크립트 `"dev": "vite"`, `"test": "vitest run"`, `"build": "vite build"`.
- [ ] **Step 2: Write the failing test** `web/test/profile.test.tsx` (`vi.mock('../src/api')`):
```tsx
test('네 질문을 정확한 문구로 보여준다', () => {
  renderAt('/p/x/profile');
  for (const q of ['최근 한 달 동안 귀찮았던 일은?', '자주 쓰는 앱에서 아쉬운 점은?', '학교·동아리·알바에서 반복되는 비효율은?', '요즘 관심 있는 분야나 취미는?'])
    expect(screen.getByLabelText(q)).toBeInTheDocument();
});
test('AI 실패 시 문구를 보여주고 입력을 유지한다', async () => {
  vi.mocked(api.saveProfile).mockResolvedValue(emptyProjectView);
  vi.mocked(api.generateCandidates).mockRejectedValue(new ApiFailure(503, 'AI_UNAVAILABLE', 'AI 응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.'));
  renderAt('/p/x/profile');
  await user.type(screen.getByLabelText('최근 한 달 동안 귀찮았던 일은?'), '회비 정산');
  await user.click(screen.getByRole('button', { name: '후보 받기' }));
  expect(await screen.findByText('AI 응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.')).toBeInTheDocument();
  expect(screen.getByLabelText('최근 한 달 동안 귀찮았던 일은?')).toHaveValue('회비 정산');
});
test('404면 새로 시작하기 링크', async () => { /* getProject → ApiFailure(404) 시나리오를 ErrorBox 단위로 검증 */ });
```
- [ ] **Step 3:** `npm test -w web` → FAIL
- [ ] **Step 4:** 구현.
- [ ] **Step 5:** `npm test -w web` → PASS
- [ ] **Step 6: Commit** `feat(web): scaffold, api client, landing and profile pages`

---

### Task 9: 후보 선택·조사 결과 페이지

**Files:**
- Create: `web/src/pages/CandidatesPage.tsx`, `web/src/pages/ResearchPage.tsx`
- Test: `web/test/candidates.test.tsx`

**Interfaces:**
- CandidatesPage: 후보 카드 목록(title, problem, target) + 관심 체크박스(`setInterested`). 선택 수 표시 "n개 선택 (3~5개)". 3~5개일 때만 "비슷한 서비스 찾기" 활성 → `runResearch` → `/p/:id/research`. 진행 중 "실제 웹에서 비슷한 서비스를 찾고 있어요…".
- ResearchPage: interested 후보마다 경쟁 서비스 목록(이름은 `url` 링크, `target="_blank" rel="noreferrer"`, summary)과 "차별화할 지점" 문단. 경쟁 서비스가 없으면 `COPY.noCompetitors`. "점수 매기러 가기" → `/p/:id/scoring`.

- [ ] **Step 1: Write the failing test**
```tsx
test('3~5개일 때만 찾기 버튼이 켜진다', async () => { /* 6개 후보, 2개 체크 → disabled, 3개 → enabled, 6개 → disabled */ });
test('경쟁 서비스가 없으면 안내 문구', async () => {
  vi.mocked(api.getProject).mockResolvedValue(viewWithResearch({ competitors: [], differentiation: '', searchedAt: 't' }));
  renderAt('/p/x/research');
  expect(await screen.findByText('비슷한 서비스를 찾지 못했어요')).toBeInTheDocument();
});
test('경쟁 서비스는 원문 링크로 보여준다', async () => { /* link href === 'https://a.com' */ });
```
- [ ] **Step 2:** `npm test -w web` → FAIL
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npm test -w web` → PASS
- [ ] **Step 5: Commit** `feat(web): candidate selection and research pages`

---

### Task 10: 점수·최종 선택 페이지

**Files:**
- Create: `web/src/pages/ScoringPage.tsx`
- Test: `web/test/scoring.test.tsx`

**Interfaces:**
- 위쪽: `CRITERIA` 세 개의 가중치 슬라이더(0~5, 기본 `project.weights`).
- 표: 행 = interested 후보, 열 = 기준 세 개, 칸 = 1~5 선택(라디오 또는 select, 접근성 라벨 `${후보 title} ${기준 label}`). 차별성 열 옆에 조사 결과의 경쟁 서비스 수를 참고로 표시.
- "순위 보기" → `saveScores` → 반환된 `ranking` 순서로 total 표시, shortlisted 후보에 "상위 후보" 배지.
- shortlisted 후보에만 "이 아이디어로 정하기" 버튼 → `chooseFinal` → `generateBrief` → `/p/:id/brief`. 진행 중 "기획서 초안을 쓰고 있어요…".
- 서버 400 메시지는 ErrorBox로.

- [ ] **Step 1: Write the failing test**
```tsx
test('상위 후보에만 정하기 버튼이 있다', async () => {
  vi.mocked(api.saveScores).mockResolvedValue({ ...viewShortlisted(['a', 'b']), ranking: [{ id: 'a', total: 4.5 }, { id: 'b', total: 4 }, { id: 'c', total: 2 }] });
  renderAt('/p/x/scoring'); /* 점수 입력 후 '순위 보기' 클릭 */
  expect(await screen.findAllByRole('button', { name: '이 아이디어로 정하기' })).toHaveLength(2);
});
test('정하기를 누르면 final → brief 생성 → 이동', async () => { /* chooseFinal('x','a'), generateBrief('x') 호출 순서 확인 */ });
```
- [ ] **Step 2:** `npm test -w web` → FAIL
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npm test -w web` → PASS
- [ ] **Step 5: Commit** `feat(web): scoring and final pick page`

---

### Task 11: 기획서 페이지와 내보내기

**Files:**
- Create: `web/src/pages/BriefPage.tsx`, `web/src/print.css`
- Test: `web/test/brief.test.tsx`

**Interfaces:**
- 한 장 레이아웃: 제목(title) / 문제 / 타깃 / 기존 서비스와의 차이 / 만들 기능 범위(목록) / 일정(주차별) / 근거(경쟁 서비스 링크 목록 + 검증 상태 문구).
- 검증 상태 `not_conducted` → 정확히 `COPY.validationNotConducted` 표시.
- "수정" 토글: 문제·타깃·차이는 textarea, 범위·일정은 줄 단위 편집(일정 한 줄 = `주차: 할 일`). "저장" → `saveBrief`. 근거 영역은 편집 불가.
- "PDF로 저장" 버튼 → `window.print()`. `print.css`는 `@media print`에서 버튼·편집 UI 숨기고 A4 한 장에 맞춤.

- [ ] **Step 1: Write the failing test**
```tsx
test('검증 미실시 문구를 보여준다', async () => {
  vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
  renderAt('/p/x/brief');
  expect(await screen.findByText('실제 사용자 검증: 미실시')).toBeInTheDocument();
});
test('수정 후 저장하면 evidence 없이 보낸다', async () => {
  /* 문제 textarea 수정 → 저장 → saveBrief 인자에 problem 반영, evidence 키 없음 */
});
test('PDF로 저장은 window.print를 부른다', async () => { /* vi.spyOn(window,'print') */ });
```
- [ ] **Step 2:** `npm test -w web` → FAIL
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `npm test -w web` → PASS
- [ ] **Step 5: Commit** `feat(web): one-page brief with edit and print export`

---

### Task 12: 실제 키로 처음부터 끝까지 확인

**Files:**
- Create: `README.md` (실행 방법: `.env` 작성 → `npm install` → `npm run dev`, 필요한 키 2개와 발급처, 무료 모델 고르는 법)

- [ ] **Step 1:** `npm test` → server, web 전부 PASS
- [ ] **Step 2:** `.env`에 OpenRouter 키, 무료 모델 2개 이상(`:free`), Tavily 키 입력. `npm run dev`.
- [ ] **Step 3:** 브라우저에서 질문 1개만 답하고 끝까지 진행 → 확인할 것: 후보 5~10개 생성, 3개 선택 후 조사에서 모든 경쟁 서비스 링크가 실제로 열림, 점수 → 상위 2~3개, 기획서에 "실제 사용자 검증: 미실시", PDF 미리보기가 한 장.
- [ ] **Step 4:** 쿠키를 지우고 같은 `/p/:id/brief` URL 열기 → "진행 중인 기록을 찾을 수 없어요" + 새로 시작하기.
- [ ] **Step 5:** `OPENROUTER_MODELS`에 없는 모델 이름만 넣고 후보 받기 → AI 지연 문구, 입력 유지.
- [ ] **Step 6:** 한국어 품질이 나쁜 무료 모델은 목록에서 빼고, 고른 모델을 README에 기록.
- [ ] **Step 7: Commit** `docs: README and manual end-to-end check`
