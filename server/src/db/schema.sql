CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  step TEXT NOT NULL,
  profile_json JSONB,
  weights_json JSONB NOT NULL,
  final_candidate_id TEXT,
  brief_json JSONB,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS candidates (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  problem TEXT NOT NULL,
  target TEXT NOT NULL,
  interested BOOLEAN NOT NULL DEFAULT false,
  shortlisted BOOLEAN NOT NULL DEFAULT false,
  scores_json JSONB,
  research_json JSONB
);

-- 다듬기 단계에서 더한 칸. 이미 만들어진 표에도 붙도록 따로 더한다.
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS refinement_json JSONB;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS variants_json JSONB;

CREATE INDEX IF NOT EXISTS idx_candidates_project ON candidates(project_id, position);

-- 수요 검증 링크. 프로젝트마다 하나이고, 만들 때의 관심 후보 목록을 고정해 둔다.
CREATE TABLE IF NOT EXISTS surveys (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  candidate_ids JSONB NOT NULL,
  closed BOOLEAN NOT NULL DEFAULT false,
  created_at TEXT NOT NULL
);

-- 응답 한 건 = 응답자 한 명. answers는 후보 id → { experienced, wouldUse }.
CREATE TABLE IF NOT EXISTS responses (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY, -- 같은 밀리초에 들어와도 순서가 정해지도록
  survey_id TEXT NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  answers JSONB NOT NULL,
  comment TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_responses_survey ON responses(survey_id, seq);

ALTER TABLE projects ADD COLUMN IF NOT EXISTS decision_json JSONB;

ALTER TABLE candidates ADD COLUMN IF NOT EXISTS checks_json JSONB;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS twist TEXT;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS how TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS reasons_json JSONB;

-- 매주 한 번 뽑아 모두가 함께 쓰는 관심 분야(topics.ts).
CREATE TABLE IF NOT EXISTS weekly_topics (
  week TEXT PRIMARY KEY,
  topics JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 새 기획서로 바뀌거나 비워지기 전의 기획서. 돌아가서 다시 해도 잃지 않게 한다.
CREATE TABLE IF NOT EXISTS past_briefs (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  content JSONB NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_past_briefs_project ON past_briefs(project_id, seq);

-- 단계별 기록(events.ts). 어느 단계에서 멈췄는지 보려고 남기며, 적은 내용은 넣지 않는다.
CREATE TABLE IF NOT EXISTS events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  status INTEGER NOT NULL,
  code TEXT,
  ms INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_events_project ON events(project_id);

CREATE INDEX IF NOT EXISTS idx_projects_session ON projects(session_id, updated_at);
