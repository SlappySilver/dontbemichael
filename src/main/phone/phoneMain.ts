import { existsSync } from 'node:fs';
import { join } from 'node:path';
import qrcode from 'qrcode-generator';
import type { IpcMain, WebContents } from 'electron';
import type { PairedPhone, PhoneFloorResponse, PhoneSayResponse } from '../../shared/phoneApi';
import { PhoneServer, homeAddresses, readRelayConfig } from './phoneServer';
import { PhoneRelay } from './phoneRelay';
import { buildSnapshot, type LiveMember } from './phoneSnapshot';
import { answerQuestion, type AnswerDeps } from './phoneAnswer';
import { PhoneAlerts } from './phoneAlerts';

/**
 * Hooks the Phone view into the app (Settings, the desktop window, the office
 * files). The phone never runs the office: it reads what the app has and hands
 * its messages and answers to the same paths the desktop's own screens use.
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
  /** The office's dragged cubicle spots, and the one place a phone's move is saved. */
  floorSpots?: () => unknown;
  moveCubicle?: (spot: string, x: number, y: number) => PhoneFloorResponse;
  registry: () => Array<{ id: string; name: string; role?: string; isGod?: boolean; archived?: boolean; isAssistant?: boolean }>;
  tasks: () => unknown[];
  dock: () => Array<{ kind: string; id: string; text: string; at: string }>;
  answer: Omit<AnswerDeps, 'tasks'>;
  /** Where to listen; this PC's home addresses unless a test says otherwise. */
  addresses?: () => string[];
  /** Called when the PC wakes from sleep: the away connections start again at once. */
  onWake?: (fn: () => void) => void;
}

export interface PhoneStatus { on: boolean; running: boolean; hosts: string[]; port: number; phones: PairedPhone[]; error?: string; /** A relay is set up: phones can be paired for use away from home. */ away?: boolean; awayDown?: boolean }

const SAY_WAIT_MS = 8000;
/** How often the PC's own addresses are looked at again (another Wi-Fi, back from sleep). */
const NETWORK_CHECK_MS = 15_000;

/** How often the alerts look again: slow, and only while a phone is paired. */
const ALERT_CHECK_MS = 10_000;

export function setupPhone(d: PhoneMainDeps): { start: () => Promise<void>; stop: () => void; noteEnded: (agentId: string) => void; noteSilent: (agentId: string) => void } {
  let live: LiveMember[] | null = null;
  let lastError: string | undefined;
  const waiters = new Map<string, (r: PhoneSayResponse) => void>();

  const alerts = new PhoneAlerts({ path: join(d.userData, 'phone-alerts.json'), registry: () => d.registry(), tasks: d.tasks, dock: d.dock });
  let alertTimer: NodeJS.Timeout | null = null;
  const server = new PhoneServer({
    alerts,
    storePath: join(d.userData, 'phone-view.json'),
    pageDir: d.pageDir,
    addresses: d.addresses ?? (() => homeAddresses()),
    relay: () => readRelayConfig(join(d.userData, 'phone-relay.json')),
    onPhones: () => relay.sync(),
    snapshot: () => buildSnapshot({ officeName: d.officeName(), live: d.window() ? live : null, windowOpen: !!d.window(), registry: d.registry(), tasks: d.tasks(), dock: d.dock(), floorSpots: d.floorSpots?.() }),
    // The desktop window is the one place a message to Michael is queued and, when he is not running, starts him (the composer's own function).
    say: (r) => new Promise<PhoneSayResponse>((resolve) => {
      const wc = d.window();
      if (!wc) return resolve({ ok: false, error: 'The office window is not open on the PC.' });
      const t = setTimeout(() => { waiters.delete(r.id); resolve({ ok: false, error: 'The PC did not answer in time.' }); }, SAY_WAIT_MS);
      waiters.set(r.id, (x) => { clearTimeout(t); waiters.delete(r.id); resolve(x); });
      wc.send('phone:say', r);
    }),
    answer: async (r) => {
      const res = answerQuestion({ ...d.answer, tasks: d.tasks }, r);
      // The answer is Michael's mail: the window starts him if he is not up, as it does for a typed answer.
      if (res.ok && !res.already) { try { d.window()?.send('phone:answered'); } catch { /* window gone */ } }
      return res;
    },
    moveCubicle: async (r) => d.moveCubicle?.(r.spot, r.x, r.y) ?? { ok: false, error: 'The PC cannot move cubicles.' },
    watching: (on) => { try { d.window()?.send('phone:wanted', on); } catch { /* window gone */ } }
  });

  d.ipcMain.on('phone:said', (_e, r: unknown) => {
    const o = (r ?? {}) as { id?: unknown; ok?: unknown; error?: unknown };
    if (typeof o.id === 'string') waiters.get(o.id)?.({ ok: o.ok === true, ...(typeof o.error === 'string' ? { error: o.error } : {}) });
  });
  d.ipcMain.on('phone:live', (_e, list: unknown) => {
    if (!Array.isArray(list)) return;
    live = list.slice(0, 60).filter((m): m is LiveMember => !!m && typeof m === 'object' && typeof (m as LiveMember).id === 'string').map((m) => ({
      id: String(m.id), name: String(m.name ?? ''), role: String(m.role ?? ''), character: String(m.character ?? ''), status: String(m.status ?? ''), action: String(m.action ?? ''), isGod: m.isGod === true, paused: m.paused === true
    }));
  });

  const relay = new PhoneRelay(server, () => readRelayConfig(join(d.userData, 'phone-relay.json')));
  d.onWake?.(() => relay.kick());
  const status = (): PhoneStatus => ({ on: d.wanted(), running: server.running(), hosts: server.hosts, port: server.port, phones: server.phones(), ...(lastError ? { error: lastError } : {}), ...(readRelayConfig(join(d.userData, 'phone-relay.json')) ? { away: true } : {}), ...(relay.state().down ? { awayDown: true } : {}) });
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
  const stop = (): void => { if (network) clearInterval(network); network = null; if (alertTimer) clearInterval(alertTimer); alertTimer = null; relay.stop(); server.stop(); live = null; lastError = undefined; };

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
  return { start, stop, noteEnded: (id) => alerts.noteEnded(id), noteSilent: (id) => alerts.noteSilent(id) };
}
