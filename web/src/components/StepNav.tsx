import { NavLink, useParams } from 'react-router-dom';

const STEPS = [
  { path: 'profile', label: '질문' },
  { path: 'candidates', label: '후보' },
  { path: 'research', label: '조사' },
  { path: 'scoring', label: '점수' },
  { path: 'brief', label: '기획서' },
];

/** 진행 단계. 순서가 있는 흐름이라 번호를 붙인다. */
export function StepNav() {
  const { id } = useParams();
  return (
    <nav className="step-nav" aria-label="진행 단계">
      <ol>
        {STEPS.map((s, i) => (
          <li key={s.path}>
            <NavLink to={`/p/${id}/${s.path}`}>
              <span className="step-no">{i + 1}</span>
              {s.label}
            </NavLink>
          </li>
        ))}
      </ol>
    </nav>
  );
}
