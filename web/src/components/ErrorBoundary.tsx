import { Component, type ReactNode } from 'react';

/** Shows a way forward when a page fails to draw, instead of a blank screen. */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous: { resetKey?: string }) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="container page">
        <div className="empty">
          <h3>This page could not be shown</h3>
          <p>Something went wrong while drawing it. Reloading usually fixes it.</p>
          <button type="button" className="btn" onClick={() => location.reload()}>Reload the page</button>
        </div>
      </div>
    );
  }
}
