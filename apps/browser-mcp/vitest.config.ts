import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // 브라우저를 띄우는 시험이 있다
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
