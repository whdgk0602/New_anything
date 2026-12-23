import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createProject } from '../api';
import { ErrorBox } from '../components/ErrorBox';
import { Logo } from '../components/Logo';
import { ResumeList } from '../components/ResumeList';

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
    <div className="landing">
      <div className="wrap">
        <p className="brand">
          <Logo />
          <span>아이디어 공책</span>
        </p>
        <div className="hero">
          <div className="hero-text">
            <h1>프로젝트 주제, 내가 겪은 불편에서 고르세요</h1>
            <p className="lead">
              질문 몇 개에 답하면 후보를 만들고, 실제 웹 검색으로 비슷한 서비스를 확인한 뒤, 점수를 매겨 하나를 고릅니다.
              마지막에는 근거가 담긴 한 장짜리 기획서가 남아요. 가입은 필요 없어요.
            </p>
            <button type="button" className="btn btn-primary" onClick={start} disabled={busy}>
              {busy ? '준비하고 있어요…' : '시작하기'}
            </button>
            <ErrorBox error={error} onRetry={start} />
            <ResumeList />
          </div>
          <Notebook />
        </div>
      </div>
    </div>
  );
}

/** 아이디어를 지우고 하나를 고른 공책 그림 */
function Notebook() {
  return (
    <figure className="book" aria-label="아이디어를 지우고 하나를 고른 공책">
      <div className="book-cover" />
      <div className="book-page">
        <div className="book-rings" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
        <ul>
          {CROSSED.map(item => (
            <li key={item.idea}>
              <del className="book-name">{item.idea}</del>
              <span className="sub small">{item.why}</span>
            </li>
          ))}
          <li>
            <span><mark className="mark book-name">동아리 회비 정산</mark></span>
            <span className="small picked-why">내가 매달 겪는 문제</span>
          </li>
        </ul>
      </div>
      <svg className="book-pen" viewBox="0 0 92 220" aria-hidden="true">
        <g transform="rotate(14 46 110)">
          <path d="M36 186h20l-3 22-14 7z" fill="#f0c400" />
          <path d="M30 160h32l-5 28H35z" fill="#4a5160" />
          <rect x="26" y="54" width="40" height="110" rx="10" fill="#ffdf3d" />
          <rect x="26" y="54" width="13" height="110" rx="6.5" fill="#ffeb80" />
          <rect x="26" y="12" width="40" height="56" rx="11" fill="#4a5160" />
          <rect x="59" y="22" width="11" height="60" rx="5.5" fill="#363c48" />
        </g>
      </svg>
    </figure>
  );
}
