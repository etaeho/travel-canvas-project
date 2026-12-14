// 운영체제별 기본 폴더 시험(06의 BT05 완료 확인 ③, 04의 6절).
import { describe, expect, it } from 'vitest';
import { dataPaths, defaultDataDir } from '../src/paths';

describe('defaultDataDir', () => {
  it('macOS는 앱 자료 폴더', () => {
    expect(defaultDataDir('darwin', {}, '/Users/tester')).toBe('/Users/tester/Library/Application Support/needed-browser');
  });

  it('Windows는 LOCALAPPDATA', () => {
    expect(defaultDataDir('win32', { LOCALAPPDATA: 'C:\\Users\\tester\\AppData\\Local' }, 'C:\\Users\\tester')).toBe(
      'C:\\Users\\tester\\AppData\\Local\\needed-browser',
    );
  });

  it('Windows에서 LOCALAPPDATA가 없으면 집 폴더 아래 AppData\\Local', () => {
    expect(defaultDataDir('win32', {}, 'C:\\Users\\tester')).toBe('C:\\Users\\tester\\AppData\\Local\\needed-browser');
  });

  it('Linux는 XDG_DATA_HOME', () => {
    expect(defaultDataDir('linux', { XDG_DATA_HOME: '/data/xdg' }, '/home/tester')).toBe('/data/xdg/needed-browser');
  });

  it('Linux에서 XDG_DATA_HOME이 없으면 ~/.local/share', () => {
    expect(defaultDataDir('linux', {}, '/home/tester')).toBe('/home/tester/.local/share/needed-browser');
  });

  it('Linux에서 XDG_DATA_HOME이 상대 경로면 쓰지 않는다', () => {
    expect(defaultDataDir('linux', { XDG_DATA_HOME: 'rel' }, '/home/tester')).toBe('/home/tester/.local/share/needed-browser');
  });
});

describe('dataPaths', () => {
  it('프로필, 기록, 잠금 파일', () => {
    expect(dataPaths('linux', '/d/needed-browser')).toEqual({
      profileDir: '/d/needed-browser/profile',
      logDir: '/d/needed-browser/logs',
      lockFile: '/d/needed-browser/profile.lock',
    });
  });

  it('Windows는 \\로 잇는다', () => {
    expect(dataPaths('win32', 'C:\\d\\needed-browser').lockFile).toBe('C:\\d\\needed-browser\\profile.lock');
  });
});
