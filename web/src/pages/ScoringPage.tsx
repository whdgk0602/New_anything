import { useEffect, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CRITERIA, DEMAND_LABEL, type Candidate, type CriterionKey, type CriterionScores, type ProjectView, type WeightKey, type Weights } from '@idea/shared';
import { chooseFinal, generateBrief, getProject, saveScores, type Ranking } from '../api';
import { ErrorBox } from '../components/ErrorBox';
import { SurveyPanel } from '../components/SurveyPanel';
import { Working } from '../components/Working';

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

  const load = () => {
    setLoadError(null);
    getProject(id)
      .then(p => {
        setView(p);
        setWeights(p.weights);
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
        <div className="sheet grid-paper empty">
          <p>먼저 관심 후보의 비슷한 서비스를 찾아 주세요.</p>
          <Link className="btn btn-secondary" to={`/p/${id}/candidates`}>후보 고르러 가기</Link>
        </div>
      </section>
    );
  }

  const complete = rows.every(c => CRITERIA.every(k => draft[c.id]?.[k.key] >= 1));
  const byId = new Map(view.candidates.map(c => [c.id, c]));

  const setScore = (cid: string, key: CriterionKey, value: number) => {
    setDraft(d => ({ ...d, [cid]: { ...d[cid], [key]: value } }));
    setRanking(null); // 점수가 바뀌면 이전 순위는 근거가 다르다
  };
  const setWeight = (key: WeightKey, value: number) => {
    setWeights(w => (w ? { ...w, [key]: value } : w));
    setRanking(null);
  };

  async function rank() {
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
    setBusy(candidateId);
    setError(null);
    try {
      await chooseFinal(id, candidateId);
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
        <p className="sub">나에게 중요한 기준일수록 가중치를 높이고, 후보마다 1~5점을 매겨 주세요. 수요는 응답으로 자동 계산돼요.</p>
      </div>

      <fieldset className="sheet weights">
        <legend className="h2">기준별 가중치</legend>
        <div className="weight-grid">
          {WEIGHT_ITEMS.map(k => (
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
      </fieldset>

      <div className="sheet score-wrap">
        <table className="score">
          <thead>
            <tr>
              <th scope="col">후보</th>
              {CRITERIA.map(k => (
                <th key={k.key} scope="col">
                  {k.label}
                </th>
              ))}
              <th scope="col">{DEMAND_LABEL}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(c => (
              <tr key={c.id}>
                <th scope="row">
                  <span className="idea">{c.title}</span>
                </th>
                {CRITERIA.map(k => (
                  <td key={k.key} data-label={k.label}>
                    <ScorePicker
                      name={`${c.id}-${k.key}`}
                      label={`${c.title} ${k.label}`}
                      value={draft[c.id]?.[k.key] ?? 0}
                      disabled={busy !== null}
                      onChange={v => setScore(c.id, k.key, v)}
                    />
                    {k.key === 'differentiation' && (
                      <span className="ref small sub">비슷한 서비스 {c.research!.competitors.length}개</span>
                    )}
                  </td>
                ))}
                <td className="demand num" data-label={DEMAND_LABEL}>{demandText(view, c.id)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="actions-end">
        {!complete && <p className="sub">모든 칸에 점수를 매기면 순위를 볼 수 있어요.</p>}
        <button type="button" className={ranking ? 'btn btn-secondary btn-block-sm' : 'btn btn-primary btn-block-sm'} disabled={!complete || busy !== null} onClick={rank}>
          순위 보기
        </button>
      </div>

      {ranking && (
        <section className="stack ranking-section" aria-labelledby="ranking-title">
          <h2 id="ranking-title" className="h2">순위</h2>
          <ol className="ranking" aria-label="순위">
            {ranking.map((r, i) => {
              const c = byId.get(r.id);
              if (!c) return null;
              return (
                <li key={r.id} className={c.shortlisted ? 'sheet rank top' : 'sheet rank'}>
                  <span className="idea rank-title"><span>{c.title}</span></span>
                  <span className="rank-meter">
                    <span className="rank-no num">{i + 1}위</span>
                    <span className="rank-bar" aria-hidden="true">
                      <span style={{ width: `${Math.min(100, (r.total / 5) * 100)}%` }} />
                    </span>
                    <strong className="rank-total">{r.total}점</strong>
                  </span>
                  {c.shortlisted && (
                    <span className="rank-foot">
                      <span className="badge">상위 후보</span>
                      <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => pick(c.id)}>
                        이 아이디어로 정하기
                      </button>
                    </span>
                  )}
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
      <SurveyPanel view={view} onChange={setView} />
    </section>
  );
}

/** 1~5점 고르기. 실제 라디오 버튼이라 키보드 방향키로도 고를 수 있다. 0은 아직 안 고른 상태. */
function ScorePicker(props: { name: string; label: string; value: number; disabled: boolean; onChange: (v: number) => void }) {
  const { name, label, value, disabled, onChange } = props;
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map(n => (
        <label key={n}>
          <input type="radio" name={name} value={n} checked={value === n} disabled={disabled} onChange={() => onChange(n)} />
          <span className="num">{n}</span>
        </label>
      ))}
    </div>
  );
}
