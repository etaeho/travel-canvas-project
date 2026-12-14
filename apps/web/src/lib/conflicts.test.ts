import { describe, expect, it } from 'vitest';
import { PLACES, START_PREFS, TRAVEL_TABLE } from '../data';
import { choiceNotice, conflictQuestion, moveLabel, removePick, setPin, type Pin } from './conflicts';
import { blankDraft, type Draft } from './draft';
import { buildPlan } from './plan';

// 결정 D12: 꼭 갈 곳이 그날 쉬면 묻는다. 경주 동궁원은 월요일에 쉰다. 2026-12-07은 월요일이다.
const DONGGUNGWON = 'gj-donggungwon';
const draft: Draft = {
  ...blankDraft('2026-12-01'),
  startDate: '2026-12-07',
  endDate: '2026-12-08',
  picks: [{ placeId: DONGGUNGWON, fixed: null }],
};
const plan = (d: Draft, pins: Pin[] = []) => buildPlan(d, START_PREFS, [], PLACES, TRAVEL_TABLE, pins).plan;
const dayOf = (p: ReturnType<typeof plan>, id: string) =>
  p.days.find((d) => d.items.some((i) => i.placeId === id))?.date;

describe('맞지 않는 꼭 갈 곳 묻기', () => {
  it('asks instead of moving the place to another day', () => {
    const p = plan(draft);
    expect(dayOf(p, DONGGUNGWON)).toBe('2026-12-07');
    expect(p.conflicts).toEqual([
      expect.objectContaining({ placeId: DONGGUNGWON, date: '2026-12-07', candidates: ['2026-12-08'] }),
    ]);
  });

  it('moves it to the chosen day and stops asking', () => {
    const p = plan(draft, setPin([], DONGGUNGWON, '2026-12-08'));
    expect(dayOf(p, DONGGUNGWON)).toBe('2026-12-08');
    expect(p.conflicts).toEqual([]);
  });

  it('keeps it on its day with a warning when the person says so', () => {
    const p = plan(draft, setPin([], DONGGUNGWON, '2026-12-07'));
    expect(dayOf(p, DONGGUNGWON)).toBe('2026-12-07');
    expect(p.conflicts).toEqual([]);
    expect(p.warnings.some((w) => w.includes('쉬는 날'))).toBe(true);
  });

  it('takes it out of the picks only when the person removes it', () => {
    const out = removePick(draft, setPin([], DONGGUNGWON, '2026-12-07'), DONGGUNGWON);
    expect(out.draft.picks).toEqual([]);
    expect(out.pins).toEqual([]);
    const p = plan(out.draft, out.pins);
    expect(p.conflicts).toEqual([]);
    expect(p.days.flatMap((d) => d.items).some((i) => i.placeId === DONGGUNGWON && i.mine)).toBe(false);
  });

  it('keeps one chosen day per place', () => {
    const once = setPin([{ placeId: 'a', date: '2026-12-07' }], DONGGUNGWON, '2026-12-07');
    expect(setPin(once, DONGGUNGWON, '2026-12-08')).toEqual([
      { placeId: 'a', date: '2026-12-07' },
      { placeId: DONGGUNGWON, date: '2026-12-08' },
    ]);
  });

  it('ignores chosen days of places that are no longer picked', () => {
    const p = plan({ ...draft, picks: [] }, setPin([], DONGGUNGWON, '2026-12-07'));
    expect(p.days.flatMap((d) => d.items).some((i) => i.placeId === DONGGUNGWON && i.mine)).toBe(false);
  });

  it('words the question and the move in plain Korean', () => {
    const [c] = plan(draft).conflicts;
    expect(conflictQuestion(c!)).toBe('경주 동궁원은 12월 7일(월)에 쉽니다. 어떻게 할까요?');
    expect(conflictQuestion({ ...c!, name: '늘봄' })).toBe('늘봄은 12월 7일(월)에 쉽니다. 어떻게 할까요?');
    expect(conflictQuestion({ ...c!, name: '빛꾸리' })).toBe('빛꾸리는 12월 7일(월)에 쉽니다. 어떻게 할까요?');
    expect(moveLabel('2026-12-08')).toBe('12월 8일(화)로 옮기기');
    expect(moveLabel('2026-12-10')).toBe('12월 10일(목)으로 옮기기');
    expect(moveLabel('2026-12-06')).toBe('12월 6일(일)로 옮기기');
    expect(choiceNotice('move', c!, '2026-12-08')).toBe('경주 동궁원을 12월 8일(화)로 옮겨 일정을 다시 짰습니다.');
    expect(choiceNotice('keep', c!)).toBe('경주 동궁원은 12월 7일(월)에 그대로 둡니다. 쉬는 날이니 가기 전에 확인해 주세요.');
    expect(choiceNotice('remove', c!)).toBe('경주 동궁원을 꼭 갈 곳에서 뺐습니다. 일정을 다시 짰습니다.');
  });
});
