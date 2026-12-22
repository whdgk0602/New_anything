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

CREATE INDEX IF NOT EXISTS idx_candidates_project ON candidates(project_id, position);
