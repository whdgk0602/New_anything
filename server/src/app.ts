import express from 'express';
import cookieParser from 'cookie-parser';
import { sessionMiddleware } from './session';
import { errorHandler } from './errors';
import { rateLimit } from './rateLimit';
import { projectRoutes, type Deps } from './routes/projects';
import { surveyRoutes } from './routes/surveys';

const ONE_HOUR_MS = 60 * 60 * 1000;

export type AppOptions = {
  /** IP마다 1시간에 허용하는 횟수. ai: AI를 부르는 요청, responses: 수요 검증 응답 제출. */
  limits?: { ai: number; responses: number };
  /** 운영(https)에서 쿠키에 Secure를 붙인다. */
  secureCookies?: boolean;
};

export function createApp(deps: Deps, opts: AppOptions = {}): express.Express {
  const { limits = { ai: 30, responses: 20 }, secureCookies = false } = opts;
  const app = express();
  // Render는 프록시 뒤에서 요청을 넘겨준다. 프록시 한 단계를 믿어야 X-Forwarded-For의 실제 IP로 요청 수를 센다.
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(cookieParser());
  app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
  // 응답자용 공개 API는 세션 없이 동작한다. 세션 미들웨어보다 먼저 단다.
  app.use('/api/surveys', surveyRoutes(deps, {
    responseLimit: rateLimit({ windowMs: ONE_HOUR_MS, max: limits.responses }),
    secureCookies,
  }));
  app.use('/api', sessionMiddleware(deps.db), projectRoutes(deps, {
    aiLimit: rateLimit({ windowMs: ONE_HOUR_MS, max: limits.ai }),
    secureCookies,
  }));
  app.use(errorHandler);
  return app;
}
