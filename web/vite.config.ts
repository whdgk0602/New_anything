/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:3001' } },
  // 점수 화면은 1~5점 라디오가 45개라 jsdom에서 역할 검색이 느리다(단독 약 3초). 병렬 실행 중 5초 기본값을 넘지 않게 늘린다.
  test: { globals: true, environment: 'jsdom', setupFiles: ['./test/setup.ts'], testTimeout: 15_000 },
});
