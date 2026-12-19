import { Router, type Request } from 'express';
import type Database from 'better-sqlite3';
import { COPY, type ProjectView } from '@idea/shared';
import { createProject, getProject } from '../db/repo';
import { ApiError } from '../errors';
import type { LlmClient } from '../llm/client';
import type { SearchProvider } from '../search/client';

export type Deps = { db: Database.Database; llm: LlmClient; search: SearchProvider };

export function projectRoutes(deps: Deps): Router {
  const { db } = deps;
  const router = Router();

  const loadProject = (req: Request): ProjectView => {
    const project = getProject(db, String(req.params.id), req.sessionId);
    if (!project) throw new ApiError(404, 'PROJECT_NOT_FOUND', COPY.projectNotFound);
    return project;
  };

  router.post('/projects', (req, res) => {
    const project = createProject(db, req.sessionId);
    res.status(201).json(getProject(db, project.id, req.sessionId));
  });

  router.get('/projects/:id', (req, res) => {
    res.json(loadProject(req));
  });

  return router;
}
