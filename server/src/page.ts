import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const HOME_TITLE = '아이디어 공책';
const SURVEY_TITLE = '이런 서비스, 필요할까요?';
const SURVEY_DESCRIPTION = '친구가 만들 프로젝트 아이디어예요. 후보마다 두 가지만 골라 주세요. 1분이면 끝나요.';

/**
 * 메신저의 링크 미리보기는 자바스크립트를 실행하지 않고 HTML의 og 태그만 읽는다.
 * 그래서 응답 링크(/v/…)에는 제목과 설명을 바꾼 HTML을 준다. 아이디어 내용은 미리보기에 넣지 않는다.
 * 미리보기 그림은 전체 주소여야 해서 publicUrl을 앞에 붙인다.
 */
export function loadPages(staticDir: string, publicUrl = ''): { home: string; survey: string } {
  const home = readFileSync(join(staticDir, 'index.html'), 'utf8').replace('content="/og.png"', `content="${publicUrl.replace(/\/$/, '')}/og.png"`);
  const survey = home
    .replace(`property="og:title" content="${HOME_TITLE}"`, `property="og:title" content="${SURVEY_TITLE}"`)
    .replace(/(property="og:description" content=")[^"]*/, `$1${SURVEY_DESCRIPTION}`);
  return { home, survey };
}
