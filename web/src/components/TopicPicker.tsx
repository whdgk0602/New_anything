import { useEffect, useState } from 'react';
import type { WeeklyTopics } from '@idea/shared';
import { getTopics } from '../api';

/** 쓸 말이 떠오르지 않는 사람을 위한 이번 주 분야. 받지 못하면 아무것도 보이지 않는다. */
export function TopicPicker({ disabled, onPick }: { disabled: boolean; onPick: (name: string) => void }) {
  const [data, setData] = useState<WeeklyTopics | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => { getTopics().then(setData).catch(() => {}); }, []);
  if (!data) return null;
  const [, month, day] = data.week.split('-').map(Number);

  return (
    <div className="topics" role="group" aria-label="요즘 관심이 많은 분야">
      <p className="sub small">떠오르는 게 없다면, 요즘 관심이 많은 분야예요. ({month}월 {day}일 주 기준)</p>
      <div className="topic-list">
        {data.topics.map(t => (
          <button key={t.name} type="button" className="btn btn-soft btn-small" disabled={disabled} onClick={() => { setPicked(t.name); onPick(t.name); }}>
            {t.name}
          </button>
        ))}
      </div>
      <p role="status">{picked && `"${picked}"에서 불편했던 적이 있나요? 떠오르는 일을 위에 이어서 적어 주세요.`}</p>
      <p className="sub small">
        출처:{' '}
        {data.topics.map((t, i) => (
          <span key={t.name}>{i > 0 && ', '}<a href={t.url} target="_blank" rel="noreferrer">{t.name}</a></span>
        ))}
      </p>
    </div>
  );
}
