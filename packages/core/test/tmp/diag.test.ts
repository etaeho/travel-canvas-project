import { it } from 'vitest';
import raw from '../../../../data/gyeongju/places.json';
import trip from '../../../../data/gyeongju/trip-2026-12-05.json';
import matrix from '../../../../data/gyeongju/drive-matrix.json';
import { planTrip, explainOrder, type Place, type Prefs, type TripRequest, type TravelTable } from '../../src/index';
declare const console: { log(...a: unknown[]): void };
const places = raw as unknown as Place[];
const T = matrix as unknown as TravelTable;
const R = trip.request as unknown as TripRequest;
const P = trip.prefs as unknown as Prefs;
function show(label: string, r: TripRequest, p: Prefs, table = true) {
  const plan = planTrip(r, p, places, table ? { travelTable: T } : {});
  console.log(`\n### ${label}`);
  plan.days.forEach((d, i) => { console.log(d.date + ': ' + d.items.map((x) => `${x.start} ${x.name}${x.legFromPrev ? `(${x.legFromPrev.mode}${x.legFromPrev.minutes})` : ''}${x.status !== 'ok' ? '[' + x.status + ']' : ''}`).join(' → ')); console.log('   ' + explainOrder(plan, i)); });
  for (const w of plan.warnings) console.log('  ! ' + w);
}
it('diag', () => {
  show('default', R, P);
  show('likes 유네스코', R, { ...P, likes: ['유네스코'] });
  show('likes 사찰', R, { ...P, likes: ['사찰'] });
  show('mood 한옥', R, { ...P, mood: ['한옥'] });
  show('must 불국사', { ...R, mustVisit: ['gj-bulguksa'] }, P);
  show('no elder', { ...R, party: { count: 5, withElder: false } }, P);
  show('3 days', { ...R, startDate: '2026-12-04', mustVisit: ['gj-bulguksa', 'gj-daereungwon', 'gj-donggung-wolji'] }, P);
  show('no car walk30', R, { ...P, hasCar: false, maxWalkMin: 30 });
  show('no stay, no leaveBy, 유네스코', { ...R, stayId: null, leaveBy: undefined }, { ...P, likes: ['유네스코'] });
  show('no stay, no leaveBy, no elder', { ...R, stayId: null, leaveBy: undefined, party: { count: 5, withElder: false } }, P);
  show('no stay no leaveBy must 불국사', { ...R, stayId: null, leaveBy: undefined, mustVisit: ['gj-bulguksa'] }, P);
  show('fixed before arrival', { ...R, fixed: [{ placeId: 'gj-yeongyang-sutbul-galbi', date: '2026-12-05', start: '12:00', end: '13:00' }] }, P);
  show('must donggung + bulguksa no stay', { ...R, stayId: null, leaveBy: undefined, mustVisit: ['gj-donggung-wolji', 'gj-bulguksa', 'gj-seokguram'] }, P);
});
