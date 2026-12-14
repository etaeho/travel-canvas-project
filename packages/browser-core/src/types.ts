// 공유 패키지의 타입. 니디드 패키지에 기대지 않으려고 여기 새로 둔다(05의 7절 Y4).

/** 사이트가 막은 이유. lookup 패키지의 BlockReason과 같은 모양이다(워커 시험이 본다) */
export type BlockReason = 'http-status' | 'captcha' | 'login-wall' | 'rate-limit';

/** 시험용 저장 페이지 응답. 이것을 주면 실행기는 바깥 네트워크로 나가지 않는다 */
export interface RouteResponse {
  status: number;
  headers: Record<string, string>;
  body: string | Uint8Array;
}

/** 주소 → 저장 페이지 */
export type RouteTable = Readonly<Record<string, RouteResponse>>;

/** 문서 요청 하나의 사정. 속도 제한을 어디서 셀지 정하는 데 쓴다 */
export interface NavigationInfo {
  /** 이 문맥의 탭 자체가 옮겨 가는 요청인가(틀 안의 문서가 아니다) */
  mainFrame: boolean;
  /** 3xx로 넘겨진 요청이면 넘긴 주소. 처음 요청이면 null */
  redirectFrom: string | null;
}

/** 문서 요청마다 부른다. 3xx로 넘긴 곳마다 다시 부른다. false면 끊는다 */
export type NavigationGuard = (url: string, info?: NavigationInfo) => boolean | Promise<boolean>;
