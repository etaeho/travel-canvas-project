// 설정 읽기 시험(06의 BT05 완료 확인 ①②, 04의 7절).
import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from '../src/config';

const HOME = '/home/tester';
const parse = (argv: string[], env: Record<string, string> = {}) => parseConfig(argv, env, 'linux', HOME);

describe('parseConfig 기본값', () => {
  it('인자가 없으면 04의 7절 기본값을 쓴다', () => {
    const config = parse([]);
    expect(config).toEqual({
      profileDir: '/home/tester/.local/share/needed-browser/profile',
      logDir: '/home/tester/.local/share/needed-browser/logs',
      lockFile: '/home/tester/.local/share/needed-browser/profile.lock',
      headless: false,
      maxSpaces: 5,
      minIntervalMs: 3000,
      dailyPerSite: 200,
      logDays: 14,
    });
  });

  it('규칙을 끄는 칸이 없다', () => {
    expect(Object.keys(parse([])).sort()).toEqual(
      ['dailyPerSite', 'headless', 'lockFile', 'logDays', 'logDir', 'maxSpaces', 'minIntervalMs', 'profileDir'],
    );
  });
});

describe('parseConfig 인자', () => {
  it('모든 인자를 읽는다', () => {
    const config = parse([
      '--profile-dir', '/tmp/p',
      '--log-dir', '/tmp/l',
      '--headless',
      '--max-spaces', '10',
      '--min-interval-ms', '1000',
      '--daily-per-site', '500',
      '--log-days', '90',
    ]);
    expect(config).toEqual({
      profileDir: '/tmp/p',
      logDir: '/tmp/l',
      lockFile: '/tmp/p.lock',
      headless: true,
      maxSpaces: 10,
      minIntervalMs: 1000,
      dailyPerSite: 500,
      logDays: 90,
    });
  });

  it('--이름=값 꼴도 읽는다', () => {
    expect(parse(['--max-spaces=3']).maxSpaces).toBe(3);
  });

  it('상대 경로는 절대 경로로 바꾼다', () => {
    expect(parse(['--profile-dir', 'rel/p']).profileDir.startsWith('/')).toBe(true);
  });
});

describe('parseConfig 오류', () => {
  const cases: [string[], string][] = [
    [['--min-interval-ms', '500'], '--min-interval-ms'],
    [['--daily-per-site', '1000'], '--daily-per-site'],
    [['--daily-per-site', '0'], '--daily-per-site'],
    [['--max-spaces', '0'], '--max-spaces'],
    [['--max-spaces', '11'], '--max-spaces'],
    [['--log-days', '0'], '--log-days'],
    [['--log-days', '91'], '--log-days'],
    [['--max-spaces', '2.5'], '--max-spaces'],
    [['--max-spaces', 'abc'], '--max-spaces'],
    [['--max-spaces'], '--max-spaces'],
    [['--profile-dir'], '--profile-dir'],
    [['--profile-dir', ''], '--profile-dir'],
    [['--allow-secrets'], '--allow-secrets'],
    [['--no-final-step'], '--no-final-step'],
    [['--headless=0'], '--headless'],
    [['stray'], 'stray'],
  ];
  for (const [argv, name] of cases) {
    it(`${argv.join(' ')} → 오류에 ${name}`, () => {
      expect(() => parse(argv)).toThrow(ConfigError);
      expect(() => parse(argv)).toThrow(name);
    });
  }

  it('범위 밖 환경 변수도 오류다', () => {
    expect(() => parse([], { NEEDED_BROWSER_MIN_INTERVAL_MS: '999' })).toThrow('NEEDED_BROWSER_MIN_INTERVAL_MS');
    expect(() => parse([], { NEEDED_BROWSER_HEADLESS: 'yes' })).toThrow('NEEDED_BROWSER_HEADLESS');
  });
});

describe('parseConfig 환경 변수', () => {
  const env = {
    NEEDED_BROWSER_PROFILE_DIR: '/env/p',
    NEEDED_BROWSER_LOG_DIR: '/env/l',
    NEEDED_BROWSER_HEADLESS: '1',
    NEEDED_BROWSER_MAX_SPACES: '2',
    NEEDED_BROWSER_MIN_INTERVAL_MS: '2000',
    NEEDED_BROWSER_DAILY_PER_SITE: '50',
    NEEDED_BROWSER_LOG_DAYS: '7',
  };

  it('환경 변수를 읽는다', () => {
    expect(parse([], env)).toEqual({
      profileDir: '/env/p',
      logDir: '/env/l',
      lockFile: '/env/p.lock',
      headless: true,
      maxSpaces: 2,
      minIntervalMs: 2000,
      dailyPerSite: 50,
      logDays: 7,
    });
  });

  it('인자가 환경 변수보다 앞선다', () => {
    const config = parse(['--profile-dir', '/arg/p', '--max-spaces', '4', '--log-days', '30'], env);
    expect(config.profileDir).toBe('/arg/p');
    expect(config.maxSpaces).toBe(4);
    expect(config.logDays).toBe(30);
    expect(config.logDir).toBe('/env/l');
  });

  it('NEEDED_BROWSER_HEADLESS=0은 창을 띄운다', () => {
    expect(parse([], { NEEDED_BROWSER_HEADLESS: '0' }).headless).toBe(false);
  });

  it('모르는 NEEDED_BROWSER_ 환경 변수는 오류다', () => {
    expect(() => parse([], { NEEDED_BROWSER_ALLOW_SECRETS: '1' })).toThrow('NEEDED_BROWSER_ALLOW_SECRETS');
  });
});
