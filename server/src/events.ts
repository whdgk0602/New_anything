import type { RequestHandler } from 'express';
import type { DB } from './db/db';

export type EventKind = 'topic' | 'reasons' | 'profile' | 'candidates' | 'research' | 'variants' | 'refine' | 'survey' | 'scores' | 'final' | 'brief';

/**
 * 어느 단계까지 갔고, 얼마나 걸렸고, 왜 실패했는지 남긴다. 사용자가 적은 내용은 남기지 않는다.
 * 응답을 보낸 뒤에 저장하므로 화면을 늦추지 않고, 저장에 실패해도 요청은 그대로 성공한다.
 */
export const track = (db: DB, kind: EventKind): RequestHandler => (_req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    db.query('INSERT INTO events (project_id, kind, status, code, ms) VALUES ($1, $2, $3, $4, $5)', [
      res.locals.projectId ?? null, kind, res.statusCode, res.locals.errorCode ?? null, Date.now() - start,
    ]).catch(e => console.warn('[events] 저장 실패:', e instanceof Error ? e.message : e));
  });
  next();
};
