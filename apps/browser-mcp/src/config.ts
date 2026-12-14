// 인자·환경 변수 → 설정(04의 7절, 05의 2-1절).
// 규칙을 끄는 설정은 없다(05의 5절). 모르는 인자와 범위 밖 값은 시작하지 않는다. 몰래 고쳐 쓰지 않는다.
// 시험용 설정(가짜 사이트, 가짜 이름 풀이, 가짜 시계)은 여기서 받지 않는다. deps.ts로 코드에서만 넣는다.
import { posix, win32 } from 'node:path';
import { dataPaths, defaultDataDir, lockFileFor } from './paths';

export interface Config {
  /** 브라우저 프로필 */
  profileDir: string;
  /** 작업 기록 */
  logDir: string;
  /** 프로필 잠금 */
  lockFile: string;
  /** 기본 false */
  headless: boolean;
  /** 기본 5, 1~10 */
  maxSpaces: number;
  /** 기본 3000, 1000 이상 */
  minIntervalMs: number;
  /** 기본 200, 1~500 */
  dailyPerSite: number;
  /** 기본 14, 1~90 */
  logDays: number;
}

/** 설정이 틀렸다. 메시지에 틀린 인자나 환경 변수 이름이 있다 */
export class ConfigError extends Error {
  override name = 'ConfigError';
}

type Env = Readonly<Record<string, string | undefined>>;

interface NumberOption {
  key: 'maxSpaces' | 'minIntervalMs' | 'dailyPerSite' | 'logDays';
  min: number;
  max: number;
  fallback: number;
}

const NUMBER_OPTIONS: Readonly<Record<string, NumberOption>> = {
  '--max-spaces': { key: 'maxSpaces', min: 1, max: 10, fallback: 5 },
  '--min-interval-ms': { key: 'minIntervalMs', min: 1000, max: Number.MAX_SAFE_INTEGER, fallback: 3000 },
  '--daily-per-site': { key: 'dailyPerSite', min: 1, max: 500, fallback: 200 },
  '--log-days': { key: 'logDays', min: 1, max: 90, fallback: 14 },
};

const PATH_OPTIONS = ['--profile-dir', '--log-dir'] as const;
const FLAG_OPTIONS = ['--headless'] as const;

/** 인자 이름 → 환경 변수 이름 */
const ENV_NAMES: Readonly<Record<string, string>> = {
  '--profile-dir': 'NEEDED_BROWSER_PROFILE_DIR',
  '--log-dir': 'NEEDED_BROWSER_LOG_DIR',
  '--headless': 'NEEDED_BROWSER_HEADLESS',
  '--max-spaces': 'NEEDED_BROWSER_MAX_SPACES',
  '--min-interval-ms': 'NEEDED_BROWSER_MIN_INTERVAL_MS',
  '--daily-per-site': 'NEEDED_BROWSER_DAILY_PER_SITE',
  '--log-days': 'NEEDED_BROWSER_LOG_DAYS',
};

const ENV_PREFIX = 'NEEDED_BROWSER_';

function parseInteger(text: string, where: string, option: NumberOption): number {
  if (!/^\d+$/.test(text.trim())) throw new ConfigError(`${where}: 정수가 아닙니다`);
  const value = Number(text.trim());
  if (value < option.min || value > option.max) {
    const range = option.max === Number.MAX_SAFE_INTEGER ? `${option.min} 이상` : `${option.min}~${option.max}`;
    throw new ConfigError(`${where}: ${range}이어야 합니다`);
  }
  return value;
}

/** 인자를 이름 → 값으로 모은다. 뒤에 온 같은 이름이 앞을 덮는다 */
function collectArgs(argv: readonly string[]): Map<string, string | true> {
  const known = new Set([...Object.keys(NUMBER_OPTIONS), ...PATH_OPTIONS, ...FLAG_OPTIONS]);
  const out = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    const eq = arg.indexOf('=');
    const name = arg.startsWith('--') && eq > 0 ? arg.slice(0, eq) : arg;
    if (!known.has(name)) throw new ConfigError(`모르는 인자입니다: ${name}`);
    if ((FLAG_OPTIONS as readonly string[]).includes(name)) {
      if (eq > 0) throw new ConfigError(`${name}: 값을 받지 않습니다`);
      out.set(name, true);
      continue;
    }
    let value: string | undefined;
    if (eq > 0) {
      value = arg.slice(eq + 1);
    } else {
      value = argv[i + 1];
      i += 1;
    }
    if (value === undefined || value.startsWith('--')) throw new ConfigError(`${name}: 값이 없습니다`);
    out.set(name, value);
  }
  return out;
}

function checkEnvNames(env: Env): void {
  const allowed = new Set(Object.values(ENV_NAMES));
  for (const name of Object.keys(env)) {
    if (name.startsWith(ENV_PREFIX) && !allowed.has(name)) throw new ConfigError(`모르는 환경 변수입니다: ${name}`);
  }
}

/**
 * 설정을 읽는다. 인자가 환경 변수보다 앞선다. 틀리면 ConfigError.
 * platform·home은 기본 폴더를 정하는 데만 쓴다.
 */
export function parseConfig(argv: readonly string[], env: Env, platform: NodeJS.Platform, home: string): Config {
  const args = collectArgs(argv);
  checkEnvNames(env);
  const p = platform === 'win32' ? win32 : posix;
  const defaults = dataPaths(platform, defaultDataDir(platform, env, home));

  /** 인자, 없으면 환경 변수. [값, 어디서 왔는지] */
  const pick = (name: string): [string, string] | null => {
    const fromArg = args.get(name);
    if (typeof fromArg === 'string') return [fromArg, name];
    const envName = ENV_NAMES[name] ?? '';
    const fromEnv = env[envName];
    if (fromEnv !== undefined && fromEnv !== '') return [fromEnv, envName];
    return null;
  };

  const pathOf = (name: string, fallback: string): string => {
    const picked = pick(name);
    if (!picked) return fallback;
    const [value, where] = picked;
    if (value.trim() === '') throw new ConfigError(`${where}: 빈 경로입니다`);
    return p.resolve(value);
  };

  const numberOf = (name: string): number => {
    const option = NUMBER_OPTIONS[name]!;
    const picked = pick(name);
    return picked ? parseInteger(picked[0], picked[1], option) : option.fallback;
  };

  const headlessOf = (): boolean => {
    if (args.get('--headless') === true) return true;
    const value = env.NEEDED_BROWSER_HEADLESS;
    if (value === undefined || value === '' || value === '0' || value === 'false') return false;
    if (value === '1' || value === 'true') return true;
    throw new ConfigError('NEEDED_BROWSER_HEADLESS: 1 또는 0이어야 합니다');
  };

  // 빈 값으로 준 경로 인자는 오류다(환경 변수의 빈 값은 없는 것으로 본다)
  for (const name of PATH_OPTIONS) {
    if (args.get(name) === '') throw new ConfigError(`${name}: 빈 경로입니다`);
  }

  const profileDir = pathOf('--profile-dir', defaults.profileDir);
  const profileGiven = pick('--profile-dir') !== null;
  return {
    profileDir,
    logDir: pathOf('--log-dir', defaults.logDir),
    lockFile: profileGiven ? lockFileFor(profileDir) : defaults.lockFile,
    headless: headlessOf(),
    maxSpaces: numberOf('--max-spaces'),
    minIntervalMs: numberOf('--min-interval-ms'),
    dailyPerSite: numberOf('--daily-per-site'),
    logDays: numberOf('--log-days'),
  };
}
