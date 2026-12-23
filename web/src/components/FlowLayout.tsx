import { Link, Outlet } from 'react-router-dom';
import { Logo } from './Logo';
import { StepNav, StepProgress } from './StepNav';

export function FlowLayout() {
  return (
    <>
      <header className="site no-print">
        <div className="wrap site-in">
          <Link to="/" className="brand">
            <Logo />
            <span>아이디어 공책</span>
          </Link>
          <StepNav />
        </div>
        <StepProgress />
      </header>
      <main className="wrap page">
        <Outlet />
      </main>
    </>
  );
}
