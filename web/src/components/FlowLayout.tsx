import { Link, Outlet } from 'react-router-dom';
import { Logo } from './Logo';
import { StepNav } from './StepNav';

export function FlowLayout() {
  return (
    <>
      <header className="app-header no-print">
        <div className="wrap app-header-inner">
          <Link to="/" className="wordmark">
            <Logo />
            <span>아이디어 공책</span>
          </Link>
          <StepNav />
        </div>
      </header>
      <main className="wrap page">
        <Outlet />
      </main>
    </>
  );
}
