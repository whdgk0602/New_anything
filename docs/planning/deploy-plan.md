# 수요 검증 링크 + 배포 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 관심 후보에 대한 로그인 없는 응답 링크를 만들어 수요 점수를 순위와 기획서 근거에 반영하고, Render 무료 + Neon PostgreSQL로 공개 주소에 배포한다.

**Architecture:** DB를 `node:sqlite`에서 PostgreSQL로 옮긴다. 운영은 `pg`(Neon), 테스트·로컬은 PGlite이고, 두 구현이 같은 `DB` 인터페이스를 따른다. 응답 링크는 `surveys`/`responses` 테이블과 공개 API(`/api/surveys/...`)로 만들고, 수요 점수는 조회할 때마다 응답에서 계산한다. 서버 하나가 API와 빌드된 화면을 함께 제공한다.

**Tech Stack:** Node 24, TypeScript, Express 5, zod 4, `pg`, `@electric-sql/pglite`, React 19, Vite, Vitest, Render(`render.yaml`), Neon.

**Spec:** `docs/planning/deploy-design.md` (상위: `docs/planning/design.md`)

## Global Constraints

- 예산 0원: Render 무료 웹 서비스 1개 + Neon 무료.
- 비밀값(`DATABASE_URL`, `OPENROUTER_API_KEY`, `TAVILY_API_KEY`)은 저장소에 넣지 않는다. `server/.env.example`에는 빈 값만 둔다. Claude는 키를 입력하거나 출력하지 않는다.
- 커밋 작성자는 `Jong Ha <whdgk0602@naver.com>`이고 Co-Authored-By 줄을 넣지 않는다. `.claude/`, `CLAUDE.md`, `AGENTS.md`, `.omc/`, `.superpowers/`, `.env`는 커밋하지 않는다.
- 작업마다 `docs/interview/task-notes.md`에 섹션을 추가한다(만든 것 / 판단과 이유 / 다른 선택지 / 예상 질문과 답변 / 금융권·대기업 연결 / 개발 중 판단·트러블슈팅). 그다음 커밋하고 `git push origin feat/main-flow:main`, `git branch -f main feat/main-flow`를 실행한다. 사용자가 "다음"이라고 하면 다음 작업을 시작한다.
- 화면 문구는 한국어, 해요체, 오류 문구는 무엇이 잘못됐고 어떻게 하면 되는지 말한다.
- 수요 점수: `1 + 4 × 평균(쓰겠다 1, 아마도 0.5, 안 쓰겠다 0)`, 소수 첫째 자리 반올림, **응답 3명 이상**일 때만 반영(`DEMAND_MIN_RESPONSES = 3`). 수요 가중치는 기본 3, 범위 0~5.
- 요청 제한(IP 기준, 1시간): AI 요청(후보 생성·조사·기획서 생성) 30번, 응답 제출 20번. 초과하면 429 `RATE_LIMITED` "요청이 너무 많아요. 잠시 후 다시 시도해 주세요."
- 한 줄 의견은 최대 200자이고 선택 입력이다. 기획서에는 의견을 최대 3개까지 보여준다.

## Review Focus

1. 다른 사람의 링크 ID나 없는 ID로 접근할 때: 공개 응답 API는 404를 주고, 응답 페이지에 사용자의 프로필·점수·의견이 새지 않아야 한다. → Task 3 테스트
2. 링크를 만든 뒤 관심 표시를 바꾼 경우: 링크에 없는 후보는 수요 "검증 안 함"(null)으로 처리하고, 순위 계산이 깨지지 않아야 한다. → Task 4 테스트
3. 응답 body에 링크 밖 후보 ID가 있거나 일부 후보가 빠진 경우: 400을 주고 아무것도 저장하지 않아야 한다. → Task 3 테스트
4. `pg` 트랜잭션 안에서 오류가 나는 경우: 롤백하고 커넥션을 반납해야 한다(커넥션 누수 없음). → Task 1 테스트(PGlite로 롤백, pg 어댑터는 같은 계약)
5. 프록시 뒤 요청 제한: `X-Forwarded-For`의 실제 IP 기준으로 세고, 시간 창이 지나면 다시 허용해야 한다. → Task 2 테스트

---

### Task 1: DB를 PostgreSQL로 (PGlite / pg), 저장소 함수 비동기화

동작은 그대로 두고 저장소만 바꾸는 작업이다. 기존 서버 테스트 70개가 안전망이다.

**Files:**
- Modify: `server/src/db/db.ts`, `server/src/db/schema.sql`, `server/src/db/repo.ts`, `server/src/routes/projects.ts`, `server/src/session.ts`, `server/src/index.ts`, `server/package.json`, `server/.env.example`
- Modify: `server/test/helpers.ts`, `server/test/repo.test.ts`, `server/test/candidates.test.ts`, `server/test/scoring.test.ts`, 그리고 `testApp`을 쓰는 모든 테스트(`await testApp(...)`)

**Interfaces:**
- Produces:
  ```ts
  export interface Queryable { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> }
  export interface DB extends Queryable {
    transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>; // 오류 시 롤백 후 다시 던진다
    close(): Promise<void>;
  }
  export function openPglite(dataDir?: string): Promise<DB>; // 없으면 메모리, 스키마 적용
  export function openPg(connectionString: string): Promise<DB>; // pg.Pool, 스키마 적용
  ```
  - repo 함수는 모두 첫 인자로 `q: Queryable`을 받고 `Promise`를 반환한다. 이름과 나머지 인자는 그대로다(`createSession`, `sessionExists`, `createProject`, `getProject`, `updateProject`, `replaceCandidates`, `updateCandidate`, `getCandidateOwner`).
  - `inTransaction`은 없앤다. 여러 쿼리를 묶어야 하는 곳(후보 생성 라우트, 점수 저장 라우트)은 `db.transaction(tx => ...)`을 쓴다. `replaceCandidates`는 스스로 트랜잭션을 열지 않고, 호출하는 쪽이 묶는다.
  - `testApp(opts)`는 `Promise<{ app, db, llm, search, agent }>`를 반환한다.
- 스키마: 같은 테이블과 컬럼 이름을 유지한다. `interested`·`shortlisted`는 `BOOLEAN NOT NULL DEFAULT false`로, `*_json` 컬럼은 `JSONB`로 바꾼다(드라이버가 객체로 돌려준다). 시간은 ISO 문자열 `TEXT`로 둔다. 자리표시자는 `$1, $2…`를 쓴다.
- 로컬: `DATABASE_URL`이 비어 있으면 `openPglite(process.env.PGLITE_DIR || './data/pglite')`, 있으면 `openPg`를 쓴다. `DB_PATH`는 없앤다.

- [ ] **Step 1: 의존성 설치** — `npm i -w server pg @electric-sql/pglite` 와 `npm i -D -w server @types/pg`. 테스트 실행 시간 측정을 위해 기존 시간을 먼저 적어 둔다: `npm test -w server` → 70 passed, Duration 기록.
- [ ] **Step 2: 실패하는 어댑터 테스트 작성** (`server/test/db.test.ts`)
  ```ts
  test('transaction은 오류가 나면 모두 되돌린다', async () => {
    const db = await openPglite();
    await expect(db.transaction(async tx => {
      await tx.query("INSERT INTO sessions (id, created_at) VALUES ('s1', 'now')");
      throw new Error('boom');
    })).rejects.toThrow('boom');
    expect(await db.query('SELECT * FROM sessions')).toEqual([]);
    await db.close();
  });
  test('transaction은 성공하면 반영하고 fn의 반환값을 돌려준다', async () => { /* rows 1개, 반환값 확인 */ });
  test('JSONB 컬럼은 객체로 돌아온다', async () => { /* createProject 후 getProject(...).weights 가 객체 */ });
  ```
- [ ] **Step 3: 실패 확인** — `npm test -w server -- db` → FAIL (`openPglite` 없음)
- [ ] **Step 4: 구현** — `db.ts`(두 어댑터. pg는 `pool.connect()` → `BEGIN` → fn → `COMMIT`, catch에서 `ROLLBACK`, finally에서 `release()`), `schema.sql`, `repo.ts` 비동기화, 라우트와 세션 미들웨어의 `await`, `index.ts` DB 선택, 테스트 헬퍼와 기존 테스트의 `db.prepare(...).run(...)`을 `await db.query(..., [...])`로 바꾼다. `afterEach`에서 `await db.close()`. `server/.env.example`의 `DB_PATH`는 지우고, 빈 `DATABASE_URL=`과 "비우면 로컬 PGlite(server/data/pglite)" 주석을 넣는다.
- [ ] **Step 5: 전체 확인** — `npm test -w server` → 70+3 passed. `npm run typecheck` → 오류 없음. Duration이 60초를 넘으면 `testApp`이 파일당 PGlite 하나를 공유하고 매번 `TRUNCATE sessions, projects, candidates CASCADE`를 하도록 바꾸고, 그 내용을 Ruling으로 기록한다.
- [ ] **Step 6: 로컬 실행 확인** — `npm run dev`로 띄운 뒤 `curl -s -X POST localhost:3001/api/projects -c c.txt` → 201. 서버를 껐다 켠 뒤 `curl -s localhost:3001/api/projects/<id> -b c.txt` → 200(PGlite 파일에 남아 있음). 띄운 서버는 끈다.
- [ ] **Step 7: 커밋** — `refactor(server): move storage to PostgreSQL (pg in prod, PGlite in tests and local)` + 면접 노트 + 푸시

---

### Task 2: 공개 대비 (세션 생성 시점, 요청 제한, 링크 검사, 상태 확인)

**Files:**
- Create: `server/src/rateLimit.ts`, `server/test/public.test.ts`
- Modify: `server/src/session.ts`, `server/src/app.ts`, `server/src/routes/projects.ts`, `server/src/flow/research.ts`, `server/test/helpers.ts`, `server/test/research.test.ts`

**Interfaces:**
- Consumes: Task 1의 `DB`, `testApp`.
- Produces:
  - `rateLimit(opts: { windowMs: number; max: number; now?: () => number }): RequestHandler` — `req.ip` 기준 고정 창. 초과하면 `ApiError(429, 'RATE_LIMITED', COPY.rateLimited)`.
  - `createApp(deps: Deps, opts?: { limits?: { ai: number; responses: number }; secureCookies?: boolean; staticDir?: string })` — 기본 limits `{ ai: 30, responses: 20 }`, 창 1시간. `app.set('trust proxy', 1)`. (`staticDir`은 Task 7에서 쓴다.)
  - `testApp`은 `opts.limits`를 넘겨받는다. 기본값은 테스트가 걸리지 않게 `{ ai: 1000, responses: 1000 }`이다.
  - 세션 미들웨어: 쿠키가 유효하면 `req.sessionId = sid`, 아니면 `null`이다. 쿠키 발급과 세션 행 생성은 `POST /api/projects`에서만 한다. `secureCookies`일 때 쿠키에 `secure: true`를 붙인다.
  - `GET /api/health` → 200 `{ ok: true }` (세션 없음)
  - `COPY.rateLimited = '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.'`

- [ ] **Step 1: 실패하는 테스트 작성** (`server/test/public.test.ts`)
  ```ts
  test('쿠키 없이 조회하면 404이고 세션 행을 만들지 않는다', async () => {
    const t = await testApp();
    await t.agent.get('/api/projects/nope').expect(404);
    expect(await t.db.query('SELECT * FROM sessions')).toHaveLength(0);
  });
  test('AI 요청은 IP마다 한도를 넘으면 429', async () => {
    const t = await testApp({ limits: { ai: 2, responses: 1000 } });
    // 프로젝트+프로필 준비 뒤 generate를 3번: 200/503 등 429가 아닌 응답 2번, 3번째 429 RATE_LIMITED
  });
  test('다른 IP(X-Forwarded-For)는 따로 센다', async () => { /* 같은 상황에서 다른 IP 헤더면 429 아님 */ });
  test('rateLimit은 시간 창이 지나면 다시 허용한다', async () => { /* now 주입, windowMs 경과 후 통과 */ });
  test('health는 200 ok', async () => { /* GET /api/health */ });
  ```
  `research.test.ts`에 추가: 검색 결과 URL이 `javascript:alert(1)`이나 `ftp://x`이면 경쟁 서비스에서 빠진다.
- [ ] **Step 2: 실패 확인** — `npm test -w server -- public research` → 새 테스트 FAIL
- [ ] **Step 3: 구현** — 위 Interfaces대로 만든다. AI 한도는 `candidates/generate`, `research`, `brief/generate` 세 라우트에만 건다. 응답 한도는 Task 3의 응답 제출 라우트에 건다(미들웨어만 지금 만든다). `research.ts`는 `/^https?:\/\//i`에 맞는 URL만 남긴다.
- [ ] **Step 4: 전체 확인** — `npm test -w server` → 모두 통과, `npm run typecheck` → 오류 없음
- [ ] **Step 5: 커밋** — `feat(server): rate limits, lazy sessions, http(s)-only links, health check` + 면접 노트 + 푸시

---

### Task 3: 응답 링크 서버 (만들기, 마감, 공개 조회, 응답 제출)

**Files:**
- Create: `server/src/routes/surveys.ts`, `server/src/flow/demand.ts`, `server/test/survey.test.ts`
- Modify: `shared/src/types.ts`, `shared/src/copy.ts`, `server/src/db/schema.sql`, `server/src/db/repo.ts`, `server/src/app.ts`, `server/src/routes/projects.ts`

**Interfaces:**
- Consumes: Task 1의 `Queryable`/`DB`, Task 2의 `rateLimit`과 `limits.responses`.
- Produces (shared):
  ```ts
  export type WouldUse = 'yes' | 'maybe' | 'no';
  export type DemandAnswer = { experienced: boolean; wouldUse: WouldUse };
  export type DemandResult = { responses: number; experienced: number; yes: number; maybe: number; no: number; score: number | null };
  export type SurveyView = { id: string; closed: boolean; candidateIds: string[]; respondents: number; results: Record<string, DemandResult>; comments: string[] };
  export type PublicSurvey = { id: string; closed: boolean; alreadyResponded: boolean; candidates: { id: string; title: string; problem: string; target: string }[] };
  export type ResponseBody = { answers: Record<string, DemandAnswer>; comment?: string };
  export type ProjectView = Project & { candidates: Candidate[]; survey: SurveyView | null };
  ```
- Produces (server):
  - `computeDemand(answers: DemandAnswer[]): DemandResult` (`flow/demand.ts`) — Global Constraints의 공식. 3명 미만이면 `score: null`.
  - 테이블: `surveys(id TEXT PK, project_id TEXT UNIQUE REFERENCES projects ON DELETE CASCADE, candidate_ids JSONB, closed BOOLEAN DEFAULT false, created_at TEXT)`, `responses(id TEXT PK, survey_id TEXT REFERENCES surveys ON DELETE CASCADE, answers JSONB, comment TEXT, created_at TEXT)`
  - repo: `createSurvey(q, projectId, candidateIds): Promise<string>`, `getSurveyByProject(q, projectId)`, `getSurvey(q, surveyId)`, `closeSurvey(q, surveyId)`, `addResponse(q, surveyId, answers, comment)`, `listResponses(q, surveyId)`. `getProject`은 `survey: SurveyView | null`을 채운다(`results`는 링크의 후보마다 `computeDemand`로 계산, `comments`는 비어 있지 않은 의견을 최신순으로).
  - 소유자 API (세션 필요):
    - `POST /api/projects/:id/survey` — 관심 후보 전부가 조사돼 있어야 한다. 아니면 400 `RESEARCH_REQUIRED`. 이미 있으면 새로 만들지 않고 200 `ProjectView`.
    - `POST /api/projects/:id/survey/close` — 링크가 없으면 400 `SURVEY_REQUIRED` "먼저 응답 링크를 만들어 주세요."
  - 공개 API (세션 없음, 세션 행 생성 없음):
    - `GET /api/surveys/:surveyId` → `PublicSurvey`. 없으면 404 `SURVEY_NOT_FOUND` "응답 링크를 찾을 수 없어요. 주소를 다시 확인해 주세요." 응답 여부는 쿠키 `vr_<surveyId>`로 판단한다.
    - `POST /api/surveys/:surveyId/responses` body `ResponseBody` — `answers`의 키가 링크의 후보 ID 집합과 정확히 같지 않으면 400 `INVALID_RESPONSE` "모든 후보에 답해 주세요."; 의견이 200자를 넘으면 400; 마감됐으면 409 `SURVEY_CLOSED` "응답이 마감됐어요."; 이미 응답했으면 409 `ALREADY_RESPONDED` "이미 응답했어요. 참여해 주셔서 고마워요."; 성공하면 201 `{ ok: true }`와 쿠키 `vr_<surveyId>`(httpOnly, 1년). 응답 한도 미들웨어를 적용한다.

- [ ] **Step 1: 실패하는 테스트 작성** (`server/test/survey.test.ts`)
  ```ts
  test('computeDemand: 3명 미만이면 점수 없음, 3명이면 공식대로', () => {
    const a = (w: WouldUse, e = true) => ({ experienced: e, wouldUse: w });
    expect(computeDemand([a('yes'), a('no')]).score).toBeNull();
    expect(computeDemand([a('yes'), a('maybe'), a('no', false)])).toEqual({ responses: 3, experienced: 2, yes: 1, maybe: 1, no: 1, score: 3 });
    expect(computeDemand([a('yes'), a('yes'), a('maybe')]).score).toBe(4.3);
  });
  test('조사 전에는 링크를 만들 수 없다', ...);           // 400 RESEARCH_REQUIRED
  test('링크를 만들면 관심 후보로 고정되고, 다시 불러도 같은 링크', ...);
  test('공개 조회는 후보의 제목·문제·대상만 준다', async () => {
    // 응답 body의 키를 정확히 확인: Object.keys(body) == ['id','closed','alreadyResponded','candidates'],
    // candidates[0]의 키 == ['id','title','problem','target'] (profile, scores, comments 없음)
  });
  test('없는 링크는 404 SURVEY_NOT_FOUND, 세션 행 없음', ...);
  test('응답을 제출하면 소유자 화면에 응답 수와 결과가 보인다', ...);
  test('링크 밖 후보가 있거나 빠지면 400이고 저장하지 않는다', ...);
  test('같은 브라우저는 두 번 응답할 수 없다', ...);       // 409 ALREADY_RESPONDED, alreadyResponded true
  test('마감하면 응답을 받지 않는다', ...);                // 409 SURVEY_CLOSED, 공개 조회 closed true
  test('다른 세션은 남의 프로젝트 링크를 만들거나 마감할 수 없다', ...); // 404
  test('응답 제출은 IP마다 한도를 넘으면 429', ...);
  ```
- [ ] **Step 2: 실패 확인** — `npm test -w server -- survey` → FAIL
- [ ] **Step 3: 구현** — 위 Interfaces대로 만든다. 공개 라우터는 세션 미들웨어 없이 `/api/surveys`에 단다. `DEFAULT_WEIGHTS`는 Task 4에서 바꾸므로 여기서 건드리지 않는다.
- [ ] **Step 4: 전체 확인** — `npm test -w server`, `npm test -w web`(타입 변경 영향), `npm run typecheck` → 모두 통과. web 테스트의 `ProjectView` 가짜 데이터에는 `survey: null`을 추가한다.
- [ ] **Step 5: 커밋** — `feat(server): demand survey links with public responses` + 면접 노트 + 푸시

---

### Task 4: 수요 점수를 순위와 기획서 근거에 반영 (서버)

**Files:**
- Modify: `shared/src/types.ts`, `shared/src/copy.ts`, `server/src/flow/scoring.ts`, `server/src/routes/projects.ts`, `server/src/flow/brief.ts`, `server/test/scoring.test.ts`, `server/test/brief.test.ts`

**Interfaces:**
- Consumes: Task 3의 `SurveyView`, `DemandResult`, `computeDemand`.
- Produces:
  - `export type WeightKey = CriterionKey | 'demand'; export type Weights = Record<WeightKey, number>;`, `DEFAULT_WEIGHTS = { feasibility: 3, differentiation: 3, interest: 3, demand: 3 }`, `DEMAND_LABEL = '수요'`
  - `ValidationStatus = 'not_conducted' | 'conducted'`; `Brief.evidence = { competitors; validationStatus; validation?: DemandResult & { comments: string[] } }`; `COPY.validationConducted = '실제 사용자 검증: 실시'`
  - `rankCandidates(items: { id: string; scores: CriterionScores; demand: number | null }[], weights: Weights)` — `demand`가 null이면 그 후보는 수요 기준을 빼고 가중 평균을 낸다. 포함된 기준의 가중치 합이 0이면 포함된 기준의 단순 평균이다. 동점 규칙은 그대로다.
  - `scoresBodySchema.weights`에 `demand`(0~5 정수)를 더한다.
  - 점수 라우트: 각 관심 후보의 `demand` = 링크에 있으면 `survey.results[id].score`, 없으면 null. 점수·가중치가 그대로인 경우에도 새 상위 후보 집합이 저장된 `shortlisted`와 다르면 `shortlisted`만 고친다. 최종 선택과 기획서는 지킨다.
  - `view()`가 기획서를 돌려줄 때, 링크에 최종 후보가 있고 그 응답이 1명 이상이면 `evidence.validationStatus = 'conducted'`, `evidence.validation = { ...results[final], comments: comments.slice(0, 3) }`로 채워서 돌려준다(저장된 기획서는 바꾸지 않는다).

- [ ] **Step 1: 실패하는 테스트 작성**
  ```ts
  // scoring.test.ts
  test('수요가 null인 후보는 수요 기준을 빼고 계산한다', () => {
    const w = { feasibility: 3, differentiation: 3, interest: 3, demand: 3 };
    const r = rankCandidates([
      { id: 'a', scores: s(4, 4, 4), demand: null },
      { id: 'b', scores: s(4, 4, 4), demand: 5 },
    ], w);
    expect(r).toEqual([{ id: 'b', total: 4.25 }, { id: 'a', total: 4 }]);
  });
  test('응답 3명 이상이면 순위에 수요가 들어가 상위 후보가 바뀐다', ...); // API: 응답 3개 제출 후 같은 점수로 순위 보기 → ranking 순서와 shortlisted 변경, finalCandidateId 유지
  test('링크에 없는 후보는 수요 없이 계산된다', ...);   // 링크 생성 뒤 관심 바꾸기 → 400 아님, 해당 후보 demand null
  test('가중치에 demand가 빠지면 400', ...);
  // brief.test.ts
  test('최종 후보에 응답이 있으면 기획서 근거가 실시로 바뀌고 숫자와 의견 3개를 보여준다', ...);
  test('기획서를 만든 뒤 들어온 응답도 근거에 반영되고 최종 선택은 그대로다', ...);
  test('응답이 없으면 미실시 그대로', ...);
  ```
- [ ] **Step 2: 실패 확인** — `npm test -w server -- scoring brief` → FAIL
- [ ] **Step 3: 구현** — 위 Interfaces대로 만든다. 기존 `rankCandidates` 호출과 테스트에는 `demand: null`을 넘긴다.
- [ ] **Step 4: 전체 확인** — `npm test -w server`, `npm test -w web`, `npm run typecheck` → 통과. web 가짜 데이터의 weights에 `demand: 3`을 추가한다.
- [ ] **Step 5: 커밋** — `feat(server): demand score in ranking and brief evidence` + 면접 노트 + 푸시

---

### Task 5: 화면 — 응답 링크 패널과 응답자 페이지

**Files:**
- Create: `web/src/components/SurveyPanel.tsx`, `web/src/pages/SurveyPage.tsx`, `web/test/survey.test.tsx`
- Modify: `web/src/api.ts`, `web/src/App.tsx`, `web/src/pages/ResearchPage.tsx`, `web/src/styles.css`

**Interfaces:**
- Consumes: Task 3 API와 shared 타입.
- Produces:
  - api: `createSurvey(id): Promise<ProjectView>`, `closeSurvey(id): Promise<ProjectView>`, `getSurvey(surveyId): Promise<PublicSurvey>`, `submitResponse(surveyId, body: ResponseBody): Promise<{ ok: true }>`
  - `<SurveyPanel view={ProjectView} onChange={(v: ProjectView) => void} />` — 링크가 없으면 "응답 링크 만들기" 버튼과 설명 한 줄("친구들에게 보내 실제 반응을 모아요. 건너뛰어도 끝까지 진행할 수 있어요."). 링크가 있으면 주소(`${location.origin}/v/${id}`), "링크 복사"(클릭하면 `navigator.clipboard.writeText`, 성공 시 "복사했어요"), "응답 N명", "응답 받기 마감" 버튼(마감 후에는 "응답을 마감했어요"). 실패하면 `ErrorBox`를 보여준다.
  - 라우트 `/v/:surveyId` → `<SurveyPage />` (FlowLayout 밖)
  - SurveyPage: 후보마다 `fieldset`(legend=후보 제목) 안에 문제·대상, 라디오 그룹 "이 문제를 겪어본 적 있나요?"(있다/없다)와 "이런 서비스가 있으면 써 보겠어요?"(쓰겠다/아마도/안 쓰겠다). "한 줄 의견 (선택)" textarea `maxLength=200`. "응답 보내기"는 모든 후보에 두 문항을 다 답해야 켜진다. 상태 화면: 마감됨 "응답이 마감됐어요.", 이미 응답 "이미 응답했어요. 참여해 주셔서 고마워요.", 제출 완료 "응답해 주셔서 고마워요!", 없는 링크는 서버 문구.
  - ResearchPage: 조사된 후보가 있을 때 목록 아래에 `SurveyPanel`을 둔다.

- [ ] **Step 1: 실패하는 테스트 작성** (`web/test/survey.test.tsx`, 기존 테스트처럼 `api`를 mock)
  ```ts
  test('링크가 없으면 만들기 버튼, 누르면 주소와 응답 수가 보인다', ...);
  test('링크 복사를 누르면 클립보드에 주소가 들어가고 "복사했어요"', ...);
  test('마감을 누르면 closeSurvey를 부르고 마감 문구가 보인다', ...);
  test('응답자: 모든 문항을 답해야 보내기 버튼이 켜지고, 보낸 body가 정확하다', async () => {
    // submitResponse가 { answers: { c1: { experienced: true, wouldUse: 'yes' }, c2: {...} }, comment: '좋아요' }로 불렸는지
  });
  test('응답자: 마감·이미 응답 상태는 폼 대신 안내 문구', ...);
  test('응답자: 제출 실패하면 서버 문구를 보여주고 입력은 남는다', ...);
  ```
- [ ] **Step 2: 실패 확인** — `npm test -w web -- survey` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 전체 확인** — `npm test -w web`, `npm run typecheck`, `npm run build -w web` → 통과
- [ ] **Step 5: 커밋** — `feat(web): survey link panel and respondent page` + 면접 노트 + 푸시

---

### Task 6: 화면 — 점수 화면의 수요 칸과 기획서의 검증 결과

**Files:**
- Modify: `web/src/pages/ScoringPage.tsx`, `web/src/pages/BriefPage.tsx`, `web/src/print.css`, `web/src/styles.css`, `web/test/scoring.test.tsx`, `web/test/brief.test.tsx`

**Interfaces:**
- Consumes: Task 4의 `Weights.demand`, `DEMAND_LABEL`, `SurveyView.results`, `Brief.evidence.validation`; Task 5의 `SurveyPanel`.
- Produces:
  - ScoringPage: 가중치 슬라이더에 "수요 가중치"를 추가한다(`aria-label="수요 가중치"`). 점수표의 각 행에 읽기 전용 수요 칸을 둔다. 링크에 있고 점수가 있으면 "4.3점 (응답 5명)", 링크에 있지만 3명 미만이면 "응답 N명 · 아직 반영 안 함", 링크에 없으면 "검증 안 함". 수요 칸은 "순위 보기" 활성 조건에 들어가지 않는다. 수요 가중치를 바꾸면 다른 가중치처럼 순위를 비운다. 점수표 아래에 `SurveyPanel`을 둔다.
  - BriefPage: `validationStatus === 'conducted'`이면 "실제 사용자 검증: 응답 N명" 아래에 "겪어봤다 a명 · 쓰겠다 b명 · 아마도 c명 · 안 쓰겠다 d명"과 의견 목록(최대 3개, 따옴표 없이 목록)을 보여준다. 인쇄에서도 한 장 안에 들어가게 한다.

- [ ] **Step 1: 실패하는 테스트 작성**
  ```ts
  // scoring.test.tsx
  test('수요 칸은 점수/응답 부족/검증 안 함을 구분해 보여준다', ...);
  test('수요 가중치를 보내고, 수요 칸이 비어 있어도 순위 보기는 켜진다', ...); // saveScores body.weights.demand
  // brief.test.tsx
  test('검증을 실시했으면 응답 수, 항목별 수, 의견을 보여준다', ...);
  test('미실시면 지금처럼 미실시 문구만', ...);
  ```
- [ ] **Step 2: 실패 확인** — `npm test -w web -- scoring brief` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 전체 확인** — `npm test` (server+web), `npm run typecheck`, `npm run build -w web` → 통과. 브라우저 인쇄 미리보기에서 검증 결과가 있는 기획서가 A4 한 장인지 확인한다(Task 12와 같은 방법으로 높이 측정).
- [ ] **Step 5: 커밋** — `feat(web): demand column in scoring and validation in brief` + 면접 노트 + 푸시

---

### Task 7: 배포 (화면 함께 제공, render.yaml, 안내서, 실제 배포 확인)

**Files:**
- Create: `render.yaml`
- Modify: `server/src/app.ts`, `server/src/index.ts`, `server/package.json`, `server/.env.example`, `README.md`, `server/test/public.test.ts`

**Interfaces:**
- Consumes: Task 2의 `createApp(deps, { staticDir, secureCookies })`.
- Produces:
  - `staticDir`가 주어지면 `express.static(staticDir)`로 화면 파일을 제공하고, `/api`로 시작하지 않는 GET은 `index.html`로 보낸다(Express 5 문법 `'/{*splat}'`). `/api/없는주소`는 JSON 404 `{ code: 'NOT_FOUND' }`.
  - `index.ts`: `NODE_ENV === 'production'`이면 `secureCookies: true`. `staticDir = ../web/dist`가 존재하면 넘긴다.
  - `server/package.json`: `"start": "tsx src/index.ts"`, `tsx`를 dependencies로 옮긴다. `"engines": { "node": ">=24" }`.
  - `render.yaml`: web 서비스 1개, `plan: free`, `buildCommand: npm ci --include=dev && npm run build -w web`, `startCommand: npm start -w server`, `healthCheckPath: /api/health`, env `NODE_VERSION=24.15.0`, `NODE_ENV=production`, `OPENROUTER_MODELS`(현재 목록), 그리고 `DATABASE_URL`/`OPENROUTER_API_KEY`/`TAVILY_API_KEY`는 `sync: false`.
  - README "배포하기" 절: Neon 가입 → 프로젝트 생성 → 연결 문자열 복사(pooled, `sslmode=require`) → Render 가입 → GitHub 저장소 연결 → Blueprint로 `render.yaml` 적용 → 키 3개 입력 → 배포 주소 확인. 무료 플랜의 잠듦(첫 접속 30초~1분)도 적는다.

- [ ] **Step 1: 실패하는 테스트 작성** (`public.test.ts`)
  ```ts
  test('staticDir가 있으면 /p/x/brief 같은 화면 주소에 index.html을 준다', ...); // 임시 폴더에 index.html 작성
  test('/api/없는주소는 JSON 404', ...);
  test('secureCookies면 프로젝트 쿠키에 Secure가 붙는다', ...);
  ```
- [ ] **Step 2: 실패 확인** — `npm test -w server -- public` → FAIL
- [ ] **Step 3: 구현** — 코드, `render.yaml`, `.env.example`, README.
- [ ] **Step 4: 운영과 같은 방식으로 로컬 확인** — `npm run build -w web`을 한 뒤 `NODE_ENV=production PORT=3005 npm start -w server`로 띄운다. `curl -s localhost:3005/` → index.html, `curl -s localhost:3005/api/health` → `{"ok":true}`. 확인 후 끈다.
- [ ] **Step 5: 전체 확인** — `npm test`, `npm run typecheck` → 통과
- [ ] **Step 6: 커밋** — `feat: deploy to Render with Neon (render.yaml, static web, guide)` + 면접 노트 + 푸시
- [ ] **Step 7: 실제 배포 (사용자와 함께)** — 사용자가 Neon과 Render에 가입하고 키를 입력한다. Claude는 가입 화면을 띄우고 README 순서대로 안내하며, 키를 입력하거나 읽지 않는다. 배포가 끝나면 배포 주소에서 처음부터 끝까지 확인한다: 질문 → 후보 → 3개 조사 → 응답 링크 만들기 → 시크릿 창에서 응답 3번(창을 모두 닫았다 다시 열면 쿠키가 새로 시작되므로 매번 닫고 연다) → 점수 화면 수요 칸 반영 → 기획서 "실시"와 숫자. Render를 재시작한 뒤에도 프로젝트가 남아 있는지 확인한다. 결과를 면접 노트에 적고 README에 배포 주소를 넣어 커밋하고 푸시한다.
