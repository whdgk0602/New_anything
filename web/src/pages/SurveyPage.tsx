import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { DemandAnswer, PublicSurvey, WouldUse } from '@idea/shared';
import { getSurvey, submitResponse } from '../api';
import { ErrorBox } from '../components/ErrorBox';
import { Logo } from '../components/Logo';

type Draft = Record<string, { experienced?: boolean; wouldUse?: WouldUse }>;

const WOULD_USE: { value: WouldUse; label: string }[] = [
  { value: 'yes', label: '쓰겠다' },
  { value: 'maybe', label: '아마도' },
  { value: 'no', label: '안 쓰겠다' },
];

/** 응답자 페이지. 로그인 없이 링크만으로 들어와 후보마다 두 문항에 답한다. */
export function SurveyPage() {
  const { surveyId = '' } = useParams();
  const [survey, setSurvey] = useState<PublicSurvey | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<unknown>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    getSurvey(surveyId).then(setSurvey).catch(setLoadError);
  }, [surveyId]);

  if (loadError) return <main className="survey-page"><ErrorBox error={loadError} /></main>;
  if (!survey) return <main className="survey-page"><p className="sub">불러오는 중…</p></main>;

  let notice: string | null = null;
  if (done) notice = '응답해 주셔서 고마워요!';
  else if (survey.alreadyResponded) notice = '이미 응답했어요. 참여해 주셔서 고마워요.';
  else if (survey.closed) notice = '응답이 마감됐어요.';

  const complete = survey.candidates.every(c => draft[c.id]?.experienced !== undefined && draft[c.id]?.wouldUse !== undefined);
  const set = (cid: string, patch: Draft[string]) => setDraft(d => ({ ...d, [cid]: { ...d[cid], ...patch } }));

  async function send() {
    setSending(true);
    setSendError(null);
    try {
      const answers = Object.fromEntries(survey!.candidates.map(c => [c.id, draft[c.id] as DemandAnswer]));
      await submitResponse(surveyId, { answers, comment: comment.trim() });
      setDone(true);
    } catch (err) {
      setSendError(err);
    }
    setSending(false);
  }

  return (
    <main className="survey-page">
      <p className="brand">
        <Logo />
        <span>아이디어 공책</span>
      </p>
      <h1>이런 서비스, 필요할까요?</h1>
      {notice ? (
        <p className="tile survey-notice">{notice}</p>
      ) : (
        <>
          <p className="sub">친구가 만들 프로젝트 아이디어예요. 후보마다 두 가지만 골라 주세요. 1분이면 끝나요.</p>
          {survey.candidates.map(c => (
            <fieldset key={c.id} className="tile survey-item">
              <legend className="h2">{c.title}</legend>
              <dl className="choice-detail">
                <dt className="key">해결할 문제</dt>
                <dd>{c.problem}</dd>
                <dt className="key">쓸 사람</dt>
                <dd>{c.target}</dd>
              </dl>
              <RadioRow
                name={`exp-${c.id}`}
                question="이 문제를 겪어본 적 있나요?"
                options={[{ value: 'true', label: '있다' }, { value: 'false', label: '없다' }]}
                value={draft[c.id]?.experienced === undefined ? undefined : String(draft[c.id]?.experienced)}
                onChange={v => set(c.id, { experienced: v === 'true' })}
              />
              <RadioRow
                name={`use-${c.id}`}
                question="이런 서비스가 있으면 써 보겠어요?"
                options={WOULD_USE}
                value={draft[c.id]?.wouldUse}
                onChange={v => set(c.id, { wouldUse: v as WouldUse })}
              />
            </fieldset>
          ))}
          <label className="tile field">
            <span>한 줄 의견 (선택)</span>
            <textarea className="input" maxLength={200} rows={2} placeholder="어떤 아이디어에 대한 의견인지 함께 적어 주세요" value={comment} onChange={e => setComment(e.target.value)} />
          </label>
          <ErrorBox error={sendError} />
          <button type="button" className="btn btn-primary btn-lg btn-wide" disabled={!complete || sending} onClick={send}>
            {sending ? '보내는 중…' : '응답 보내기'}
          </button>
        </>
      )}
    </main>
  );
}

/** 질문 하나와 큰 선택 버튼들. 실제 라디오 버튼을 투명하게 덮어 휴대폰에서도 넓게 누르고, 키보드로도 고를 수 있다. */
function RadioRow(props: {
  name: string; question: string; options: { value: string; label: string }[];
  value: string | undefined; onChange: (v: string) => void;
}) {
  const { name, question, options, value, onChange } = props;
  return (
    <div className="question" role="radiogroup" aria-label={question}>
      <span className="question-label" aria-hidden="true">{question}</span>
      <div className="pick">
        {options.map(o => (
          <label key={o.value}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
