import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { COPY, type Brief, type ProjectView, type ValidationStatus } from '@idea/shared';
import { generateBrief, getProject, saveBrief, type BriefBody } from '../api';
import { ErrorBox } from '../components/ErrorBox';
import '../print.css';

const VALIDATION_TEXT: Record<ValidationStatus, string> = {
  not_conducted: COPY.validationNotConducted,
  conducted: COPY.validationConducted,
};

const SCHEDULE_FORMAT_ERROR = '일정은 한 줄에 "1주차: 할 일"처럼 적어 주세요.';

type Draft = { problem: string; target: string; differentiation: string; scope: string; schedule: string };

const toDraft = (b: Brief): Draft => ({
  problem: b.problem,
  target: b.target,
  differentiation: b.differentiation,
  scope: b.scope.join('\n'),
  schedule: b.schedule.map(s => `${s.week}주차: ${s.task}`).join('\n'),
});

const lines = (text: string) => text.split('\n').map(l => l.trim()).filter(Boolean);

/** 편집 문구를 서버로 보낼 기획서 본문으로 바꾼다. 일정 줄 형식이 틀리면 null. */
function toBody(d: Draft): BriefBody | null {
  const schedule: BriefBody['schedule'] = [];
  for (const line of lines(d.schedule)) {
    const m = /^(\d+)\s*(?:주차)?\s*[:：]\s*(.+)$/.exec(line);
    if (!m) return null;
    schedule.push({ week: Number(m[1]), task: m[2].trim() });
  }
  return { problem: d.problem, target: d.target, differentiation: d.differentiation, scope: lines(d.scope), schedule };
}

export function BriefPage() {
  const { id = '' } = useParams();
  const [view, setView] = useState<ProjectView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => {
    setLoadError(null);
    getProject(id).then(setView).catch(setLoadError);
  };
  useEffect(load, [id]);

  if (loadError) return <ErrorBox error={loadError} onRetry={load} />;
  if (!view) return <p className="hint">불러오는 중…</p>;

  const brief = view.brief;

  async function create() {
    setBusy(true);
    setError(null);
    try {
      setView(await generateBrief(id));
    } catch (err) {
      setError(err);
    }
    setBusy(false);
  }

  if (!brief) {
    return (
      <section className="brief-empty">
        <h1>기획서</h1>
        {view.finalCandidateId ? (
          <>
            <p>고른 아이디어로 한 장 기획서 초안을 만들어요.</p>
            <ErrorBox error={error} />
            <button type="button" className="btn-primary" disabled={busy} onClick={create}>
              {busy ? '기획서 초안을 쓰고 있어요…' : '기획서 만들기'}
            </button>
          </>
        ) : (
          <p>
            아직 아이디어를 고르지 않았어요. <Link to={`/p/${id}/scoring`}>점수 매기러 가기</Link>
          </p>
        )}
      </section>
    );
  }

  const set = (key: keyof Draft, value: string) => setDraft(d => (d ? { ...d, [key]: value } : d));

  function startEdit() {
    setDraft(toDraft(brief!));
    setError(null);
    setFormError(null);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const body = toBody(draft!);
    if (!body) {
      setFormError(SCHEDULE_FORMAT_ERROR);
      return;
    }
    setFormError(null);
    setBusy(true);
    setError(null);
    try {
      setView(await saveBrief(id, body));
      setDraft(null);
    } catch (err) {
      setError(err);
    }
    setBusy(false);
  }

  return (
    <article className="brief">
      <h1>{brief.title}</h1>

      {draft ? (
        <form className="brief-edit no-print" onSubmit={save}>
          <label className="field">
            <span>문제</span>
            <textarea rows={3} value={draft.problem} onChange={e => set('problem', e.target.value)} />
          </label>
          <label className="field">
            <span>타깃</span>
            <textarea rows={2} value={draft.target} onChange={e => set('target', e.target.value)} />
          </label>
          <label className="field">
            <span>기존 서비스와의 차이</span>
            <textarea rows={3} value={draft.differentiation} onChange={e => set('differentiation', e.target.value)} />
          </label>
          <label className="field">
            <span>만들 기능 (한 줄에 하나)</span>
            <textarea rows={5} value={draft.scope} onChange={e => set('scope', e.target.value)} />
          </label>
          <label className="field">
            <span>일정 (한 줄에 "주차: 할 일")</span>
            <textarea rows={6} value={draft.schedule} onChange={e => set('schedule', e.target.value)} />
          </label>
          {formError && (
            <div className="error-box" role="alert">
              <p>{formError}</p>
            </div>
          )}
          <ErrorBox error={error} />
          <div className="actions">
            <button type="submit" className="btn-primary" disabled={busy}>
              저장
            </button>
            <button type="button" className="btn-plain" disabled={busy} onClick={() => setDraft(null)}>
              취소
            </button>
          </div>
        </form>
      ) : (
        <>
          <dl className="brief-sheet">
            <div>
              <dt>문제</dt>
              <dd>{brief.problem}</dd>
            </div>
            <div>
              <dt>타깃</dt>
              <dd>{brief.target}</dd>
            </div>
            <div>
              <dt>기존 서비스와의 차이</dt>
              <dd>{brief.differentiation}</dd>
            </div>
            <div>
              <dt>만들 기능 범위</dt>
              <dd>
                <ul>
                  {brief.scope.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </dd>
            </div>
            <div>
              <dt>일정</dt>
              <dd>
                <ol className="schedule">
                  {brief.schedule.map((s, i) => (
                    <li key={i}>
                      <span className="week">{s.week}주차</span>
                      <span>{s.task}</span>
                    </li>
                  ))}
                </ol>
              </dd>
            </div>
          </dl>
          <div className="actions no-print">
            <button type="button" className="btn-primary" onClick={() => window.print()}>
              PDF로 저장
            </button>
            <button type="button" className="btn-plain" onClick={startEdit}>
              수정
            </button>
          </div>
        </>
      )}

      <section className="evidence" aria-labelledby="evidence-title">
        <h2 id="evidence-title">근거</h2>
        {brief.evidence.competitors.length === 0 ? (
          <p className="hint">{COPY.noCompetitors}</p>
        ) : (
          <ul className="competitors">
            {brief.evidence.competitors.map(c => (
              <li key={c.url}>
                <a href={c.url} target="_blank" rel="noreferrer">
                  {c.name}
                </a>
                <span className="print-url"> ({c.url})</span>
                {c.summary && <p>{c.summary}</p>}
              </li>
            ))}
          </ul>
        )}
        {brief.evidence.validation ? (
          <Validation v={brief.evidence.validation} />
        ) : (
          <p className="validation">{VALIDATION_TEXT[brief.evidence.validationStatus]}</p>
        )}
      </section>
    </article>
  );
}

/** 수요 검증 결과. 응답 수와 항목별 수, 응답자 의견(최대 3개). */
function Validation({ v }: { v: NonNullable<Brief['evidence']['validation']> }) {
  return (
    <div className="validation-result">
      <p className="validation">실제 사용자 검증: 응답 {v.responses}명</p>
      <p className="validation-counts">겪어봤다 {v.experienced}명 · 쓰겠다 {v.yes}명 · 아마도 {v.maybe}명 · 안 쓰겠다 {v.no}명</p>
      {v.comments.length > 0 && (
        <ul className="validation-comments" aria-label="응답자 의견">
          {v.comments.map((c, i) => <li key={i}>{c}</li>)}
        </ul>
      )}
    </div>
  );
}
