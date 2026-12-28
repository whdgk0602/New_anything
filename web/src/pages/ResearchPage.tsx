import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { COPY, type ProjectView } from '@idea/shared';
import { getProject } from '../api';
import { Empty } from '../components/Empty';
import { ErrorBox } from '../components/ErrorBox';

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
    <section className="stack medium">
      <div className="page-head">
        <h1>비슷한 서비스</h1>
        {researched.length > 0 && (
          <p className="sub">실제 검색 결과에 나온 서비스만 보여줘요. 이름을 누르면 원문이 새 창으로 열려요.</p>
        )}
      </div>
      {researched.length === 0 ? (
        <Empty message="아직 찾아본 후보가 없어요.">
          <Link className="btn btn-primary btn-small" to={`/p/${id}/candidates`}>후보 고르러 가기</Link>
        </Empty>
      ) : (
        <>
          <div className="groups">
            {researched.map(c => (
              <section key={c.id} className="tile group" aria-labelledby={`r-${c.id}`}>
                <h2 id={`r-${c.id}`} className="h2">{c.title}</h2>
                {c.refinement && <p className="small sub">처음 아이디어({c.refinement.original.title})로 찾은 결과예요.</p>}
                {c.research!.competitors.length === 0 ? (
                  <p className="sub">{COPY.noCompetitors}</p>
                ) : (
                  <ul>
                    {c.research!.competitors.map(comp => (
                      <li key={comp.url}>
                        <div className="found">
                          <span className="found-icon" aria-hidden="true">{[...comp.name.replace(/\p{Cf}/gu, '').trim()][0]}</span>
                          <div className="found-text">
                            <p>
                              <a href={comp.url} target="_blank" rel="noreferrer">
                                {comp.name}
                              </a>
                              <span className="small sub host">{hostOf(comp.url)}</span>
                            </p>
                            <p className="small sub">{comp.summary}</p>
                          </div>
                          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                            <path d="M7 4l5 5-5 5" fill="none" stroke="#7b828d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </div>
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
          </div>
          <Link className="btn btn-primary btn-wide btn-lg" to={`/p/${id}/refine`}>
            아이디어 다듬으러 가기
          </Link>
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
