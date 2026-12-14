// Claude 요청 만들기 시험. 진짜 API는 부르지 않는다.
import { describe, expect, it } from 'vitest';
import { BETA_HEADERS, MAX_TOKENS, MODEL, buildRequest } from '../../src/claude/config';
import type { ToolDefinition, TurnInput } from '../../src/claude/client';

const reportTool: ToolDefinition = {
  name: 'report_findings',
  description: '시험용',
  input_schema: { type: 'object', properties: {} },
};

const input: TurnInput = {
  system: '시스템 지시',
  messages: [{ role: 'user', content: '첨성대를 알아봐 주세요' }],
  tools: [reportTool],
};

describe('buildRequest', () => {
  it('① 모델, 생각하기, 노력 수준, 브라우저 도구와 report_findings를 담는다', () => {
    const req = buildRequest(input);
    expect(MODEL).toBe('claude-opus-5-5');
    expect(req.model).toBe('claude-opus-5-5');
    expect(req.thinking).toEqual({ type: 'adaptive' });
    expect(req.output_config).toEqual({ effort: 'medium' });
    expect(req.max_tokens).toBe(MAX_TOKENS);
    expect(MAX_TOKENS).toBe(16000);
    expect(req.tools).toContainEqual({ type: 'browser_toolset_20260801' });
    expect(req.tools).toContainEqual(reportTool);
    expect(req.system).toBe('시스템 지시');
    expect(req.messages).toEqual(input.messages);
    // 서버 쪽 대체 모델
    expect(req.fallbacks).toBe('default');
    expect(BETA_HEADERS).toEqual(['server-side-fallback-2026-07-01']);
  });

  it('② 꺼 둔 구성원을 켜는 설정이 없다', () => {
    const req = buildRequest(input);
    const browser = req.tools.find((t) => 'type' in t && t.type === 'browser_toolset_20260801');
    expect(browser).toEqual({ type: 'browser_toolset_20260801' });
    const json = JSON.stringify(req);
    for (const member of ['javascript_exec', 'file_upload', 'read_console', 'read_network']) {
      expect(json).not.toContain(member);
    }
    expect(json).not.toContain('"enabled":true');
  });

  it('받은 입력을 고치지 않는다', () => {
    const copy = structuredClone(input);
    buildRequest(input);
    expect(input).toEqual(copy);
  });
});
