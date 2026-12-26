// Plays the terminal's sounds (0.38.0) and shows desktop notifications. The sounds are real recordings beside the page (public/s, made with
// scripts/sounds.mjs), all at one loudness; nothing is made in code. Browsers allow sound only after the page was clicked or a key was pressed once:
// the first click unlocks it, the files are fetched before that.
import { EVENT_SETS, SCREEN_SETS, SOUND_DEFAULTS, groupOf, levelOf, loudest, packsOf, rank, type EventSound, type ScreenSound, type SoundId, type SoundPrefs } from '../core/sounds';

let ctx: AudioContext | null = null, prefs: SoundPrefs = SOUND_DEFAULTS;
type Pack = Map<string, ArrayBuffer>;
const packs = new Map<string, Promise<Pack | null>>(), ready = new Map<string, AudioBuffer>();
function audio(): AudioContext | null {
  try {
    if (!ctx) { const A = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext; if (!A) return null; ctx = new A(); }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; }
}
/** A pack: 4 bytes with the length of the list, the list { name: [start, length] }, the files. */
function open(b: ArrayBuffer): Pack { const n = new DataView(b).getUint32(0, true), list = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) as Record<string, [number, number]>; return new Map(Object.entries(list).map(([k, [at, len]]) => [k, b.slice(4 + n + at, 4 + n + at + len)])); }
function pack(name: string): Promise<Pack | null> {
  let p = packs.get(name); if (p) return p; p = fetch(`s/${name}.pack`).then(async r => (r.ok ? open(await r.arrayBuffer()) : null)).catch(() => null); packs.set(name, p);
  void p.then(x => { if (!x) setTimeout(() => packs.delete(name), 20_000); }); return p;      // no connection: tried again later
}
async function decoded(f: string): Promise<AudioBuffer | null> {
  const have = ready.get(f); if (have) return have; const a = audio(), [p, name] = f.split('/'), raw = (await pack(p))?.get(name); if (!a || !raw) return null;
  try { const d = await a.decodeAudioData(raw.slice(0)); ready.set(f, d); return d; } catch { return null; }
}
const all = () => [...new Set([...Object.values(EVENT_SETS[prefs.set]), ...Object.values(SCREEN_SETS[prefs.screenSet])].flat().map(x => x[0]))];
/** What the player has chosen. The files of his sets are fetched in the background. */
export function setSounds(p: SoundPrefs) { prefs = p; if (p.mute) return; for (const x of packsOf(p)) void pack(x); if (ctx?.state === 'running') for (const f of all()) void decoded(f); }
/** Call once: the first click or key on the page lets sounds play later. */
let armed = false;
export function unlockAudioOnFirstGesture() {
  if (armed) return; armed = true;      // once in a visit, however often the screen is made anew (0.66.0)
  const go = () => { window.removeEventListener('pointerdown', go, true); window.removeEventListener('keydown', go, true); audio(); if (!prefs.mute) for (const f of all()) void decoded(f); };
  window.addEventListener('pointerdown', go, true); window.addEventListener('keydown', go, true);
}
/** For the tests: what was heard. */
export const heard: { id: SoundId; at: number; level: number }[] = [];
function start(id: SoundId, parts: [string, number][], level: number): boolean {
  const a = audio(); if (!a || a.state !== 'running' || level <= 0) return false; heard.push({ id, at: performance.now(), level }); if (heard.length > 200) heard.shift(); const born = a.currentTime;
  for (const [f, at] of parts) void decoded(f).then(b => { if (!b || a.currentTime - born > 0.4) return; const s = a.createBufferSource(), g = a.createGain(); s.buffer = b; g.gain.value = level * level * 1.1; s.connect(g); g.connect(a.destination); s.start(Math.max(a.currentTime, born + at)); });      // a sound that comes too late is left out
  return true;
}
let wait: EventSound[] = [], timer: ReturnType<typeof setTimeout> | null = null, last: { id: EventSound; at: number } | null = null, again: ReturnType<typeof setTimeout>[] = [];
/** A click or a key ends the repetition of a price alert. */
export const hush = () => { again.forEach(clearTimeout); again = []; };
/** Something happened. What comes within a tenth of a second is one moment: only the most important is heard. While that sounds, lesser ones are left out. */
export function sound(id: EventSound) {
  wait.push(id); if (timer) return;
  timer = setTimeout(() => {
    const one = loudest(wait), now = performance.now(); wait = []; timer = null; if (!one || (last && now - last.at < 700 && rank(last.id) <= rank(one))) return;
    if (!start(one, EVENT_SETS[prefs.set][one], levelOf(prefs, one))) return; last = { id: one, at: now }; hush();
    if (one === 'alert') for (let i = 1; i < prefs.repeat; i++) again.push(setTimeout(() => { if (last && performance.now() - last.at < 700) return; last = { id: 'alert', at: performance.now() }; start('alert', EVENT_SETS[prefs.set].alert, levelOf(prefs, 'alert')); }, i * 1600));      // a price alert is repeated until the player does something
  }, 100);
}
/** A button, a tab, a switch or a window: quiet, and left out beside a sound that matters. */
export function screenSound(id: ScreenSound, on = true) {
  const now = performance.now(); if ((last && now - last.at < 250) || (heard.length && now - heard[heard.length - 1].at < 60)) return; const parts = SCREEN_SETS[prefs.screenSet][id]; start(id, [parts[on ? 0 : parts.length - 1]], levelOf(prefs, id));
}
/** The test buttons in the settings, also while everything is muted. false: the browser does not allow sound yet. */
export function tryOut(id: SoundId, p: SoundPrefs): boolean {
  const a = audio(), g = groupOf(id); if (!a || a.state !== 'running') return false;
  return start(id, g === 'screen' ? SCREEN_SETS[p.screenSet][id as ScreenSound].map(([f], i): [string, number] => [f, i * 0.45]) : EVENT_SETS[p.set][id as EventSound], Math.max(0.2, p[g].v));
}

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
