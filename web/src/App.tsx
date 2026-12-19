import { Route, Routes } from 'react-router-dom';
import { FlowLayout } from './components/FlowLayout';
import { Landing } from './pages/Landing';
import { ProfilePage } from './pages/ProfilePage';

/** 아직 만들지 않은 단계의 자리. 이후 작업에서 실제 화면으로 바뀐다. */
function Pending({ title }: { title: string }) {
  return <h1>{title}</h1>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/p/:id" element={<FlowLayout />}>
        <Route path="profile" element={<ProfilePage />} />
        <Route path="candidates" element={<Pending title="후보 고르기" />} />
        <Route path="research" element={<Pending title="비슷한 서비스" />} />
        <Route path="scoring" element={<Pending title="점수 매기기" />} />
        <Route path="brief" element={<Pending title="기획서" />} />
      </Route>
    </Routes>
  );
}
