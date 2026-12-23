import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiFailure } from '../api';

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const message = error instanceof ApiFailure ? error.message : '알 수 없는 오류가 발생했어요.';
  const notFound = error instanceof ApiFailure && error.status === 404;
  let action: ReactNode = null;
  if (notFound) action = <Link to="/" className="btn btn-soft btn-small on-bg">새로 시작하기</Link>;
  else if (onRetry) action = <button type="button" className="btn btn-soft btn-small on-bg" onClick={onRetry}>다시 시도</button>;
  return <Notice message={message} action={action} />;
}

/** 오류 문구 상자. 서버 오류와 화면에서 막은 입력 오류가 같은 모양을 쓴다. */
export function Notice({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div className="notice notice-error" role="alert">
      <p><strong>{message}</strong></p>
      {action}
    </div>
  );
}
