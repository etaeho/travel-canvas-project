import { useEffect, useMemo, useState } from 'react';
import { explainOrder, type Place, type Plan, type PlanConflict, type PlanContext, type PlanItem } from '@needed/core';
import type { LookupRequest, LookupResult } from '@needed/lookup';
import { PlaceSheet } from '../components/PlaceSheet';
import { Tag } from '../components/controls';
import { conditionList } from '../lib/conditions';
import { conflictQuestion, moveLabel } from '../lib/conflicts';
import { partyTotal } from '../lib/core-extra';
import { budgetLine, costView, unknownLegCount } from '../lib/cost';
import {
  costLabel,
  dateLabel,
  dateRangeLabel,
  deltaLabel,
  legLabel,
  minutesLabel,
  nightsLabel,
  partyLabel,
  won,
} from '../lib/format';
import { itemBadge, verificationBadge } from '../lib/status';
import { AgentWorkspace } from '../lookup/AgentWorkspace';
import { batchItemsFromPlan } from '../lookup/batch';
import { BatchPanel } from '../lookup/BatchPanel';
import { getSpace } from '../lookup/client';
import { loadInvite } from '../lookup/invite';
import { LookupPanel } from '../lookup/LookupPanel';
import { fromPlace, lookupRequest, resultKey } from '../lookup/request';
import { useBatch } from '../lookup/useBatch';
import { ConflictChooser } from '../lookup/ConflictChooser';
import { chosenSide, type ChosenValue, type OverrideField, type PlaceOverrides } from '../lib/overrides';

type PlaceOf = (id: string) => Place | undefined;

/** 장소 시트를 연 자리. 날짜와 그날 바로 앞 장소가 알아보기 요청에 들어간다 */
interface SheetAt {
  place: Place;
  date: string;
  from: LookupRequest['from'];
}

type TabKey = 'plan' | 'stay' | 'cost';
const TABS: [TabKey, string][] = [
  ['plan', '일정'],
  ['stay', '숙소'],
  ['cost', '경비'],
];

export function PlanScreen(props: {
  title: string;
  ctx: PlanContext;
  plan: Plan;
  notice: string | null;
  onSwap: (dayIndex: number, itemIndex: number, altPlaceId: string) => void;
  /** 맞지 않는 꼭 갈 곳에 대한 답(결정 D12) */
  onConflict: ConflictAnswers;
  onChooseStay: (stayId: string | null) => void;
  onEdit: () => void;
  /** 여행 묶음 번호 */
  spaceId: string;
  /** AI 알아보기 서버 주소. null이면 알아보기를 보이지 않는다 */
  lookupBase: string | null;
  /** 이 여행에서 고른 값(충돌 값 고르기) */
  placeOverrides: PlaceOverrides;
  onChooseValue: (placeId: string, change: ChosenValue | { field: OverrideField; remove: true }) => void;
}) {
  const { title, ctx, plan, notice, onSwap, onConflict, onChooseStay, onEdit, spaceId, lookupBase, placeOverrides, onChooseValue } = props;
  // 고른 값을 덮어쓴 장소 목록. 일정도 이것으로 짰다
  const places = ctx.places;
  const byId = useMemo(() => new Map(places.map((p) => [p.id, p])), [places]);
  const placeOf: PlaceOf = (id) => byId.get(id);
  const request = ctx.request;
  const party = partyTotal(plan, ctx);
  const [tab, setTab] = useState<TabKey>('plan');
  const [sheet, setSheet] = useState<SheetAt | null>(null);
  /** 이 여행 묶음의 장소별 최근 결과 */
  const [results, setResults] = useState<Record<string, LookupResult>>({});
  const keep = (r: LookupResult) => setResults((all) => ({ ...all, [resultKey(r.request)]: r }));

  // 다른 여행을 열면 그 여행의 결과만 보인다(03의 S16). 암호를 아직 모르면 묻지 않고 넘어간다.
  useEffect(() => {
    setResults({});
    const invite = loadInvite();
    if (!lookupBase || !invite) return;
    let live = true;
    getSpace(spaceId, { invite, base: lookupBase })
      .then((space) => live && space && setResults((all) => ({ ...space.latest, ...all })))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [spaceId, lookupBase]);
  const openSheet = (place: Place, date: string, from: LookupRequest['from']) => setSheet({ place, date, from });
  const batch = useBatch({ base: lookupBase, spaceId, onResult: keep });
  const [batchOpen, setBatchOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const batchItems = useMemo(() => batchItemsFromPlan(plan, request, places), [plan, request, places]);
  const openResult = (r: LookupResult) => {
    const place = r.request.placeId ? placeOf(r.request.placeId) : undefined;
    if (place) openSheet(place, r.request.date, r.request.from);
  };
  const cost = costView(plan, places);
  const unknownLegs = unknownLegCount(plan);
  const stay = request.stayId ? placeOf(request.stayId) : undefined;

  return (
    <div className="screen plan">
      <header className="planhead">
        <h1>{title}</h1>
        <div className="planmeta">
          <span>
            {dateRangeLabel(request.startDate, request.endDate)} · {nightsLabel(request.startDate, request.endDate)}
          </span>
          <span>{partyLabel(request.party.count, request.party.withElder)}</span>
          <span>숙소 · {stay ? stay.name : '정하지 않음'}</span>
        </div>
        <dl className="conds" data-testid="conditions" aria-label="이 조건으로 짰습니다">
          {conditionList(request, ctx.prefs).map((c) => (
            <div key={c.label}>
              <dt>{c.label}</dt>
              <dd>{c.value}</dd>
            </div>
          ))}
        </dl>
        <button type="button" className="btn onaccent" onClick={onEdit}>
          조건 고치기
        </button>
      </header>

      <div className="stats" aria-label="합계">
        <div>
          <b data-testid="total-walk">{minutesLabel(plan.totals.walkMinutes)}</b>
          <span>걷는 시간</span>
        </div>
        <div>
          <b data-testid="total-drive">{minutesLabel(plan.totals.driveMinutes)}</b>
          <span>운전 시간</span>
        </div>
        <div>
          <b data-testid="total-cost">{won(plan.totals.costPerPerson)}</b>
          <span>{cost.unknownCount > 0 ? '1인 경비 · 아는 값만' : '1인 경비'}</span>
        </div>
      </div>
      {cost.unknownCount > 0 || unknownLegs > 0 ? (
        <p className="unknowns" data-testid="unknowns">
          {unknownLegs > 0 ? <span>이동 시간을 모르는 구간 {unknownLegs}곳은 합계에서 빠졌습니다. </span> : null}
          {cost.unknownCount > 0 ? <span>경비는 모르는 값 {cost.unknownCount}곳을 뺀 합계입니다.</span> : null}
        </p>
      ) : null}

      <p className="notice" role="status" aria-live="polite" data-testid="notice" hidden={!notice}>
        {notice}
      </p>

      {plan.conflicts.map((c) => (
        <AskCard key={`${c.placeId}-${c.date}`} conflict={c} answers={onConflict} />
      ))}

      {plan.warnings.length > 0 ? (
        <details className="warnings" open>
          <summary>확인할 것 {plan.warnings.length}건</summary>
          <ul data-testid="warnings">
            {plan.warnings.map((w, i) => (
              <li key={`${i}-${w}`}>{w}</li>
            ))}
          </ul>
        </details>
      ) : null}

      {lookupBase ? (
        <div className="lk-tools" aria-label="AI 알아보기">
          <button type="button" className="btn" disabled={batchOpen} onClick={() => setBatchOpen(true)}>
            일정 전체 알아보기
          </button>
          <button type="button" className="btn ghost" onClick={() => setWorkspaceOpen(true)}>
            AI 작업 화면
          </button>
        </div>
      ) : null}
      {lookupBase && batchOpen ? (
        <BatchPanel
          key={spaceId}
          items={batchItems}
          recent={results}
          control={batch}
          onOpen={openResult}
          onClose={() => setBatchOpen(false)}
        />
      ) : null}

      <div className="tabs" role="tablist" aria-label="일정표">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`panel-${key}`}
            className={tab === key ? 'tab on' : 'tab'}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="panel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'plan' ? <DaysTab plan={plan} placeOf={placeOf} chosen={placeOverrides} onSwap={onSwap} onOpen={openSheet} /> : null}
        {tab === 'stay' ? (
          <StayTab places={places} stayId={request.stayId} onChoose={onChooseStay} onOpen={(p) => openSheet(p, request.startDate, null)} />
        ) : null}
        {tab === 'cost' ? (
          <CostTab places={places} plan={plan} budget={request.budgetPerPerson} party={party} count={request.party.count} />
        ) : null}
      </div>

      {lookupBase && workspaceOpen ? (
        <AgentWorkspace
          base={lookupBase}
          spaceId={spaceId}
          live={batch.state}
          onClose={() => setWorkspaceOpen(false)}
          onCleared={batch.cleared}
        />
      ) : null}
      {sheet ? (
        <PlaceSheet
          key={sheet.place.id}
          place={placeOf(sheet.place.id) ?? sheet.place}
          onClose={() => setSheet(null)}
          lookup={(() => {
            const req = lookupRequest(sheet.place, request.city, sheet.date, sheet.from);
            return (
              <LookupPanel
                base={lookupBase}
                spaceId={spaceId}
                request={req}
                latest={results[resultKey(req)] ?? null}
                onResult={keep}
                below={(row, result) => {
                  const placeId = result.request.placeId;
                  const conflict = result.conflicts.find((c) => c.field === row.key);
                  if (!placeId || !conflict) return null;
                  return (
                    <ConflictChooser
                      label={row.label}
                      conflict={conflict}
                      side={chosenSide(placeOverrides, placeId, conflict)}
                      onApply={(change) => onChooseValue(placeId, change)}
                    />
                  );
                }}
              />
            );
          })()}
        />
      ) : null}
    </div>
  );
}

type OpenSheet = (place: Place, date: string, from: LookupRequest['from']) => void;

interface ConflictAnswers {
  move: (c: PlanConflict, date: string) => void;
  keep: (c: PlanConflict) => void;
  remove: (c: PlanConflict) => void;
}

/** 꼭 갈 곳이 그날 쉰다. 묻기 전에는 옮기지도 빼지도 않는다(결정 D12) */
function AskCard({ conflict: c, answers }: { conflict: PlanConflict; answers: ConflictAnswers }) {
  const [sure, setSure] = useState(false);
  return (
    <section className="ask" data-testid="ask" data-place={c.placeId} aria-label="물어볼 것">
      <p className="ask-q">{conflictQuestion(c)}</p>
      {c.fixed ? <p className="ask-note">옮겨도 정한 시각은 그대로입니다.</p> : null}
      <div className="ask-actions">
        {c.candidates.length > 0 ? (
          c.candidates.map((d) => (
            <button key={d} type="button" className="btn primary" onClick={() => answers.move(c, d)}>
              {moveLabel(d)}
            </button>
          ))
        ) : (
          <button type="button" className="btn primary" disabled>
            다른 날로 옮기기
          </button>
        )}
        <button type="button" className="btn ghost" onClick={() => answers.keep(c)}>
          그대로 두기
        </button>
        <button type="button" className="btn ghost" aria-expanded={sure} onClick={() => setSure(true)} hidden={sure}>
          빼기
        </button>
      </div>
      {c.candidates.length === 0 ? <p className="ask-note">여행 기간에 여는 날이 없습니다.</p> : null}
      {sure ? (
        <div className="ask-sure" role="group" aria-label="빼기 확인">
          <p>꼭 갈 곳에서 빼면 일정에서 사라집니다. 뺄까요?</p>
          <div className="ask-actions">
            <button type="button" className="btn danger" onClick={() => answers.remove(c)}>
              뺍니다
            </button>
            <button type="button" className="btn ghost" onClick={() => setSure(false)}>
              취소
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function DaysTab(props: {
  plan: Plan;
  placeOf: PlaceOf;
  chosen: PlaceOverrides;
  onSwap: (dayIndex: number, itemIndex: number, altPlaceId: string) => void;
  onOpen: OpenSheet;
}) {
  const { plan, placeOf, chosen, onSwap, onOpen } = props;
  const [closed, setClosed] = useState<Record<number, boolean>>({});
  const [altOpen, setAltOpen] = useState<string | null>(null);

  return (
    <>
      {plan.days.map((day, d) => {
        const open = !closed[d];
        return (
          <section key={day.date} className="day" data-testid="day" data-date={day.date}>
            <button
              type="button"
              className="dayhead"
              aria-expanded={open}
              onClick={() => setClosed((c) => ({ ...c, [d]: open }))}
            >
              <span className="daynum">
                <small>DAY</small>
                <b>{d + 1}</b>
              </span>
              <span className="daytitle">
                {dateLabel(day.date)}
                <small>{day.items.length}곳</small>
              </span>
              <span className="daytoggle">{open ? '접기' : '펴기'}</span>
            </button>
            {open ? (
              <div className="dayin">
                <p className="sumbox">{explainOrder(plan, d)}</p>
                {day.items.length === 0 ? <p className="hint">이 날은 넣은 곳이 없습니다.</p> : null}
                <ol className="tl">
                  {day.items.map((item, i) => (
                    <Item
                      key={`${item.placeId}-${i}`}
                      item={item}
                      placeOf={placeOf}
                      chosen={chosen[item.placeId] !== undefined}
                      date={day.date}
                      prev={day.items[i - 1]}
                      first={i === 0}
                      altOpen={altOpen === `${d}-${i}`}
                      onToggleAlts={() => setAltOpen(altOpen === `${d}-${i}` ? null : `${d}-${i}`)}
                      onSwap={(alt) => {
                        setAltOpen(null);
                        onSwap(d, i, alt);
                      }}
                      onOpen={onOpen}
                    />
                  ))}
                </ol>
              </div>
            ) : null}
          </section>
        );
      })}
    </>
  );
}

function Item(props: {
  item: PlanItem;
  placeOf: PlaceOf;
  /** 이 장소에 직접 고른 값이 있다 */
  chosen: boolean;
  date: string;
  /** 그날 바로 앞 항목 */
  prev: PlanItem | undefined;
  first: boolean;
  altOpen: boolean;
  onToggleAlts: () => void;
  onSwap: (altPlaceId: string) => void;
  onOpen: OpenSheet;
}) {
  const { item, placeOf, chosen, date, prev, first, altOpen, onToggleAlts, onSwap, onOpen } = props;
  const place = placeOf(item.placeId);
  const badge = itemBadge(item.status, place?.verification.status);
  const canSwap = !item.mine && !item.fixed;
  const over = item.legFromPrev?.overLimit === true;

  return (
    <li className={badge.tone === 'bad' ? 'tl-item bad' : 'tl-item'} data-testid="item" data-place={item.placeId}>
      {first ? null : (
        <div className={over ? 'leg over' : 'leg'} data-testid="leg">
          {legLabel(item.legFromPrev)}
          {over ? <Tag tone="bad">걷는 한도 넘음</Tag> : null}
        </div>
      )}
      <div className="tl-row">
        <time>
          {item.start}
          {item.end !== item.start ? <span>~{item.end}</span> : null}
        </time>
        <div className="tl-body">
          <button
            type="button"
            className="namebtn"
            disabled={!place}
            onClick={() =>
              place &&
              onOpen(place, date, prev ? fromPlace(placeOf(prev.placeId), prev.name, item.legFromPrev?.mode ?? 'car') : null)
            }
            aria-label={`${item.name} 자세히 보기`}
          >
            {item.name}
          </button>
          <div className="badges">
            {item.mine ? <Tag tone="info">내가 고른 곳</Tag> : null}
            {item.fixed ? <Tag tone="info">시간 고정</Tag> : null}
            {chosen ? <Tag tone="info">직접 고른 값</Tag> : null}
            <Tag tone={badge.tone}>{badge.label}</Tag>
            <span className="mv">{costLabel(place?.costPerPerson ?? null)}</span>
          </div>
          {canSwap ? (
            item.alternatives.length > 0 ? (
              <button type="button" className="altbtn" aria-expanded={altOpen} onClick={onToggleAlts} data-testid="alt-toggle">
                대안 {item.alternatives.length}곳
              </button>
            ) : (
              <p className="hint" data-testid="no-alts">
                바꿀 만한 대안이 없습니다.
              </p>
            )
          ) : null}
          {canSwap && altOpen ? (
            <ul className="alts" data-testid="alts">
              {item.alternatives.map((alt) => {
                const altPlace = placeOf(alt.placeId);
                const altBadge = verificationBadge(altPlace?.verification.status);
                return (
                  <li key={alt.placeId} className="alt" data-testid="alt" data-place={alt.placeId}>
                    <div className="alt-text">
                      <b>{alt.name}</b> <Tag tone={altBadge.tone}>{altBadge.label}</Tag>
                      <p>{alt.reason}</p>
                      <small data-testid="alt-delta">{deltaLabel(alt.delta)}</small>
                    </div>
                    <button type="button" className="btn small" onClick={() => onSwap(alt.placeId)} aria-label={`${alt.name} · 바꾸기`}>
                      바꾸기
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function StayTab(props: {
  places: Place[];
  stayId: string | null;
  onChoose: (stayId: string | null) => void;
  onOpen: (place: Place) => void;
}) {
  const { places, stayId, onChoose, onOpen } = props;
  const stays = places.filter((p) => p.category === 'stay');
  return (
    <>
      <p className="sumbox">숙소를 고르면 일정을 다시 짭니다. 바꿔 둔 대안은 그대로 둘 수 있으면 둡니다.</p>
      {stays.length === 0 ? <p className="hint">목록에 숙소가 없습니다.</p> : null}
      <div className="cards">
        {stays.map((s) => {
          const on = s.id === stayId;
          const badge = verificationBadge(s.verification.status);
          return (
            <article key={s.id} className={on ? 'scard on' : 'scard'} data-testid="stay" data-place={s.id}>
              <div className="badges">
                {s.tags.map((t) => (
                  <Tag key={t} tone="idle">
                    {t}
                  </Tag>
                ))}
                <Tag tone={badge.tone}>{badge.label}</Tag>
              </div>
              <h3>{s.name}</h3>
              <p>{s.address ?? '주소 모름'}</p>
              <p>숙박료: {costLabel(s.costPerPerson)}</p>
              {s.lat === null || s.lng === null ? <p>위치 값이 없어 숙소까지 이동 시간은 모릅니다.</p> : null}
              {s.elderNote ? <p>{s.elderNote}</p> : null}
              <div className="scard-actions">
                <button type="button" className="btn ghost" onClick={() => onOpen(s)}>
                  자세히
                </button>
                <button type="button" className={on ? 'btn primary' : 'btn'} aria-pressed={on} onClick={() => onChoose(on ? null : s.id)}>
                  {on ? '✓ 선택됨 · 풀기' : '이 숙소로'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <p className="hint">빈 방과 숙박료는 확인하지 않았습니다.</p>
    </>
  );
}

function CostTab(props: { places: Place[]; plan: Plan; budget: number | null; party: number | null; count: number }) {
  const { places, plan, budget, party, count } = props;
  const view = costView(plan, places);
  const total = plan.totals.costPerPerson;
  const line = budgetLine(total, budget, view.unknownCount, won);
  return (
    <>
      <div className="total">
        <span>{view.unknownCount > 0 ? '1인 경비 · 아는 값만 더했습니다' : '1인 예상 경비'}</span>
        <b data-testid="cost-total">{won(total)}</b>
        {party !== null && count > 1 ? (
          <span data-testid="cost-party">
            {count}명이면 {won(party)}
          </span>
        ) : null}
        {view.unknownCount > 0 ? <span data-testid="cost-unknown">값을 모르는 곳 {view.unknownCount}곳. 실제로는 더 듭니다.</span> : null}
      </div>
      {line === null ? (
        <p className="hint" data-testid="budget-line">
          예산을 넣지 않아 견주지 않았습니다.
        </p>
      ) : (
        <p className={line.over ? 'budget over' : 'budget'} data-testid="budget-line">
          {line.text}
        </p>
      )}
      {view.matchesPlan ? (
        <ul className="brows">
          {view.rows.map((row) => (
            <li key={row.category} className="brow" data-testid="cost-row">
              <span>{row.label}</span>
              <b>{row.known.length > 0 ? won(row.sum) : '값 모름'}</b>
              {row.known.length > 0 ? <small>{row.known.join(', ')}</small> : null}
              {row.unknown.length > 0 ? (
                <small data-testid="cost-row-unknown">
                  값 모름 {row.unknown.length}곳: {row.unknown.join(', ')}
                </small>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">종류별로 나눈 값이 합계와 맞지 않아 보여 주지 않습니다.</p>
      )}
      <p className="hint">경주까지 오가는 값과 주차료는 뺐습니다. 일정이나 숙소를 바꾸면 다시 계산합니다.</p>
    </>
  );
}
