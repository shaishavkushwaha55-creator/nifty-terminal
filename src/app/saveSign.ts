// The sign at the top that says where the work is saved (0.33.0): on this device at once, in Google Drive one to two seconds later.
// Green: Google Drive has everything. Amber: it is safe on this device and waits for Google Drive. Red: it is nowhere yet.
import type { SyncState } from '../core/storage/SyncStore';
import { clockTime } from './format';

export interface SaveSign { text: string; tip: string; tone: 'ok' | 'wait' | 'bad' }
/** last: when Drive last had everything; since: when the oldest change was made that Drive does not have; keeps: this browser can hold changes. */
export function saveSign(x: { state: SyncState; last: Date | null; since: number | null; n: number; keeps: boolean; now: number }): SaveSign {
  const { state, last, since, n, keeps, now } = x, drive = last ? `Google Drive has everything up to ${clockTime(last)}.` : 'Google Drive is connected.';
  const some = n === 1 ? '1 change' : `${Math.max(n, 1)} changes`, by = 'It goes to Google Drive by itself; after closing, at the next opening in this browser.';
  if (state.kind === 'error') return keeps
    ? { text: 'Saved here, Drive waits', tone: 'wait', tip: `${some} saved on this device, not in Google Drive yet: ${state.message} ${by}` }
    : { text: 'Not saved yet', tone: 'bad', tip: `${some} not saved: ${state.message} This browser cannot keep them (private window or storage switched off). Leave the terminal open until this sign is green.` };
  if (since != null && now - since > 6_000) return keeps
    ? { text: 'Saved here, Drive next', tone: 'wait', tip: `${some} saved on this device; Google Drive is slow to answer. ${by}` }
    : { text: 'Saving to Drive…', tone: 'wait', tip: `${some} on the way to Google Drive.` };
  return { text: last ? `Saved to Drive ${clockTime(last)}` : 'Google Drive connected', tone: 'ok',
    tip: drive + (keeps ? ' Every change is saved on this device within half a second and goes to Google Drive right after.' : ' Every change goes to Google Drive at once.') };
}
