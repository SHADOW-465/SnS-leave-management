import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode; scope?: 'page' | 'app' };

/** Turns a render crash into a message with a way out, instead of a blank white page. */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page crashed:', error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="error-boundary" style={{ maxWidth: 520, margin: '48px auto' }}>
        <h2>Something went wrong on this page</h2>
        <p>
          The rest of Leave OS still works. Reload to try again, or go back to the home page. If it
          keeps happening, tell your administrator what you were doing.
        </p>
        <p style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              window.location.assign('/');
            }}
          >
            Back to home
          </button>
        </p>
      </div>
    );
  }
}
