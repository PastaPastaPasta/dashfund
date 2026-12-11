import { useAuth } from '@/auth/AuthContext';
import { FundraiserForm } from '@/components/FundraiserForm';
import { Icon } from '@/components/Icon';

export function Start() {
  const { session, askToSignIn } = useAuth();
  return (
    <div className="container page narrow">
      <header className="page-head">
        <h1>Start a fundraiser</h1>
        <p className="muted">Four short steps. Your draft is kept in this browser as you go.</p>
      </header>
      {session ? null : (
        <div className="notice start-signin">
          <Icon name="wallet" />
          <div>
            <strong>You will sign in with your Dash wallet to publish.</strong> You can fill everything in first.{' '}
            <button type="button" className="link-btn" onClick={() => askToSignIn('Sign in to publish a fundraiser.')}>Sign in now</button>
          </div>
        </div>
      )}
      <FundraiserForm />
    </div>
  );
}
