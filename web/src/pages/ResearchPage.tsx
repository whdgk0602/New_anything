import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { COPY, type ProjectView } from '@idea/shared';
import { getProject } from '../api';
import { ErrorBox } from '../components/ErrorBox';
import { SurveyPanel } from '../components/SurveyPanel';

export function ResearchPage() {
  const { id = '' } = useParams();
  const [view, setView] = useState<ProjectView | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);

  const load = () => {
    setLoadError(null);
    getProject(id).then(setView).catch(setLoadError);
  };
  useEffect(load, [id]);

  if (loadError) return <ErrorBox error={loadError} onRetry={load} />;
  if (!view) return <p className="hint">불러오는 중…</p>;

  const researched = view.candidates.filter(c => c.interested && c.research);

  return (
    <section className="research">
      <h1>비슷한 서비스</h1>
      {researched.length === 0 ? (
        <p>
          아직 찾아본 후보가 없어요. <Link to={`/p/${id}/candidates`}>후보 고르러 가기</Link>
        </p>
      ) : (
        <>
          <p className="hint">실제 검색 결과에 나온 서비스만 보여줘요. 이름을 누르면 원문이 새 창으로 열려요.</p>
          {researched.map(c => (
            <section key={c.id} className="research-item" aria-labelledby={`r-${c.id}`}>
              <h2 id={`r-${c.id}`}>{c.title}</h2>
              {c.research!.competitors.length === 0 ? (
                <p className="hint">{COPY.noCompetitors}</p>
              ) : (
                <ul className="competitors">
                  {c.research!.competitors.map(comp => (
                    <li key={comp.url}>
                      <a href={comp.url} target="_blank" rel="noreferrer">
                        {comp.name}
                      </a>
                      <p>{comp.summary}</p>
                    </li>
                  ))}
                </ul>
              )}
              {c.research!.differentiation && (
                <div className="differentiation">
                  <h3>차별화할 지점</h3>
                  <p>{c.research!.differentiation}</p>
                </div>
              )}
            </section>
          ))}
          <SurveyPanel view={view} onChange={setView} />
          <p>
            <Link className="btn-primary" to={`/p/${id}/scoring`}>
              점수 매기러 가기
            </Link>
          </p>
        </>
      )}
    </section>
  );
}
