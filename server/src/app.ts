import express from 'express';
import cookieParser from 'cookie-parser';
import { sessionMiddleware } from './session';
import { errorHandler } from './errors';
import { loadPages } from './page';
import { rateLimit } from './rateLimit';
import { projectRoutes, type Deps } from './routes/projects';
import { surveyRoutes } from './routes/surveys';

const ONE_HOUR_MS = 60 * 60 * 1000;

/**
 * 1시간에 허용하는 횟수.
 * 강의실에서는 여러 사람이 같은 IP로 들어온다. 그래서 한 사람의 과한 사용은 세션으로 막고, IP 한도는 여럿이 함께 써도 넉넉하게 둔다.
 * IP 한도는 쿠키를 지우며 반복하는 요청을 막는 마지막 울타리다.
 */
export type Limits = { aiPerSession: number; aiPerIp: number; responses: number };
const DEFAULT_LIMITS: Limits = { aiPerSession: 20, aiPerIp: 60, responses: 100 };

export type AppOptions = {
  limits?: Limits;
  /** 운영(https)에서 쿠키에 Secure를 붙인다. */
  secureCookies?: boolean;
  /** 빌드한 화면(web/dist) 폴더. 주면 서버 하나가 API와 화면을 함께 제공한다(같은 주소라 CORS·쿠키 설정이 필요 없다). */
  staticDir?: string;
  /** 바깥에서 여는 주소(https://…). 링크 미리보기 그림의 주소에 쓴다. */
  publicUrl?: string;
};

export function createApp(deps: Deps, opts: AppOptions = {}): express.Express {
  const { limits = DEFAULT_LIMITS, secureCookies = false, staticDir, publicUrl } = opts;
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
    aiLimit: express.Router().use(
      rateLimit({ windowMs: ONE_HOUR_MS, max: limits.aiPerSession, key: req => req.sessionId }),
      rateLimit({ windowMs: ONE_HOUR_MS, max: limits.aiPerIp }),
    ),
    secureCookies,
  }));
  // 위에서 처리하지 못한 /api 주소는 화면(index.html)이 아니라 JSON 404로 답한다.
  app.use('/api', (_req, res) => { res.status(404).json({ code: 'NOT_FOUND', message: '없는 주소예요.' }); });
  if (staticDir) {
    const pages = loadPages(staticDir, publicUrl);
    app.use(express.static(staticDir, { index: false }));
    // 화면 주소(/p/…/brief, /v/… 등)는 모두 index.html을 주고, 어느 화면을 그릴지는 React Router가 정한다.
    app.get('/{*splat}', (req, res) => {
      res.set('Cache-Control', 'public, max-age=0').type('html').send(req.path.startsWith('/v/') ? pages.survey : pages.home);
    });
  }
  app.use(errorHandler);
  return app;
}
