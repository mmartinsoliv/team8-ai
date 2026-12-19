import { LOGO_SVG } from '../../shared/logo';

// One object for good: React compares this prop by identity, and a fresh one
// rewrites the drawing on every render, dropping a click already pressed on it.
const MARK = { __html: LOGO_SVG };

/** The mark alone, at whatever size the wordmark next to it calls for. */
export function Logo({ size = 14 }: { size?: number }) {
  return (
    <div
      data-testid="logo-mark"
      aria-hidden="true"
      style={{ width: size, height: size, flex: 'none', marginTop: -2 }}
      dangerouslySetInnerHTML={MARK}
    />
  );
}
