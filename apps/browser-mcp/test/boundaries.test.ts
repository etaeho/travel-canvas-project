// 경계 시험(06의 BT05 완료 확인 ④, 05의 BC12·BC14).
// 니디드 패키지에 기대지 않고, 표준 출력에 쓰지 않는다.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|js|mjs)$/.test(name) ? [path] : [];
  });
}

const NEEDED_PACKAGES = ['@needed/core', '@needed/lookup'];

describe('경계', () => {
  const files = sourceFiles(join(ROOT, 'src'));

  it('src 파일이 있다', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('package.json에 @needed/core, @needed/lookup이 없다', () => {
    const text = readFileSync(join(ROOT, 'package.json'), 'utf8');
    for (const name of NEEDED_PACKAGES) expect(text).not.toContain(`"${name}"`);
  });

  it('src에 @needed/core, @needed/lookup이 없다', () => {
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const name of NEEDED_PACKAGES) expect(text, file).not.toContain(name);
    }
  });

  it('src에 console.log와 표준 출력 쓰기가 없다', () => {
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/console\s*\.\s*(log|info|debug|table|dir)\b/);
      expect(text, file).not.toMatch(/process\s*\.\s*stdout\s*\.\s*write/);
    }
  });
});
