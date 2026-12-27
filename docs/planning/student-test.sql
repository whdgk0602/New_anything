-- 대학생 테스트 결과 보기. Neon 화면의 SQL Editor에 붙여 넣고 실행한다(읽기만 한다).
-- 날짜(2026-01-01)를 테스트 시작일로 바꾸면 그 뒤의 기록만 센다. 두 곳을 모두 바꾼다.

-- 1. 단계마다 몇 명이 끝냈나 (같은 브라우저는 한 명)
WITH p AS (
  SELECT id, session_id FROM projects WHERE created_at::timestamptz >= TIMESTAMPTZ '2026-01-01 00:00+09'
), done AS (
  SELECT 'start' AS kind, session_id FROM p
  UNION
  SELECT e.kind, p.session_id FROM events e JOIN p ON p.id = e.project_id WHERE e.status < 400
)
SELECT s.label AS "단계", count(DISTINCT done.session_id)::int AS "사람 수"
FROM (VALUES (1, 'start', '시작'),
             (2, 'topic', '분야 추천 누르기 (선택)'),
             (3, 'profile', '질문 답하기'),
             (4, 'reasons', '이유 받기'),
             (5, 'candidates', '후보 받기'),
             (6, 'research', '비슷한 서비스 찾기'),
             (7, 'variants', '변형안 받기 (선택)'),
             (8, 'refine', '변형안 적용 (선택)'),
             (9, 'survey', '응답 링크 만들기 (선택)'),
             (10, 'scores', '점수 매기기'),
             (11, 'final', '최종 선택'),
             (12, 'brief', '기획서')) AS s(no, kind, label)
LEFT JOIN done ON done.kind = s.kind
GROUP BY s.no, s.label
ORDER BY s.no;

-- 2. 단계마다 걸린 시간과 실패 이유 (code가 비어 있으면 성공)
SELECT kind AS "단계", code, count(*)::int AS "횟수",
       round(percentile_cont(0.5) WITHIN GROUP (ORDER BY ms)::numeric / 1000, 1)::float AS "보통(초)",
       round(max(ms)::numeric / 1000, 1)::float AS "가장 긴(초)"
FROM events
WHERE created_at >= TIMESTAMPTZ '2026-01-01 00:00+09'
GROUP BY kind, code
ORDER BY kind, code NULLS FIRST;
