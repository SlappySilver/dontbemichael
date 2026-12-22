import markLight from '@brandkit/logo/mark/struck-m-light.svg?url';
import markDark from '@brandkit/logo/mark/struck-m-dark.svg?url';
import { APP_NAME } from '@shared/appName';

/** The app's mark and its name, one mark per theme (tokens.css swaps them).
 *  The name is text, so it always follows APP_NAME. */
export function AppLockup({ height }: { height: number }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: Math.round(height * 0.4), flexShrink: 0 }}>
      <img className="cth-lockup-light" src={markLight} alt="" style={{ height, width: 'auto' }} />
      <img className="cth-lockup-dark" src={markDark} alt="" style={{ height, width: 'auto' }} />
      <span style={{ fontSize: Math.round(height * 0.72), lineHeight: 1, fontWeight: 600, letterSpacing: '-0.03em', color: 'var(--cth-ink)', whiteSpace: 'nowrap' }}>{APP_NAME}</span>
    </span>
  );
}
