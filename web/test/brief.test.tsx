import { screen } from '@testing-library/react';
import type { Brief, ProjectView } from '@idea/shared';
import * as api from '../src/api';
import { ApiFailure } from '../src/api';
import { emptyProjectView, renderAt } from './utils';

vi.mock('../src/api', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/api')>();
  return { ...actual, getProject: vi.fn(), saveBrief: vi.fn(), generateBrief: vi.fn(), getPastBriefs: vi.fn() };
});

beforeEach(() => { vi.mocked(api.getPastBriefs).mockReset().mockResolvedValue([]); });

const brief = (over: Partial<Brief> = {}): Brief => ({
  title: '동아리 회비 정산',
  problem: '총무가 회비를 손으로 정리한다.',
  target: '대학 동아리 총무',
  differentiation: '동아리 단위 정산에 특화',
  scope: ['회비 요청', '납부 확인'],
  schedule: [{ week: 1, task: '화면 설계' }, { week: 2, task: '서버 개발' }],
  evidence: { competitors: [{ name: '모임통장', url: 'https://m.com', summary: '모임 회비' }], validationStatus: 'not_conducted' },
  ...over,
});

const viewWithBrief = (b: Brief | null = brief(), over: Partial<ProjectView> = {}): ProjectView => ({
  ...emptyProjectView, step: 'brief', finalCandidateId: 'c1', brief: b, ...over,
});

describe('기획서', () => {
  test('한 장 기획서의 모든 항목과 검증 미실시 문구를 보여준다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
    renderAt('/p/x/brief');
    expect(await screen.findByRole('heading', { name: '동아리 회비 정산' })).toBeInTheDocument();
    expect(screen.getByText('총무가 회비를 손으로 정리한다.')).toBeInTheDocument();
    expect(screen.getByText('대학 동아리 총무')).toBeInTheDocument();
    expect(screen.getByText('동아리 단위 정산에 특화')).toBeInTheDocument();
    expect(screen.getByText('납부 확인')).toBeInTheDocument();
    expect(screen.getByText('2주차')).toBeInTheDocument();
    expect(screen.getByText('서버 개발')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '모임통장' })).toHaveAttribute('href', 'https://m.com');
    expect(screen.getByText('실제 사용자 검증: 미실시')).toBeInTheDocument();
  });

  test('위험과 대비, 나중에 만들 것, 일정의 기준을 보여주고 고칠 수 있다', async () => {
    const full = viewWithBrief(brief({ later: ['알림'], risks: [{ risk: '내역을 못 받을 수 있다', plan: '직접 입력하게 한다' }], basis: { hoursPerWeek: 5, teamSize: 2 } }));
    vi.mocked(api.getProject).mockResolvedValue(full);
    vi.mocked(api.saveBrief).mockReset().mockResolvedValue(full);
    const { user } = renderAt('/p/x/brief');
    expect(await screen.findByText('내역을 못 받을 수 있다')).toBeInTheDocument();
    expect(screen.getByText('→ 직접 입력하게 한다')).toBeInTheDocument();
    expect(screen.getByText('일정 (한 사람이 주 5시간, 2명 기준)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '수정' }));
    const box = screen.getByRole('textbox', { name: /위험과 대비/ });
    await user.clear(box);
    await user.type(box, '대비 없는 줄');
    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(api.saveBrief).not.toHaveBeenCalled();
    expect(screen.getByText(/"위험 → 대비"처럼/)).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, '새 위험 -> 새 대비');
    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(api.saveBrief).toHaveBeenCalledWith('x', expect.objectContaining({ later: ['알림'], risks: [{ risk: '새 위험', plan: '새 대비' }] }));
  });

  const pastOne = { id: 'p1', createdAt: '2026-12-28T05:00:00Z', brief: brief({ title: '옛 아이디어', problem: '옛 문제' }), decision: null, refinement: null, checks: [] };

  test('이전 기획서를 열어 보고 지금 기획서로 돌아온다. 이전 것은 고칠 수 없다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
    vi.mocked(api.getPastBriefs).mockResolvedValue([pastOne]);
    const { user } = renderAt('/p/x/brief');
    await user.click(await screen.findByRole('button', { name: '옛 아이디어 이전 기획서 보기' }));
    expect(screen.getByText('옛 문제')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '수정' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'PDF로 저장' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '지금 기획서로' }));
    expect(screen.getByText('총무가 회비를 손으로 정리한다.')).toBeInTheDocument();
  });

  test('지금 기획서가 없어도 이전 기획서를 볼 수 있다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief(null, { finalCandidateId: null }));
    vi.mocked(api.getPastBriefs).mockResolvedValue([pastOne]);
    const { user } = renderAt('/p/x/brief');
    await user.click(await screen.findByRole('button', { name: '옛 아이디어 이전 기획서 보기' }));
    expect(screen.getByText('옛 문제')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '돌아가기' }));
    expect(screen.getByText('아직 아이디어를 고르지 않았어요.')).toBeInTheDocument();
  });

  test('여기까지 온 기록에서 적은 것과 고른 것을 보고, 단계로 돌아갈 수 있다', async () => {
    const c = { projectId: 'x', problem: 'p', target: 't', shortlisted: false, scores: null, research: null };
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief(brief(), {
      profile: { answers: { recentHassle: '회비를 매번 확인함', appRegret: '', repeatInefficiency: '', interests: '' }, experience: '', constraints: { periodWeeks: 6, budgetKrw: 10000, skills: ['React'], skillLevel: 'beginner', hoursPerWeek: 5, teamSize: 2 } },
      reasons: { items: [], chosen: [{ answer: 'a', reason: '말하기 민망하다' }] },
      candidates: [{ ...c, id: 'c1', title: '고른 것', interested: true }, { ...c, id: 'c2', title: '안 고른 것', interested: false }],
    }));
    renderAt('/p/x/brief');
    expect(await screen.findByText('회비를 매번 확인함')).toBeInTheDocument();
    for (const text of ['6주 · 1인당 주 5시간 · 2명 · 예산 10,000원 · 처음 배우는 중 · React', '말하기 민망하다', '2개 중 1개 고름', '안 고른 것']) expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText('자주 쓰는 앱에서 아쉬운 점은?')).not.toBeInTheDocument(); // 답하지 않은 질문
    for (const [name, step] of [['질문에 적은 것부터 다시', 'profile'], ['고른 이유부터 다시', 'reasons'], ['후보부터 다시', 'candidates'], ['다듬은 것부터 다시', 'refine']])
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', `/p/x/${step}`);
  });

  describe('고른 이유', () => {
    const research = { competitors: [], differentiation: '', searchedAt: 't' };
    const decided = (over: Partial<ProjectView> = {}): ProjectView => viewWithBrief(brief(), {
      decision: {
        reason: '매주 겪는 일이라서', rank: 1, count: 3, total: 4.3,
        others: [{ title: '러닝 앱', total: 3.7, weakest: { key: 'differentiation', score: 2 } }, { title: '냉장고 관리', total: 4.3, weakest: null }],
      },
      candidates: [{
        id: 'c1', projectId: 'x', title: '동아리 회비 정산', problem: 'p', target: 't', interested: true, shortlisted: true, scores: null, research,
        refinement: { original: { title: '회비 앱', problem: 'p', target: 't', research }, kind: 'merge', change: 'c', checks: ['입금 내역을 받을 수 있는지'], merged: [{ id: 'c2', title: '총무 인수인계' }] },
      }],
      ...over,
    });

    test('고른 이유, 순위, 바뀐 과정, 고르지 않은 후보, 확인할 것을 보여준다', async () => {
      vi.mocked(api.getProject).mockResolvedValue(decided());
      renderAt('/p/x/brief');
      expect(await screen.findByText('매주 겪는 일이라서')).toBeInTheDocument();
      expect(screen.getByText('3개 후보 중 1위 (4.3점) · 처음 아이디어: 회비 앱 → 다른 후보와 합치기 (총무 인수인계)')).toBeInTheDocument();
      expect(screen.getByText('러닝 앱: 3.7점, 차별성 2점이 가장 낮았어요')).toBeInTheDocument();
      expect(screen.getByText('냉장고 관리: 4.3점, 점수는 같거나 더 높았어요')).toBeInTheDocument();
      expect(screen.getByText('입금 내역을 받을 수 있는지')).toBeInTheDocument();
      expect(screen.getByText('다듬기 전 아이디어(회비 앱)로 찾은 결과예요.')).toBeInTheDocument();
    });

    test('수정에서 이유를 고칠 수 있다', async () => {
      vi.mocked(api.getProject).mockResolvedValue(decided());
      vi.mocked(api.saveBrief).mockReset().mockResolvedValue(decided());
      const { user } = renderAt('/p/x/brief');
      await user.click(await screen.findByRole('button', { name: '수정' }));
      const input = screen.getByRole('textbox', { name: '이 아이디어를 고른 이유' });
      await user.clear(input);
      await user.type(input, '새 이유');
      await user.click(screen.getByRole('button', { name: '저장' }));
      expect(api.saveBrief).toHaveBeenCalledWith('x', expect.objectContaining({ reason: '새 이유' }));
    });

    test('이 기록이 생기기 전의 기획서에는 항목이 없다', async () => {
      vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
      renderAt('/p/x/brief');
      await screen.findByRole('heading', { name: '동아리 회비 정산' });
      expect(screen.queryByText('이 아이디어를 고른 이유')).not.toBeInTheDocument();
    });
  });

  test('근거에 비슷한 서비스가 없으면 안내 문구', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief(brief({ evidence: { competitors: [], validationStatus: 'not_conducted' } })));
    renderAt('/p/x/brief');
    expect(await screen.findByText('비슷한 서비스를 찾지 못했어요')).toBeInTheDocument();
  });

  test('수정 후 저장하면 근거 없이 보내고 저장된 내용을 보여준다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
    vi.mocked(api.saveBrief).mockImplementation(async (_id, body) => viewWithBrief(brief(body)));
    const { user } = renderAt('/p/x/brief');
    await user.click(await screen.findByRole('button', { name: '수정' }));
    const problem = screen.getByRole('textbox', { name: '문제' });
    await user.clear(problem);
    await user.type(problem, '새 문제');
    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(api.saveBrief).toHaveBeenCalledWith('x', {
      problem: '새 문제', later: [], risks: [],
      target: '대학 동아리 총무',
      differentiation: '동아리 단위 정산에 특화',
      scope: ['회비 요청', '납부 확인'],
      schedule: [{ week: 1, task: '화면 설계' }, { week: 2, task: '서버 개발' }],
    });
    expect(vi.mocked(api.saveBrief).mock.calls[0][1]).not.toHaveProperty('evidence');
    expect(await screen.findByText('새 문제')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: '문제' })).not.toBeInTheDocument();
  });

  test('범위와 일정은 줄 단위로 고친다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
    vi.mocked(api.saveBrief).mockImplementation(async (_id, body) => viewWithBrief(brief(body)));
    const { user } = renderAt('/p/x/brief');
    await user.click(await screen.findByRole('button', { name: '수정' }));
    const scope = screen.getByRole('textbox', { name: '만들 기능 (한 줄에 하나)' });
    await user.clear(scope);
    await user.type(scope, '  알림 {enter}{enter}통계');
    const schedule = screen.getByRole('textbox', { name: '일정 (한 줄에 "주차: 할 일")' });
    await user.clear(schedule);
    await user.type(schedule, '1주차: 기획{enter}3: 배포');
    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(api.saveBrief).toHaveBeenCalledWith('x', expect.objectContaining({
      scope: ['알림', '통계'],
      schedule: [{ week: 1, task: '기획' }, { week: 3, task: '배포' }],
    }));
  });

  test('일정 줄 형식이 틀리면 저장하지 않고 안내한다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
    const { user } = renderAt('/p/x/brief');
    await user.click(await screen.findByRole('button', { name: '수정' }));
    const schedule = screen.getByRole('textbox', { name: '일정 (한 줄에 "주차: 할 일")' });
    await user.clear(schedule);
    await user.type(schedule, '언젠가 배포');
    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByText('일정은 한 줄에 "1주차: 할 일"처럼 적어 주세요.')).toBeInTheDocument();
    expect(api.saveBrief).not.toHaveBeenCalled();
  });

  test('저장이 실패하면 서버 문구를 보여주고 수정 중인 내용을 유지한다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
    vi.mocked(api.saveBrief).mockRejectedValue(new ApiFailure(400, 'INVALID_BRIEF', '만들 기능은 7개 이내로 적어 주세요.'));
    const { user } = renderAt('/p/x/brief');
    await user.click(await screen.findByRole('button', { name: '수정' }));
    await user.type(screen.getByRole('textbox', { name: '타깃' }), ' 추가');
    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByText('만들 기능은 7개 이내로 적어 주세요.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '타깃' })).toHaveValue('대학 동아리 총무 추가');
  });

  test('취소하면 고치기 전 내용으로 돌아간다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
    const { user } = renderAt('/p/x/brief');
    await user.click(await screen.findByRole('button', { name: '수정' }));
    await user.type(screen.getByRole('textbox', { name: '타깃' }), ' 추가');
    await user.click(screen.getByRole('button', { name: '취소' }));
    expect(screen.getByText('대학 동아리 총무')).toBeInTheDocument();
    expect(api.saveBrief).not.toHaveBeenCalled();
  });

  test('PDF로 저장은 인쇄 창을 연다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const { user } = renderAt('/p/x/brief');
    await user.click(await screen.findByRole('button', { name: 'PDF로 저장' }));
    expect(print).toHaveBeenCalled();
    print.mockRestore();
  });

  describe('인쇄 높이 검사', () => {
    // jsdom은 높이를 계산하지 않으므로, 글자 크기 단계마다 잰 높이를 정해 준다. A4 한 장은 약 1120px이다.
    const mockHeights = (heights: Record<string, number>) =>
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return heights[this.dataset.density ?? '0'] ?? 0;
      });
    const sheet = () => screen.getByRole('article');
    const notice = () => screen.queryByText(/A4 한 장을 넘어요/);

    afterEach(() => vi.restoreAllMocks());

    test('한 장에 들어가면 시안 크기를 그대로 쓴다', async () => {
      mockHeights({ 0: 1100, 1: 1000, 2: 900 });
      vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
      renderAt('/p/x/brief');
      await screen.findByRole('button', { name: 'PDF로 저장' });
      expect(sheet()).toHaveAttribute('data-density', '0');
      expect(notice()).not.toBeInTheDocument();
    });

    test('조금 넘치면 한 장에 들어가는 가장 큰 글자 단계로 줄인다', async () => {
      mockHeights({ 0: 1300, 1: 1110, 2: 950 });
      vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
      renderAt('/p/x/brief');
      await screen.findByRole('button', { name: 'PDF로 저장' });
      expect(sheet()).toHaveAttribute('data-density', '1');
      expect(notice()).not.toBeInTheDocument();
    });

    test('가장 작은 글자로도 넘치면 알려 주고, 내용을 줄이면 안내가 사라진다', async () => {
      const heights = mockHeights({ 0: 2000, 1: 1700, 2: 1400 });
      vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
      vi.mocked(api.saveBrief).mockImplementation(async (_id, body) => viewWithBrief(brief(body)));
      const { user } = renderAt('/p/x/brief');
      await screen.findByRole('button', { name: 'PDF로 저장' });
      expect(notice()).toBeInTheDocument();
      heights.mockReturnValue(900);
      await user.click(screen.getByRole('button', { name: '수정' }));
      await user.click(screen.getByRole('button', { name: '저장' }));
      await screen.findByRole('button', { name: 'PDF로 저장' });
      expect(notice()).not.toBeInTheDocument();
    });
  });

  test('최종 선택은 했지만 기획서가 없으면 만들기 버튼을 보여준다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief(null));
    vi.mocked(api.generateBrief).mockResolvedValue(viewWithBrief());
    const { user } = renderAt('/p/x/brief');
    await user.click(await screen.findByRole('button', { name: '기획서 만들기' }));
    expect(api.generateBrief).toHaveBeenCalledWith('x');
    expect(await screen.findByRole('heading', { name: '동아리 회비 정산' })).toBeInTheDocument();
  });

  test('최종 선택 전이면 점수 화면으로 안내한다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief(null, { finalCandidateId: null }));
    renderAt('/p/x/brief');
    expect(await screen.findByRole('link', { name: '점수 매기러 가기' })).toHaveAttribute('href', '/p/x/scoring');
  });

  test('검증을 실시했으면 응답 수, 항목별 수, 의견을 보여준다', async () => {
    const validation = { responses: 5, experienced: 4, yes: 3, maybe: 1, no: 1, score: 3.8, comments: ['꼭 필요해요', '알림이 있으면 좋겠어요'] };
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief(brief({
      evidence: { competitors: [], validationStatus: 'conducted', validation },
    })));
    renderAt('/p/x/brief');
    expect(await screen.findByText('실제 사용자 검증: 응답 5명')).toBeInTheDocument();
    for (const [label, count] of [['겪어봤다', '4명'], ['쓰겠다', '3명'], ['아마도', '1명'], ['안 쓰겠다', '1명']]) {
      expect(screen.getByText(label).closest('li')).toHaveTextContent(`${label}${count}`);
    }
    expect(screen.getByText('응답자 의견 (함께 물어본 후보 전체에 대한 의견이에요)')).toBeInTheDocument();
    const comments = screen.getByRole('list', { name: '응답자 의견' });
    expect(comments).toHaveTextContent('꼭 필요해요');
    expect(comments).toHaveTextContent('알림이 있으면 좋겠어요');
    expect(screen.queryByText('실제 사용자 검증: 미실시')).not.toBeInTheDocument();
  });

  test('미실시면 응답 숫자와 의견 목록이 없다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithBrief());
    renderAt('/p/x/brief');
    expect(await screen.findByText('실제 사용자 검증: 미실시')).toBeInTheDocument();
    expect(screen.queryByText(/겪어봤다/)).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: '응답자 의견' })).not.toBeInTheDocument();
  });
});
