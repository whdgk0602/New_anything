import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

/** 쿼리를 보낼 수 있는 대상. DB 자체이거나 트랜잭션 안의 연결이다. */
export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface DB extends Queryable {
  /** fn 안의 쿼리를 모두 반영하거나, 오류가 나면 모두 되돌리고 그 오류를 다시 던진다. */
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

/** PGlite: PostgreSQL을 이 프로세스 안에서 돌린다. dataDir가 없으면 메모리에만 둔다(테스트용). */
export async function openPglite(dataDir?: string): Promise<DB> {
  const lite = dataDir ? await PGlite.create(dataDir) : await PGlite.create();
  await lite.exec(schema);
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      return (await lite.query<T>(sql, params)).rows;
    },
    transaction: fn => lite.transaction(tx => fn({ query: async <T>(sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows })),
    close: () => lite.close(),
  };
}

/** 운영(Neon): 연결 풀을 쓴다. 트랜잭션은 연결 하나를 빌려 BEGIN~COMMIT 동안 붙잡고, 끝나면 반드시 돌려준다. */
export async function openPg(connectionString: string): Promise<DB> {
  const pool = new pg.Pool({ connectionString, max: 5 });
  await pool.query(schema);
  const run = async <T>(c: pg.Pool | pg.PoolClient, sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows as T[];
  return {
    query: (sql, params) => run(pool, sql, params),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({ query: (sql, params) => run(client, sql, params) });
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
