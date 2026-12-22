import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createProject } from '../api';
import { ErrorBox } from '../components/ErrorBox';
import { Logo } from '../components/Logo';

const CROSSED = [
  { idea: '배달 앱', why: '이미 있음' },
  { idea: 'AI 챗봇', why: '너무 흔함' },
  { idea: '자율주행 플랫폼', why: '혼자 2달 안에 못 만듦' },
];

export function Landing() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const project = await createProject();
      navigate(`/p/${project.id}/profile`);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  return (
    <div className="spread">
      <div className="spread-left">
        <p className="wordmark">
          <Logo />
          <span>아이디어 공책</span>
        </p>
        <div className="spread-main">
          <h1>프로젝트 주제, 내가 겪은 불편에서 고르세요</h1>
          <p className="lead">
            질문 몇 개에 답하면 후보를 만들고, 실제 웹 검색으로 비슷한 서비스를 확인한 뒤, 점수를 매겨 하나를 고릅니다.
            마지막에는 근거가 담긴 한 장짜리 기획서가 남아요. 가입은 필요 없어요.
          </p>
          <button type="button" className="btn btn-primary btn-lg btn-block-sm" onClick={start} disabled={busy}>
            {busy ? '준비하고 있어요…' : '시작하기'}
          </button>
          <ErrorBox error={error} onRetry={start} />
        </div>
      </div>

      <figure className="spread-right grid-paper" aria-label="아이디어를 지우고 하나를 고른 공책">
        <ul>
          {CROSSED.map(item => (
            <li key={item.idea} className="jot">
              <del className="jot-name">{item.idea}</del>
              <span className="sub">{item.why}</span>
            </li>
          ))}
          <li className="jot">
            <mark className="mark jot-name">동아리 회비 정산</mark>
            <span className="picked-why">내가 매달 겪는 문제</span>
          </li>
        </ul>
      </figure>
    </div>
  );
}
