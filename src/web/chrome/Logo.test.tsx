// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Logo } from './Logo';

afterEach(cleanup);

// The browser drops a click whose pressed node left the document before the
// release, and the console re-renders on every frame.
it('keeps its drawing across a re-render, or a press on the logo button would be lost', () => {
  const { rerender } = render(<Logo size={20} />);
  const drawing = screen.getByTestId('logo-mark').firstElementChild;
  expect(drawing).not.toBeNull();
  rerender(<Logo size={20} />);
  expect(screen.getByTestId('logo-mark').firstElementChild).toBe(drawing);
});
