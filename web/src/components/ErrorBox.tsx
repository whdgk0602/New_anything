import { Link } from 'react-router-dom';
import { ApiFailure } from '../api';

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const message = error instanceof ApiFailure ? error.message : '알 수 없는 오류가 발생했어요.';
  const notFound = error instanceof ApiFailure && error.status === 404;
  return (
    <div className="error-box" role="alert">
      <p>{message}</p>
      {notFound && <Link to="/">새로 시작하기</Link>}
      {!notFound && onRetry && (
        <button type="button" className="btn-plain" onClick={onRetry}>
          다시 시도
        </button>
      )}
    </div>
  );
}
