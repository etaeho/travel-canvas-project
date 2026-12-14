// 막는 주소 규칙(04의 6-2절). 규칙은 이 파일 한 곳에만 둔다.
// 막는 목록 방식이다. 여러 사이트를 돌아야 해서 허용 목록으로 바꾸지 않는다(D6).
// 경로는 소문자로 바꾸고 퍼센트 인코딩을 푼 뒤에 본다. 검색어(?q=)와 # 뒤는 보지 않는다.

/** 경로 어디에 들어 있어도 막는 말. 길어서 다른 낱말과 헷갈릴 일이 적다 */
export const BLOCKED_PATH_SUBSTRINGS: readonly string[] = [
  'login', // 로그인. doLogin, member/login.do 등
  'log-in', // 로그인을 끊어 적은 것
  'log_in',
  'signin', // 로그인
  'sign-in',
  'sign_in',
  'signup', // 가입
  'sign-up',
  'sign_up',
  'register', // 가입
  'logout', // 로그아웃. 사용자 상태를 바꾸는 동작
  'payment', // 결제
  'checkout', // 결제
  'booking/confirm', // 예약 신청 확정
  'reserve/submit', // 예약 신청 보내기
  '로그인', // 한글 경로
  '회원가입',
  '결제',
];

/**
 * 경로 마디(영문·숫자 덩어리)가 이것으로 시작하면 막는 말.
 * 짧아서 경로 아무 데서나 찾으면 display, border 같은 말까지 막힌다.
 * 대신 마디 앞에서 시작하면 막는다(join → joint, pay → payments도 막힘).
 */
export const BLOCKED_PATH_TOKEN_PREFIXES: readonly string[] = [
  'join', // 가입
  'pay', // 결제
  'order', // 주문
];

/** 알려진 로그인 호스트. 이 호스트와 그 하위 호스트를 막는다 */
export const BLOCKED_HOSTS: readonly string[] = [
  'nid.naver.com', // 네이버 로그인
  'accounts.kakao.com', // 카카오 로그인
  'accounts.google.com', // 구글 로그인
];

/** 호스트 맨 앞 이름이 이것이면 로그인 호스트로 본다(login.example.test 등) */
export const BLOCKED_HOST_FIRST_LABELS: readonly string[] = [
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
