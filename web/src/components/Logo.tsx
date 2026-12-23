/** 서비스 표시: 고리가 달린 노란 공책에 체크. public/logo.svg와 같은 그림이다. */
export function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="3" y="4" width="22" height="22" rx="7" fill="#ffdf3d" />
      <rect x="8.5" y="1.5" width="3" height="7" rx="1.5" fill="#24272e" />
      <rect x="16.5" y="1.5" width="3" height="7" rx="1.5" fill="#24272e" />
      <path d="M9 16.4l3.4 3.2 6.6-6.8" fill="none" stroke="#24272e" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
