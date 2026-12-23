/** A4 높이(297mm)에서 반올림 오차만큼 뺀 값. CSS의 1mm는 항상 96/25.4px이다. */
const PAGE_HEIGHT = (296.5 * 96) / 25.4;

/** 글자 크기 단계. 0이 시안 크기이고, 뒤로 갈수록 작다. 실제 크기는 print.css에 있다. */
const DENSITIES = [0, 1, 2] as const;
export type PaperFit = { density: (typeof DENSITIES)[number]; overflow: boolean };

/**
 * 기획서를 인쇄 크기로 복사해 높이를 재고, A4 한 장에 들어가는 가장 큰 글자 단계를 고른다.
 * 가장 작은 단계로도 넘치면 overflow가 true다. 화면 폭과 상관없이 같은 결과가 나온다.
 */
export function fitToPaper(sheet: HTMLElement): PaperFit {
  const copy = sheet.cloneNode(true) as HTMLElement;
  copy.classList.add('is-paper');
  copy.setAttribute('aria-hidden', 'true');
  document.body.append(copy);
  try {
    for (const density of DENSITIES) {
      copy.dataset.density = String(density);
      if (copy.scrollHeight <= PAGE_HEIGHT) return { density, overflow: false };
    }
    return { density: 2, overflow: true };
  } finally {
    copy.remove();
  }
}
