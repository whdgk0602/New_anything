import { screen, waitFor, within } from '@testing-library/react';
import * as api from '../src/api';
import { ApiFailure } from '../src/api';
import { emptyProjectView, renderAt } from './utils';

vi.mock('../src/api', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/api')>();
  return { ...actual, getProject: vi.fn(), saveProfile: vi.fn(), generateCandidates: vi.fn(), createProject: vi.fn(), listProjects: vi.fn(), getTopics: vi.fn(), logTopic: vi.fn() };
});

beforeEach(() => {
  vi.mocked(api.getProject).mockResolvedValue(emptyProjectView);
  vi.mocked(api.listProjects).mockResolvedValue([]);
  vi.mocked(api.getTopics).mockResolvedValue(null);
  vi.mocked(api.logTopic).mockReset().mockResolvedValue({ ok: true });
});

const Q1 = '최근 한 달 동안 귀찮았던 일은?';

test('네 질문을 정확한 문구로 보여준다', async () => {
  renderAt('/p/x/profile');
  for (const q of [Q1, '자주 쓰는 앱에서 아쉬운 점은?', '학교·동아리·알바에서 반복되는 비효율은?', '요즘 관심 있는 분야나 취미는?'])
    expect(await screen.findByLabelText(q)).toBeInTheDocument();
});

test('입력한 내용으로 저장하고 후보를 만든 뒤 후보 화면으로 간다', async () => {
  vi.mocked(api.saveProfile).mockResolvedValue(emptyProjectView);
  vi.mocked(api.generateCandidates).mockResolvedValue(emptyProjectView);
  const { user } = renderAt('/p/x/profile');
  await user.type(await screen.findByLabelText(Q1), '회비 정산');
  await user.clear(screen.getByLabelText('기간(주)'));
  await user.type(screen.getByLabelText('기간(주)'), '6');
  await user.type(screen.getByLabelText('쓸 수 있는 기술'), 'React, Node.js');
  await user.click(screen.getByRole('button', { name: '후보 받기' }));
  expect(await screen.findByRole('heading', { name: '후보 고르기' })).toBeInTheDocument();
  expect(api.saveProfile).toHaveBeenCalledWith('x', {
    wish: '',
    answers: { recentHassle: '회비 정산', appRegret: '', repeatInefficiency: '', interests: '' },
    experience: '',
    constraints: { periodWeeks: 6, budgetKrw: 0, skills: ['React', 'Node.js'], skillLevel: 'intermediate' },
  });
  expect(api.generateCandidates).toHaveBeenCalledWith('x');
});

const WISH = '해보고 싶은 게 있다면 편하게 적어 주세요 (선택)';

test('해보고 싶은 것만 적어도 후보를 받을 수 있다', async () => {
  vi.mocked(api.saveProfile).mockClear().mockResolvedValue(emptyProjectView);
  vi.mocked(api.generateCandidates).mockResolvedValue(emptyProjectView);
  const { user } = renderAt('/p/x/profile');
  await user.type(await screen.findByLabelText(WISH), '러닝 앱');
  await user.click(screen.getByRole('button', { name: '후보 받기' }));
  await waitFor(() => expect(api.saveProfile).toHaveBeenCalledWith('x', expect.objectContaining({ wish: '러닝 앱' })));
});

test('AI 실패 시 문구를 보여주고 입력을 유지한다', async () => {
  vi.mocked(api.saveProfile).mockResolvedValue(emptyProjectView);
  vi.mocked(api.generateCandidates).mockRejectedValue(new ApiFailure(503, 'AI_UNAVAILABLE', 'AI 응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.'));
  const { user } = renderAt('/p/x/profile');
  await user.type(await screen.findByLabelText(Q1), '회비 정산');
  await user.click(screen.getByRole('button', { name: '후보 받기' }));
  expect(await screen.findByText('AI 응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.')).toBeInTheDocument();
  expect(screen.getByLabelText(Q1)).toHaveValue('회비 정산');
  expect(screen.getByRole('button', { name: '후보 받기' })).toBeEnabled();
});

test('저장된 답변이 있으면 채워서 보여준다', async () => {
  vi.mocked(api.getProject).mockResolvedValue({
    ...emptyProjectView,
    profile: { answers: { recentHassle: '예전 답', appRegret: '', repeatInefficiency: '', interests: '' }, experience: '', constraints: { periodWeeks: 4, budgetKrw: 0, skills: ['Vue'], skillLevel: 'beginner' } },
  });
  renderAt('/p/x/profile');
  expect(await screen.findByDisplayValue('예전 답')).toBeInTheDocument();
  expect(screen.getByLabelText('쓸 수 있는 기술')).toHaveValue('Vue');
  expect(screen.getByLabelText(WISH)).toHaveValue(''); // 이 칸이 없던 때의 기록
});

test('기록이 없으면(404) 새로 시작하기 링크', async () => {
  vi.mocked(api.getProject).mockRejectedValue(new ApiFailure(404, 'PROJECT_NOT_FOUND', '진행 중인 기록을 찾을 수 없어요'));
  renderAt('/p/x/profile');
  expect(await screen.findByText('진행 중인 기록을 찾을 수 없어요')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '새로 시작하기' })).toHaveAttribute('href', '/');
});

test('시작하기를 누르면 새 기록을 만들고 질문 화면으로 간다', async () => {
  vi.mocked(api.createProject).mockResolvedValue({ ...emptyProjectView, id: 'new1' });
  const { user } = renderAt('/');
  await user.click(screen.getByRole('button', { name: '시작하기' }));
  expect(await screen.findByLabelText(Q1)).toBeInTheDocument();
  await waitFor(() => expect(api.getProject).toHaveBeenCalledWith('new1'));
});

test('이미 받은 후보가 있으면 확인한 뒤에만 새 후보를 받는다', async () => {
  const profile = { answers: { recentHassle: '예전 답', appRegret: '', repeatInefficiency: '', interests: '' }, experience: '', constraints: { periodWeeks: 4, budgetKrw: 0, skills: [], skillLevel: 'beginner' as const } };
  vi.mocked(api.saveProfile).mockClear();
  vi.mocked(api.saveProfile).mockResolvedValue(emptyProjectView);
  vi.mocked(api.generateCandidates).mockResolvedValue(emptyProjectView);
  vi.mocked(api.getProject).mockResolvedValue({
    ...emptyProjectView, profile,
    candidates: [{ id: 'c1', projectId: 'x', title: '후보', problem: 'p', target: 't', interested: true, shortlisted: false, scores: null, research: null }],
    survey: { id: 's', closed: false, candidateIds: ['c1'], respondents: 4, results: {}, comments: [] },
  });
  const { user } = renderAt('/p/x/profile');
  await screen.findByDisplayValue('예전 답');
  await user.click(screen.getByRole('button', { name: '후보 받기' }));
  const box = screen.getByRole('group', { name: '후보 다시 받기 확인' });
  expect(box).toHaveTextContent('모은 응답 4명도 함께 사라져요.');
  expect(api.saveProfile).not.toHaveBeenCalled();
  await user.click(within(box).getByRole('button', { name: '새 후보 받기' }));
  await waitFor(() => expect(api.saveProfile).toHaveBeenCalled());
});

test('첫 화면에서 하던 기록을 단계에 맞는 화면으로 이어서 연다', async () => {
  vi.mocked(api.listProjects).mockResolvedValue([
    { id: 'p1', step: 'scoring', title: '동아리 회비 정산', respondents: 3 },
    ...[2, 3, 4].map(n => ({ id: `p${n}`, step: 'candidates' as const, title: `기록${n}`, respondents: 0 })),
  ]);
  const { user } = renderAt('/');
  const nav = await screen.findByRole('navigation', { name: '이어서 하기' });
  const first = within(nav).getAllByRole('link')[0];
  expect(first).toHaveAttribute('href', '/p/p1/scoring');
  expect(first).toHaveTextContent('점수 단계 · 응답 3명');
  expect(within(nav).getAllByRole('link')).toHaveLength(3);
  await user.click(within(nav).getByRole('button', { name: '1개 더 보기' }));
  expect(within(nav).getAllByRole('link')).toHaveLength(4);
});

test('요즘 관심 분야를 누르면 관심 칸에 이어 적고 불편을 묻는다', async () => {
  vi.mocked(api.getTopics).mockResolvedValue({ week: '2026-12-21', topics: [{ name: '러닝', url: 'https://a.com' }, { name: '필사', url: 'https://b.com' }] });
  const { user } = renderAt('/p/x/profile');
  const box = within(await screen.findByRole('group', { name: '요즘 관심이 많은 분야' }));
  await user.click(box.getByRole('button', { name: '러닝' }));
  await user.click(box.getByRole('button', { name: '필사' }));
  await user.click(box.getByRole('button', { name: '러닝' }));
  expect(screen.getByLabelText('요즘 관심 있는 분야나 취미는?')).toHaveValue('러닝, 필사');
  expect(box.getByRole('status')).toHaveTextContent('"러닝"에서 불편했던 적이 있나요?');
  expect(box.getByRole('link', { name: '필사' })).toHaveAttribute('href', 'https://b.com');
  expect(api.logTopic).toHaveBeenCalledWith('x');
});

test('분야를 받지 못하면 칸을 보이지 않는다', async () => {
  vi.mocked(api.getTopics).mockRejectedValue(new ApiFailure(503, 'X', 'x'));
  renderAt('/p/x/profile');
  await screen.findByLabelText(Q1);
  expect(screen.queryByRole('group', { name: '요즘 관심이 많은 분야' })).not.toBeInTheDocument();
});
