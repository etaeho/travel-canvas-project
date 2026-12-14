// 운영체제별 기본 폴더(04의 6절). 운영체제·환경 변수·집 폴더를 인자로 받아 어디서든 시험한다.
import { posix, win32 } from 'node:path';

export const APP_DIR_NAME = 'needed-browser';

type Env = Readonly<Record<string, string | undefined>>;

function pathFor(platform: NodeJS.Platform) {
  return platform === 'win32' ? win32 : posix;
}

/** 프로필·기록·잠금 파일을 둘 앱 자료 폴더 */
export function defaultDataDir(platform: NodeJS.Platform, env: Env, home: string): string {
  const p = pathFor(platform);
  if (platform === 'darwin') return p.join(home, 'Library', 'Application Support', APP_DIR_NAME);
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA && p.isAbsolute(env.LOCALAPPDATA) ? env.LOCALAPPDATA : p.join(home, 'AppData', 'Local');
    return p.join(local, APP_DIR_NAME);
  }
  // 리눅스와 그 밖. XDG 규약은 상대 경로를 무시하라고 한다
  const xdg = env.XDG_DATA_HOME && p.isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : p.join(home, '.local', 'share');
  return p.join(xdg, APP_DIR_NAME);
}

export interface DataPaths {
  profileDir: string;
  logDir: string;
  lockFile: string;
}

/** 앱 자료 폴더 아래 profile/, logs/, profile.lock */
export function dataPaths(platform: NodeJS.Platform, dataDir: string): DataPaths {
  const p = pathFor(platform);
  return {
    profileDir: p.join(dataDir, 'profile'),
    logDir: p.join(dataDir, 'logs'),
    lockFile: p.join(dataDir, 'profile.lock'),
  };
}

/** 프로필 폴더의 잠금 파일. 프로필 폴더 옆에 '<폴더>.lock'으로 둔다 */
export function lockFileFor(profileDir: string): string {
  return `${profileDir.replace(/[\\/]+$/, '')}.lock`;
}
