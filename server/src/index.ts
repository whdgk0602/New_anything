import 'dotenv/config';
import { createApp } from './app';
import { openPg, openPglite } from './db/db';
import { createOpenRouterClient } from './llm/client';
import { createTavilySearch } from './search/client';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`환경변수 ${name}가 비어 있어요. .env.example을 참고해 .env를 채워 주세요.`);
    process.exit(1);
  }
  return value;
}

// DATABASE_URL이 있으면 운영 DB(Neon), 없으면 로컬 폴더에 저장하는 PGlite를 쓴다.
const databaseUrl = process.env.DATABASE_URL?.trim();
const db = databaseUrl ? await openPg(databaseUrl) : await openPglite(process.env.PGLITE_DIR?.trim() || './data/pglite');

const app = createApp({
  db,
  llm: createOpenRouterClient({
    apiKey: required('OPENROUTER_API_KEY'),
    models: required('OPENROUTER_MODELS').split(',').map(s => s.trim()).filter(Boolean),
  }),
  search: createTavilySearch({ apiKey: required('TAVILY_API_KEY') }),
});

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => console.log(`서버 실행 중: http://localhost:${port}`));
