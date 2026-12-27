import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ProjectStep, ProjectSummary } from '@idea/shared';
import { listProjects } from '../api';

const FIRST = 3;
const STEP_LABEL: Record<ProjectStep, string> = { profile: '질문', reasons: '이유 고르기', candidates: '후보', research: '조사', refine: '다듬기', scoring: '점수', brief: '기획서' };

/** 이 브라우저에서 하던 기록. 없거나 불러오지 못하면 아무것도 보여주지 않는다(새로 시작하는 데는 지장이 없다). */
export function ResumeList() {
  const [items, setItems] = useState<ProjectSummary[]>([]);
  const [all, setAll] = useState(false);
  useEffect(() => {
    listProjects().then(setItems).catch(() => {});
  }, []);
  if (items.length === 0) return null;
  return (
    <nav className="resume" aria-labelledby="resume-title">
      <h2 id="resume-title" className="section-label">이어서 하기</h2>
      <ul>
        {(all ? items : items.slice(0, FIRST)).map(p => (
          <li key={p.id}>
            <Link to={`/p/${p.id}/${p.step}`}>
              <span className="resume-title">{p.title}</span>
              <span className="small sub num">
                {STEP_LABEL[p.step]} 단계{p.respondents > 0 && ` · 응답 ${p.respondents}명`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {!all && items.length > FIRST && (
        <button type="button" className="btn-link small" onClick={() => setAll(true)}>{items.length - FIRST}개 더 보기</button>
      )}
    </nav>
  );
}
