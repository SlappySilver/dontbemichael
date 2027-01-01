import { existsSync } from 'node:fs';
import { join } from 'node:path';
import qrcode from 'qrcode-generator';
import type { IpcMain, WebContents } from 'electron';
import type { PairedPhone } from '../../shared/phoneApi';
import { PhoneServer, homeAddresses, readRelayConfig } from './phoneServer';
import { PhoneRelay } from './phoneRelay';
import { buildSnapshot, type PhoneAsk } from './phoneSnapshot';
import { answerQuestion, type AnswerDeps } from './phoneAnswer';
import { PhoneAlerts } from './phoneAlerts';

/**
 * Hooks the Phone view into the app (Settings, the desktop window, the office
 * files). The phone never runs the office: it reads what the team asks and hands
 * the answers to the same paths the desktop's own screens use.
 */

export interface PhoneMainDeps {
  ipcMain: Pick<IpcMain, 'handle' | 'on'>;
  userData: string;
  /** Folder holding the built page (out/main/phone). */
  pageDir: string;
  window: () => WebContents | null;
  /** Is the owner's choice "Phone view on" saved? */
  wanted: () => boolean;
  setWanted: (on: boolean) => void;
  officeName: () => string;
  registry: () => Array<{ id: string; name: string; isGod?: boolean }>;
  tasks: () => unknown[];
  /** The yes or no requests outside a card (a hire, a schedule), and the one place each is decided. */
  asks: () => PhoneAsk[];
  decide: (id: string, yes: boolean) => Promise<{ ok: boolean; error?: string }>;
  answer: Omit<AnswerDeps, 'tasks'>;
  /** Where to listen; this PC's home addresses unless a test says otherwise. */
  addresses?: () => string[];
  /** Called when the PC wakes from sleep: the away connections start again at once. */
  onWake?: (fn: () => void) => void;
}

export interface PhoneStatus { on: boolean; running: boolean; hosts: string[]; port: number; phones: PairedPhone[]; error?: string; /** A relay is set up: phones can be paired for use away from home. */ away?: boolean; awayDown?: boolean }

/** How often the PC's own addresses are looked at again (another Wi-Fi, back from sleep). */
const NETWORK_CHECK_MS = 15_000;

/** How often the alerts look again: slow, and only while a phone is paired. */
const ALERT_CHECK_MS = 10_000;

export function setupPhone(d: PhoneMainDeps): { start: () => Promise<void>; stop: () => void } {
  let lastError: string | undefined;

  const alerts = new PhoneAlerts({ path: join(d.userData, 'phone-alerts.json'), registry: d.registry, tasks: d.tasks, asks: d.asks });
  let alertTimer: NodeJS.Timeout | null = null;
  const server = new PhoneServer({
    alerts,
    storePath: join(d.userData, 'phone-view.json'),
    pageDir: d.pageDir,
    addresses: d.addresses ?? (() => homeAddresses()),
    relay: () => readRelayConfig(join(d.userData, 'phone-relay.json')),
    onPhones: () => relay.sync(),
    snapshot: () => buildSnapshot({ officeName: d.officeName(), registry: d.registry(), tasks: d.tasks(), asks: d.asks() }),
    answer: async (r) => {
      if (r.questionId.startsWith('ask:')) {
        const id = r.questionId.slice(4);
        if (typeof r.yes !== 'boolean') return { ok: false, error: 'yes or no?' };
        if (!d.asks().some((a) => a.id === id)) return { ok: true, already: true };
        const x = await d.decide(id, r.yes);
        // Sent again while the first one is still at work.
        return x.error === 'not waiting' ? { ok: true, already: true } : x;
      }
      const res = answerQuestion({ ...d.answer, tasks: d.tasks }, r);
      // The answer is Michael's mail: the window starts him if he is not up, as it does for a typed answer.
      if (res.ok && !res.already) { try { d.window()?.send('phone:answered'); } catch { /* window gone */ } }
      return res;
    }
  });

  const relay = new PhoneRelay(server, () => readRelayConfig(join(d.userData, 'phone-relay.json')));
  d.onWake?.(() => relay.kick());
  const status = (): PhoneStatus => ({ on: d.wanted(), running: server.running(), hosts: server.hosts, port: server.port, phones: server.phones(), ...(server.unsaved ? { error: 'The list of phones could not be saved. Keep the app open; it tries again on its own.' } : lastError ? { error: lastError } : {}), ...(readRelayConfig(join(d.userData, 'phone-relay.json')) ? { away: true } : {}), ...(relay.state().down ? { awayDown: true } : {}) });
  let network: NodeJS.Timeout | null = null;
  const start = async (): Promise<void> => {
    network ??= setInterval(() => void start(), NETWORK_CHECK_MS);
    alertTimer ??= setInterval(() => alerts.tick(server.running() && server.phones().length > 0), ALERT_CHECK_MS);
    alertTimer.unref?.();
    const before = server.hosts.join();
    const r = await server.start(0);
    if (!network) return; // switched off meanwhile
    lastError = r.ok ? undefined : r.error;
    await relay.start();
    if (server.hosts.join() !== before) relay.kick(); // another network: the away sockets start over
  };
  const stop = (): void => { if (network) clearInterval(network); network = null; if (alertTimer) clearInterval(alertTimer); alertTimer = null; relay.stop(); server.stop(); lastError = undefined; };

  d.ipcMain.handle('phone:status', () => status());
  d.ipcMain.handle('phone:enable', async (_e, on: unknown) => {
    d.setWanted(on === true);
    if (on === true) await start(); else stop();
    return status();
  });
  d.ipcMain.handle('phone:newCode', () => {
    if (!server.running()) return { ok: false as const };
    const { code, expiresAt } = server.newCode();
    const url = server.pairUrl(code);
    if (!url) return { ok: false as const };
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    return { ok: true as const, svg: qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true }), url: url.split('#')[0], code, expiresAt, away: url.includes('&k=') };
  });
  // The Android app: a second code that opens the download of /app.apk, only when the file was built into the page folder.
  d.ipcMain.handle('phone:appLink', () => {
    const url = server.running() && existsSync(join(d.pageDir, 'app.apk')) ? server.appUrl() : null;
    if (!url) return { ok: false as const };
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    return { ok: true as const, svg: qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true }), url };
  });
  d.ipcMain.handle('phone:disconnect', (_e, id: unknown) => { if (typeof id === 'string') server.disconnect(id); return status(); });
  return { start, stop };
}
