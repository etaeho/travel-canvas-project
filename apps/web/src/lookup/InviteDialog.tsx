// 초대 암호 묻기(03의 S7). 처음 한 번만 묻는다. 맞으면 이 브라우저에 기억한다.
// 장소 시트가 이미 모달 창이라 창을 하나 더 띄우지 않고 그 안에 묻는다.
import { useId, useState } from 'react';

export function InviteDialog(props: { error: string | null; onSubmit: (invite: string) => void; onCancel: () => void }) {
  const { error, onSubmit, onCancel } = props;
  const [text, setText] = useState('');
  const id = useId();
  return (
    <form
      className="lk-invite"
      data-testid="invite"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onSubmit(text.trim());
      }}
    >
      <label htmlFor={id}>초대 암호를 넣어 주세요</label>
      <input
        id={id}
        type="password"
        autoComplete="off"
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-invalid={error ? true : undefined}
      />
      {error ? (
        <p className="lk-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="lk-row">
        <button type="submit" className="btn primary small" disabled={!text.trim()}>
          확인
        </button>
        <button type="button" className="btn ghost small" onClick={onCancel}>
          그만두기
        </button>
      </div>
    </form>
  );
}
