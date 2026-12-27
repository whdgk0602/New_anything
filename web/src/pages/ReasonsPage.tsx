import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { ChosenReason, ProjectView } from '@idea/shared';
import { generateCandidates, getProject } from '../api';
import { ConfirmBox, RegenerateWarning } from '../components/ConfirmBox';
import { Empty } from '../components/Empty';
import { ErrorBox } from '../components/ErrorBox';
import { Spinner, Working } from '../components/Working';

const MAX = 3;

/** 불편이 계속되는 이유를 고른다. 후보는 적은 불편이 아니라 여기서 고른 이유에서 나온다. */
export function ReasonsPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [view, setView] = useState<ProjectView | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const [picked, setPicked] = useState<ChosenReason[]>([]);
  /** 답변마다 직접 적은 이유 */
  const [own, setOwn] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  /** 새 후보로 바꿀지 묻는 중이면 그때 쓸 이유 */
  const [confirming, setConfirming] = useState<ChosenReason[] | null>(null);

  const load = () => {
    setLoadError(null);
    getProject(id)
      .then(p => {
        const chosen = p.reasons?.chosen ?? [];
        const isOption = (c: ChosenReason) => !!p.reasons?.items.some(i => i.answer === c.answer && i.options.includes(c.reason));
        setView(p);
        setPicked(chosen.filter(isOption));
        setOwn(Object.fromEntries(chosen.filter(c => !isOption(c)).map(c => [c.answer, c.reason])));
      })
      .catch(setLoadError);
  };
  useEffect(load, [id]);

  if (loadError) return <ErrorBox error={loadError} onRetry={load} />;
  if (!view) return <p className="sub">불러오는 중…</p>;
  if (!view.reasons) {
    return (
      <section className="stack">
        <h1>진짜 이유 고르기</h1>
        <Empty message="먼저 질문에 답해 주세요.">
          <Link className="btn btn-primary btn-small" to={`/p/${id}/profile`}>질문에 답하러 가기</Link>
        </Empty>
      </section>
    );
  }

  const written = view.reasons.items.flatMap(i => (own[i.answer]?.trim() ? [{ answer: i.answer, reason: own[i.answer].trim() }] : []));
  const chosen = [...picked, ...written];
  const has = (answer: string, reason: string) => picked.some(p => p.answer === answer && p.reason === reason);
  const toggle = (answer: string, reason: string) =>
    setPicked(ps => (has(answer, reason) ? ps.filter(p => !(p.answer === answer && p.reason === reason)) : [...ps, { answer, reason }]));

  function submit(reasons: ChosenReason[]) {
    if (view!.candidates.length > 0) setConfirming(reasons);
    else void send(reasons);
  }

  async function send(reasons: ChosenReason[]) {
    setConfirming(null);
    setBusy(true);
    setError(null);
    try {
      await generateCandidates(id, reasons);
      navigate(`/p/${id}/candidates`);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  const locked = busy || confirming !== null;
  return (
    <section className="stack narrow">
      <div className="page-head">
        <h1>왜 계속 불편할까요?</h1>
        <p className="sub">AI가 짐작한 이유예요. 내 이야기와 맞는 것을 {MAX}개까지 고르거나 직접 적어 주세요. 고른 이유에서 후보가 나와요.</p>
      </div>

      {view.reasons.items.map((item, n) => (
        <fieldset key={item.answer} className="tile reason-item">
          <legend className="h2">{item.answer}</legend>
          {item.options.map(reason => (
            <label key={reason} className="reason">
              <input
                type="checkbox"
                checked={has(item.answer, reason)}
                disabled={locked || (!has(item.answer, reason) && chosen.length >= MAX)}
                onChange={() => toggle(item.answer, reason)}
              />
              <span>{reason}</span>
            </label>
          ))}
          <label className="field">
            <span className="sub small">직접 적기</span>
            <input
              type="text"
              className="input"
              maxLength={100}
              aria-label={`${n + 1}번 답변의 이유 직접 적기`}
              value={own[item.answer] ?? ''}
              disabled={locked || (!own[item.answer] && chosen.length >= MAX)}
              onChange={e => setOwn({ ...own, [item.answer]: e.target.value })}
            />
          </label>
        </fieldset>
      ))}

      <ErrorBox error={error} />
      {busy && <Working />}
      {confirming && (
        <ConfirmBox label="후보 다시 받기 확인" confirmText="새 후보 받기" onConfirm={() => send(confirming)} onCancel={() => setConfirming(null)}>
          <RegenerateWarning respondents={view.survey?.respondents ?? 0} hasBrief={view.brief !== null} />
        </ConfirmBox>
      )}
      <div className="actions-center">
        <p className="num status" role="status">{chosen.length}개 선택 (최대 {MAX}개)</p>
        <button type="button" className="btn btn-primary btn-wide btn-lg" disabled={locked || chosen.length === 0} onClick={() => submit(chosen)}>
          {busy && <Spinner />}
          {busy ? 'AI가 후보를 만들고 있어요…' : '후보 받기'}
        </button>
        <button type="button" className="btn-link small" disabled={locked} onClick={() => submit([])}>맞는 이유가 없어요. 고르지 않고 후보 받기</button>
      </div>
    </section>
  );
}
