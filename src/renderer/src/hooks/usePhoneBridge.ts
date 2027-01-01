import { useEffect } from 'react';
import { useStore } from '@/store/store';

/** Phone view, the desktop window's side: an answer from the phone is Michael's mail, so he is started if he is not up, as for a typed answer. */
export function usePhoneBridge(): void {
  // Guarded because the store may predate wakeMichael.
  useEffect(() => window.cth.onPhoneAnswered(() => { (useStore.getState() as { wakeMichael?: () => void }).wakeMichael?.(); }), []);
}
