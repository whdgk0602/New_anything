import { screen, waitFor } from '@testing-library/react';
import * as api from '../src/api';
import { ApiFailure } from '../src/api';
import { emptyProjectView, renderAt } from './utils';

vi.mock('../src/api', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/api')>();
  return { ...actual, getProject: vi.fn(), saveProfile: vi.fn(), generateCandidates: vi.fn(), createProject: vi.fn() };
});

beforeEach(() => {
  vi.mocked(api.getProject).mockResolvedValue(emptyProjectView);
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
    answers: { recentHassle: '회비 정산', appRegret: '', repeatInefficiency: '', interests: '' },
    experience: '',
    constraints: { periodWeeks: 6, budgetKrw: 0, skills: ['React', 'Node.js'], skillLevel: 'intermediate' },
  });
  expect(api.generateCandidates).toHaveBeenCalledWith('x');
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
