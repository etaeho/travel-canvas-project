import { useEffect, useMemo, useState } from 'react';
import { swapItem, type Plan, type PlanConflict, type Prefs } from '@needed/core';
import { EXAMPLE_REQUEST, EXAMPLE_TITLE, PLACES, START_PREFS, TRAVEL_TABLE, nameOf } from './data';
import { blankDraft, draftFromRequest, pickProblems, reconcilePicks, tripProblems, tripTitle, type Draft } from './lib/draft';
import { dateRangeLabel, minutesLabel, objectParticle, partyLabel, won } from './lib/format';
import { choiceNotice, removePick, setPin, type Pin } from './lib/conflicts';
import { buildPlan, type Built } from './lib/plan';
import { parseRoute, resolveScreen, type Screen } from './lib/route';
import { lookupApiBase } from './lookup/client';
import { applyOverrides, setOverride, type ChosenValue, type OverrideField, type PlaceOverrides } from './lib/overrides';
import { addSwap, loadPrefs, loadSession, newSpaceId, savePrefs, saveSession, type AppliedSwap } from './lib/session';
import { PicksScreen } from './screens/PicksScreen';
import { PlanScreen } from './screens/PlanScreen';
import { PrefsScreen } from './screens/PrefsScreen';
import { TripScreen } from './screens/TripScreen';

/** One sentence on what a swap did to the three totals. */
function swapNotice(from: string, to: string, before: Plan['totals'], after: Plan['totals']): string {
  const parts: string[] = [];
  if (before.walkMinutes !== after.walkMinutes) {
    parts.push(`걷는 시간 ${minutesLabel(before.walkMinutes)} → ${minutesLabel(after.walkMinutes)}`);
  }
  if (before.driveMinutes !== after.driveMinutes) {
    parts.push(`운전 시간 ${minutesLabel(before.driveMinutes)} → ${minutesLabel(after.driveMinutes)}`);
  }
  if (before.costPerPerson !== after.costPerPerson) {
    parts.push(`1인 경비 ${won(before.costPerPerson)} → ${won(after.costPerPerson)}`);
  }
  const head = `${from} 대신 ${to}에 갑니다.`;
  return parts.length > 0 ? `${head} ${parts.join(', ')}.` : `${head} 합계는 그대로입니다.`;
}

const FIELD_LABEL: Record<OverrideField, string> = { hours: '영업시간', closedDays: '휴무일', address: '주소' };

const todayLocal = (): string => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const exampleDraft = (): Draft => draftFromRequest(EXAMPLE_REQUEST, {}, EXAMPLE_TITLE);
const EXAMPLE_SUMMARY = `${EXAMPLE_TITLE}, ${dateRangeLabel(EXAMPLE_REQUEST.startDate, EXAMPLE_REQUEST.endDate)}, ${partyLabel(
  EXAMPLE_REQUEST.party.count,
  EXAMPLE_REQUEST.party.withElder,
)}.`;

export function App() {
  const [stored] = useState(() => loadSession());
  const [prefs, setPrefs] = useState<Prefs | null>(() => loadPrefs());
  const [firstRun] = useState(() => prefs === null);
  const [draft, setDraft] = useState<Draft>(() => {
    const d = stored?.draft ?? blankDraft(todayLocal());
    return { ...d, picks: reconcilePicks(d.picks, d.startDate, d.endDate).picks };
  });
  const [swaps, setSwaps] = useState<AppliedSwap[]>(() => stored?.swaps ?? []);
  const [planned, setPlanned] = useState(() => stored?.planned ?? false);
  /** 여행 묶음 번호. 여행을 새로 만들면 바뀐다 */
  const [spaceId, setSpaceId] = useState(() => stored?.spaceId ?? newSpaceId());
  /** 충돌 값 고르기에서 고른 값. 이 여행에만 쓴다 */
  const [placeOverrides, setPlaceOverrides] = useState<PlaceOverrides>(() => stored?.placeOverrides ?? {});
  const places = useMemo(() => applyOverrides(PLACES, placeOverrides), [placeOverrides]);
  /** 맞지 않는 꼭 갈 곳에 사용자가 고른 날(결정 D12) */
  const [pins, setPins] = useState<Pin[]>(() => stored?.pins ?? []);
  const [hash, setHash] = useState(() => window.location.hash);
  const [notice, setNotice] = useState<string | null>(null);
  const [unfixed, setUnfixed] = useState<string[]>([]);
  const [swapError, setSwapError] = useState<string | null>(null);
  /** Changes when the answers are replaced as a whole, so the form starts over. */
  const [formKey, setFormKey] = useState(0);

  const canPlan = tripProblems(draft).length === 0 && pickProblems(draft, nameOf).length === 0;
  const screen = resolveScreen(parseRoute(hash), { hasPrefs: prefs !== null, planned, canPlan });

  // Each screen has its own address, so the browser's Back and Forward move between screens.
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    if (parseRoute(window.location.hash) !== screen) {
      window.history.replaceState(null, '', `#${screen}`);
      setHash(`#${screen}`);
    }
  }, [screen]);
  const go = (next: Screen) => {
    if (next === screen) return;
    window.location.hash = next;
  };

  useEffect(() => {
    saveSession({ draft, swaps, planned, spaceId, placeOverrides, pins });
  }, [draft, swaps, planned, spaceId, placeOverrides, pins]);
  useEffect(() => {
    window.scrollTo(0, 0);
    if (screen !== 'plan') {
      setNotice(null);
      setSwapError(null);
    }
    if (screen === 'plan') setUnfixed([]);
  }, [screen]);

  const patch = (p: Partial<Draft>) => {
    const next = { ...draft, ...p };
    if ('startDate' in p || 'endDate' in p) {
      const fixed = reconcilePicks(next.picks, next.startDate, next.endDate);
      next.picks = fixed.picks;
      if (fixed.unfixed.length > 0) setUnfixed((u) => [...new Set([...u, ...fixed.unfixed])]);
    }
    setDraft(next);
  };
  const replaceDraft = (next: Draft) => {
    setDraft(next);
    setSpaceId(newSpaceId());
    setPlaceOverrides({});
    setPins([]);
    setSwaps([]);
    setPlanned(false);
    setUnfixed([]);
    setFormKey((k) => k + 1);
  };

  // The plan is always made again from the answers and the swaps taken, so a reload shows the same plan.
  const built = useMemo<Built | { error: string } | null>(() => {
    if (screen !== 'plan' || !prefs) return null;
    try {
      return buildPlan(draft, prefs, swaps, places, TRAVEL_TABLE, pins);
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [screen, draft, prefs, swaps, places, pins]);
  const result = built && 'plan' in built ? built : null;

  // Swaps that no longer fit the new plan are taken out, and the person is told which.
  useEffect(() => {
    if (!result || result.dropped.length === 0) return;
    const names = result.dropped.map((s) => `${nameOf(s.fromPlaceId)} → ${nameOf(s.toPlaceId)}`).join(', ');
    setSwaps(result.applied);
    setNotice((n) => [n, `조건이 바뀌어 바꿔 둔 곳 ${result.dropped.length}곳을 처음 추천으로 돌렸습니다: ${names}.`].filter(Boolean).join(' '));
  }, [result]);

  const swap = (dayIndex: number, itemIndex: number, altPlaceId: string) => {
    const day = result?.plan.days[dayIndex];
    const item = day?.items[itemIndex];
    if (!result || !day || !item) return;
    try {
      const after = swapItem(result.plan, dayIndex, itemIndex, altPlaceId, result.ctx);
      setNotice(swapNotice(item.name, nameOf(altPlaceId), result.plan.totals, after.totals));
      setSwaps(addSwap(result.applied, { date: day.date, fromPlaceId: item.placeId, toPlaceId: altPlaceId }));
      setSwapError(null);
    } catch (e) {
      setSwapError(e instanceof Error ? e.message : String(e));
    }
  };

  const chooseStay = (stayId: string | null) => {
    setDraft({ ...draft, stayId });
    setNotice(stayId ? `숙소는 ${nameOf(stayId)}. 일정을 다시 짰습니다.` : '숙소를 풀었습니다. 일정을 다시 짰습니다.');
  };

  // 결과 카드에서 고른 값으로 이 여행의 일정만 다시 짠다(03의 S5). data/는 그대로다
  const chooseValue = (placeId: string, change: ChosenValue | { field: OverrideField; remove: true }) => {
    setPlaceOverrides((o) => setOverride(o, placeId, change));
    const what = `${nameOf(placeId)} ${objectParticle(FIELD_LABEL[change.field])}`;
    setNotice('remove' in change ? `${what} 니디드 정보로 돌려 일정을 다시 짰습니다.` : `${what} 직접 고른 값으로 바꿔 일정을 다시 짰습니다.`);
  };

  // 맞지 않는 꼭 갈 곳: 사용자가 고른 대로 다시 짠다(결정 D12). 빼기는 사용자가 고를 때만 한다
  const answerConflict = {
    move: (c: PlanConflict, date: string) => {
      setPins((p) => setPin(p, c.placeId, date));
      setNotice(choiceNotice('move', c, date));
    },
    keep: (c: PlanConflict) => {
      setPins((p) => setPin(p, c.placeId, c.date));
      setNotice(choiceNotice('keep', c));
    },
    remove: (c: PlanConflict) => {
      const out = removePick(draft, pins, c.placeId);
      setDraft(out.draft);
      setPins(out.pins);
      setNotice(choiceNotice('remove', c));
    },
  };

  const step = (n: number) => (firstRun ? `질문 ${n + 1} / 3` : `질문 ${n} / 2`);
  const error = built && 'error' in built ? built.error : swapError;
  const unfixedNames = unfixed.map(nameOf);

  return (
    <main className="app">
      <div className="brand">니디드</div>
      {error ? (
        <p className="problems" role="alert">
          일정을 만들지 못했습니다. {error}
        </p>
      ) : null}

      {screen === 'prefs' || !prefs ? (
        <PrefsScreen
          initial={prefs ?? START_PREFS}
          firstRun={!prefs}
          onSave={(p) => {
            savePrefs(p);
            setPrefs(p);
            go('trip');
          }}
          onCancel={prefs ? () => go('trip') : undefined}
        />
      ) : screen === 'trip' ? (
        <TripScreen
          key={formKey}
          draft={draft}
          step={step(1)}
          exampleSummary={EXAMPLE_SUMMARY}
          unfixedNames={unfixedNames}
          onChange={patch}
          onNext={() => go('picks')}
          onEditPrefs={() => go('prefs')}
          onLoadExample={() => replaceDraft(exampleDraft())}
          onClear={() => replaceDraft(blankDraft(todayLocal()))}
        />
      ) : screen === 'picks' ? (
        <PicksScreen
          draft={draft}
          prefs={prefs}
          step={step(2)}
          unfixedNames={unfixedNames}
          onChange={patch}
          onBack={() => go('trip')}
          onPlan={() => {
            setPlanned(true);
            go('plan');
          }}
        />
      ) : result ? (
        <PlanScreen
          title={tripTitle(draft)}
          ctx={result.ctx}
          plan={result.plan}
          notice={notice}
          onSwap={swap}
          onConflict={answerConflict}
          onChooseStay={chooseStay}
          onEdit={() => go('trip')}
          spaceId={spaceId}
          lookupBase={lookupApiBase()}
          placeOverrides={placeOverrides}
          onChooseValue={chooseValue}
        />
      ) : (
        <button type="button" className="btn" onClick={() => go('trip')}>
          조건 고치기
        </button>
      )}
    </main>
  );
}
