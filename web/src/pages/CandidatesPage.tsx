import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { ProjectView } from '@idea/shared';
import { generateCandidates, getProject, runResearch, setInterested } from '../api';
import { Empty } from '../components/Empty';
import { ErrorBox } from '../components/ErrorBox';
import { Spinner, Working } from '../components/Working';

type Busy = null | 'research' | 'regenerate';

export function CandidatesPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [view, setView] = useState<ProjectView | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });

  const load = () => {
    setLoadError(null);
    getProject(id).then(setView).catch(setLoadError);
  };
  useEffect(load, [id]);

  if (loadError) return <ErrorBox error={loadError} onRetry={load} />;
  if (!view) return <p className="sub">불러오는 중…</p>;

  const selected = view.candidates.filter(c => c.interested).length;
  const respondents = view.survey?.respondents ?? 0;
  const canResearch = selected >= 3 && selected <= 5;

  async function toggle(candidateId: string, interested: boolean) {
    setError(null);
    try {
      setView(await setInterested(candidateId, interested));
    } catch (err) {
      setError(err);
    }
  }

  async function research() {
    const total = view!.candidates.filter(c => c.interested && c.research === null).length;
    setProgress({ done: 0, total });
    setBusy('research');
    setError(null);
    try {
      // 서버는 요청 한 번에 후보 하나만 조사한다. 남은 후보가 없을 때까지 부르며 진행 상황을 보여준다.
      for (let remaining = total; remaining > 0; ) {
        ({ remaining } = await runResearch(id));
        setProgress({ done: total - remaining, total });
      }
      if (total === 0) await runResearch(id); // 이미 다 조사했으면 단계만 넘긴다
      navigate(`/p/${id}/research`);
    } catch (err) {
      setError(err);
      setBusy(null);
    }
  }

  async function regenerate() {
    setConfirming(false);
    setBusy('regenerate');
    setError(null);
    try {
      setView(await generateCandidates(id));
    } catch (err) {
      setError(err);
    }
    setBusy(null);
  }

  const regenerateButton = (
    <button type="button" className="btn btn-soft btn-small on-bg" disabled={busy !== null || confirming} onClick={() => setConfirming(true)}>
      {busy === 'regenerate' ? <Spinner /> : <RefreshIcon />}
      {busy === 'regenerate' ? 'AI가 후보를 만들고 있어요…' : '후보 다시 받기'}
    </button>
  );

  return (
    <section className="stack">
      <div className="page-head-row">
        <div className="page-head">
          <h1>후보 고르기</h1>
          {view.candidates.length > 0 && (
            <p className="sub">끌리는 후보를 3~5개 표시하면, 실제 웹에서 비슷한 서비스를 찾아 드려요.</p>
          )}
        </div>
        {view.candidates.length > 0 && regenerateButton}
      </div>

      {confirming && (
        // 브라우저 확인 창 대신 화면 안에서 묻는다. 무엇이 사라지는지 구체적으로 알려준다.
        <div className="tile confirm" role="group" aria-label="후보 다시 받기 확인">
          <p>
            지금 후보와 고른 표시, 조사 결과가 모두 새 후보로 바뀌어요.
            {respondents > 0 && <> 모은 응답 {respondents}명도 함께 사라져요.</>}
          </p>
          <div className="actions-row">
            <button type="button" className="btn btn-soft btn-small" onClick={() => setConfirming(false)}>취소</button>
            <button type="button" className="btn btn-primary btn-small" onClick={regenerate}>새 후보 받기</button>
          </div>
        </div>
      )}

      {view.candidates.length === 0 ? (
        <Empty message="아직 후보가 없어요.">
          <Link className="btn btn-primary btn-small" to={`/p/${id}/profile`}>질문에 답하러 가기</Link>
        </Empty>
      ) : (
        <>
          <ul className="choices">
            {view.candidates.map(c => (
              <li key={c.id} className="choice">
                <input
                  type="checkbox"
                  id={`pick-${c.id}`}
                  checked={c.interested}
                  disabled={busy !== null}
                  aria-labelledby={`title-${c.id}`}
                  onChange={e => toggle(c.id, e.target.checked)}
                />
                <label htmlFor={`pick-${c.id}`} className="choice-in">
                  <span className="choice-text">
                    <span id={`title-${c.id}`} className="choice-name">{c.title}</span>
                    <span className="choice-detail">
                      <span className="key">해결할 문제</span>
                      <span>{c.problem}</span>
                      <span className="key">쓸 사람</span>
                      <span>{c.target}</span>
                    </span>
                  </span>
                  <span className="tick" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 16 16">
                      <path d="M3 8.6l3.4 3.4L13 5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <ErrorBox error={error} />
          {busy !== null && <Working />}
          <div className="dock">
            <p className="num status" role="status">
              {selected}개 선택 (3~5개)
            </p>
            <button type="button" className="btn btn-primary btn-wrap" disabled={!canResearch || busy !== null} onClick={research}>
              {busy === 'research' && <Spinner />}
              {busy === 'research' ? `실제 웹에서 비슷한 서비스를 찾고 있어요… (${progress.done}/${progress.total})` : '비슷한 서비스 찾기'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function RefreshIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true">
      <path d="M15 9a6 6 0 1 1-1.8-4.3M15 2.5v3.2h-3.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
