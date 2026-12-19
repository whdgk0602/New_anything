import 'dotenv/config';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createApp } from './app';
import { openDb } from './db/db';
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

const dbPath = process.env.DB_PATH?.trim() || './data/app.db';
if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });

const app = createApp({
  db: openDb(dbPath),
  llm: createOpenRouterClient({
    apiKey: required('OPENROUTER_API_KEY'),
    models: required('OPENROUTER_MODELS').split(',').map(s => s.trim()).filter(Boolean),
  }),
  search: createTavilySearch({ apiKey: required('TAVILY_API_KEY') }),
});

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => console.log(`서버 실행 중: http://localhost:${port}`));
