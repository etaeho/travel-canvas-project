// SSE 쓰기(04의 3-1, 3-2절). 한 요청의 같은 응답으로 진행 알림과 결과를 흘려보낸다.

/** 15초마다 주석 줄을 보내 중간 장치가 연결을 끊지 않게 한다 */
export const KEEP_ALIVE_MS = 15_000;

export interface Writable {
  write(chunk: string): boolean;
}

export function sseWrite(stream: Writable, event: string, data: unknown): void {
  stream.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/** 주석 줄 하나 */
export function sseComment(stream: Writable, text: string): void {
  stream.write(`: ${text}\n\n`);
}
