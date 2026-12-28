import { screen, waitFor, within } from '@testing-library/react';
import type { Candidate, ProjectView, SurveyView, Variants } from '@idea/shared';
import * as api from '../src/api';
import { emptyProjectView, renderAt } from './utils';

vi.mock('../src/api', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/api')>();
  return { ...actual, getProject: vi.fn(), createVariants: vi.fn(), applyVariant: vi.fn(), undoRefine: vi.fn(), chooseFinal: vi.fn(), generateBrief: vi.fn() };
});

const research = { competitors: [{ name: '알바대타', url: 'https://a.com', summary: 's' }], differentiation: 'd', searchedAt: 't' };
const cand = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  id, projectId: 'x', title: `후보${id}`, problem: '문제', target: '대학생', interested: true, shortlisted: false, scores: null, research, ...over,
});
const variants: Variants = {
  kind: 'narrow', withId: null,
  items: [1, 2, 3].map(n => ({ title: `변형${n}`, problem: 'p', target: 't', before: `전${n}`, change: `달라짐${n}`, how: `장면${n}`, result: `결과${n}`, checks: n === 1 ? ['근무표를 구할 수 있는지'] : [] })),
};
const view = (candidates: Candidate[], over: Partial<ProjectView> = {}): ProjectView => ({ ...emptyProjectView, step: 'refine', candidates, ...over });
const survey: SurveyView = { id: 's', closed: false, candidateIds: ['a'], respondents: 0, results: {}, comments: [] };
const card = (name: string) => screen.findByRole('region', { name });

beforeEach(() => {
  for (const f of [api.createVariants, api.applyVariant, api.undoRefine]) vi.mocked(f).mockReset();
});

test('다듬지 않고 점수 화면으로 갈 수 있다', async () => {
  vi.mocked(api.getProject).mockResolvedValue(view([cand('a'), cand('b'), cand('c')]));
  renderAt('/p/x/refine');
  expect(await screen.findByRole('link', { name: '점수 매기러 가기' })).toHaveAttribute('href', '/p/x/scoring');
  expect(within(await card('후보a')).getByText('이미 있는 것: 알바대타')).toBeInTheDocument();
});

test('방법과 방향을 고르면 변형안을 받고, 확인할 것을 보여준다. 지울 것이 없으면 바로 바꾼다', async () => {
  vi.mocked(api.getProject).mockResolvedValue(view([cand('a'), cand('b'), cand('c')]));
  vi.mocked(api.createVariants).mockResolvedValue(view([cand('a', { variants }), cand('b'), cand('c')]));
  const refinement = { original: { title: '후보a', problem: '문제', target: '대학생', research }, kind: 'narrow' as const, change: '달라짐1', checks: [], merged: [] };
  vi.mocked(api.applyVariant).mockResolvedValue(view([cand('a', { title: '변형1', refinement }), cand('b'), cand('c')]));
  const { user } = renderAt('/p/x/refine');
  const a = within(await card('후보a'));
  await user.click(a.getByRole('radio', { name: '대상 좁히기' }));
  await user.type(a.getByLabelText('원하는 방향이 있다면 적어 주세요 (선택)'), '우리 매장');
  await user.click(a.getByRole('button', { name: '변형안 3개 받기' }));
  expect(api.createVariants).toHaveBeenCalledWith('a', { kind: 'narrow', note: '우리 매장' });
  expect(await a.findByText('근무표를 구할 수 있는지')).toBeInTheDocument();
  for (const text of ['전1', '달라짐1', '장면1', '결과1']) expect(a.getByText(text)).toBeInTheDocument();
  await user.click(a.getByRole('button', { name: '변형1 이걸로 바꾸기' }));
  expect(api.applyVariant).toHaveBeenCalledWith('a', 0);
  const changed = within(await card('변형1'));
  expect(changed.getByText('처음 아이디어: 후보a')).toBeInTheDocument();
  expect(changed.getByText(/처음 아이디어로 찾은 결과예요/)).toBeInTheDocument();
});

test('전 모습이 없는 옛 변형안은 달라진 점으로 보여준다', async () => {
  const old: Variants = { ...variants, items: [{ title: '옛안', problem: '옛 문제', target: 't', change: '옛 변화', checks: [] }] };
  vi.mocked(api.getProject).mockResolvedValue(view([cand('a', { variants: old }), cand('b')]));
  renderAt('/p/x/refine');
  const a = within(await card('후보a'));
  for (const text of ['옛 문제', '달라진 점', '옛 변화']) expect(a.getByText(text)).toBeInTheDocument();
  expect(a.queryByText('후')).not.toBeInTheDocument();
});

test('합치기는 상대를 골라야 하고, 고른 후보가 1개면 할 수 없다', async () => {
  vi.mocked(api.getProject).mockResolvedValue(view([cand('a'), cand('b'), cand('c')]));
  vi.mocked(api.createVariants).mockReturnValue(new Promise(() => {}));
  const { user, unmount } = renderAt('/p/x/refine');
  const a = within(await card('후보a'));
  await user.click(a.getByRole('radio', { name: '다른 후보와 합치기' }));
  expect(a.getByRole('button', { name: '변형안 3개 받기' })).toBeDisabled();
  await user.selectOptions(a.getByLabelText('합칠 후보'), '후보b');
  await user.click(a.getByRole('button', { name: '변형안 3개 받기' }));
  expect(api.createVariants).toHaveBeenCalledWith('a', { kind: 'merge', note: '', withId: 'b' });
  expect(within(await card('후보b')).getByRole('radio', { name: '대상 좁히기' })).toBeDisabled(); // 한 번에 하나만
  unmount();

  vi.mocked(api.getProject).mockResolvedValue(view([cand('a'), cand('b', { interested: false })]));
  renderAt('/p/x/refine');
  expect(within(await card('후보a')).getByRole('radio', { name: '다른 후보와 합치기' })).toBeDisabled();
});

test('고른 후보가 하나면 다듬기와 점수 화면 모두에서 바로 기획서를 만든다', async () => {
  vi.mocked(api.getProject).mockResolvedValue(view([cand('a'), cand('b', { interested: false })]));
  vi.mocked(api.chooseFinal).mockResolvedValue(view([]));
  vi.mocked(api.generateBrief).mockResolvedValue(view([]));
  const scoring = renderAt('/p/x/scoring');
  expect(await screen.findByRole('button', { name: '이 아이디어로 기획서 만들기' })).toBeInTheDocument();
  scoring.unmount();
  const { user } = renderAt('/p/x/refine');
  await user.type(await screen.findByLabelText('고른 이유를 한 줄로 남겨 주세요 (선택)'), '자주 겪어서');
  expect(screen.queryByRole('link', { name: '점수 매기러 가기' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '이 아이디어로 기획서 만들기' }));
  expect(api.chooseFinal).toHaveBeenCalledWith('x', 'a', '자주 겪어서');
  expect(await screen.findByRole('heading', { name: '기획서' })).toBeInTheDocument();
});

test('점수가 있으면 지워진다고 묻고, 확인해야 바꾼다', async () => {
  const scored = view([cand('a', { variants, scores: { feasibility: 3, differentiation: 3, interest: 3 } }), cand('b')]);
  vi.mocked(api.getProject).mockResolvedValue(scored);
  vi.mocked(api.applyVariant).mockResolvedValue(scored);
  const { user } = renderAt('/p/x/refine');
  const a = within(await card('후보a'));
  await user.click(a.getByRole('button', { name: '변형2 이걸로 바꾸기' }));
  const box = a.getByRole('group', { name: '아이디어 바꾸기 확인' });
  expect(api.applyVariant).not.toHaveBeenCalled();
  await user.click(within(box).getByRole('button', { name: '바꾸기' }));
  await waitFor(() => expect(api.applyVariant).toHaveBeenCalledWith('a', 1));
});

test('응답 링크가 있으면 바꿀 수 없다고 알리고 바꾸는 버튼을 숨긴다', async () => {
  vi.mocked(api.getProject).mockResolvedValue(view([cand('a', { variants }), cand('b')], { survey }));
  renderAt('/p/x/refine');
  expect(await screen.findByText(/응답 링크를 만든 뒤에는 바꿀 수 없어요/)).toBeInTheDocument();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /이걸로 바꾸기/ })).not.toBeInTheDocument();
});
