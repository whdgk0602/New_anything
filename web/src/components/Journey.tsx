import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CRITERIA, QUESTIONS, REFINE_KINDS, type Constraints, type ProjectView } from '@idea/shared';

const LEVEL: Record<Constraints['skillLevel'], string> = { beginner: '처음 배우는 중', intermediate: '프로젝트 경험 있음', advanced: '익숙함' };

/** 기획서까지 오면서 적고 고른 것. 저장된 값을 그대로 보여 주고, 단계마다 돌아가는 길을 둔다. */
export function Journey({ view }: { view: ProjectView }) {
  const { profile } = view;
  if (!profile) return null;
  const c = profile.constraints;
  const answers = [
    { label: '해보고 싶은 것', text: profile.wish },
    ...QUESTIONS.map(q => ({ label: q.label, text: profile.answers[q.key] })),
    { label: '해본 프로젝트나 경험', text: profile.experience },
  ].filter(a => a.text?.trim());
  const conditions = [
    `${c.periodWeeks}주`,
    c.hoursPerWeek && `1인당 주 ${c.hoursPerWeek}시간`,
    c.teamSize && `${c.teamSize}명`,
    `예산 ${c.budgetKrw.toLocaleString('ko-KR')}원`,
    LEVEL[c.skillLevel],
    c.skills.join(', '),
  ].filter(Boolean).join(' · ');
  const chosen = view.reasons?.chosen ?? [];
  const picked = view.candidates.filter(x => x.interested);
  const others = view.candidates.filter(x => !x.interested);
  const refined = picked.filter(x => x.refinement);
  const scored = picked.filter(x => x.scores);

  return (
    <section className="stack journey no-print" aria-labelledby="journey-title">
      <div>
        <h2 id="journey-title" className="h2">여기까지 온 기록</h2>
        <p className="sub">돌아가서 바꿔도 괜찮아요. 지금 기획서는 "이전 기획서"에 남아요.</p>
      </div>
      <div>
        <Step title="질문에 적은 것" summary={`답변 ${answers.length}개`} to={`/p/${view.id}/profile`}>
          <dl>
            {answers.map(a => <div key={a.label}><dt>{a.label}</dt><dd>{a.text}</dd></div>)}
            <div><dt>현실적인 조건</dt><dd>{conditions}</dd></div>
          </dl>
        </Step>
        {view.reasons && (
          <Step title="고른 이유" summary={chosen.length > 0 ? `${chosen.length}개` : '고르지 않음'} to={`/p/${view.id}/reasons`}>
            {chosen.length > 0
              ? <ul>{chosen.map((r, i) => <li key={i}>{r.reason}</li>)}</ul>
              : <p>이유를 고르지 않고 후보를 받았어요.</p>}
          </Step>
        )}
        <Step title="후보" summary={`${view.candidates.length}개 중 ${picked.length}개 고름`} to={`/p/${view.id}/candidates`}>
          <dl>
            <div><dt>고른 후보</dt><dd><ul>{picked.map(x => <li key={x.id}>{x.refinement?.original.title ?? x.title}</li>)}</ul></dd></div>
            {others.length > 0 && <div><dt>고르지 않은 후보</dt><dd><ul>{others.map(x => <li key={x.id}>{x.title}</li>)}</ul></dd></div>}
          </dl>
        </Step>
        <Step title="다듬은 것" summary={refined.length > 0 ? `${refined.length}개` : '그대로 둠'} to={`/p/${view.id}/refine`}>
          {refined.length > 0 ? (
            <dl>
              {refined.map(x => (
                <div key={x.id}>
                  <dt>{REFINE_KINDS.find(k => k.key === x.refinement!.kind)?.label}</dt>
                  <dd>{x.refinement!.original.title} → {x.title}<br />{x.refinement!.change}</dd>
                </div>
              ))}
            </dl>
          ) : <p>처음 받은 아이디어를 그대로 썼어요.</p>}
        </Step>
        {scored.length > 1 && (
          <Step title="점수" summary={`${scored.length}개 비교`} to={`/p/${view.id}/scoring`}>
            <dl>
              <div><dt>가중치</dt><dd>{CRITERIA.map(k => `${k.label} ${view.weights[k.key]}`).join(' · ')}</dd></div>
              {scored.map(x => <div key={x.id}><dt>{x.title}</dt><dd>{CRITERIA.map(k => `${k.label} ${x.scores![k.key]}점`).join(' · ')}</dd></div>)}
            </dl>
          </Step>
        )}
      </div>
    </section>
  );
}

function Step({ title, summary, to, children }: { title: string; summary: string; to: string; children: ReactNode }) {
  return (
    <details className="tile">
      <summary><span className="journey-name">{title}</span> <span className="sub small">{summary}</span></summary>
      <div className="journey-body">
        {children}
        <Link className="btn btn-soft btn-small" to={to} aria-label={`${title}부터 다시`}>이 단계부터 다시</Link>
      </div>
    </details>
  );
}
