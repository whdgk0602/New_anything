import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { ProjectView } from '@idea/shared';
import { AppRoutes } from '../src/App';

export function renderAt(path: string) {
  const user = userEvent.setup();
  const utils = render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
  return { user, ...utils };
}

export const emptyProjectView: ProjectView = {
  id: 'x',
  step: 'profile',
  profile: null,
  weights: { feasibility: 3, differentiation: 3, interest: 3, demand: 3 },
  finalCandidateId: null,
  brief: null,
  createdAt: '2026-12-19T00:00:00Z',
  updatedAt: '2026-12-19T00:00:00Z',
  candidates: [],
  survey: null,
};
