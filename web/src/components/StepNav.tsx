import { NavLink, useLocation, useParams } from 'react-router-dom';

const STEPS = [
  { path: 'profile', label: '질문' },
  { path: 'candidates', label: '후보' },
  { path: 'research', label: '조사' },
  { path: 'scoring', label: '점수' },
  { path: 'brief', label: '기획서' },
];

/** 진행 단계. 순서가 있는 흐름이라 번호를 붙인다. 지나온 단계는 잉크, 지금 단계만 형광펜. */
export function StepNav() {
  const { id } = useParams();
  const { pathname } = useLocation();
  const current = STEPS.findIndex(s => pathname.endsWith(`/${s.path}`));
  return (
    <nav className="steps-nav" aria-label="진행 단계">
      <ol className="steps">
        {STEPS.map((s, i) => (
          <li key={s.path} className={i < current ? 'done' : i === current ? 'current' : undefined}>
            {i > 0 && <span className="step-line" aria-hidden="true" />}
            <NavLink to={`/p/${id}/${s.path}`} aria-current={i === current ? 'step' : undefined}>
              <span className="step-no">{i + 1}</span>
              <span>{s.label}</span>
            </NavLink>
          </li>
        ))}
      </ol>
    </nav>
  );
}
