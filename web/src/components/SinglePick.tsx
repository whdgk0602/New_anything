import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ProjectView } from '@idea/shared';
import { chooseFinal, generateBrief } from '../api';
import { ErrorBox } from './ErrorBox';
import { Spinner, Working } from './Working';

/** 고른 후보가 하나면 비교할 것이 없다. 점수를 건너뛰고 바로 기획서를 만든다. */
export function SinglePick({ view, disabled = false }: { view: ProjectView; disabled?: boolean }) {
  const navigate = useNavigate();
  const only = view.candidates.find(c => c.interested)!;
  const [reason, setReason] = useState(view.decision?.reason ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const made = view.brief !== null && view.finalCandidateId === only.id;

  async function make() {
    setBusy(true);
    setError(null);
    try {
      await chooseFinal(view.id, only.id, reason.trim());
      await generateBrief(view.id);
      navigate(`/p/${view.id}/brief`);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <section className="tile form-tile" aria-label="기획서 만들기">
      <p>고른 후보가 하나라 점수로 비교하지 않아도 돼요. <Link to={`/p/${view.id}/candidates`}>후보를 더 고르면</Link> 점수로 비교할 수 있어요.</p>
      <label className="field">
        <span>고른 이유를 한 줄로 남겨 주세요 (선택)</span>
        <input type="text" className="input" maxLength={200} value={reason} disabled={busy} onChange={e => setReason(e.target.value)} />
      </label>
      <ErrorBox error={error} />
      {busy && <Working />}
      {made && <Link className="btn btn-primary btn-wide btn-lg" to={`/p/${view.id}/brief`}>만들어 둔 기획서 보기</Link>}
      <button type="button" className={`btn btn-wide btn-lg ${made ? 'btn-soft' : 'btn-primary'}`} disabled={busy || disabled} onClick={make}>
        {busy && <Spinner />}
        {busy ? '기획서 초안을 쓰고 있어요…' : made ? '새 초안 만들기' : '이 아이디어로 기획서 만들기'}
      </button>
      {made && <p className="small sub">새 초안을 만들어도 지금 기획서는 "이전 기획서"에 남아요.</p>}
    </section>
  );
}
