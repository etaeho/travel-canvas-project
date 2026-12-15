// 막는 주소 목록. 규칙은 이 파일 한 곳에만 둔다.
// 뜻별로 나눈다: 로그인, 가입, 로그아웃, 마지막 단계, 내부망(04의 3-3절).
// 웹 에이전트(워커)는 모두 막고, 웹 제어 MCP는 뜻에 따라 다르게 다룬다.
// 막는 목록 방식이다. 여러 사이트를 돌아야 해서 허용 목록으로 바꾸지 않는다(D6).
// 경로는 소문자로 바꾸고 퍼센트 인코딩을 푼 뒤에 본다. 검색어(?q=)와 # 뒤는 보지 않는다.

// ── 경로 어디에 들어 있어도 찾는 말. 길어서 다른 낱말과 헷갈릴 일이 적다 ──

/** 로그인 경로 */
export const LOGIN_PATH_SUBSTRINGS: readonly string[] = [
  'login', // doLogin, member/login.do 등
  'log-in', // 끊어 적은 것
  'log_in',
  'signin',
  'sign-in',
  'sign_in',
  '로그인', // 한글 경로
];

/** 가입 경로 */
export const SIGNUP_PATH_SUBSTRINGS: readonly string[] = [
  'signup',
  'sign-up',
  'sign_up',
  'register',
  '회원가입', // 한글 경로
];

/** 로그아웃 경로. 사용자 상태를 바꾸는 동작 */
export const LOGOUT_PATH_SUBSTRINGS: readonly string[] = ['logout'];

/** 마지막 단계 경로(결제, 예약 신청 확정). 짧은 마디를 빼고도 볼 수 있는 긴 말 */
export const FINAL_STEP_PATH_SUBSTRINGS: readonly string[] = [
  'payment', // 결제
  'checkout', // 결제
  'booking/confirm', // 예약 신청 확정
  'reserve/submit', // 예약 신청 보내기
  '결제', // 한글 경로
];

// ── 경로 마디(영문·숫자 덩어리)가 이것으로 시작하면 찾는 말 ──
// 짧아서 경로 아무 데서나 찾으면 display, border 같은 말까지 걸린다.
// 대신 마디 앞에서 시작하면 찾는다(join → joint, pay → payments도 걸림).

/** 가입 마디 */
export const SIGNUP_PATH_TOKEN_PREFIXES: readonly string[] = ['join'];

/** 마지막 단계 마디. 주문 내역(/orders)까지 걸리므로 폼 보내기·POST 요청에만 쓴다(strict 거짓) */
export const FINAL_STEP_PATH_TOKEN_PREFIXES: readonly string[] = [
  'pay', // 결제
  'order', // 주문
];

/**
 * GET이 아닌 요청(폼 보내기, fetch)에서만 더 보는 마디. 예약·후기·댓글·승인을 남기는 요청이다.
 * 보기만 하는 GET(/reviews, /books)은 막지 않으려고 GET에는 쓰지 않는다.
 * 여러 단계 폼의 중간(/reserve/step2)은 막지 않으려고, 이 마디가 경로의 끝이거나
 * 뒤에 FINAL_STEP_POST_TRAILING 마디나 숫자만 올 때 본다(/reservations, /review/new, /comments/12).
 * 워커의 막는 목록에는 넣지 않는다(워커는 GET이 아닌 요청을 모두 끊는다).
 */
export const FINAL_STEP_POST_TOKEN_PREFIXES: readonly string[] = [
  'reserv', // reserve, reservation
  'book', // booking, bookings
  'comment',
  'review',
  'reply',
  'approv', // approve, approval
  'confirm',
];

/** FINAL_STEP_POST_TOKEN_PREFIXES 뒤에 와도 마지막 단계로 보는 마디 */
export const FINAL_STEP_POST_TRAILING: readonly string[] = ['new', 'create', 'add', 'submit', 'save', 'write', 'post', 'insert', 'complete', 'done'];

/**
 * GET이 아닌 요청이면 경로 어디에 있어도 마지막 단계로 보는 마디.
 * graphql은 읽기와 쓰기를 한 주소로 받는다. 구분할 수 없어 GET이 아니면 모두 마지막 단계로 본다.
 */
export const FINAL_STEP_POST_ANYWHERE: readonly string[] = ['graphql'];

// ── 호스트 ──

/** 알려진 로그인 호스트. 이 호스트와 그 하위 호스트 */
export const LOGIN_HOSTS: readonly string[] = [
  'nid.naver.com', // 네이버 로그인
  'accounts.kakao.com', // 카카오 로그인
  'accounts.google.com', // 구글 로그인
];

/** 호스트 맨 앞 이름이 이것이면 로그인 호스트로 본다(login.example.test 등) */
export const LOGIN_HOST_FIRST_LABELS: readonly string[] = [
  'login', // 로그인 전용 호스트
  'logins',
  'signin',
  'auth', // 인증 전용 호스트
  'accounts', // 계정 전용 호스트
];

/** 내부망 이름. 이것과 같거나 '.'+이것으로 끝나면 내부망으로 본다 */
export const INTERNAL_HOST_SUFFIXES: readonly string[] = [
  'localhost', // 자기 자신
  'local', // 같은 망 안의 기기 이름
  'internal', // 내부용 이름
  'lan', // 집·사무실 망
  'home.arpa', // 집 망
];

/** 허용하는 스킴. 나머지(file, data, javascript, chrome, about 등)는 모두 막는다 */
export const ALLOWED_SCHEMES: readonly string[] = ['http:', 'https:'];

// ── 워커가 쓰던 합친 이름. 워커는 나눈 것을 모두 막는다 ──

/** 경로 어디에 들어 있어도 막는 말(로그인·가입·로그아웃·마지막 단계를 합침) */
export const BLOCKED_PATH_SUBSTRINGS: readonly string[] = [
  ...LOGIN_PATH_SUBSTRINGS,
  ...SIGNUP_PATH_SUBSTRINGS,
  ...LOGOUT_PATH_SUBSTRINGS,
  ...FINAL_STEP_PATH_SUBSTRINGS,
];

/** 마디 앞에서 찾으면 막는 말(가입·마지막 단계를 합침) */
export const BLOCKED_PATH_TOKEN_PREFIXES: readonly string[] = [
  ...SIGNUP_PATH_TOKEN_PREFIXES,
  ...FINAL_STEP_PATH_TOKEN_PREFIXES,
];

/** 막는 로그인 호스트 */
export const BLOCKED_HOSTS: readonly string[] = LOGIN_HOSTS;

/** 맨 앞 이름으로 막는 로그인 호스트 */
export const BLOCKED_HOST_FIRST_LABELS: readonly string[] = LOGIN_HOST_FIRST_LABELS;
