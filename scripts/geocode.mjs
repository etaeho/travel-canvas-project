// Runs inside GitHub Actions. Reads the keys from the environment and never prints them. (run 10)
// Looks up coordinates for every place with Kakao and Google, measures a few routes, and writes one result file.
import fs from 'node:fs';

const KAKAO_RAW = process.env.KAKAO_REST_API_KEY || '';
// Tolerate a pasted "KakaoAK " prefix or stray spaces. Only the shape of the key is reported, never the key.
const KAKAO = KAKAO_RAW.trim().replace(/^KakaoAK\s+/i, '').trim();
const kakaoShape = { length: KAKAO.length, rawLength: KAKAO_RAW.length, hadPrefix: /^\s*KakaoAK\s+/i.test(KAKAO_RAW), hadSpaces: KAKAO_RAW !== KAKAO_RAW.trim(), hexOnly: /^[0-9a-f]+$/i.test(KAKAO) };
const GOOGLE = process.env.GOOGLE_MAPS_API_KEY || '';
const CENTER = { lat: 35.8562, lng: 129.2247 }; // Gyeongju city hall area, used only to bias searches
const places = JSON.parse(fs.readFileSync('data/gyeongju/places.json', 'utf8'));

async function call(url, opt) {
  try {
    const r = await fetch(url, opt);
    const text = await r.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, body, text: body ? undefined : text.slice(0, 200) };
  } catch (e) {
    return { status: 0, error: String(e && e.message).slice(0, 200) };
  }
}
const kakaoHeaders = { Authorization: `KakaoAK ${KAKAO}` };
const meters = (a, b) => {
  if (!a || !b) return null;
  const R = 6371000, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
};
const errOf = (r) => (r.status === 200 ? null : { status: r.status, message: (r.body && (r.body.message || r.body.msg || (r.body.error && r.body.error.message))) || r.text || r.error || null });

async function kakaoAddress(q) {
  const r = await call(`https://dapi.kakao.com/v2/local/search/address.json?size=1&query=${encodeURIComponent(q)}`, { headers: kakaoHeaders });
  const d = r.body && r.body.documents && r.body.documents[0];
  return d ? { lat: +d.y, lng: +d.x, label: d.address_name } : { none: true, error: errOf(r) };
}
async function kakaoKeyword(q) {
  const r = await call(`https://dapi.kakao.com/v2/local/search/keyword.json?size=1&x=${CENTER.lng}&y=${CENTER.lat}&radius=20000&query=${encodeURIComponent(q)}`, { headers: kakaoHeaders });
  const d = r.body && r.body.documents && r.body.documents[0];
  return d ? { lat: +d.y, lng: +d.x, name: d.place_name, address: d.road_address_name || d.address_name, category: d.category_name } : { none: true, error: errOf(r) };
}
async function googleText(q) {
  const r = await call('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': GOOGLE, 'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location,places.businessStatus,places.regularOpeningHours.weekdayDescriptions' },
    body: JSON.stringify({ textQuery: q, languageCode: 'ko', regionCode: 'KR', maxResultCount: 1, locationBias: { circle: { center: { latitude: CENTER.lat, longitude: CENTER.lng }, radius: 30000 } } }),
  });
  const d = r.body && r.body.places && r.body.places[0];
  return d ? { lat: d.location.latitude, lng: d.location.longitude, name: d.displayName && d.displayName.text, address: d.formattedAddress, businessStatus: d.businessStatus || null, hours: (d.regularOpeningHours && d.regularOpeningHours.weekdayDescriptions) || null } : { none: true, error: errOf(r) };
}
async function kakaoDrive(a, b) {
  const r = await call(`https://apis-navi.kakaomobility.com/v1/directions?origin=${a.lng},${a.lat}&destination=${b.lng},${b.lat}`, { headers: kakaoHeaders });
  const s = r.body && r.body.routes && r.body.routes[0] && r.body.routes[0].summary;
  return s ? { minutes: Math.round(s.duration / 60), meters: s.distance } : { none: true, error: errOf(r) || { status: r.status, message: r.body && r.body.routes && r.body.routes[0] && r.body.routes[0].result_msg } };
}
async function googleRoute(a, b, mode) {
  const r = await call('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': GOOGLE, 'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters' },
    body: JSON.stringify({ origin: { location: { latLng: { latitude: a.lat, longitude: a.lng } } }, destination: { location: { latLng: { latitude: b.lat, longitude: b.lng } } }, travelMode: mode, languageCode: 'ko' }),
  });
  const d = r.body && r.body.routes && r.body.routes[0];
  return d ? { minutes: Math.round(parseInt(d.duration, 10) / 60), meters: d.distanceMeters } : { none: true, error: errOf(r) || { status: r.status, message: 'no route returned' } };
}

const out = { ranAt: new Date().toISOString(), keys: { kakao: KAKAO.length > 0, google: GOOGLE.length > 0 }, kakaoShape, places: [], routes: [] };
const best = {};
for (const p of places) {
  const addr = p.address ? p.address.replace(/\s*\(.*?\)/g, '') : null;
  const row = { id: p.id, name: p.name, address: p.address, existing: p.lat == null ? null : { lat: p.lat, lng: p.lng } };
  row.kakaoAddress = addr ? await kakaoAddress(addr) : { none: true, error: null };
  row.kakaoKeyword = await kakaoKeyword(`경주 ${p.name}`);
  // Ask Google only for places that still have no coordinates. The daily quota is small.
  row.google = p.lat == null ? await googleText(`경주 ${p.name}${addr ? ' ' + addr : ''}`) : { none: true, skipped: '이미 좌표가 있다' };
  const k = row.kakaoAddress.none ? (row.kakaoKeyword.none ? null : row.kakaoKeyword) : row.kakaoAddress;
  const g = row.google.none ? null : row.google;
  row.gapKakaoGoogleMeters = meters(k, g);
  row.gapKakaoAddressKeywordMeters = meters(row.kakaoAddress.none ? null : row.kakaoAddress, row.kakaoKeyword.none ? null : row.kakaoKeyword);
  row.gapExistingKakaoMeters = meters(row.existing, k);
  best[p.id] = k || g || row.existing;
  out.places.push(row);
}

const origin = await kakaoAddress('대전 중구 대흥동');
const originG = origin.none ? await googleText('대전광역시 중구 대흥동') : { none: true, skipped: '카카오 값이 있다' };
const O = origin.none ? (originG.none ? null : originG) : origin;
out.origin = { kakao: origin, google: originG };
const legs = [
  ['대전 대흥동', O, '영양숯불갈비', best['gj-yeongyang-sutbul-galbi']],
  ['첨성대', best['gj-cheomseongdae'], '영양숯불갈비', best['gj-yeongyang-sutbul-galbi']],
  ['대릉원·천마총', best['gj-daereungwon'], '첨성대', best['gj-cheomseongdae']],
  ['불국사', best['gj-bulguksa'], '석굴암', best['gj-seokguram']],
  ['영양숯불갈비', best['gj-yeongyang-sutbul-galbi'], '동궁과 월지', best['gj-donggung-wolji']],
  ['동궁과 월지', best['gj-donggung-wolji'], '불국사', best['gj-bulguksa']],
];
for (const [fromName, a, toName, b] of legs) {
  if (!a || !b) { out.routes.push({ from: fromName, to: toName, skipped: '좌표 없음' }); continue; }
  out.routes.push({ from: fromName, to: toName, straightMeters: meters(a, b), kakaoDrive: await kakaoDrive(a, b), googleDrive: await googleRoute(a, b, 'DRIVE'), googleWalk: await googleRoute(a, b, 'WALK') });
}
// Driving time between every pair of places, one direction each, from Kakao Mobility.
const withXY = places.filter((p) => p.lat != null && p.lng != null && !p.tags.includes('폐업 표시'));
const matrix = { fetchedAt: new Date().toISOString(), source: 'kakao-mobility', note: '한 방향만 쟀다. 반대 방향도 같은 값으로 쓴다.', minutes: {}, meters: {}, failed: [], fromOrigin: {} };
// Try one pair first. If Kakao refuses, stop instead of sending hundreds of failing calls.
const probe = withXY.length > 1 ? await kakaoDrive(withXY[0], withXY[1]) : { none: true };
if (probe.none) matrix.failed.push({ key: 'probe', error: probe.error });
else for (let i = 0; i < withXY.length; i++) for (let k = i + 1; k < withXY.length; k++) {
  const r = await kakaoDrive(withXY[i], withXY[k]); const key = withXY[i].id + '|' + withXY[k].id;
  if (r.none) matrix.failed.push({ key, error: r.error }); else { matrix.minutes[key] = r.minutes; matrix.meters[key] = r.meters; }
}
if (O) for (const p of withXY) { const r = await kakaoDrive(O, p); if (!r.none) matrix.fromOrigin[p.id] = { minutes: r.minutes, meters: r.meters }; }
matrix.origin = O ? { name: '대전 대흥동', lat: O.lat, lng: O.lng } : null;
fs.writeFileSync('data/gyeongju/drive-matrix.json', JSON.stringify(matrix, null, 1) + '\n');
console.log('matrix pairs', Object.keys(matrix.minutes).length, 'failed', matrix.failed.length);
fs.writeFileSync('data/gyeongju/geocode-result.json', JSON.stringify(out, null, 2) + '\n');
console.log('places', out.places.length, 'routes', out.routes.length, 'keys', JSON.stringify(out.keys));
