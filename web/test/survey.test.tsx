import { screen, within } from '@testing-library/react';
import type { Candidate, ProjectView, PublicSurvey, Research, SurveyView } from '@idea/shared';
import * as api from '../src/api';
import { ApiFailure } from '../src/api';
import { emptyProjectView, renderAt } from './utils';

vi.mock('../src/api', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/api')>();
  return {
    ...actual,
    getProject: vi.fn(), createSurvey: vi.fn(), closeSurvey: vi.fn(), getSurvey: vi.fn(), submitResponse: vi.fn(),
  };
});

const research: Research = { competitors: [], differentiation: '', searchedAt: '2026-12-22T00:00:00Z' };
const cand = (id: string): Candidate => ({
  id, projectId: 'x', title: `후보${id}`, problem: `문제${id}`, target: '대학생',
  interested: true, shortlisted: false, scores: null, research,
});
const survey = (over: Partial<SurveyView> = {}): SurveyView => ({
  id: 's1', closed: false, candidateIds: ['a', 'b'], respondents: 0, results: {}, comments: [], ...over,
});
const view = (s: SurveyView | null): ProjectView => ({ ...emptyProjectView, step: 'research', candidates: [cand('a'), cand('b')], survey: s });

describe('응답 링크 패널 (조사 결과 화면)', () => {
  test('링크가 없으면 만들기 버튼과 안내, 누르면 주소와 응답 수가 보인다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(view(null));
    vi.mocked(api.createSurvey).mockResolvedValue(view(survey()));
    const { user } = renderAt('/p/x/research');
    expect(await screen.findByText(/건너뛰어도 끝까지 진행할 수 있어요/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '응답 링크 만들기' }));
    expect(api.createSurvey).toHaveBeenCalledWith('x');
    expect(await screen.findByRole('textbox', { name: '응답 링크 주소' })).toHaveValue(`${location.origin}/v/s1`);
    expect(screen.getByText('응답 0명')).toBeInTheDocument();
  });

  test('링크 복사를 누르면 클립보드에 주소가 들어가고 "복사했어요"', async () => {
    vi.mocked(api.getProject).mockResolvedValue(view(survey({ respondents: 4 })));
    const { user } = renderAt('/p/x/research');
    expect(await screen.findByText('응답 4명')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '링크 복사' }));
    expect(await navigator.clipboard.readText()).toBe(`${location.origin}/v/s1`);
    expect(await screen.findByText('복사했어요')).toBeInTheDocument();
  });

  test('마감을 누르면 closeSurvey를 부르고 마감 문구가 보인다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(view(survey()));
    vi.mocked(api.closeSurvey).mockResolvedValue(view(survey({ closed: true })));
    const { user } = renderAt('/p/x/research');
    await user.click(await screen.findByRole('button', { name: '응답 받기 마감' }));
    expect(api.closeSurvey).toHaveBeenCalledWith('x');
    expect(await screen.findByText('응답을 마감했어요')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '응답 받기 마감' })).not.toBeInTheDocument();
  });

  test('링크 만들기가 실패하면 서버 문구를 보여준다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(view(null));
    vi.mocked(api.createSurvey).mockRejectedValue(new ApiFailure(400, 'RESEARCH_REQUIRED', '먼저 비슷한 서비스를 찾아 주세요.'));
    const { user } = renderAt('/p/x/research');
    await user.click(await screen.findByRole('button', { name: '응답 링크 만들기' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('먼저 비슷한 서비스를 찾아 주세요.');
  });
});

describe('응답자 페이지', () => {
  const pub = (over: Partial<PublicSurvey> = {}): PublicSurvey => ({
    id: 's1', closed: false, alreadyResponded: false,
    candidates: [
      { id: 'a', title: '회비 정산', problem: '누가 냈는지 헷갈림', target: '동아리' },
      { id: 'b', title: '스터디 출석', problem: '출석 체크가 번거로움', target: '스터디' },
    ],
    ...over,
  });

  async function answerAll(user: ReturnType<typeof renderAt>['user']) {
    const a = await screen.findByRole('group', { name: '회비 정산' });
    await user.click(within(a).getByRole('radio', { name: '있다' }));
    await user.click(within(a).getByRole('radio', { name: '쓰겠다' }));
    const b = screen.getByRole('group', { name: '스터디 출석' });
    await user.click(within(b).getByRole('radio', { name: '없다' }));
    await user.click(within(b).getByRole('radio', { name: '아마도' }));
  }

  test('후보의 문제와 대상을 보여주고, 모든 문항을 답해야 보내기 버튼이 켜진다', async () => {
    vi.mocked(api.getSurvey).mockResolvedValue(pub());
    const { user } = renderAt('/v/s1');
    expect(await screen.findByText('누가 냈는지 헷갈림')).toBeInTheDocument();
    expect(screen.getByText('동아리')).toBeInTheDocument();
    const send = screen.getByRole('button', { name: '응답 보내기' });
    expect(send).toBeDisabled();
    const a = screen.getByRole('group', { name: '회비 정산' });
    await user.click(within(a).getByRole('radio', { name: '있다' }));
    await user.click(within(a).getByRole('radio', { name: '쓰겠다' }));
    expect(send).toBeDisabled();
    const b = screen.getByRole('group', { name: '스터디 출석' });
    await user.click(within(b).getByRole('radio', { name: '없다' }));
    await user.click(within(b).getByRole('radio', { name: '아마도' }));
    expect(send).toBeEnabled();
  });

  test('보낸 내용이 정확하고, 보내면 감사 문구', async () => {
    vi.mocked(api.getSurvey).mockResolvedValue(pub());
    vi.mocked(api.submitResponse).mockResolvedValue({ ok: true });
    const { user } = renderAt('/v/s1');
    await answerAll(user);
    const comment = screen.getByRole('textbox', { name: '한 줄 의견 (선택)' });
    expect(comment).toHaveAttribute('maxLength', '200');
    await user.type(comment, '두 번째가 필요해요');
    await user.click(screen.getByRole('button', { name: '응답 보내기' }));
    expect(api.submitResponse).toHaveBeenCalledWith('s1', {
      answers: { a: { experienced: true, wouldUse: 'yes' }, b: { experienced: false, wouldUse: 'maybe' } },
      comment: '두 번째가 필요해요',
    });
    expect(await screen.findByText('응답해 주셔서 고마워요!')).toBeInTheDocument();
  });

  test('마감됐거나 이미 응답했으면 폼 대신 안내 문구', async () => {
    vi.mocked(api.getSurvey).mockResolvedValueOnce(pub({ closed: true }));
    renderAt('/v/s1');
    expect(await screen.findByText('응답이 마감됐어요.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '응답 보내기' })).not.toBeInTheDocument();
  });

  test('이미 응답한 브라우저는 안내 문구', async () => {
    vi.mocked(api.getSurvey).mockResolvedValueOnce(pub({ alreadyResponded: true }));
    renderAt('/v/s1');
    expect(await screen.findByText('이미 응답했어요. 참여해 주셔서 고마워요.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '응답 보내기' })).not.toBeInTheDocument();
  });

  test('없는 링크는 서버 문구를 보여준다', async () => {
    vi.mocked(api.getSurvey).mockRejectedValueOnce(new ApiFailure(404, 'SURVEY_NOT_FOUND', '응답 링크를 찾을 수 없어요. 주소를 다시 확인해 주세요.'));
    renderAt('/v/s1');
    expect(await screen.findByRole('alert')).toHaveTextContent('응답 링크를 찾을 수 없어요.');
  });

  test('제출이 실패하면 서버 문구를 보여주고 입력은 남는다', async () => {
    vi.mocked(api.getSurvey).mockResolvedValue(pub());
    vi.mocked(api.submitResponse).mockRejectedValue(new ApiFailure(429, 'RATE_LIMITED', '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.'));
    const { user } = renderAt('/v/s1');
    await answerAll(user);
    await user.click(screen.getByRole('button', { name: '응답 보내기' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('요청이 너무 많아요.');
    expect(within(screen.getByRole('group', { name: '회비 정산' })).getByRole('radio', { name: '쓰겠다' })).toBeChecked();
    expect(screen.getByRole('button', { name: '응답 보내기' })).toBeEnabled();
  });
});
