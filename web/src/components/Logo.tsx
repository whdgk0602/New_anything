/** 서비스 표시: 모눈 한 칸에 더하기, 한쪽 칸만 형광펜. */
export function Logo() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="4" fill="#fff" stroke="#1b2440" strokeWidth="2" />
      <rect x="12" y="12" width="7" height="7" fill="#ffe94d" />
      <path d="M12 5v14M5 12h14" stroke="#1b2440" strokeWidth="1.5" />
    </svg>
  );
}
