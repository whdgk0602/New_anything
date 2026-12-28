import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { QUESTIONS, type Constraints, type Profile, type QuestionKey } from '@idea/shared';
import { generateReasons, getProject, logTopic, saveProfile } from '../api';
import { ErrorBox } from '../components/ErrorBox';
import { TopicPicker } from '../components/TopicPicker';
import { Spinner, Working } from '../components/Working';

type Form = {
  wish: string;
  answers: Record<QuestionKey, string>;
  experience: string;
  periodWeeks: string;
  budgetKrw: string;
  hoursPerWeek: string;
  teamSize: string;
  skills: string;
  skillLevel: Constraints['skillLevel'];
};

const EMPTY: Form = {
  wish: '',
  answers: { recentHassle: '', appRegret: '', repeatInefficiency: '', interests: '' },
  experience: '',
  periodWeeks: '8',
  budgetKrw: '0',
  hoursPerWeek: '10',
  teamSize: '1',
  skills: '',
  skillLevel: 'intermediate',
};

function fromProfile(p: Profile): Form {
  return {
    wish: p.wish ?? '',
    answers: p.answers,
    experience: p.experience,
    periodWeeks: String(p.constraints.periodWeeks),
    budgetKrw: String(p.constraints.budgetKrw),
    hoursPerWeek: String(p.constraints.hoursPerWeek ?? EMPTY.hoursPerWeek),
    teamSize: String(p.constraints.teamSize ?? EMPTY.teamSize),
    skills: p.constraints.skills.join(', '),
    skillLevel: p.constraints.skillLevel,
  };
}

function toProfile(f: Form): Profile {
  return {
    wish: f.wish,
    answers: f.answers,
    experience: f.experience,
    constraints: {
      periodWeeks: Number(f.periodWeeks),
      budgetKrw: Number(f.budgetKrw),
      hoursPerWeek: Number(f.hoursPerWeek),
      teamSize: Number(f.teamSize),
      skills: f.skills.split(',').map(s => s.trim()).filter(Boolean),
      skillLevel: f.skillLevel,
    },
  };
}

export function ProfilePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState<Form>(EMPTY);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getProject(id)
      .then(p => {
        if (p.profile) setForm(fromProfile(p.profile));
      })
      .catch(setLoadError);
  }, [id]);

  const setAnswer = (key: QuestionKey, value: string) => setForm(f => ({ ...f, answers: { ...f.answers, [key]: value } }));

  /** 고른 분야를 관심 칸에 이어 적는다. 이미 있으면 그대로 둔다. */
  function pickTopic(name: string) {
    const now = form.answers.interests.trim();
    if (!now.includes(name)) setAnswer('interests', now ? `${now}, ${name}` : name);
    logTopic(id).catch(() => {}); // 기록일 뿐이라 실패해도 알리지 않는다
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await saveProfile(id, toProfile(form));
      await generateReasons(id);
      navigate(`/p/${id}/reasons`);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  if (loadError) return <ErrorBox error={loadError} />;

  return (
    <form className="stack narrow" onSubmit={submit}>
      <div className="page-head">
        <h1>나에 대해 적어 주세요</h1>
        <p className="sub">하나만 답해도 괜찮아요. 많이 적을수록 후보가 나에게 맞춰져요.</p>
      </div>

      <section className="tile form-tile" aria-labelledby="sec-wish">
        <h2 id="sec-wish" className="section-label">해보고 싶은 것</h2>
        <label className="field">
          <span>해보고 싶은 게 있다면 편하게 적어 주세요 (선택)</span>
          <textarea
            className="input"
            rows={3}
            placeholder="예: 러닝 기록으로 뭔가 만들어 보고 싶어요. 아직 막연해도 괜찮아요."
            value={form.wish}
            disabled={busy}
            onChange={e => setForm({ ...form, wish: e.target.value })}
          />
        </label>
      </section>

      <section className="tile form-tile" aria-labelledby="sec-hassle">
        <h2 id="sec-hassle" className="section-label">최근의 불편과 관심</h2>
        {QUESTIONS.map(q => (
          <label key={q.key} className="field">
            <span>{q.label}</span>
            <textarea className="input" rows={2} placeholder={q.example} value={form.answers[q.key]} disabled={busy} onChange={e => setAnswer(q.key, e.target.value)} />
          </label>
        ))}
        <TopicPicker disabled={busy} onPick={pickTopic} />
        <label className="field">
          <span>해본 프로젝트나 경험</span>
          <textarea className="input" rows={2} placeholder="예: 수업에서 게시판을 만들어 봤어요. 카페 알바를 1년 했어요." value={form.experience} disabled={busy} onChange={e => setForm({ ...form, experience: e.target.value })} />
        </label>
      </section>

      <section className="tile form-tile" aria-labelledby="sec-constraints">
        <h2 id="sec-constraints" className="section-label">현실적인 조건</h2>
        <div className="field-pair">
          <label className="field">
            <span>기간(주)</span>
            <input type="number" inputMode="numeric" className="input num" min={1} max={52} value={form.periodWeeks} disabled={busy} onChange={e => setForm({ ...form, periodWeeks: e.target.value })} />
          </label>
          <label className="field">
            <span>예산(원)</span>
            <input type="number" inputMode="numeric" className="input num" min={0} step={1000} value={form.budgetKrw} disabled={busy} onChange={e => setForm({ ...form, budgetKrw: e.target.value })} />
          </label>
        </div>
        <div className="field-pair">
          <label className="field">
            <span>1인당 주간 시간</span>
            <input type="number" inputMode="numeric" className="input num" min={1} max={80} value={form.hoursPerWeek} disabled={busy} onChange={e => setForm({ ...form, hoursPerWeek: e.target.value })} />
          </label>
          <label className="field">
            <span>인원(나 포함)</span>
            <input type="number" inputMode="numeric" className="input num" min={1} max={10} value={form.teamSize} disabled={busy} onChange={e => setForm({ ...form, teamSize: e.target.value })} />
          </label>
        </div>
        <label className="field">
          <span>쓸 수 있는 기술</span>
          <input type="text" className="input" placeholder="쉼표로 구분, 예: React, Node.js" value={form.skills} disabled={busy} onChange={e => setForm({ ...form, skills: e.target.value })} />
        </label>
        <label className="field">
          <span>개발 수준</span>
          <select className="input" value={form.skillLevel} disabled={busy} onChange={e => setForm({ ...form, skillLevel: e.target.value as Form['skillLevel'] })}>
            <option value="beginner">처음 배우는 중</option>
            <option value="intermediate">프로젝트 경험 있음</option>
            <option value="advanced">익숙함</option>
          </select>
        </label>
      </section>

      <ErrorBox error={error} />
      {busy && <Working />}
      <button type="submit" className="btn btn-primary btn-wide btn-lg" disabled={busy}>
        {busy && <Spinner />}
        {busy ? 'AI가 답변을 읽고 있어요…' : '다음'}
      </button>
    </form>
  );
}
