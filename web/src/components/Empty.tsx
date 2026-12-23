import type { ReactNode } from 'react';

/** 빈 상태: 빈 공책 그림과 안내, 다음에 할 일 버튼. */
export function Empty({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="tile empty">
      <svg width="84" height="92" viewBox="0 0 84 92" aria-hidden="true">
        <rect x="6" y="12" width="68" height="74" rx="14" fill="#ffdf3d" transform="rotate(-5 40 49)" />
        <rect x="12" y="12" width="66" height="74" rx="13" fill="#fff" stroke="#e8ebef" strokeWidth="2" />
        <path d="M26 36h38M26 50h38M26 64h22" stroke="#dfe3e8" strokeWidth="5" strokeLinecap="round" />
        <rect x="27" y="4" width="6" height="18" rx="3" fill="#4a5160" />
        <rect x="42" y="4" width="6" height="18" rx="3" fill="#4a5160" />
        <rect x="57" y="4" width="6" height="18" rx="3" fill="#4a5160" />
      </svg>
      <div className="empty-body">
        <p>{message}</p>
        {children}
      </div>
    </div>
  );
}
