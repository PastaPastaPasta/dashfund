import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { APP_NAME, SOURCE_URL, TESTNET } from '@/config';
import { useOrganizer } from '@/data/hooks';
import { middle } from '@/lib/format';
import { ErrorBoundary } from './ErrorBoundary';
import { Icon } from './Icon';
import { SignInDialog } from './SignInDialog';

function Brand() {
  return (
    <Link className="brand" to="/" aria-label={`${APP_NAME} home`}>
      <span className="brand-mark" aria-hidden="true"><Icon name="envelope" size={18} strokeWidth={2.2} /></span>
      <span>{APP_NAME}</span>
    </Link>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => {
    const forced = document.documentElement.dataset.theme;
    return forced ? forced === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  });
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={dark ? 'Use light theme' : 'Use dark theme'}
      onClick={() => {
        const next = !dark;
        document.documentElement.dataset.theme = next ? 'dark' : 'light';
        try {
          localStorage.setItem('dashfund:theme', next ? 'dark' : 'light');
        } catch { /* The choice lasts for this visit. */ }
        setDark(next);
      }}
    >
      <Icon name={dark ? 'sun' : 'moon'} />
    </button>
  );
}

function AccountMenu() {
  const { session, isCurator, signOut } = useAuth();
  const organizer = useOrganizer(session?.identityId);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const location = useLocation();
  useEffect(() => setOpen(false), [location]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  if (!session) return null;
  const label = organizer?.name ? `@${organizer.name}` : middle(session.identityId, 5, 4);
  return (
    <div className="account" ref={ref}>
      <button type="button" className="account-trigger" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <span className="avatar" aria-hidden="true">{(organizer?.name ?? session.identityId).slice(0, 1).toUpperCase()}</span>
        <span className="account-name">{label}</span>
        <Icon name="chevronDown" size={16} />
      </button>
      {open ? (
        <div className="menu" role="menu">
          <Link role="menuitem" to="/dashboard"><Icon name="grid" size={18} />Your fundraisers</Link>
          {isCurator ? <Link role="menuitem" to="/review"><Icon name="shield" size={18} />Review queue</Link> : null}
          <button type="button" role="menuitem" onClick={signOut}><Icon name="signOut" size={18} />Sign out</button>
        </div>
      ) : null}
    </div>
  );
}

const NAV = [
  { to: '/explore', label: 'Explore' },
  { to: '/how-it-works', label: 'How it works' },
  { to: '/about', label: 'About' },
];

export function Layout() {
  const { session, askToSignIn } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  useEffect(() => {
    setMenuOpen(false);
    if (!location.hash) window.scrollTo(0, 0);
  }, [location.pathname, location.hash]);

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      {TESTNET ? (
        <div className="testnet-bar" role="note">
          <strong>Test network.</strong> Fundraisers here are examples and the DASH is test money.
        </div>
      ) : null}
      <header className="header">
        <div className="container header-row">
          <Brand />
          <nav className="nav" aria-label="Main">
            {NAV.map((item) => (
              <NavLink key={item.to} to={item.to}>{item.label}</NavLink>
            ))}
          </nav>
          <div className="header-actions">
            <ThemeToggle />
            {session ? <AccountMenu /> : <button type="button" className="btn btn-ghost btn-sm header-signin" onClick={() => askToSignIn('Sign in to manage your fundraisers.')}>Sign in</button>}
            <Link className="btn btn-sm header-start" to="/start">Start a fundraiser</Link>
            <button type="button" className="icon-btn header-menu" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((value) => !value)}>
              <Icon name={menuOpen ? 'close' : 'menu'} />
            </button>
          </div>
        </div>
        {menuOpen ? (
          <nav className="mobile-nav" aria-label="Main">
            {NAV.map((item) => (
              <NavLink key={item.to} to={item.to}>{item.label}</NavLink>
            ))}
            {session ? <NavLink to="/dashboard">Your fundraisers</NavLink> : <button type="button" onClick={() => { setMenuOpen(false); askToSignIn('Sign in to manage your fundraisers.'); }}>Sign in</button>}
            <Link className="btn btn-block" to="/start">Start a fundraiser</Link>
          </nav>
        ) : null}
      </header>
      <main id="main">
        <ErrorBoundary resetKey={location.pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
      <footer className="footer">
        <div className="container footer-grid">
          <div className="footer-about">
            <Brand />
            <p>Private fundraising on Dash. Donations go from the donor’s wallet to the organizer’s wallet, and nothing is held in between.</p>
          </div>
          <div>
            <h4>Give</h4>
            <ul>
              <li><Link to="/explore?kind=project">Projects</Link></li>
              <li><Link to="/explore?kind=cause">Causes</Link></li>
              <li><Link to="/how-it-works">How privacy works</Link></li>
            </ul>
          </div>
          <div>
            <h4>Raise</h4>
            <ul>
              <li><Link to="/start">Start a fundraiser</Link></li>
              <li><Link to="/dashboard">Your fundraisers</Link></li>
              <li><Link to="/how-it-works#viewing-keys">Viewing keys</Link></li>
            </ul>
          </div>
          <div>
            <h4>{APP_NAME}</h4>
            <ul>
              <li><Link to="/about">About and review</Link></li>
              <li><Link to="/how-it-works#faq">Questions</Link></li>
              {SOURCE_URL ? <li><a href={SOURCE_URL} rel="noopener noreferrer" target="_blank">Source code</a></li> : null}
            </ul>
          </div>
        </div>
        <div className="container footer-legal">
          <span>{APP_NAME} has no server and no account database. Everything on this page is read from Dash Platform by your browser.</span>
        </div>
      </footer>
      <SignInDialog />
    </>
  );
}
