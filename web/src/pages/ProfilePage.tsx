import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { QUESTIONS, type Constraints, type Profile, type QuestionKey } from '@idea/shared';
import { generateCandidates, getProject, saveProfile } from '../api';
import { ErrorBox } from '../components/ErrorBox';
import { Working } from '../components/Working';

type Form = {
  answers: Record<QuestionKey, string>;
  experience: string;
  periodWeeks: string;
  budgetKrw: string;
  skills: string;
  skillLevel: Constraints['skillLevel'];
};

const EMPTY: Form = {
  answers: { recentHassle: '', appRegret: '', repeatInefficiency: '', interests: '' },
  experience: '',
  periodWeeks: '8',
  budgetKrw: '0',
  skills: '',
  skillLevel: 'intermediate',
};

function fromProfile(p: Profile): Form {
  return {
    answers: p.answers,
    experience: p.experience,
    periodWeeks: String(p.constraints.periodWeeks),
    budgetKrw: String(p.constraints.budgetKrw),
    skills: p.constraints.skills.join(', '),
    skillLevel: p.constraints.skillLevel,
  };
}

function toProfile(f: Form): Profile {
  return {
    answers: f.answers,
    experience: f.experience,
    constraints: {
      periodWeeks: Number(f.periodWeeks),
      budgetKrw: Number(f.budgetKrw),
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
      .then(p => p.profile && setForm(fromProfile(p.profile)))
      .catch(setLoadError);
  }, [id]);

  const setAnswer = (key: QuestionKey, value: string) => setForm(f => ({ ...f, answers: { ...f.answers, [key]: value } }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await saveProfile(id, toProfile(form));
      await generateCandidates(id);
      navigate(`/p/${id}/candidates`);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  if (loadError) return <ErrorBox error={loadError} />;

  return (
    <form className="stack" onSubmit={submit}>
      <div className="page-head">
        <h1>나에 대해 적어 주세요</h1>
        <p className="sub">하나만 답해도 괜찮아요. 많이 적을수록 후보가 나에게 맞춰져요.</p>
      </div>

      <section className="sheet split" aria-labelledby="sec-hassle">
        <div className="split-aside">
          <h2 id="sec-hassle" className="h2">최근의 불편과 관심</h2>
        </div>
        <div className="split-body">
          {QUESTIONS.map(q => (
            <label key={q.key} className="field">
              <span>{q.label}</span>
              <textarea rows={2} value={form.answers[q.key]} disabled={busy} onChange={e => setAnswer(q.key, e.target.value)} />
            </label>
          ))}
          <label className="field">
            <span>해본 프로젝트나 경험</span>
            <textarea rows={2} value={form.experience} disabled={busy} onChange={e => setForm({ ...form, experience: e.target.value })} />
          </label>
        </div>
      </section>

      <section className="sheet split" aria-labelledby="sec-constraints">
        <div className="split-aside">
          <h2 id="sec-constraints" className="h2">현실적인 조건</h2>
        </div>
        <div className="split-body field-grid">
          <label className="field">
            <span>기간(주)</span>
            <input type="number" inputMode="numeric" className="num" min={1} max={52} value={form.periodWeeks} disabled={busy} onChange={e => setForm({ ...form, periodWeeks: e.target.value })} />
          </label>
          <label className="field">
            <span>예산(원)</span>
            <input type="number" inputMode="numeric" className="num" min={0} step={1000} value={form.budgetKrw} disabled={busy} onChange={e => setForm({ ...form, budgetKrw: e.target.value })} />
          </label>
          <label className="field">
            <span>쓸 수 있는 기술</span>
            <input type="text" placeholder="쉼표로 구분, 예: React, Node.js" value={form.skills} disabled={busy} onChange={e => setForm({ ...form, skills: e.target.value })} />
          </label>
          <label className="field">
            <span>개발 수준</span>
            <select value={form.skillLevel} disabled={busy} onChange={e => setForm({ ...form, skillLevel: e.target.value as Form['skillLevel'] })}>
              <option value="beginner">처음 배우는 중</option>
              <option value="intermediate">프로젝트 경험 있음</option>
              <option value="advanced">익숙함</option>
            </select>
          </label>
        </div>
      </section>

      <ErrorBox error={error} />
      {busy && <Working />}
      <div className="actions-end">
        <button type="submit" className="btn btn-primary btn-block-sm" disabled={busy}>
          {busy ? 'AI가 후보를 만들고 있어요…' : '후보 받기'}
        </button>
      </div>
    </form>
  );
}
