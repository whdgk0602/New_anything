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
  if (!view) return <p className="sub">불러오는 중…</p>;

  const researched = view.candidates.filter(c => c.interested && c.research);

  return (
    <section className="stack">
      <div className="page-head">
        <h1>비슷한 서비스</h1>
        {researched.length > 0 && (
          <p className="sub">실제 검색 결과에 나온 서비스만 보여줘요. 이름을 누르면 원문이 새 창으로 열려요.</p>
        )}
      </div>
      {researched.length === 0 ? (
        <div className="sheet grid-paper empty">
          <p>아직 찾아본 후보가 없어요.</p>
          <Link className="btn btn-secondary" to={`/p/${id}/candidates`}>후보 고르러 가기</Link>
        </div>
      ) : (
        <>
          <div className="sheet research-groups">
            {researched.map(c => (
              <section key={c.id} aria-labelledby={`r-${c.id}`}>
                <h2 id={`r-${c.id}`} className="idea">{c.title}</h2>
                <div className="research-body">
                  {c.research!.competitors.length === 0 ? (
                    <p className="sub no-result">{COPY.noCompetitors}</p>
                  ) : (
                    <ul className="linklist">
                      {c.research!.competitors.map(comp => (
                        <li key={comp.url}>
                          <p>
                            <a href={comp.url} target="_blank" rel="noreferrer">
                              {comp.name}
                            </a>
                            <span className="small sub host">{hostOf(comp.url)}</span>
                          </p>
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
                </div>
              </section>
            ))}
          </div>
          <SurveyPanel view={view} onChange={setView} />
          <div className="actions-end">
            <Link className="btn btn-primary btn-block-sm" to={`/p/${id}/scoring`}>
              점수 매기러 가기
            </Link>
          </div>
        </>
      )}
    </section>
  );
}

/** 링크 옆에 보여줄 사이트 주소. 어디서 온 정보인지 이름만 보고도 알 수 있게 한다. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
