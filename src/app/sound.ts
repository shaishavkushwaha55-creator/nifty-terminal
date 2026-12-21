// Alert sounds and desktop notifications (0.15.0). Sounds are made with Web Audio (no files to download).
// Browsers allow sound only after the page has been clicked or a key pressed once; the first click unlocks it.
import type { AlertTone } from '../core/alerts';

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    if (!ctx) { const A = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext; if (!A) return null; ctx = new A(); }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; }
}
/** Call once: the first click or key on the page lets sounds play later. */
export function unlockAudioOnFirstGesture() {
  const go = () => { audio(); window.removeEventListener('pointerdown', go); window.removeEventListener('keydown', go); };
  window.addEventListener('pointerdown', go); window.addEventListener('keydown', go);
}
/** Notes (Hz) and gaps for each kind of alert: TP rises, SL falls and repeats, others are one or two soft pings. */
const NOTES: Record<AlertTone, { f: number; at: number; len: number }[]> = {
  tp: [{ f: 659, at: 0, len: 0.16 }, { f: 784, at: 0.14, len: 0.16 }, { f: 1047, at: 0.28, len: 0.32 }],
  sl: [{ f: 330, at: 0, len: 0.22 }, { f: 247, at: 0.26, len: 0.22 }, { f: 330, at: 0.6, len: 0.22 }, { f: 247, at: 0.86, len: 0.3 }],
  warn: [{ f: 523, at: 0, len: 0.18 }, { f: 523, at: 0.24, len: 0.18 }],
  info: [{ f: 880, at: 0, len: 0.22 }]
};
export function playTone(tone: AlertTone, volume: number): boolean {
  const a = audio(); if (!a || a.state !== 'running') return false;
  const v = Math.max(0, Math.min(1, volume)) * 0.35, t0 = a.currentTime + 0.02;
  for (const n of NOTES[tone]) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = tone === 'sl' ? 'triangle' : 'sine'; o.frequency.value = n.f;
    g.gain.setValueAtTime(0, t0 + n.at); g.gain.linearRampToValueAtTime(v, t0 + n.at + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.len);
    o.connect(g); g.connect(a.destination); o.start(t0 + n.at); o.stop(t0 + n.at + n.len + 0.02);
  }
  return true;
}
/** The loudest of several alerts that rang together (SL first, then TP, then warnings). */
export const strongest = (tones: AlertTone[]): AlertTone => (['sl', 'tp', 'warn', 'info'] as AlertTone[]).find(t => tones.includes(t)) ?? 'info';

export const desktopSupported = () => typeof window !== 'undefined' && 'Notification' in window;
export const desktopPermission = (): NotificationPermission | 'unsupported' => (desktopSupported() ? Notification.permission : 'unsupported');
export async function askDesktopPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!desktopSupported()) return 'unsupported';
  try { return await Notification.requestPermission(); } catch { return Notification.permission; }
}
/** A desktop notification, only while the terminal is not the page you are looking at. */
export function notifyDesktop(title: string, body: string, tag: string, onClick?: () => void) {
  if (!desktopSupported() || Notification.permission !== 'granted' || !document.hidden) return;
  try { const n = new Notification(title, { body, tag }); n.onclick = () => { window.focus(); onClick?.(); n.close(); }; } catch { /* some browsers allow notifications only from a service worker */ }
}
