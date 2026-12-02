import { describe, expect, it } from 'vitest';
import { PLACES } from '../data';
import { categoriesFor, searchHelp, searchPlaces } from './search';

const pickable = PLACES.filter((p) => p.category !== 'stay');
const count = (c: string) => pickable.filter((p) => p.category === c).length;

describe('searchPlaces', () => {
  it('returns everything for an empty query', () => {
    expect(searchPlaces(pickable, '  ')).toHaveLength(pickable.length);
  });
  it('finds by name and by tag', () => {
    expect(searchPlaces(pickable, '불국').map((p) => p.name)).toContain('불국사');
    expect(searchPlaces(pickable, '야경').length).toBeGreaterThan(1);
  });
  it('finds by the everyday word for a kind of place', () => {
    expect(searchPlaces(pickable, '카페').filter((p) => p.category === 'cafe')).toHaveLength(count('cafe'));
    expect(searchPlaces(pickable, '맛집').filter((p) => p.category === 'meal')).toHaveLength(count('meal'));
    expect(searchPlaces(pickable, '식당').filter((p) => p.category === 'meal')).toHaveLength(count('meal'));
    expect(searchPlaces(pickable, '볼거리').filter((p) => p.category === 'sight')).toHaveLength(count('sight'));
    expect(searchPlaces(pickable, '체험').filter((p) => p.category === 'activity')).toHaveLength(count('activity'));
  });
  it('knows which kind a word names', () => {
    expect(categoriesFor('숙소')).toEqual(['stay']);
    expect(categoriesFor('맛집')).toEqual(['meal']);
    expect(categoriesFor('')).toEqual([]);
  });
  it('says what can be searched when nothing matches', () => {
    expect(searchPlaces(pickable, '반려견')).toEqual([]);
    const help = searchHelp(pickable);
    expect(help).toContain('이름');
    expect(help).toContain('카페');
  });
});
