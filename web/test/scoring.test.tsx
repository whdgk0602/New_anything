import { fireEvent, screen, within } from '@testing-library/react';
import type { Candidate, CriterionScores, ProjectView } from '@idea/shared';
import * as api from '../src/api';
import { ApiFailure } from '../src/api';
import { emptyProjectView, renderAt } from './utils';

vi.mock('../src/api', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/api')>();
  return { ...actual, getProject: vi.fn(), saveScores: vi.fn(), chooseFinal: vi.fn(), generateBrief: vi.fn() };
});

const competitor = (n: number) => ({ name: `서비스${n}`, url: `https://s${n}.com`, summary: '' });

const cand = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  id, projectId: 'x', title: `후보${id}`, problem: 'p', target: 't',
  interested: true, shortlisted: false, scores: null,
  research: { competitors: [competitor(1), competitor(2)], differentiation: '', searchedAt: 't' }, ...over,
});

const baseView = (candidates: Candidate[] = [cand('a'), cand('b'), cand('c'), cand('d', { interested: false, research: null })]): ProjectView => ({
  ...emptyProjectView, step: 'research', candidates,
});

const viewShortlisted = (ids: string[]): ProjectView => ({
  ...baseView(),
  step: 'scoring',
  candidates: baseView().candidates.map(c => ({ ...c, shortlisted: ids.includes(c.id) })),
});

const rankedResponse = () => ({
  ...viewShortlisted(['a', 'b']),
  ranking: [{ id: 'b', total: 4.5 }, { id: 'a', total: 4 }, { id: 'c', total: 2 }],
});

async function fillAll(user: ReturnType<typeof renderAt>['user'], score = '4') {
  for (const id of ['a', 'b', 'c']) {
    for (const label of ['실현 가능성', '차별성', '본인 관심도']) {
      await user.click(within(screen.getByRole('radiogroup', { name: `후보${id} ${label}` })).getByRole('radio', { name: score }));
    }
  }
}

beforeEach(() => {
  vi.mocked(api.getProject).mockResolvedValue(baseView());
});

describe('점수 매기기', () => {
  test('관심 후보만 카드로 보여주고 비슷한 서비스 수를 참고로 보여준다', async () => {
    renderAt('/p/x/scoring');
    expect(await screen.findByRole('radiogroup', { name: '후보a 차별성' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: '후보d 차별성' })).not.toBeInTheDocument();
    expect(screen.getAllByText('비슷한 서비스 2개')).toHaveLength(3);
  });

  test('모든 칸을 채워야 순위 보기가 켜지고, 가중치와 점수를 보낸다', async () => {
    vi.mocked(api.saveScores).mockResolvedValue(rankedResponse());
    const { user } = renderAt('/p/x/scoring');
    const button = await screen.findByRole('button', { name: '순위 보기' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByRole('slider', { name: '실현 가능성 가중치' }), { target: { value: '5' } });
    await fillAll(user);
    expect(button).toBeEnabled();
    await user.click(button);
    const four: CriterionScores = { feasibility: 4, differentiation: 4, interest: 4 };
    expect(api.saveScores).toHaveBeenCalledWith('x', {
      weights: { feasibility: 5, differentiation: 3, interest: 3, demand: 3 },
      scores: { a: four, b: four, c: four },
    });
  });

  test('순위 순서대로 총점을 보여주고 상위 후보에만 배지와 정하기 버튼이 있다', async () => {
    vi.mocked(api.saveScores).mockResolvedValue(rankedResponse());
    const { user } = renderAt('/p/x/scoring');
    await screen.findByRole('button', { name: '순위 보기' });
    await fillAll(user);
    await user.click(screen.getByRole('button', { name: '순위 보기' }));
    const list = await screen.findByRole('list', { name: '순위' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map(li => within(li).getByText(/^후보/).textContent)).toEqual(['후보b', '후보a', '후보c']);
    expect(within(items[0]).getByText('4.5점')).toBeInTheDocument();
    expect(within(items[0]).getByText('상위 후보')).toBeInTheDocument();
    expect(within(items[2]).queryByText('상위 후보')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '이 아이디어로 정하기' })).toHaveLength(2);
  });

  test('정하기를 누르면 최종 선택, 기획서 생성 순서로 부르고 기획서 화면으로 간다', async () => {
    vi.mocked(api.saveScores).mockResolvedValue(rankedResponse());
    const calls: string[] = [];
    vi.mocked(api.chooseFinal).mockImplementation(async () => { calls.push('final'); return viewShortlisted(['a', 'b']); });
    vi.mocked(api.generateBrief).mockImplementation(async () => { calls.push('brief'); return viewShortlisted(['a', 'b']); });
    const { user } = renderAt('/p/x/scoring');
    await screen.findByRole('button', { name: '순위 보기' });
    await fillAll(user);
    await user.click(screen.getByRole('button', { name: '순위 보기' }));
    const list = await screen.findByRole('list', { name: '순위' });
    const second = within(list).getAllByRole('listitem')[1];
    await user.click(within(second).getByRole('button', { name: '이 아이디어로 정하기' }));
    expect(api.chooseFinal).not.toHaveBeenCalled();
    await user.type(within(second).getByLabelText('고른 이유를 한 줄로 남겨 주세요 (선택)'), '매주 겪어서');
    await user.click(within(second).getByRole('button', { name: '기획서 만들기' }));
    expect(api.chooseFinal).toHaveBeenCalledWith('x', 'a', '매주 겪어서');
    expect(api.generateBrief).toHaveBeenCalledWith('x');
    expect(calls).toEqual(['final', 'brief']);
    expect(await screen.findByRole('heading', { name: '기획서' })).toBeInTheDocument();
  });

  test('기획서 생성이 실패하면 서버 문구를 보여주고 이 화면에 남는다', async () => {
    vi.mocked(api.saveScores).mockResolvedValue(rankedResponse());
    vi.mocked(api.chooseFinal).mockResolvedValue(viewShortlisted(['a', 'b']));
    vi.mocked(api.generateBrief).mockRejectedValue(new ApiFailure(503, 'AI_UNAVAILABLE', 'AI 응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.'));
    const { user } = renderAt('/p/x/scoring');
    await screen.findByRole('button', { name: '순위 보기' });
    await fillAll(user);
    await user.click(screen.getByRole('button', { name: '순위 보기' }));
    await user.click((await screen.findAllByRole('button', { name: '이 아이디어로 정하기' }))[0]);
    await user.click(screen.getByRole('button', { name: '기획서 만들기' }));
    expect(await screen.findByText('AI 응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '점수 매기기' })).toBeInTheDocument();
  });

  test('점수를 바꾸면 이전 순위를 지운다', async () => {
    vi.mocked(api.saveScores).mockResolvedValue(rankedResponse());
    const { user } = renderAt('/p/x/scoring');
    await screen.findByRole('button', { name: '순위 보기' });
    await fillAll(user);
    await user.click(screen.getByRole('button', { name: '순위 보기' }));
    await screen.findByRole('list', { name: '순위' });
    await user.click(within(screen.getByRole('radiogroup', { name: '후보a 차별성' })).getByRole('radio', { name: '1' }));
    expect(screen.queryByRole('list', { name: '순위' })).not.toBeInTheDocument();
  });

  test('저장된 점수와 가중치를 채워서 보여준다', async () => {
    const s: CriterionScores = { feasibility: 2, differentiation: 5, interest: 1 };
    vi.mocked(api.getProject).mockResolvedValue({
      ...baseView([cand('a', { scores: s }), cand('b', { scores: s })]),
      weights: { feasibility: 1, differentiation: 4, interest: 0, demand: 2 },
    });
    renderAt('/p/x/scoring');
    expect(within(await screen.findByRole('radiogroup', { name: '후보a 차별성' })).getByRole('radio', { name: '5' })).toBeChecked();
    expect(screen.getByRole('slider', { name: '차별성 가중치' })).toHaveValue('4');
  });

  test('조사한 관심 후보가 없으면 후보 화면으로 안내한다', async () => {
    vi.mocked(api.getProject).mockResolvedValue(baseView([cand('a', { research: null })]));
    renderAt('/p/x/scoring');
    expect(await screen.findByRole('link', { name: '후보 고르러 가기' })).toHaveAttribute('href', '/p/x/candidates');
  });

  describe('기획서가 이미 있을 때', () => {
    const s: CriterionScores = { feasibility: 4, differentiation: 4, interest: 4 };
    const withBrief = (): ProjectView => ({
      ...baseView([cand('a', { scores: s, shortlisted: true }), cand('b', { scores: s, shortlisted: true })]),
      finalCandidateId: 'a',
      brief: { title: '후보a', problem: 'p', target: 't', differentiation: 'd', scope: ['f'], schedule: [{ week: 1, task: 't' }], evidence: { competitors: [], validationStatus: 'not_conducted' } },
    });
    beforeEach(() => {
      vi.mocked(api.saveScores).mockReset().mockResolvedValue({ ...withBrief(), ranking: [{ id: 'a', total: 4 }, { id: 'b', total: 4 }] });
      vi.mocked(api.chooseFinal).mockReset().mockResolvedValue(withBrief());
      vi.mocked(api.generateBrief).mockReset().mockResolvedValue(withBrief());
      vi.mocked(api.getProject).mockResolvedValue(withBrief());
    });

    test('점수를 바꾸면 기획서가 지워진다고 묻고, 확인해야 저장한다', async () => {
      const { user } = renderAt('/p/x/scoring');
      await user.click(within(await screen.findByRole('radiogroup', { name: '후보a 차별성' })).getByRole('radio', { name: '1' }));
      await user.click(screen.getByRole('button', { name: '순위 보기' }));
      const box = screen.getByRole('group', { name: '점수 바꾸기 확인' });
      expect(api.saveScores).not.toHaveBeenCalled();
      await user.click(within(box).getByRole('button', { name: '순위 다시 매기기' }));
      expect(api.saveScores).toHaveBeenCalled();
    });

    test('점수가 그대로면 묻지 않고, 아이디어를 다시 정할 때 묻는다', async () => {
      const { user } = renderAt('/p/x/scoring');
      await user.click(await screen.findByRole('button', { name: '순위 보기' }));
      expect(api.saveScores).toHaveBeenCalled();
      await user.click((await screen.findAllByRole('button', { name: '이 아이디어로 정하기' }))[0]);
      const box = screen.getByRole('group', { name: '최종 아이디어 정하기' });
      expect(api.chooseFinal).not.toHaveBeenCalled();
      await user.click(within(box).getByRole('button', { name: '새로 만들기' }));
      expect(api.chooseFinal).toHaveBeenCalledWith('x', 'a', '');
    });
  });

  describe('수요', () => {
    const withSurvey = (): ProjectView => ({
      ...baseView(),
      survey: {
        id: 's1', closed: false, candidateIds: ['a', 'b'], respondents: 5, comments: [],
        results: {
          a: { responses: 5, experienced: 4, yes: 3, maybe: 1, no: 1, score: 4.3 },
          b: { responses: 2, experienced: 1, yes: 1, maybe: 0, no: 1, score: null },
        },
      },
    });

    test('수요 칸은 점수, 응답 부족, 검증 안 함을 구분해 보여준다', async () => {
      vi.mocked(api.getProject).mockResolvedValue(withSurvey());
      renderAt('/p/x/scoring');
      await screen.findByRole('region', { name: '후보a' });
      const row = (title: string) => screen.getByRole('region', { name: title });
      expect(within(row('후보a')).getByText('수요')).toBeInTheDocument();
      expect(within(row('후보a')).getByText('4.3점 (응답 5명)')).toBeInTheDocument();
      expect(within(row('후보b')).getByText('응답 2명 · 아직 반영 안 함')).toBeInTheDocument();
      expect(within(row('후보c')).getByText('검증 안 함')).toBeInTheDocument();
    });

    test('수요 가중치를 보내고, 수요 칸이 비어 있어도 순위 보기는 켜진다', async () => {
      vi.mocked(api.saveScores).mockResolvedValue({ ...rankedResponse(), survey: withSurvey().survey });
      vi.mocked(api.getProject).mockResolvedValue(withSurvey());
      const { user } = renderAt('/p/x/scoring');
      fireEvent.change(await screen.findByRole('slider', { name: '수요 가중치' }), { target: { value: '5' } });
      await fillAll(user);
      const button = screen.getByRole('button', { name: '순위 보기' });
      expect(button).toBeEnabled();
      await user.click(button);
      expect(vi.mocked(api.saveScores).mock.calls[0][1].weights).toEqual({ feasibility: 3, differentiation: 3, interest: 3, demand: 5 });
    });

    test('수요 가중치를 바꾸면 이전 순위를 지운다', async () => {
      vi.mocked(api.saveScores).mockResolvedValue({ ...rankedResponse(), survey: withSurvey().survey });
      vi.mocked(api.getProject).mockResolvedValue(withSurvey());
      const { user } = renderAt('/p/x/scoring');
      await screen.findByRole('button', { name: '순위 보기' });
      await fillAll(user);
      await user.click(screen.getByRole('button', { name: '순위 보기' }));
      expect(await screen.findByRole('list', { name: '순위' })).toBeInTheDocument();
      fireEvent.change(screen.getByRole('slider', { name: '수요 가중치' }), { target: { value: '1' } });
      expect(screen.queryByRole('list', { name: '순위' })).not.toBeInTheDocument();
    });

    test('수요 가중치는 응답이 3명 이상 모인 뒤에만 보인다', async () => {
      const few = withSurvey();
      few.survey!.results.a = { ...few.survey!.results.a, responses: 2, score: null };
      vi.mocked(api.getProject).mockResolvedValue(few);
      renderAt('/p/x/scoring');
      expect(await screen.findByText('응답이 3명 이상 모이면 수요 가중치도 정할 수 있어요.')).toBeInTheDocument();
      expect(screen.queryByRole('slider', { name: '수요 가중치' })).not.toBeInTheDocument();
      expect(screen.getAllByText('수요')).toHaveLength(3);
    });

    test('응답 링크가 없으면 수요를 아예 꺼내지 않는다', async () => {
      renderAt('/p/x/scoring');
      expect(await screen.findAllByRole('slider')).toHaveLength(3);
      expect(screen.queryByText(/수요/)).not.toBeInTheDocument();
    });

    test('점수 화면에서도 응답 링크 패널을 보여준다', async () => {
      vi.mocked(api.getProject).mockResolvedValue(withSurvey());
      renderAt('/p/x/scoring');
      expect(await screen.findByRole('heading', { name: '실제 반응 모으기' })).toBeInTheDocument();
      expect(screen.getByText('응답 5명')).toBeInTheDocument();
    });
  });
});
