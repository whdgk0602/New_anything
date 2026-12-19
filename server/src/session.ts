import type Database from 'better-sqlite3';
import type { RequestHandler } from 'express';
import { createSession, sessionExists } from './db/repo';

declare global {
  namespace Express {
    interface Request {
      sessionId: string;
    }
  }
}

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export function sessionMiddleware(db: Database.Database): RequestHandler {
  return (req, res, next) => {
    const sid: unknown = req.cookies?.sid;
    if (typeof sid === 'string' && sessionExists(db, sid)) {
      req.sessionId = sid;
    } else {
      req.sessionId = createSession(db);
      res.cookie('sid', req.sessionId, { httpOnly: true, sameSite: 'lax', maxAge: ONE_YEAR_MS });
    }
    next();
  };
}
