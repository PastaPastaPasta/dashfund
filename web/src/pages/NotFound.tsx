import { Link } from 'react-router-dom';

export function NotFound() {
  return (
    <div className="container page">
      <div className="empty">
        <h3>That page does not exist</h3>
        <p>The link may be old, or mistyped.</p>
        <Link className="btn" to="/">Go to the home page</Link>
      </div>
    </div>
  );
}
