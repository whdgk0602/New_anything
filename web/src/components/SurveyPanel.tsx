import { useState } from 'react';
import type { ProjectView } from '@idea/shared';
import { closeSurvey, createSurvey } from '../api';
import { ErrorBox } from './ErrorBox';

/** 수요 검증 링크 만들기·복사·마감. 만드는 곳은 다듬기 화면이고, 점수 화면에는 링크가 있을 때만 나온다. */
export function SurveyPanel({ view, onChange, disabled = false }: { view: ProjectView; onChange: (v: ProjectView) => void; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [copied, setCopied] = useState(false);
  const survey = view.survey;

  async function run(action: () => Promise<ProjectView>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await action());
    } catch (err) {
      setError(err);
    }
    setBusy(false);
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false); // 복사 권한이 없으면 주소 칸을 직접 선택해 복사하면 된다
    }
  }

  return (
    <section className="survey-panel no-print" aria-labelledby="survey-title">
      <div className="survey-head">
        <div>
          <h2 id="survey-title" className="h2">실제 반응 모으기</h2>
          <p className="sub small">
            {survey
              ? '응답이 3명 이상 모인 후보는 점수 화면의 "수요" 칸에 자동으로 반영돼요.'
              : '친구들에게 보내 실제 반응을 모아요. 건너뛰어도 끝까지 진행할 수 있어요. 링크를 만들면 아이디어를 더 바꿀 수 없어요.'}
          </p>
        </div>
        {survey && (
          <div className="survey-status">
            <strong>응답 {survey.respondents}명</strong>
            {survey.closed ? (
              <span className="sub">응답을 마감했어요</span>
            ) : (
              <button type="button" className="btn btn-soft btn-small on-bg" disabled={busy} onClick={() => run(() => closeSurvey(view.id))}>
                응답 받기 마감
              </button>
            )}
          </div>
        )}
      </div>
      {survey ? (
        <SurveyLink url={`${location.origin}/v/${survey.id}`} copied={copied} onCopy={copy} />
      ) : (
        <div>
          <button type="button" className="btn btn-dark btn-wide-sm" disabled={busy || disabled} onClick={() => run(() => createSurvey(view.id))}>
            {busy ? '링크를 만들고 있어요…' : '응답 링크 만들기'}
          </button>
        </div>
      )}
      <ErrorBox error={error} />
    </section>
  );
}

function SurveyLink({ url, copied, onCopy }: { url: string; copied: boolean; onCopy: (url: string) => void }) {
  return (
    <div className="field">
      <span>응답 링크</span>
      <div className="survey-link">
        <input type="text" className="input" readOnly value={url} aria-label="응답 링크 주소" onFocus={e => e.currentTarget.select()} />
        <button type="button" className="btn btn-dark btn-wide-sm" onClick={() => onCopy(url)}>링크 복사</button>
        <span className="copied small" aria-live="polite">{copied ? '복사했어요' : ''}</span>
      </div>
    </div>
  );
}
