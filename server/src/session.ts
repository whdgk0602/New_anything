import type { DB } from './db/db';
import type { Request, RequestHandler, Response } from 'express';
import { createSession, sessionExists } from './db/repo';

declare global {
  namespace Express {
    interface Request {
      /** 유효한 sid 쿠키가 있으면 그 세션, 없으면 null. */
      sessionId: string | null;
    }
  }
}

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** 쿠키가 가리키는 세션이 실제로 있을 때만 req.sessionId를 채운다. 새 세션은 만들지 않는다. */
export function sessionMiddleware(db: DB): RequestHandler {
  return async (req, _res, next) => {
    const sid: unknown = req.cookies?.sid;
    req.sessionId = typeof sid === 'string' && (await sessionExists(db, sid)) ? sid : null;
    next();
  };
}

/**
 * 세션이 없으면 만들고 쿠키를 준다. 프로젝트를 만들 때만 부른다.
 * 조회만 하는 요청마다 세션 행을 만들면 무료 DB 용량을 낭비하기 때문이다.
 */
export async function ensureSession(db: DB, req: Request, res: Response, secure: boolean): Promise<string> {
  if (req.sessionId) return req.sessionId;
  req.sessionId = await createSession(db);
  res.cookie('sid', req.sessionId, { httpOnly: true, sameSite: 'lax', secure, maxAge: ONE_YEAR_MS });
  return req.sessionId;
}
