import { useState } from 'react';
import type { ProjectView } from '@idea/shared';
import { closeSurvey, createSurvey } from '../api';
import { ErrorBox } from './ErrorBox';

/** 수요 검증 링크 만들기·복사·마감. 조사 결과 화면과 점수 화면에서 같이 쓴다. */
export function SurveyPanel({ view, onChange }: { view: ProjectView; onChange: (v: ProjectView) => void }) {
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
    <section className="sheet split survey-panel no-print" aria-labelledby="survey-title">
      <div className="split-aside">
        <h2 id="survey-title" className="h2">실제 반응 모으기</h2>
        <p className="sub small">
          {survey
            ? '응답이 3명 이상 모인 후보는 점수 화면의 "수요" 칸에 자동으로 반영돼요.'
            : '친구들에게 보내 실제 반응을 모아요. 건너뛰어도 끝까지 진행할 수 있어요.'}
        </p>
      </div>
      <div className="split-body">
        {!survey ? (
          <div>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(() => createSurvey(view.id))}>
              {busy ? '링크를 만들고 있어요…' : '응답 링크 만들기'}
            </button>
          </div>
        ) : (
          <SurveyLink
            url={`${location.origin}/v/${survey.id}`}
            respondents={survey.respondents}
            closed={survey.closed}
            busy={busy}
            copied={copied}
            onCopy={copy}
            onClose={() => run(() => closeSurvey(view.id))}
          />
        )}
        <ErrorBox error={error} />
      </div>
    </section>
  );
}

function SurveyLink(props: {
  url: string; respondents: number; closed: boolean; busy: boolean; copied: boolean;
  onCopy: (url: string) => void; onClose: () => void;
}) {
  const { url, respondents, closed, busy, copied, onCopy, onClose } = props;
  return (
    <>
      <div className="field">
        <span>응답 링크</span>
        <div className="survey-link">
          <input type="text" readOnly value={url} aria-label="응답 링크 주소" onFocus={e => e.currentTarget.select()} />
          <button type="button" className="btn btn-secondary btn-block-sm" onClick={() => onCopy(url)}>링크 복사</button>
          <span className="copied" aria-live="polite">{copied ? '복사했어요' : ''}</span>
        </div>
      </div>
      <div className="survey-status">
        <strong>응답 {respondents}명</strong>
        {closed ? (
          <span className="sub">응답을 마감했어요</span>
        ) : (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>응답 받기 마감</button>
        )}
      </div>
    </>
  );
}
