import { Link, Outlet } from 'react-router-dom';
import { StepNav } from './StepNav';

export function FlowLayout() {
  return (
    <div className="page">
      <header className="flow-header">
        <Link to="/" className="wordmark">
          아이디어 공책
        </Link>
        <StepNav />
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  );
}
