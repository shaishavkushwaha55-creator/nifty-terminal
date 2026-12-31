// Several competitions at the same time (0.47.0): which of them a screen is about.
import type { Hello } from './ArenaFeed';

const DAY_MS = 86_400_000, KEY = 'maarg-cup';
/** It runs, or it ended less than a day ago (its results are news until then). */
export const isNews = (h: Hello, now = Date.now()) => h.st !== 'ended' || now - (h.ended ?? 0) < DAY_MS;
/** For sorting: what runs comes before what is over (0.49.2). */
export const runsFirst = (a: Hello, b: Hello) => Number(a.st === 'ended') - Number(b.st === 'ended');
/** Its market can be opened: by a player (also one who left), and by the Master. */
export const canOpen = (h: Hello | null | undefined, admin: boolean, now = Date.now()) => !!h && (!!h.me || !!h.out || admin) && isNews(h, now);
/** The chosen competition while it runs; else one that this person plays in, asked for, left, or could join; a finished one comes last. */
export function pickCup(cups: Hello[], id: string | null | undefined, now = Date.now()): Hello | null {
  const near = (h: Hello) => (h.st === 'ended' ? (h.me ? 4 : 5) : h.me ? 0 : h.asked ? 1 : h.out ? 2 : 3), all = cups.filter(h => isNews(h, now));
  return all.find(h => h.id === id && h.st !== 'ended') ?? all.reduce<Hello | null>((a, h) => (!a || near(h) < near(a) ? h : a), null);
}
/** The one that this browser opened last. */
export const savedCup = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
/** live (0.49.0): it runs on the live server, so without that server this screen says so instead of opening another one. */
export const saveCup = (id: string, live = false) => { try { localStorage.setItem(KEY, id); if (live) localStorage.setItem(KEY + '-live', id); } catch { /* this visit only */ } };
/** The live server does not know it any more (0.66.2): without this the screen would wait for it whenever that server is away. */
export const forgetLive = () => { try { localStorage.removeItem(KEY + '-live'); } catch { /* the next visit asks again */ } };
export const savedLive = (id: string | null) => { try { return !!id && localStorage.getItem(KEY + '-live') === id; } catch { return false; } };
/** The market of a competition that was on the screen last (0.66.0): the next opening asks for it at once. It says nothing about which one he chose. */
export const noteCup = (id: string, live = false) => { try { localStorage.setItem(KEY + '-last', JSON.stringify({ id, live })); } catch { /* the next opening asks for the list first */ } };
export const lastCup = (): { id: string; live: boolean } | null => { try { const x = JSON.parse(localStorage.getItem(KEY + '-last') ?? 'null') as { id: string; live: boolean } | null; return x && typeof x.id === 'string' ? x : null; } catch { return null; } };
