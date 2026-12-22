import type { DB } from '../src/db/db';
import { createProject, createSession, getProject } from '../src/db/repo';
import { freshDb } from './helpers';

let db: DB;
beforeEach(async () => { db = await freshDb(); });

describe('DB 어댑터', () => {
  test('transaction은 오류가 나면 모두 되돌린다', async () => {
    await expect(db.transaction(async tx => {
      await tx.query("INSERT INTO sessions (id, created_at) VALUES ('s1', 'now')");
      throw new Error('boom');
    })).rejects.toThrow('boom');
    expect(await db.query('SELECT * FROM sessions')).toEqual([]);
  });

  test('transaction은 성공하면 반영하고 fn의 반환값을 돌려준다', async () => {
    const out = await db.transaction(async tx => {
      await tx.query('INSERT INTO sessions (id, created_at) VALUES ($1, $2)', ['s1', 'now']);
      return 'done';
    });
    expect(out).toBe('done');
    expect(await db.query('SELECT id FROM sessions')).toEqual([{ id: 's1' }]);
  });

  test('JSONB 컬럼은 객체로 돌아온다', async () => {
    const sid = await createSession(db);
    const p = await createProject(db, sid);
    const view = await getProject(db, p.id, sid);
    expect(view?.weights).toEqual({ feasibility: 3, differentiation: 3, interest: 3, demand: 3 });
  });
});
