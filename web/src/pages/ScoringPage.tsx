import { useEffect, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CRITERIA, DEMAND_LABEL, type Candidate, type CriterionKey, type CriterionScores, type ProjectView, type WeightKey, type Weights } from '@idea/shared';
import { chooseFinal, generateBrief, getProject, saveScores, type Ranking } from '../api';
import { ConfirmBox } from '../components/ConfirmBox';
import { Empty } from '../components/Empty';
import { ErrorBox } from '../components/ErrorBox';
import { SinglePick } from '../components/SinglePick';
import { SurveyPanel } from '../components/SurveyPanel';
import { Spinner, Working } from '../components/Working';

/** 아직 고르지 않은 칸은 0. 서버로 보낼 때는 1~5만 남는다. */
type Draft = Record<string, Record<CriterionKey, number>>;

const EMPTY_ROW: Record<CriterionKey, number> = { feasibility: 0, differentiation: 0, interest: 0 };

/** 가중치 슬라이더: 직접 매기는 세 기준 + 응답으로 계산하는 수요 */
const WEIGHT_ITEMS: { key: WeightKey; label: string }[] = [...CRITERIA, { key: 'demand', label: DEMAND_LABEL }];

/** 수요 칸 문구. 응답 3명 이상이면 점수, 아니면 응답 수, 링크에 없으면 검증 안 함. */
function demandText(view: ProjectView, cid: string): string {
  const result = view.survey?.results[cid];
  if (!result) return '검증 안 함';
  if (result.score === null) return `응답 ${result.responses}명 · 아직 반영 안 함`;
  return `${result.score}점 (응답 ${result.responses}명)`;
}

function draftFrom(candidates: Candidate[]): Draft {
  return Object.fromEntries(candidates.map(c => [c.id, c.scores ? { ...c.scores } : { ...EMPTY_ROW }]));
}

export function ScoringPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [view, setView] = useState<ProjectView | null>(null);
  const [weights, setWeights] = useState<Weights | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<null | 'rank' | string>(null);
  /** 묻는 중인 일. 점수 바꾸기('rank')이거나 최종으로 고른 후보 id */
  const [confirming, setConfirming] = useState<null | 'rank' | string>(null);
  /** 고른 이유. 기획서 만들기가 실패해도 다시 적지 않게 남겨 둔다. */
  const [reason, setReason] = useState('');

  const load = () => {
    setLoadError(null);
    getProject(id)
      .then(p => {
        setView(p);
        setWeights(p.weights);
        setReason(p.decision?.reason ?? '');
        setDraft(draftFrom(p.candidates.filter(c => c.interested)));
      })
      .catch(setLoadError);
  };
  useEffect(load, [id]);

  if (loadError) return <ErrorBox error={loadError} onRetry={load} />;
  if (!view || !weights) return <p className="sub">불러오는 중…</p>;

  const rows = view.candidates.filter(c => c.interested);
  if (rows.length === 0 || rows.some(c => c.research === null)) {
    return (
      <section className="stack">
        <h1>점수 매기기</h1>
        <Empty message="먼저 관심 후보의 비슷한 서비스를 찾아 주세요.">
          <Link className="btn btn-primary btn-small" to={`/p/${id}/candidates`}>후보 고르러 가기</Link>
        </Empty>
      </section>
    );
  }

  if (rows.length === 1) {
    return (
      <section className="stack medium">
        <h1>점수 매기기</h1>
        <SinglePick view={view} />
      </section>
    );
  }

  const complete = rows.every(c => CRITERIA.every(k => draft[c.id]?.[k.key] >= 1));
  // 응답이 3명 이상인 후보가 없으면 수요 가중치를 바꿔도 순위가 그대로다. 그때는 보이지 않는다.
  const hasDemand = rows.some(c => (view.survey?.results[c.id]?.score ?? null) !== null);
  const weightItems = WEIGHT_ITEMS.filter(k => k.key !== 'demand' || hasDemand);
  const byId = new Map(view.candidates.map(c => [c.id, c]));

  const setScore = (cid: string, key: CriterionKey, value: number) => {
    setDraft(d => ({ ...d, [cid]: { ...d[cid], [key]: value } }));
    setRanking(null); // 점수가 바뀌면 이전 순위는 근거가 다르다
    setConfirming(null);
  };
  const setWeight = (key: WeightKey, value: number) => {
    setWeights(w => (w ? { ...w, [key]: value } : w));
    setRanking(null);
    setConfirming(null);
  };

  // 서버는 점수나 가중치가 바뀌면 기획서를 비운다. 그대로면 순위만 다시 보는 것이라 묻지 않는다.
  const scoresChanged =
    WEIGHT_ITEMS.some(k => weights[k.key] !== view.weights[k.key]) ||
    rows.some(c => CRITERIA.some(k => draft[c.id]?.[k.key] !== c.scores?.[k.key]));
  const hasBrief = view.brief !== null;

  async function rank() {
    setConfirming(null);
    setBusy('rank');
    setError(null);
    try {
      const scores = Object.fromEntries(rows.map(c => [c.id, draft[c.id] as CriterionScores]));
      const { ranking: r, ...next } = await saveScores(id, { weights: weights!, scores });
      setView(next);
      setRanking(r);
    } catch (err) {
      setError(err);
    }
    setBusy(null);
  }

  async function pick(candidateId: string) {
    setConfirming(null);
    setBusy(candidateId);
    setError(null);
    try {
      await chooseFinal(id, candidateId, reason.trim());
      await generateBrief(id);
      navigate(`/p/${id}/brief`);
    } catch (err) {
      setError(err);
      setBusy(null);
    }
  }

  return (
    <section className="stack">
      <div className="page-head">
        <h1>점수 매기기</h1>
        <p className="sub">나에게 중요한 기준일수록 가중치를 높이고, 후보마다 1~5점을 매겨 주세요.{view.survey && ' 수요는 응답으로 자동 계산돼요.'}</p>
      </div>

      <fieldset className="tile">
        <legend className="h2">기준별 가중치</legend>
        <div className="weight-grid">
          {weightItems.map(k => (
            <label key={k.key} className="weight">
              <span className="weight-head">
                <span>{k.label}</span>
                <output className="num">{weights[k.key]}</output>
              </span>
              <input
                type="range"
                className="range"
                min={0}
                max={5}
                step={1}
                aria-label={`${k.label} 가중치`}
                value={weights[k.key]}
                style={{ '--v': `${(weights[k.key] / 5) * 100}%` } as CSSProperties}
                disabled={busy !== null}
                onChange={e => setWeight(k.key, Number(e.target.value))}
              />
            </label>
          ))}
        </div>
        {view.survey && !hasDemand && <p className="sub">응답이 3명 이상 모이면 수요 가중치도 정할 수 있어요.</p>}
      </fieldset>

      <div className="score-cards">
        {rows.map(c => (
          <section key={c.id} className="tile score-card" aria-labelledby={`s-${c.id}`}>
            <h2 id={`s-${c.id}`} className="h2">{c.title}</h2>
            {CRITERIA.map(k => (
              <div key={k.key}>
                <p className="score-label">
                  <span aria-hidden="true">{k.label}</span>
                  {k.key === 'differentiation' && <span>비슷한 서비스 {c.research!.competitors.length}개</span>}
                </p>
                <ScorePicker
                  name={`${c.id}-${k.key}`}
                  label={`${c.title} ${k.label}`}
                  value={draft[c.id]?.[k.key] ?? 0}
                  disabled={busy !== null}
                  onChange={v => setScore(c.id, k.key, v)}
                />
              </div>
            ))}
            {view.survey && (
              <p className="demand">
                <span className="section-label">{DEMAND_LABEL}</span>
                <strong className="num">{demandText(view, c.id)}</strong>
              </p>
            )}
          </section>
        ))}
      </div>

      <div className="actions-center">
        {!complete && <p className="sub">모든 칸에 점수를 매기면 순위를 볼 수 있어요.</p>}
        <button type="button" className="btn btn-soft on-bg" disabled={!complete || busy !== null || confirming === 'rank'} onClick={() => (hasBrief && scoresChanged ? setConfirming('rank') : rank())}>
          순위 보기
        </button>
      </div>

      {confirming === 'rank' && (
        <ConfirmBox label="점수 바꾸기 확인" confirmText="순위 다시 매기기" onConfirm={rank} onCancel={() => setConfirming(null)}>
          점수를 바꾸면 아이디어를 다시 정해야 해요. 만들어 둔 기획서는 "이전 기획서"로 옮겨져요.
        </ConfirmBox>
      )}

      {ranking && (
        <section className="stack medium ranking-section" aria-labelledby="ranking-title">
          <h2 id="ranking-title" className="h2">순위</h2>
          <ol className="ranking" aria-label="순위">
            {ranking.map((r, i) => {
              const c = byId.get(r.id);
              if (!c) return null;
              return (
                <li key={r.id} className="rank">
                  <span className="rank-no num">{i + 1}위</span>
                  <div className="rank-body">
                    <div className="rank-head">
                      <span className="choice-name">{c.title}</span>
                      <strong className="rank-total num">{r.total}점</strong>
                    </div>
                    <span className="bar" aria-hidden="true">
                      <i style={{ width: `${Math.min(100, (r.total / 5) * 100)}%` }} />
                    </span>
                    {c.shortlisted && (
                      <div className="rank-foot">
                        <span className="badge">상위 후보</span>
                        <button type="button" className="btn btn-primary btn-small" disabled={busy !== null || confirming === c.id} onClick={() => setConfirming(c.id)}>
                          {busy === c.id && <Spinner />}
                          이 아이디어로 정하기
                        </button>
                      </div>
                    )}
                    {confirming === c.id && (
                      <ConfirmBox
                        label="최종 아이디어 정하기"
                        confirmText={hasBrief ? '새로 만들기' : '기획서 만들기'}
                        onConfirm={() => pick(c.id)}
                        onCancel={() => setConfirming(null)}
                        field={
                          <label className="field">
                            <span>고른 이유를 한 줄로 남겨 주세요 (선택)</span>
                            <input type="text" className="input" maxLength={200} value={reason} onChange={e => setReason(e.target.value)} />
                          </label>
                        }
                      >
                        {hasBrief ? '새 초안을 만들어요. 지금 기획서는 "이전 기획서"에 남아요.' : '이 아이디어로 한 장 기획서를 만들어요.'}
                      </ConfirmBox>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {busy !== null && busy !== 'rank' && (
        <>
          <p className="sub" aria-live="polite">기획서 초안을 쓰고 있어요…</p>
          <Working />
        </>
      )}
      <ErrorBox error={error} />
      {view.survey && (
        <div className="stack medium">
          <SurveyPanel view={view} onChange={setView} />
        </div>
      )}
    </section>
  );
}

/** 1~5점 고르기. 실제 라디오 버튼이라 키보드 방향키로도 고를 수 있다. 0은 아직 안 고른 상태. */
function ScorePicker(props: { name: string; label: string; value: number; disabled: boolean; onChange: (v: number) => void }) {
  const { name, label, value, disabled, onChange } = props;
  return (
    <div className="pick pick-round" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map(n => (
        <label key={n}>
          <input type="radio" name={name} value={n} checked={value === n} disabled={disabled} onChange={() => onChange(n)} />
          <span className="num">{n}</span>
        </label>
      ))}
    </div>
  );
}
