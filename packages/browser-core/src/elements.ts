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
  /** 칸에 붙은 라벨 글(label 요소, aria-labelledby). 200자까지. 칸 종류 판단에 쓴다 */
  label?: string | null;
  /** maxlength 속성. 없으면 null. 네 칸으로 나눈 카드 번호를 찾는 데 쓴다 */
  maxLength?: number | null;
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
  /**
   * 버튼 글자로 쓰는 value 속성. button과 input의 submit·button·image·reset에서만 준다.
   * 입력 칸의 value는 속성도 값도 읽지 않는다(05의 4-6절). 비밀 칸 값이 페이지 밖으로 나오지 않게 한다.
   */
  value: string | null;
  /** 꺼진 요소(disabled, aria-disabled=true) */
  disabled?: boolean;
  title: string | null;
  href: string | null;
  /** 요소 가운데 좌표 */
  x: number;
  y: number;
  form: FormInfo | null;
}
