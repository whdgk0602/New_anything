import { screen, waitFor, within } from '@testing-library/react';
import type { Candidate, ProjectView, Research } from '@idea/shared';
import * as api from '../src/api';
import { ApiFailure } from '../src/api';
import { emptyProjectView, renderAt } from './utils';

vi.mock('../src/api', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/api')>();
  return { ...actual, getProject: vi.fn(), setInterested: vi.fn(), runResearch: vi.fn(), generateCandidates: vi.fn() };
});

const cand = (n: number, over: Partial<Candidate> = {}): Candidate => ({
  id: `c${n}`, projectId: 'x', title: `후보${n}`, problem: `문제${n}`, target: `대상${n}`,
  interested: false, shortlisted: false, scores: null, research: null, ...over,
});

/** setInterested 목: 서버처럼 상태를 바꾼 프로젝트를 돌려준다. */
function serverWith(candidates: Candidate[]) {
  let view: ProjectView = { ...emptyProjectView, step: 'candidates', candidates };
  vi.mocked(api.getProject).mockImplementation(async () => view);
  vi.mocked(api.setInterested).mockImplementation(async (cid, interested) => {
    view = { ...view, candidates: view.candidates.map(c => (c.id === cid ? { ...c, interested } : c)) };
    return view;
  });
}

const six = () => [1, 2, 3, 4, 5, 6].map(n => cand(n));

describe('후보 고르기', () => {
  test('후보의 제목, 문제, 대상을 보여준다', async () => {
    serverWith(six());
    renderAt('/p/x/candidates');
    expect(await screen.findByText('후보1')).toBeInTheDocument();
    expect(screen.getByText('문제1')).toBeInTheDocument();
    expect(screen.getByText('대상1')).toBeInTheDocument();
  });

  test('3~5개일 때만 찾기 버튼이 켜진다', async () => {
    serverWith(six());
    const { user } = renderAt('/p/x/candidates');
    const button = await screen.findByRole('button', { name: '비슷한 서비스 찾기' });
    for (const n of [1, 2]) await user.click(screen.getByRole('checkbox', { name: `후보${n}` }));
    expect(await screen.findByText('2개 선택 (3~5개)')).toBeInTheDocument();
    expect(button).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: '후보3' }));
    expect(await screen.findByText('3개 선택 (3~5개)')).toBeInTheDocument();
    expect(button).toBeEnabled();
    for (const n of [4, 5, 6]) await user.click(screen.getByRole('checkbox', { name: `후보${n}` }));
    expect(await screen.findByText('6개 선택 (3~5개)')).toBeInTheDocument();
    expect(button).toBeDisabled();
    expect(api.setInterested).toHaveBeenCalledWith('c1', true);
  });

  test('찾기를 누르면 조사하고 조사 결과 화면으로 간다', async () => {
    serverWith([1, 2, 3, 4, 5].map(n => cand(n, { interested: n <= 3 })));
    vi.mocked(api.runResearch).mockResolvedValue({ ...emptyProjectView, candidates: [], remaining: 0 });
    const { user } = renderAt('/p/x/candidates');
    await user.click(await screen.findByRole('button', { name: '비슷한 서비스 찾기' }));
    expect(api.runResearch).toHaveBeenCalledWith('x');
    expect(await screen.findByRole('heading', { name: '비슷한 서비스' })).toBeInTheDocument();
  });

  test('남은 후보가 없을 때까지 하나씩 조사하며 진행 상황을 보여준다', async () => {
    serverWith([1, 2, 3, 4, 5].map(n => cand(n, { interested: n <= 3 })));
    const resolvers: ((v: Awaited<ReturnType<typeof api.runResearch>>) => void)[] = [];
    vi.mocked(api.runResearch).mockImplementation(() => new Promise(r => resolvers.push(r)));
    const { user } = renderAt('/p/x/candidates');
    await user.click(await screen.findByRole('button', { name: '비슷한 서비스 찾기' }));
    expect(await screen.findByText('실제 웹에서 비슷한 서비스를 찾고 있어요… (0/3)')).toBeInTheDocument();
    resolvers[0]({ ...emptyProjectView, candidates: [], remaining: 2 });
    expect(await screen.findByText('실제 웹에서 비슷한 서비스를 찾고 있어요… (1/3)')).toBeInTheDocument();
    await waitFor(() => expect(resolvers).toHaveLength(2));
    resolvers[1]({ ...emptyProjectView, candidates: [], remaining: 1 });
    await waitFor(() => expect(resolvers).toHaveLength(3));
    resolvers[2]({ ...emptyProjectView, candidates: [], remaining: 0 });
    expect(await screen.findByRole('heading', { name: '비슷한 서비스' })).toBeInTheDocument();
    expect(api.runResearch).toHaveBeenCalledTimes(3);
  });

  test('이미 조사한 후보는 진행 상황에서 빼고 센다', async () => {
    const done = { competitors: [], differentiation: '', searchedAt: 't' };
    serverWith([1, 2, 3, 4].map(n => cand(n, { interested: n <= 3, research: n === 1 ? done : null })));
    vi.mocked(api.runResearch).mockImplementation(() => new Promise(() => {}));
    const { user } = renderAt('/p/x/candidates');
    await user.click(await screen.findByRole('button', { name: '비슷한 서비스 찾기' }));
    expect(await screen.findByText('실제 웹에서 비슷한 서비스를 찾고 있어요… (0/2)')).toBeInTheDocument();
  });

  test('조사가 실패하면 서버 문구를 보여주고 이 화면에 남는다', async () => {
    serverWith([1, 2, 3, 4, 5].map(n => cand(n, { interested: n <= 3 })));
    vi.mocked(api.runResearch).mockRejectedValue(new ApiFailure(503, 'SEARCH_UNAVAILABLE', '검색이 잠시 안 되고 있어요. 잠시 후 다시 시도해 주세요.'));
    const { user } = renderAt('/p/x/candidates');
    await user.click(await screen.findByRole('button', { name: '비슷한 서비스 찾기' }));
    expect(await screen.findByText('검색이 잠시 안 되고 있어요. 잠시 후 다시 시도해 주세요.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '후보 고르기' })).toBeInTheDocument();
  });

  test('후보 다시 받기는 확인을 거쳐야 새 후보로 바꾼다', async () => {
    serverWith(six());
    vi.mocked(api.generateCandidates).mockResolvedValue({ ...emptyProjectView, candidates: [cand(7, { title: '새 후보' })] });
    const { user } = renderAt('/p/x/candidates');
    await user.click(await screen.findByRole('button', { name: '후보 다시 받기' }));
    const confirm = screen.getByRole('group', { name: '후보 다시 받기 확인' });
    expect(confirm).toHaveTextContent('지금 후보와 고른 표시, 조사 결과가 모두 새 후보로 바뀌어요.');
    expect(api.generateCandidates).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: '새 후보 받기' }));
    expect(await screen.findByText('새 후보')).toBeInTheDocument();
    expect(screen.queryByText('후보1')).not.toBeInTheDocument();
  });

  test('확인에서 취소하면 아무것도 바뀌지 않는다', async () => {
    serverWith(six());
    const { user } = renderAt('/p/x/candidates');
    await user.click(await screen.findByRole('button', { name: '후보 다시 받기' }));
    await user.click(within(screen.getByRole('group', { name: '후보 다시 받기 확인' })).getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('group', { name: '후보 다시 받기 확인' })).not.toBeInTheDocument();
    expect(api.generateCandidates).not.toHaveBeenCalled();
    expect(screen.getByText('후보1')).toBeInTheDocument();
  });

  test('모은 응답이 있으면 확인 문구에 사라질 응답 수를 알린다', async () => {
    serverWith(six());
    const base = await api.getProject('x');
    vi.mocked(api.getProject).mockResolvedValue({
      ...base,
      survey: { id: 's1', closed: false, candidateIds: ['c1'], respondents: 5, results: {}, comments: [] },
    });
    const { user } = renderAt('/p/x/candidates');
    await user.click(await screen.findByRole('button', { name: '후보 다시 받기' }));
    expect(screen.getByRole('group', { name: '후보 다시 받기 확인' })).toHaveTextContent('모은 응답 5명도 함께 사라져요.');
  });

  test('저장이 끝나지 않아도 누르는 즉시 고른 표시가 바뀐다', async () => {
    serverWith(six());
    vi.mocked(api.setInterested).mockReturnValue(new Promise(() => {}));
    const { user } = renderAt('/p/x/candidates');
    const box = await screen.findByRole('checkbox', { name: '후보3' });
    await user.click(box);
    expect(box).toBeChecked();
    expect(screen.getByText('1개 선택 (3~5개)')).toBeInTheDocument();
  });

  test('저장에 실패하면 고른 표시를 되돌리고 알린다', async () => {
    serverWith(six());
    vi.mocked(api.setInterested).mockRejectedValue(new ApiFailure(0, 'NETWORK', '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.'));
    const { user } = renderAt('/p/x/candidates');
    await user.click(await screen.findByRole('checkbox', { name: '후보3' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('서버에 연결할 수 없어요.');
    expect(screen.getByRole('checkbox', { name: '후보3' })).not.toBeChecked();
  });

  test('빠르게 켰다 끄면 누른 순서대로 하나씩 저장한다', async () => {
    serverWith(six());
    let finish = () => {};
    vi.mocked(api.setInterested).mockImplementationOnce(() => new Promise(r => { finish = () => r(emptyProjectView); }));
    const { user } = renderAt('/p/x/candidates');
    const box = await screen.findByRole('checkbox', { name: '후보3' });
    await user.click(box);
    await user.click(box);
    expect(vi.mocked(api.setInterested).mock.calls).toEqual([['c3', true]]);
    finish();
    await waitFor(() => expect(vi.mocked(api.setInterested).mock.calls).toEqual([['c3', true], ['c3', false]]));
    expect(box).not.toBeChecked();
  });

  test('비슷한 서비스 찾기는 선택 저장이 끝난 뒤에 시작한다', async () => {
    serverWith([1, 2, 3].map(n => cand(n, { interested: n < 3 })));
    let finish = () => {};
    vi.mocked(api.setInterested).mockImplementationOnce(() => new Promise(r => { finish = () => r(emptyProjectView); }));
    vi.mocked(api.runResearch).mockResolvedValue({ ...emptyProjectView, remaining: 0 });
    const { user } = renderAt('/p/x/candidates');
    await user.click(await screen.findByRole('checkbox', { name: '후보3' }));
    await user.click(screen.getByRole('button', { name: '비슷한 서비스 찾기' }));
    expect(api.runResearch).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(api.runResearch).toHaveBeenCalled());
  });

  test('후보가 없으면 질문 화면으로 안내한다', async () => {
    serverWith([]);
    renderAt('/p/x/candidates');
    expect(await screen.findByRole('link', { name: '질문에 답하러 가기' })).toHaveAttribute('href', '/p/x/profile');
  });
});

describe('비슷한 서비스', () => {
  const research = (over: Partial<Research> = {}): Research => ({ competitors: [], differentiation: '', searchedAt: 't', ...over });
  const viewWithResearch = (r: Research): ProjectView => ({
    ...emptyProjectView, step: 'research',
    candidates: [cand(1, { interested: true, research: r }), cand(2)],
  });

  test('경쟁 서비스가 없으면 안내 문구', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithResearch(research()));
    renderAt('/p/x/research');
    expect(await screen.findByText('비슷한 서비스를 찾지 못했어요')).toBeInTheDocument();
  });

  test('경쟁 서비스는 원문 링크로 보여주고 차별화 지점을 보여준다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithResearch(research({
      competitors: [{ name: '모임앱', url: 'https://a.com', summary: '회비 관리' }], differentiation: '동아리 특화',
    })));
    renderAt('/p/x/research');
    const link = await screen.findByRole('link', { name: '모임앱' });
    expect(link).toHaveAttribute('href', 'https://a.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');
    expect(screen.getByText('회비 관리')).toBeInTheDocument();
    expect(screen.getByText('동아리 특화')).toBeInTheDocument();
  });

  test('관심 후보만 보여주고 점수 화면으로 가는 링크가 있다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(viewWithResearch(research()));
    renderAt('/p/x/research');
    const section = await screen.findByRole('region', { name: '후보1' });
    expect(within(section).getByText('비슷한 서비스를 찾지 못했어요')).toBeInTheDocument();
    expect(screen.queryByText('후보2')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '점수 매기러 가기' })).toHaveAttribute('href', '/p/x/scoring');
  });

  test('아직 조사하지 않았으면 후보 화면으로 안내한다', async () => {
    vi.mocked(api.getProject).mockResolvedValue({ ...emptyProjectView, candidates: [cand(1, { interested: true })] });
    renderAt('/p/x/research');
    expect(await screen.findByRole('link', { name: '후보 고르러 가기' })).toHaveAttribute('href', '/p/x/candidates');
  });
});
