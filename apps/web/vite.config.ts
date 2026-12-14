import { defineConfig } from 'vitest/config';

// 설정 파일은 Node에서 돈다. 화면 타입 설정(vite/client)에는 process가 없어 필요한 칸만 적는다.
declare const process: { env: Record<string, string | undefined> };

// AI 알아보기 서버(apps/api). 개발·미리보기 서버가 /api를 넘긴다(04의 3-4절).
// 화면에서 쓰려면 빌드 때 VITE_LOOKUP_API=/ 를 준다. 없으면 알아보기 버튼이 보이지 않는다.
const lookupProxy = { '/api': { target: process.env.LOOKUP_API_PROXY ?? 'http://localhost:8787' } };

// React JSX is compiled by esbuild (tsconfig "jsx": "react-jsx"), so no plugin is needed.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', sourcemap: false },
  server: { proxy: lookupProxy },
  preview: { port: 4173, strictPort: true, proxy: lookupProxy },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
