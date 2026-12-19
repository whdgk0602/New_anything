import { Route, Routes } from 'react-router-dom';
import { FlowLayout } from './components/FlowLayout';
import { Landing } from './pages/Landing';
import { BriefPage } from './pages/BriefPage';
import { CandidatesPage } from './pages/CandidatesPage';
import { ProfilePage } from './pages/ProfilePage';
import { ResearchPage } from './pages/ResearchPage';
import { ScoringPage } from './pages/ScoringPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/p/:id" element={<FlowLayout />}>
        <Route path="profile" element={<ProfilePage />} />
        <Route path="candidates" element={<CandidatesPage />} />
        <Route path="research" element={<ResearchPage />} />
        <Route path="scoring" element={<ScoringPage />} />
        <Route path="brief" element={<BriefPage />} />
      </Route>
    </Routes>
  );
}
