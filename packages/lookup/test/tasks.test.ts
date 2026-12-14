import { describe, expect, it } from 'vitest';
import type { Category } from '@needed/core';
import type { LookupTask } from '../src/index';
import { tasksFor, waitingApplies } from '../src/index';

// 03-dialog.md 2절 표. 앞 항목이 있을 때만 route를 한다.
const TABLE: [Category, boolean, LookupTask[]][] = [
  ['sight', true, ['place', 'route', 'reviews', 'booking']],
  ['sight', false, ['place', 'reviews', 'booking']],
  ['meal', true, ['place', 'route', 'reviews', 'booking']],
  ['meal', false, ['place', 'reviews', 'booking']],
  ['cafe', true, ['place', 'route', 'reviews']],
  ['cafe', false, ['place', 'reviews']],
  ['bar', true, ['place', 'route', 'reviews']],
  ['bar', false, ['place', 'reviews']],
  ['activity', true, ['place', 'route', 'reviews', 'booking']],
  ['activity', false, ['place', 'reviews', 'booking']],
  ['stay', true, ['place', 'route', 'reviews', 'booking']],
  ['stay', false, ['place', 'reviews', 'booking']],
];

describe('tasksFor', () => {
  it.each(TABLE)('(%s, 앞 장소 %s) → %j', (category, hasFrom, expected) => {
    expect(tasksFor(category, hasFrom)).toEqual(expected);
  });

  it('부를 때마다 새 배열을 준다', () => {
    const a = tasksFor('cafe', false);
    a.push('booking');
    expect(tasksFor('cafe', false)).toEqual(['place', 'reviews']);
  });
});

describe('waitingApplies', () => {
  it.each([
    ['sight', false],
    ['stay', false],
    ['meal', true],
    ['cafe', true],
    ['bar', true],
    ['activity', true],
  ] as [Category, boolean][])('%s → %s', (category, expected) => {
    expect(waitingApplies(category)).toBe(expected);
  });
});
