// 페이지 요소 타입. INSPECT_JS(page-scripts.ts)가 이 모양으로 준다.

/** 입력 칸 하나. 칸 종류(classifyField)를 판단하는 데 쓴다 */
export interface InputInfo {
  tag: string;
  type: string | null;
  role: string | null;
  name: string | null;
  id: string | null;
  placeholder: string | null;
  autocomplete: string | null;
  ariaLabel: string | null;
}

export interface FormInfo {
  role: string | null;
  action: string | null;
  method: string;
  inputs: InputInfo[];
}

/** 누를 수 있는 요소 하나. 서버 코드가 읽는다(AI의 자바스크립트 실행과 다르다) */
export interface ElementInfo extends InputInfo {
  /** 이 페이지에서 붙인 번호. 예: 'ref_3'. 목록에 없으면 null */
  ref: string | null;
  /** 보이는 글자. 200자까지 */
  text: string;
  /** value 속성(버튼 글자 등). 입력한 값은 읽지 않는다 */
  value: string | null;
  title: string | null;
  href: string | null;
  /** 요소 가운데 좌표 */
  x: number;
  y: number;
  form: FormInfo | null;
}
