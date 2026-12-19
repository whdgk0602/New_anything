import express from 'express';
import cookieParser from 'cookie-parser';
import { sessionMiddleware } from './session';
import { errorHandler } from './errors';
import { projectRoutes, type Deps } from './routes/projects';

export function createApp(deps: Deps): express.Express {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', sessionMiddleware(deps.db), projectRoutes(deps));
  app.use(errorHandler);
  return app;
}
