import { describe, expect, it } from 'vitest';
import { findRoute, resolveRoute } from '../src/routes';
import type { RouteTable } from '../src/types';

const html = (body: string) => ({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body });
const redirect = (location: string) => ({ status: 302, headers: { Location: location }, body: '' });

const ROUTES: RouteTable = {
  'https://shop.example.test/': html('<p>첫 화면</p>'),
  'https://shop.example.test/search?q=1': html('<p>검색 1</p>'),
  'https://shop.example.test/search': html('<p>검색</p>'),
  'https://shop.example.test/go': redirect('/'),
  'https://redirect.example.test/': redirect('http://127.0.0.1/'),
  'https://loop.example.test/a': redirect('/b'),
  'https://loop.example.test/b': redirect('/a'),
  'https://shop.example.test/lost': redirect('/nowhere'),
};

const allowAll = async () => true;

describe('findRoute', () => {
  it('# 뒤는 보지 않는다', () => {
    expect(findRoute(ROUTES, 'https://shop.example.test/#top')).toBe(ROUTES['https://shop.example.test/']);
  });

  it('그대로 있으면 그것, 없으면 ? 뒤를 떼고 본다', () => {
    expect(findRoute(ROUTES, 'https://shop.example.test/search?q=1')).toBe(ROUTES['https://shop.example.test/search?q=1']);
    expect(findRoute(ROUTES, 'https://shop.example.test/search?q=2')).toBe(ROUTES['https://shop.example.test/search']);
  });

  it('없으면 null', () => {
    expect(findRoute(ROUTES, 'https://other.example.test/')).toBeNull();
  });
});

describe('resolveRoute', () => {
  it('넘기기를 따라가 저장 페이지를 준다(머리글 이름은 대소문자를 가리지 않는다)', async () => {
    const out = await resolveRoute(ROUTES, 'https://shop.example.test/go', allowAll);
    expect(out).toEqual({ kind: 'response', finalUrl: 'https://shop.example.test/', response: ROUTES['https://shop.example.test/'] });
  });

  it('guard가 거짓이면 blocked', async () => {
    const seen: string[] = [];
    const out = await resolveRoute(ROUTES, 'https://redirect.example.test/', async (url) => {
      seen.push(url);
      return false;
    });
    expect(out).toEqual({ kind: 'blocked', blockedUrl: 'http://127.0.0.1/' });
    expect(seen).toEqual(['http://127.0.0.1/']);
  });

  it('대응표에 없으면 missing. 바깥으로 나가지 않는다', async () => {
    expect(await resolveRoute(ROUTES, 'https://other.example.test/', allowAll)).toEqual({
      kind: 'missing',
      url: 'https://other.example.test/',
    });
    expect(await resolveRoute(ROUTES, 'https://shop.example.test/lost', allowAll)).toEqual({
      kind: 'missing',
      url: 'https://shop.example.test/nowhere',
    });
  });

  it('넘기기가 끝없이 돌면 다섯 번 뒤에 멈춘다', async () => {
    let guards = 0;
    const out = await resolveRoute(ROUTES, 'https://loop.example.test/a', async () => {
      guards += 1;
      return true;
    });
    expect(out.kind).toBe('missing');
    expect(guards).toBe(6);
  });
});
