import { useEffect } from 'react';
import i18n from '@/i18n';
import { actionText, useStore } from '@/store/store';
import { sendToMichael } from '@/shell/ownerSend';
import { GOD_ALIAS } from '@shared/missions';

/**
 * Phone view, the desktop window's side: a message from the phone is queued
 * through the composer's own function (sendToMichael, which also starts Michael
 * when he is not running); the phone's id makes a resend one message. While a
 * phone is connected the office's live state goes to the app for the phone.
 */
const handled = new Map<string, Promise<boolean>>();

export function usePhoneBridge(): void {
  useEffect(() => {
    const off1 = window.cth.onPhoneSay((r) => {
      let p = handled.get(r.id);
      if (!p) {
        // Asleep, Michael has no card on the floor: his id is fixed, so the message still goes through (and wakes him).
        const god = useStore.getState().agents.find((a) => a.isGod);
        p = sendToMichael(god?.id ?? GOD_ALIAS, r.text, []).catch(() => false);
        handled.set(r.id, p);
        void p.then((ok) => { if (!ok) handled.delete(r.id); });
        if (handled.size > 200) handled.delete(handled.keys().next().value as string);
      }
      void p.then((ok) => window.cth.phoneSaid({ id: r.id, ok, ...(ok ? {} : { error: 'Michael could not take the message.' }) }));
    });
    const off2 = window.cth.onPhoneAnswered(() => {
      // The answer is his mail; guarded because the store may predate wakeMichael.
      (useStore.getState() as { wakeMichael?: () => void }).wakeMichael?.();
    });
    let unsub: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const push = (): void => {
      timer = null;
      window.cth.phoneLive(useStore.getState().agents.filter((a) => !a.isAssistant).map((a) => ({
        id: a.id, name: a.name, role: a.description, character: a.character, status: a.ptyId ? String(a.status) : 'offline', // In office words, as the desktop shows it: the raw action can hold a command line.
        action: a.action ? actionText(a.action, (k, o) => i18n.t(k, o)) : '', isGod: !!a.isGod
      })));
    };
    const off3 = window.cth.onPhoneWanted((on) => {
      unsub?.(); unsub = null;
      if (!on) return;
      push();
      let last = useStore.getState().agents;
      unsub = useStore.subscribe((s) => { if (s.agents !== last) { last = s.agents; timer ??= setTimeout(push, 1500); } });
    });
    return () => { off1(); off2(); off3(); unsub?.(); if (timer) clearTimeout(timer); };
  }, []);
}
