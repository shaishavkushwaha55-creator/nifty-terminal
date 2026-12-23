// Several competitions at the same time (0.47.0): which of them a screen is about.
import type { Hello } from './ArenaFeed';

const DAY_MS = 86_400_000, KEY = 'maarg-cup';
/** It runs, or it ended less than a day ago (its results are news until then). */
export const isNews = (h: Hello, now = Date.now()) => h.st !== 'ended' || now - (h.ended ?? 0) < DAY_MS;
/** Its market can be opened: by a player (also one who left), and by the Master. */
export const canOpen = (h: Hello | null | undefined, admin: boolean, now = Date.now()) => !!h && (!!h.me || !!h.out || admin) && isNews(h, now);
/** The chosen competition while it runs; else one that this person plays in, asked for, left, or could join; a finished one comes last. */
export function pickCup(cups: Hello[], id: string | null | undefined, now = Date.now()): Hello | null {
  const near = (h: Hello) => (h.st === 'ended' ? (h.me ? 4 : 5) : h.me ? 0 : h.asked ? 1 : h.out ? 2 : 3), all = cups.filter(h => isNews(h, now));
  return all.find(h => h.id === id && h.st !== 'ended') ?? all.reduce<Hello | null>((a, h) => (!a || near(h) < near(a) ? h : a), null);
}
/** The one that this browser opened last. */
export const savedCup = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const saveCup = (id: string) => { try { localStorage.setItem(KEY, id); } catch { /* this visit only */ } };
