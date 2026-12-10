import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary.js';

describe('ErrorBoundary', () => {
  it('renders children while nothing has crashed', () => {
    const b = new ErrorBoundary({ children: 'fine' });
    expect(b.render()).toBe('fine');
  });

  it('turns a crash into a friendly message with Reload and Back to home, and logs it', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const b = new ErrorBoundary({ children: 'fine' });
    const error = new TypeError("Cannot read properties of null (reading 'includes')");
    b.state = ErrorBoundary.getDerivedStateFromError(error);
    b.componentDidCatch(error, { componentStack: '' });
    const html = renderToStaticMarkup(createElement('div', null, b.render()));
    expect(html).toContain('Something went wrong on this page');
    expect(html).toContain('Reload');
    expect(html).toContain('Back to home');
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
