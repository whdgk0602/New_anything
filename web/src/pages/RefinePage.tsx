import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { REFINE_KINDS, type Candidate, type ChangeDetail, type ProjectView, type RefineKind } from '@idea/shared';
import { applyVariant, createVariants, getProject, undoRefine } from '../api';
import { ConfirmBox } from '../components/ConfirmBox';
import { Empty } from '../components/Empty';
import { ErrorBox } from '../components/ErrorBox';
import { SinglePick } from '../components/SinglePick';
import { SurveyPanel } from '../components/SurveyPanel';
import { Spinner, Working } from '../components/Working';

export function RefinePage() {
  const { id = '' } = useParams();
  const [view, setView] = useState<ProjectView | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  /** 작업 중인 후보 id. 하루 AI 횟수가 적으므로 한 번에 하나만 다듬는다. */
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = () => {
    setLoadError(null);
    getProject(id).then(setView).catch(setLoadError);
  };
  useEffect(load, [id]);

  if (loadError) return <ErrorBox error={loadError} onRetry={load} />;
  if (!view) return <p className="sub">불러오는 중…</p>;

  const rows = view.candidates.filter(c => c.interested);
  const ready = rows.length > 0 && rows.every(c => c.research);

  return (
    <section className="stack medium">
      <div className="page-head">
        <h1>아이디어 다듬기</h1>
        {ready && <p className="sub">비슷한 서비스가 있어도 괜찮아요. 대상이나 방식을 바꿔 내 아이디어로 만들어 보세요. 그대로 두고 넘어가도 돼요.</p>}
      </div>
      {!ready ? (
        <Empty message="먼저 관심 후보의 비슷한 서비스를 찾아 주세요.">
          <Link className="btn btn-primary btn-small" to={`/p/${id}/candidates`}>후보 고르러 가기</Link>
        </Empty>
      ) : (
        <>
          {view.survey && (
            <p className="tile">응답 링크를 만든 뒤에는 바꿀 수 없어요. 응답한 사람이 본 아이디어와 달라지기 때문이에요.</p>
          )}
          <div className="groups">
            {rows.map(c => (
              <RefineCard
                key={c.id}
                candidate={c}
                others={rows.filter(o => o.id !== c.id)}
                view={view}
                busyId={busyId}
                onBusy={setBusyId}
                onChange={setView}
              />
            ))}
          </div>
          <SurveyPanel view={view} onChange={setView} disabled={busyId !== null} />
          {rows.length === 1
            ? <SinglePick key={rows[0].id} view={view} disabled={busyId !== null} />
            : <Link className="btn btn-primary btn-wide btn-lg" to={`/p/${id}/scoring`}>점수 매기러 가기</Link>}
        </>
      )}
    </section>
  );
}

function RefineCard(props: {
  candidate: Candidate;
  others: Candidate[];
  view: ProjectView;
  busyId: string | null;
  onBusy: (id: string | null) => void;
  onChange: (v: ProjectView) => void;
}) {
  const { candidate: c, others, view, busyId, onBusy, onChange } = props;
  const [kind, setKind] = useState<RefineKind | null>(c.variants?.kind ?? null);
  const [partner, setPartner] = useState<string | null>(c.variants?.withId ?? null);
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** 지워지는 것이 있어 묻는 중인 일. 고른 변형안 번호이거나 되돌리기 */
  const [confirming, setConfirming] = useState<number | 'undo' | null>(null);

  const busy = busyId !== null;
  const locked = view.survey !== null;
  const competitors = c.research!.competitors;
  const canMerge = others.length > 0;
  const partnerId = others.some(o => o.id === partner) ? partner : null;
  const losesWork = c.scores !== null || view.finalCandidateId !== null || view.brief !== null;

  async function run(action: () => Promise<ProjectView>): Promise<boolean> {
    onBusy(c.id);
    setError(null);
    setConfirming(null);
    try {
      onChange(await action());
      return true;
    } catch (err) {
      setError(err);
      return false;
    } finally {
      onBusy(null);
    }
  }

  async function ask() {
    setAsking(true);
    await run(() => createVariants(c.id, { kind: kind!, note, ...(kind === 'merge' && { withId: partnerId! }) }));
    setAsking(false);
  }

  async function change(what: number | 'undo') {
    if (await run(() => (what === 'undo' ? undoRefine(c.id) : applyVariant(c.id, what)))) {
      setKind(null);
      setNote('');
    }
  }
  const request = (what: number | 'undo') => (losesWork ? setConfirming(what) : void change(what));

  const confirmBox = (what: number | 'undo') =>
    confirming === what && (
      <ConfirmBox label="아이디어 바꾸기 확인" confirmText="바꾸기" onConfirm={() => change(what)} onCancel={() => setConfirming(null)}>
        아이디어가 바뀌면 이 후보의 점수가 지워져요.
        {view.finalCandidateId && <> 최종 아이디어도 다시 정해야 해요.</>}
        {view.brief && <> 만들어 둔 기획서는 "이전 기획서"로 옮겨져요.</>}
      </ConfirmBox>
    );

  return (
    <section className="tile group refine" aria-labelledby={`f-${c.id}`}>
      <div>
        <h2 id={`f-${c.id}`} className="h2">{c.title}</h2>
        <p>{c.problem}</p>
        <p className="small sub">쓸 사람: {c.target}</p>
        {c.how && <p className="small sub">이렇게 써요: {c.how}</p>}
      </div>

      {!c.refinement && c.twist && <p className="sub">다른 점: {c.twist}</p>}
      {!c.refinement && <Checks items={c.checks ?? []} />}
      {c.refinement && (
        <div className="differentiation">
          <h3>처음 아이디어: {c.refinement.original.title}</h3>
          <ChangeRows item={c.refinement} />
          <Checks items={c.refinement.checks} />
          {!locked && (
            <button type="button" className="btn-link small" disabled={busy} onClick={() => request('undo')}>처음으로 되돌리기</button>
          )}
          {confirmBox('undo')}
        </div>
      )}

      <p className="small sub">
        {competitors.length === 0 ? '비슷한 서비스를 찾지 못했어요' : `이미 있는 것: ${competitors.map(s => s.name).join(', ')}`}
        {c.refinement && ' (처음 아이디어로 찾은 결과예요)'}
      </p>

      {!locked && (
        <>
          <fieldset className="refine-kinds" disabled={busy}>
            <legend className="section-label">어떻게 바꿔 볼까요?</legend>
            <div className="pick">
              {REFINE_KINDS.map(k => (
                <label key={k.key}>
                  <input type="radio" name={`kind-${c.id}`} checked={kind === k.key} disabled={k.key === 'merge' && !canMerge} onChange={() => setKind(k.key)} />
                  <span>{k.label}</span>
                </label>
              ))}
            </div>
            {!canMerge && <p className="small sub">합치기는 고른 후보가 2개 이상일 때 할 수 있어요.</p>}
          </fieldset>

          {kind && (
            <div className="refine-ask">
              {kind === 'merge' && (
                <label className="field">
                  <span>합칠 후보</span>
                  <select className="input" value={partnerId ?? ''} disabled={busy} onChange={e => setPartner(e.target.value)}>
                    <option value="" disabled>골라 주세요</option>
                    {others.map(o => <option key={o.id} value={o.id}>{o.title}</option>)}
                  </select>
                </label>
              )}
              <label className="field">
                <span>원하는 방향이 있다면 적어 주세요 (선택)</span>
                <input type="text" className="input" maxLength={200} value={note} disabled={busy} onChange={e => setNote(e.target.value)} />
              </label>
              <button type="button" className="btn btn-dark btn-wrap" disabled={busy || (kind === 'merge' && !partnerId)} onClick={ask}>
                {asking && <Spinner />}
                {asking ? '변형안을 만들고 있어요…' : c.variants ? '변형안 다시 받기' : '변형안 3개 받기'}
              </button>
            </div>
          )}
          {asking && <Working />}

          {c.variants && !asking && (
            <ul className="variants" aria-label={`${c.title} 변형안`}>
              {c.variants.items.map((v, i) => (
                <li key={i}>
                  <h3>{v.title}</h3>
                  {!v.before && <p>{v.problem}</p>}
                  <p className="small sub">쓸 사람: {v.target}</p>
                  <ChangeRows item={v} />
                  <Checks items={v.checks} />
                  <button
                    type="button"
                    className="btn btn-primary btn-small"
                    aria-label={`${v.title} 이걸로 바꾸기`}
                    disabled={busy || confirming === i}
                    onClick={() => request(i)}
                  >
                    이걸로 바꾸기
                  </button>
                  {confirmBox(i)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <ErrorBox error={error} />
    </section>
  );
}

/** 바꾸기 전과 후를 나란히 보여 준다. 전 모습이 없는 옛 기록은 달라진 점만 보여 준다. */
function ChangeRows({ item }: { item: ChangeDetail & { change: string; how?: string | null } }) {
  return (
    <dl className="change-rows">
      {item.before && <div><dt>전</dt><dd className="sub">{item.before}</dd></div>}
      <div><dt>{item.before ? '후' : '달라진 점'}</dt><dd><strong>{item.change}</strong></dd></div>
      {item.how && <div><dt>이렇게 써요</dt><dd>{item.how}</dd></div>}
      {item.result && <div><dt>그래서</dt><dd>{item.result}</dd></div>}
    </dl>
  );
}

/** 만들기 전에 직접 확인할 것. AI의 추측이라 단정하지 않는다. */
function Checks({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="checks">
      <p className="small"><strong>확인 필요</strong> <span className="sub">AI가 짚은 것이라 직접 확인해 보세요</span></p>
      <ul>
        {items.map((t, i) => <li key={i}>{t}</li>)}
      </ul>
    </div>
  );
}
