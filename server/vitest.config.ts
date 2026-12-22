import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // 테스트 파일마다 PGlite(WASM으로 돌아가는 PostgreSQL)를 하나씩 연다. 혼자 열면 2~5초지만,
    // 파일 10개가 동시에 열면 CPU를 나눠 쓰느라 30초를 넘기기도 했다. 동시에 도는 파일 수를 줄이고 여유를 둔다.
    maxWorkers: 4,
    hookTimeout: 60_000,
  },
});
