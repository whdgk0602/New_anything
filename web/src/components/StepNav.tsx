import { NavLink, useLocation, useParams } from 'react-router-dom';

const STEPS = [
  { path: 'profile', label: '질문' },
  { path: 'candidates', label: '후보' },
  { path: 'research', label: '조사' },
  { path: 'refine', label: '다듬기' },
  { path: 'scoring', label: '점수' },
  { path: 'brief', label: '기획서' },
];

function useCurrentStep(): number {
  const { pathname } = useLocation();
  if (pathname.endsWith('/reasons')) return 0; // 이유 고르기는 질문의 뒷부분이다
  return STEPS.findIndex(s => pathname.endsWith(`/${s.path}`));
}

/** 진행 단계. 지나온 단계는 진한 글자, 지금 단계는 회색 알약 모양. */
export function StepNav() {
  const { id } = useParams();
  const current = useCurrentStep();
  return (
    <nav aria-label="진행 단계">
      <ol className="steps">
        {STEPS.map((s, i) => (
          <li key={s.path}>
            <NavLink to={`/p/${id}/${s.path}`} aria-current={i === current ? 'step' : undefined} data-state={i < current ? 'done' : 'todo'}>
              {s.label}
            </NavLink>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** 머리글 아래 진행 막대. 같은 정보를 StepNav가 글로 알려 주므로 장식이다. */
export function StepProgress() {
  const current = useCurrentStep();
  return (
    <div className="progress" aria-hidden="true">
      <div style={{ width: `${((current + 1) / STEPS.length) * 100}%` }} />
    </div>
  );
}
