import { screen, within } from '@testing-library/react';
import type { ProjectView } from '@idea/shared';
import * as api from '../src/api';
import { ApiFailure } from '../src/api';
import { emptyProjectView, renderAt } from './utils';

vi.mock('../src/api', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/api')>();
  return { ...actual, getProject: vi.fn(), generateCandidates: vi.fn() };
});

const A = '회비 걷기가 귀찮다';
const B = '냉장고 재료를 또 산다';
const base = (over: Partial<ProjectView> = {}): ProjectView => ({
  ...emptyProjectView, step: 'reasons',
  reasons: { items: [{ answer: A, options: ['민망해서 미룬다', '총무만 손해 본다'] }, { answer: B, options: ['적어 두지 않는다'] }], chosen: [] }, ...over,
});

beforeEach(() => {
  vi.mocked(api.getProject).mockResolvedValue(base());
  vi.mocked(api.generateCandidates).mockReset().mockResolvedValue(emptyProjectView);
});

test('고르거나 직접 적은 이유로 후보를 받고, 5개를 채우면 더 고를 수 없다', async () => {
  const items = base().reasons!.items.map((i, n) => (n === 0 ? { ...i, options: [...i.options, '이유 셋', '이유 넷'] } : i));
  vi.mocked(api.getProject).mockResolvedValue(base({ reasons: { items, chosen: [] } }));
  const { user } = renderAt('/p/x/reasons');
  const go = await screen.findByRole('button', { name: '후보 받기' });
  expect(screen.getByRole('link', { name: '질문' })).toHaveAttribute('aria-current', 'step'); // 이유는 질문 단계에 든다
  expect(go).toBeDisabled();
  await user.click(screen.getByRole('checkbox', { name: '민망해서 미룬다' }));
  await user.click(screen.getByRole('checkbox', { name: '적어 두지 않는다' }));
  await user.type(screen.getByLabelText('1번 답변의 이유 직접 적기'), '깜빡한다');
  for (const name of ['이유 셋', '이유 넷']) await user.click(screen.getByRole('checkbox', { name }));
  expect(screen.getByText('5개 선택 (최대 5개)')).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: '총무만 손해 본다' })).toBeDisabled();
  await user.click(go);
  expect(api.generateCandidates).toHaveBeenCalledWith('x', [
    { answer: A, reason: '민망해서 미룬다' }, { answer: B, reason: '적어 두지 않는다' }, { answer: A, reason: '이유 셋' }, { answer: A, reason: '이유 넷' }, { answer: A, reason: '깜빡한다' },
  ]);
  expect(await screen.findByRole('heading', { name: '후보 고르기' })).toBeInTheDocument();
});

test('고르지 않고도 후보를 받을 수 있고, 실패하면 고른 것을 지킨다', async () => {
  vi.mocked(api.generateCandidates).mockRejectedValue(new ApiFailure(503, 'AI_UNAVAILABLE', 'AI 응답이 지연되고 있어요.'));
  const { user } = renderAt('/p/x/reasons');
  await user.click(await screen.findByRole('checkbox', { name: '민망해서 미룬다' }));
  await user.click(screen.getByRole('button', { name: /고르지 않고 후보 받기/ }));
  expect(api.generateCandidates).toHaveBeenCalledWith('x', []);
  expect(await screen.findByText('AI 응답이 지연되고 있어요.')).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: '민망해서 미룬다' })).toBeChecked();
});

test('전에 고른 이유를 채워 두고, 이미 받은 후보가 있으면 확인한 뒤에만 새로 받는다', async () => {
  vi.mocked(api.getProject).mockResolvedValue(base({
    reasons: { ...base().reasons!, chosen: [{ answer: A, reason: '총무만 손해 본다' }, { answer: B, reason: '직접 쓴 것' }] },
    candidates: [{ id: 'c1', projectId: 'x', title: '후보', problem: 'p', target: 't', interested: false, shortlisted: false, scores: null, research: null }],
    survey: { id: 's', closed: false, candidateIds: ['c1'], respondents: 4, results: {}, comments: [] },
  }));
  const { user } = renderAt('/p/x/reasons');
  expect(await screen.findByRole('checkbox', { name: '총무만 손해 본다' })).toBeChecked();
  expect(screen.getByLabelText('2번 답변의 이유 직접 적기')).toHaveValue('직접 쓴 것');
  await user.click(screen.getByRole('button', { name: '후보 받기' }));
  const box = screen.getByRole('group', { name: '후보 다시 받기 확인' });
  expect(box).toHaveTextContent('모은 응답 4명도 함께 사라져요.');
  expect(api.generateCandidates).not.toHaveBeenCalled();
  await user.click(within(box).getByRole('button', { name: '새 후보 받기' }));
  expect(api.generateCandidates).toHaveBeenCalled();
});
