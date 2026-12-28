import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link, useParams } from 'react-router-dom';
import { COPY, CRITERIA, DEMAND_LABEL, REFINE_KINDS, type Brief, type Decision, type PastBrief, type ProjectView, type Refinement, type ValidationStatus } from '@idea/shared';
import { generateBrief, getPastBriefs, getProject, saveBrief, type BriefBody } from '../api';
import { Empty } from '../components/Empty';
import { Journey } from '../components/Journey';
import { ErrorBox, Notice } from '../components/ErrorBox';
import { Spinner, Working } from '../components/Working';
import { fitToPaper, type PaperFit } from '../paper';

const VALIDATION_TEXT: Record<ValidationStatus, string> = {
  not_conducted: COPY.validationNotConducted,
  conducted: COPY.validationConducted,
};

/** 줄 수나 한 줄의 글자가 이보다 많으면 기능과 일정이 가로 전체를 두 칸으로 쓴다. 한 장에 들어가기 쉬워진다. */
const LONG_SCHEDULE = 10;
const LONG_TASK = 24;

const OVERFLOW_NOTICE = '내용이 길어서 A4 한 장을 넘어요. 지금 저장하면 다음 장으로 이어져요. 한 장에 맞추려면 "수정"에서 내용을 줄여 주세요.';

const RISK_FORMAT_ERROR = '위험과 대비는 한 줄에 "위험 → 대비"처럼 적어 주세요.';
const SCHEDULE_FORMAT_ERROR = '일정은 한 줄에 "1주차: 할 일"처럼 적어 주세요.';

type Draft = { problem: string; target: string; differentiation: string; scope: string; schedule: string; later: string; risks: string; reason: string };

const toDraft = (b: Brief, reason: string): Draft => ({
  problem: b.problem,
  target: b.target,
  differentiation: b.differentiation,
  scope: b.scope.join('\n'),
  schedule: b.schedule.map(s => `${s.week}주차: ${s.task}`).join('\n'),
  later: (b.later ?? []).join('\n'),
  risks: (b.risks ?? []).map(r => `${r.risk} → ${r.plan}`).join('\n'),
  reason,
});

const lines = (text: string) => text.split('\n').map(l => l.trim()).filter(Boolean);

/** 편집 문구를 서버로 보낼 기획서 본문으로 바꾼다. 줄 형식이 틀리면 알릴 문구를 돌려준다. */
function toBody(d: Draft): BriefBody | string {
  const schedule: BriefBody['schedule'] = [];
  for (const line of lines(d.schedule)) {
    const m = /^(\d+)\s*(?:주차)?\s*[:：]\s*(.+)$/.exec(line);
    if (!m) return SCHEDULE_FORMAT_ERROR;
    schedule.push({ week: Number(m[1]), task: m[2].trim() });
  }
  const risks: NonNullable<BriefBody['risks']> = [];
  for (const line of lines(d.risks)) {
    const m = /^(.+?)\s*(?:→|->)\s*(.+)$/.exec(line);
    if (!m) return RISK_FORMAT_ERROR;
    risks.push({ risk: m[1], plan: m[2] });
  }
  return { later: lines(d.later), risks, problem: d.problem, target: d.target, differentiation: d.differentiation, scope: lines(d.scope), schedule };
}

export function BriefPage() {
  const { id = '' } = useParams();
  const [view, setView] = useState<ProjectView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pasts, setPasts] = useState<PastBrief[]>([]);
  /** 보고 있는 이전 기획서. 없으면 지금 기획서 */
  const [past, setPast] = useState<PastBrief | null>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const [fit, setFit] = useState<PaperFit>({ density: 0, overflow: false });

  const load = () => {
    setLoadError(null);
    getProject(id).then(setView).catch(setLoadError);
    getPastBriefs(id).then(setPasts).catch(() => {}); // 덤으로 보여 주는 것이라 못 읽어도 지금 기획서는 막지 않는다
  };
  useEffect(load, [id]);

  const measure = () => {
    if (sheetRef.current) setFit(fitToPaper(sheetRef.current));
  };
  // 내용이 바뀌면 화면에 그리기 전에 인쇄 높이를 다시 잰다. 글꼴이 늦게 오면 줄바꿈이 달라지므로 글꼴이 온 뒤에 한 번 더 잰다.
  useLayoutEffect(() => {
    if (!(past?.brief ?? view?.brief) || draft) return;
    let active = true;
    measure();
    document.fonts?.ready.then(() => active && measure());
    return () => {
      active = false;
    };
  }, [view, draft, past]);

  function print() {
    flushSync(measure); // 인쇄 창이 열리면 화면이 멈추므로, 글자 크기를 먼저 반영한다
    window.print();
  }

  if (loadError) return <ErrorBox error={loadError} onRetry={load} />;
  if (!view) return <p className="sub">불러오는 중…</p>;

  const brief = past?.brief ?? view.brief;
  const open = (p: PastBrief | null) => {
    setPast(p);
    window.scrollTo?.(0, 0);
  };
  const footer = (
    <>
      <PastBriefs items={pasts} current={past} onOpen={open} />
      <Journey view={view} />
    </>
  );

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
      <section className="stack medium">
        <h1>기획서</h1>
        {view.finalCandidateId ? (
          <>
            <Empty message="고른 아이디어로 한 장 기획서 초안을 만들어요.">
              <button type="button" className="btn btn-primary btn-wrap" disabled={busy} onClick={create}>
                {busy && <Spinner />}
                {busy ? '기획서 초안을 쓰고 있어요…' : '기획서 만들기'}
              </button>
            </Empty>
            <ErrorBox error={error} />
            {busy && <Working />}
          </>
        ) : (
          <Empty message="아직 아이디어를 고르지 않았어요.">
            <Link className="btn btn-primary btn-small" to={`/p/${id}/scoring`}>점수 매기러 가기</Link>
          </Empty>
        )}
        {footer}
      </section>
    );
  }

  const chosen = view.candidates.find(c => c.id === view.finalCandidateId);
  const refined = past ? past.refinement : chosen?.refinement;
  const decision = past ? past.decision : view.decision;
  const checks = past ? past.checks : refined?.checks ?? chosen?.checks ?? [];
  const longSchedule = brief.schedule.length > LONG_SCHEDULE || brief.schedule.some(s => s.task.length > LONG_TASK);
  const set = (key: keyof Draft, value: string) => setDraft(d => (d ? { ...d, [key]: value } : d));

  function startEdit() {
    setDraft(toDraft(brief!, view!.decision?.reason ?? ''));
    setError(null);
    setFormError(null);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const body = toBody(draft!);
    if (typeof body === 'string') {
      setFormError(body);
      return;
    }
    setFormError(null);
    setBusy(true);
    setError(null);
    try {
      setView(await saveBrief(id, view!.decision ? { ...body, reason: draft!.reason } : body));
      setDraft(null);
    } catch (err) {
      setError(err);
    }
    setBusy(false);
  }

  return (
    <div className="stack brief-page">
      <div className="brief-bar no-print">
        <h1>{past ? '이전 기획서' : '기획서'}</h1>
        {!draft && (
          <div className="actions-row">
            {past ? (
              <button type="button" className="btn btn-soft btn-small on-bg" onClick={() => open(null)}>
                {view.brief ? '지금 기획서로' : '돌아가기'}
              </button>
            ) : (
              <button type="button" className="btn btn-soft btn-small on-bg" onClick={startEdit}>
                수정
              </button>
            )}
            <button type="button" className="btn btn-primary btn-small" onClick={print}>
              PDF로 저장
            </button>
          </div>
        )}
      </div>

      {fit.overflow && !draft && (
        <p className="tile no-print" role="status">{OVERFLOW_NOTICE}</p>
      )}

      <div className="brief-frame">
        <article className="brief-sheet" ref={sheetRef} data-density={fit.density}>
          <header className="brief-head">
            <p className="eyebrow">기획서</p>
            <h2>
              <span className="mark">{brief.title}</span>
            </h2>
          </header>

          {draft ? (
            <form className="brief-edit no-print" onSubmit={save}>
              <label className="field">
                <span>문제</span>
                <textarea className="input" rows={3} value={draft.problem} onChange={e => set('problem', e.target.value)} />
              </label>
              <label className="field">
                <span>타깃</span>
                <textarea className="input" rows={2} value={draft.target} onChange={e => set('target', e.target.value)} />
              </label>
              <label className="field">
                <span>기존 서비스와의 차이</span>
                <textarea className="input" rows={3} value={draft.differentiation} onChange={e => set('differentiation', e.target.value)} />
              </label>
              <label className="field">
                <span>만들 기능 (한 줄에 하나)</span>
                <textarea className="input" rows={5} value={draft.scope} onChange={e => set('scope', e.target.value)} />
              </label>
              <label className="field">
                <span>나중에 만들 것 (한 줄에 하나)</span>
                <textarea className="input" rows={2} value={draft.later} onChange={e => set('later', e.target.value)} />
              </label>
              <label className="field">
                <span>일정 (한 줄에 "주차: 할 일")</span>
                <textarea className="input" rows={6} value={draft.schedule} onChange={e => set('schedule', e.target.value)} />
              </label>
              <label className="field">
                <span>위험과 대비 (한 줄에 "위험 → 대비")</span>
                <textarea className="input" rows={4} value={draft.risks} onChange={e => set('risks', e.target.value)} />
              </label>
              {view.decision && (
                <label className="field">
                  <span>이 아이디어를 고른 이유</span>
                  <input type="text" className="input" maxLength={200} value={draft.reason} onChange={e => set('reason', e.target.value)} />
                </label>
              )}
              {formError && <Notice message={formError} />}
              <ErrorBox error={error} />
              <div className="actions-row">
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  저장
                </button>
                <button type="button" className="btn btn-soft" disabled={busy} onClick={() => setDraft(null)}>
                  취소
                </button>
              </div>
            </form>
          ) : (
            <dl className="brief-rows">
              <div className="wide">
                <dt>문제</dt>
                <dd>{brief.problem}</dd>
              </div>
              <div className="wide">
                <dt>타깃</dt>
                <dd>{brief.target}</dd>
              </div>
              <div className="wide">
                <dt>기존 서비스와의 차이</dt>
                <dd>{brief.differentiation}</dd>
              </div>
              <div className={longSchedule ? 'wide' : undefined}>
                <dt>만들 기능 범위</dt>
                <dd>
                  <ul className="scope">
                    {brief.scope.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                  {!!brief.later?.length && <p className="later"><strong>나중에</strong> {brief.later.join(', ')}</p>}
                </dd>
              </div>
              <div className={longSchedule ? 'wide' : undefined}>
                <dt>일정{brief.basis && ` (한 사람이 주 ${brief.basis.hoursPerWeek}시간, ${brief.basis.teamSize}명 기준)`}</dt>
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
              {!!brief.risks?.length && (
                <div className="wide">
                  <dt>위험과 대비</dt>
                  <dd>
                    <ul className="risks">
                      {brief.risks.map((r, i) => (
                        <li key={i}><strong>{r.risk}</strong> <span>→ {r.plan}</span></li>
                      ))}
                    </ul>
                  </dd>
                </div>
              )}
            </dl>
          )}

          {/* 근거는 저장된 조사·응답 데이터로 채운다. 수정 중에도 그대로 보이고, 사용자가 고칠 수 없다. */}
          <dl className="brief-rows evidence">
            {decision && (
              <div className="wide">
                <dt>이 아이디어를 고른 이유</dt>
                <dd><DecisionRecord d={decision} refined={refined} checks={brief.risks?.length ? [] : checks} /></dd>
              </div>
            )}
            <div className="wide brief-tile">
              <dt>실제 반응</dt>
              <dd>
                {brief.evidence.validation ? (
                  <Validation v={brief.evidence.validation} />
                ) : (
                  <p className="validation">{VALIDATION_TEXT[brief.evidence.validationStatus]}</p>
                )}
              </dd>
            </div>
            <div className="wide">
              <dt>근거</dt>
              <dd>
                {refined && <p className="validation-source">다듬기 전 아이디어({refined.original.title})로 찾은 결과예요.</p>}
                {brief.evidence.competitors.length === 0 ? (
                  <p className="sub">{COPY.noCompetitors}</p>
                ) : (
                  <ul className="evidence-links">
                    {brief.evidence.competitors.map(c => (
                      <li key={c.url}>
                        <a href={c.url} target="_blank" rel="noreferrer">
                          {c.name}
                        </a>
                        <span className="url"> {readableUrl(c.url)}</span>
                        {c.summary && <p className="summary">{c.summary}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
          </dl>
        </article>
      </div>
      {!draft && footer}
    </div>
  );
}

/** 새로 만들거나 앞 단계를 바꾸면서 물러난 기획서. 보기와 PDF 저장만 된다. */
function PastBriefs({ items, current, onOpen }: { items: PastBrief[]; current: PastBrief | null; onOpen: (p: PastBrief) => void }) {
  if (items.length === 0) return null;
  return (
    <section className="tile form-tile no-print" aria-labelledby="past-title">
      <div>
        <h2 id="past-title" className="h2">이전 기획서</h2>
        <p className="small sub">새로 만들거나 앞 단계를 바꾸면 여기에 남아요. 최근 10개까지 보관해요.</p>
      </div>
      <ul className="past-briefs">
        {items.map(p => (
          <li key={p.id}>
            <span>{p.brief.title} <span className="small sub">{new Date(p.createdAt).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}까지</span></span>
            <button type="button" className="btn btn-soft btn-small" aria-label={`${p.brief.title} 이전 기획서 보기`} disabled={current?.id === p.id} onClick={() => onOpen(p)}>
              {current?.id === p.id ? '보는 중' : '보기'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 주소 속 한글(%EB%83…)을 풀어 짧고 읽기 쉽게 보여 준다. 링크는 원래 주소를 그대로 쓴다. */
function readableUrl(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

const CRITERION_LABEL = Object.fromEntries([...CRITERIA, { key: 'demand', label: DEMAND_LABEL }].map(c => [c.key, c.label]));

/** 고른 순간의 기록. 점수와 순위는 저장된 값이고, 고른 이유만 사용자가 적는다. */
function DecisionRecord({ d, refined, checks }: { d: Decision; refined?: Refinement | null; checks: string[] }) {
  const how = refined && REFINE_KINDS.find(k => k.key === refined.kind)?.label;
  return (
    <div className="decision">
      {d.reason && <p className="decision-reason">{d.reason}</p>}
      <p>
        {d.total === null ? '후보 하나를 점수 비교 없이 골랐어요' : `${d.count}개 후보 중 ${d.rank}위 (${d.total}점)`}
        {refined && ` · 처음 아이디어: ${refined.original.title} → ${how}`}
        {refined && refined.merged.length > 0 && ` (${refined.merged.map(m => m.title).join(', ')})`}
      </p>
      <div className="decision-lists">
        {d.others.length > 0 && (
          <div>
            <p className="decision-label">고르지 않은 후보</p>
            <ul aria-label="고르지 않은 후보">
              {d.others.map((o, i) => (
                <li key={i}>
                  {o.title}: {o.total}점, {o.weakest ? `${CRITERION_LABEL[o.weakest.key]} ${o.weakest.score}점이 가장 낮았어요` : '점수는 같거나 더 높았어요'}
                </li>
              ))}
            </ul>
          </div>
        )}
        {checks.length > 0 && (
          <div>
            <p className="decision-label">만들기 전에 확인할 것 (AI가 짚은 것)</p>
            <ul aria-label="만들기 전에 확인할 것">
              {checks.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

/** 수요 검증 결과. 응답 수와 항목별 수, 응답자 의견(최대 3개). */
function Validation({ v }: { v: NonNullable<Brief['evidence']['validation']> }) {
  const row = (label: string, count: number) => (
    <li>
      <span>{label}</span>
      <span className="bar" aria-hidden="true"><i style={{ width: `${(count / v.responses) * 100}%` }} /></span>
      <span className="num">{count}명</span>
    </li>
  );
  return (
    <>
      <p className="validation">실제 사용자 검증: 응답 {v.responses}명</p>
      <div className="validation-bars">
        <ul>{row('겪어봤다', v.experienced)}</ul>
        <ul>
          {row('쓰겠다', v.yes)}
          {row('아마도', v.maybe)}
          {row('안 쓰겠다', v.no)}
        </ul>
      </div>
      {v.comments.length > 0 && (
        <>
          {/* 응답 링크에는 의견란이 하나뿐이라, 다른 후보를 두고 한 말일 수 있다. */}
          <p className="validation-source">응답자 의견 (함께 물어본 후보 전체에 대한 의견이에요)</p>
          <ul className="validation-comments" aria-label="응답자 의견">
            {v.comments.map((c, i) => <li key={i}>{c}</li>)}
          </ul>
        </>
      )}
    </>
  );
}
