import { useEffect, useRef, type ReactNode } from 'react';
import type { ProjectView } from '@idea/shared';

/**
 * 지워지는 것이 있을 때 화면 안에서 한 번 더 묻는다(브라우저 확인 창 대신).
 * 누른 버튼에서 떨어진 곳에 나타날 수 있으므로, 열리면 상자로 포커스를 옮겨 화면에 보이게 한다.
 */
export function ConfirmBox(props: { label: string; confirmText: string; onConfirm: () => void; onCancel: () => void; field?: ReactNode; children: ReactNode }) {
  const { label, confirmText, onConfirm, onCancel, field, children } = props;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} className="tile confirm" role="group" aria-label={label} tabIndex={-1}>
      <p>{children}</p>
      {field}
      <div className="actions-row">
        <button type="button" className="btn btn-soft btn-small" onClick={onCancel}>취소</button>
        <button type="button" className="btn btn-primary btn-small" onClick={onConfirm}>{confirmText}</button>
      </div>
    </div>
  );
}

/** 후보를 새로 받으면 사라지는 것. 후보 화면과 질문 화면에서 같은 문구를 쓴다. */
export function RegenerateWarning({ view }: { view: ProjectView }) {
  const picked = new Set(view.candidates.filter(c => c.interested).map(c => c.id));
  const respondents = view.survey?.candidateIds.every(id => picked.has(id)) ? 0 : (view.survey?.respondents ?? 0);
  const hasBrief = view.brief !== null && !picked.has(view.finalCandidateId ?? '');
  return (
    <>
      {picked.size > 0
        ? `고른 후보 ${picked.size}개와 조사 결과는 그대로 두고, 나머지만 새 후보로 바꿔요.`
        : '지금 후보가 모두 새 후보로 바뀌어요. 남기고 싶은 후보는 먼저 골라 두세요.'}
      {respondents > 0 && <> 모은 응답 {respondents}명도 함께 사라져요.</>}
      {hasBrief && <> 만들어 둔 기획서는 "이전 기획서"로 옮겨져요.</>}
    </>
  );
}
