// The terminal's sounds (0.38.0; the owner's document of 22 Dec 2026, 16:36, section 6): what can be heard, which file it is in each set, which one
// counts when several things happen at the same moment, and what a player has chosen. Playing them is in app/sound.ts.

export type EventSound = 'placed' | 'filled' | 'rejected' | 'tp' | 'sl' | 'alert' | 'margin' | 'square' | 'live' | 'join' | 'approved' | 'role' | 'count' | 'start' | 'end';
export type ScreenSound = 'click' | 'tab' | 'toggle' | 'panel';
export type SoundId = EventSound | ScreenSound;
export type SoundGroup = 'trade' | 'alert' | 'screen';
export type EventSet = 'ocean' | 'yaru' | 'snd';
export type ScreenSet = 'kenney' | 'snd1' | 'snd';

export const SOUNDS: { id: SoundId; group: SoundGroup; name: string; when: string }[] = [
  { id: 'placed', group: 'trade', name: 'Order placed', when: 'An order waits at its price' }, { id: 'filled', group: 'trade', name: 'Order filled', when: 'Every lot is bought or sold (once for each order)' }, { id: 'rejected', group: 'trade', name: 'Order refused', when: 'With the reason on the screen' },
  { id: 'tp', group: 'trade', name: 'Target hit', when: 'Your target closes a position' }, { id: 'sl', group: 'trade', name: 'Stop hit', when: 'Your stop closes a position' },
  { id: 'margin', group: 'trade', name: 'Margin warning', when: 'Your equity covers less than 70% of the margin' }, { id: 'square', group: 'trade', name: 'Square-off', when: 'The exchange closes your positions' },
  { id: 'alert', group: 'alert', name: 'Price alert', when: 'A patch or a line you gave an alert' }, { id: 'live', group: 'alert', name: 'Market opens', when: 'In a competition, for everybody' }, { id: 'join', group: 'alert', name: 'Join request', when: 'For the Master' }, { id: 'approved', group: 'alert', name: 'Request approved', when: 'You are in' }, { id: 'role', group: 'alert', name: 'New role', when: 'The Master gives you a role' }, { id: 'count', group: 'alert', name: 'Countdown', when: 'The last five seconds before a market day' }, { id: 'start', group: 'alert', name: 'Competition starts', when: '' }, { id: 'end', group: 'alert', name: 'Competition ends', when: '' },
  { id: 'click', group: 'screen', name: 'Button', when: '' }, { id: 'tab', group: 'screen', name: 'Tab', when: '' }, { id: 'toggle', group: 'screen', name: 'Switch', when: 'Higher when it goes on' }, { id: 'panel', group: 'screen', name: 'Window', when: 'Opens and closes' }
];
export const groupOf = (id: SoundId): SoundGroup => SOUNDS.find(s => s.id === id)!.group;
export const SET_NAMES: Record<EventSet, string> = { ocean: 'Ocean', yaru: 'Yaru', snd: 'Piano' };
export const SCREEN_NAMES: Record<ScreenSet, string> = { kenney: 'Click', snd1: 'Electronic', snd: 'Piano' };
/** Several things at the same moment: only the first of this list is heard. */
const FIRST: EventSound[] = ['square', 'sl', 'tp', 'margin', 'rejected', 'filled', 'alert', 'end', 'start', 'live', 'role', 'approved', 'join', 'placed', 'count'];
export const loudest = (ids: EventSound[]): EventSound | null => FIRST.find(x => ids.includes(x)) ?? null;
export const rank = (id: EventSound) => FIRST.indexOf(id);

export interface GroupPrefs { on: boolean; /** 0 to 1 */ v: number }
export interface SoundPrefs { mute: boolean; set: EventSet; screenSet: ScreenSet; trade: GroupPrefs; alert: GroupPrefs; screen: GroupPrefs; /** how often a price alert is heard */ repeat: 1 | 2 | 3 }
export const SOUND_DEFAULTS: SoundPrefs = { mute: false, set: 'ocean', screenSet: 'snd1', trade: { on: true, v: 0.7 }, alert: { on: true, v: 0.7 }, screen: { on: true, v: 0.6 }, repeat: 2 };
/** What was saved, made whole. Before 0.38.0 only the alerts had a volume: it goes on as the volume of trades and alerts. */
export function soundPrefsOf(saved: unknown, before?: { volume?: number }): SoundPrefs {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<Record<keyof SoundPrefs, unknown>>, D = SOUND_DEFAULTS, old = typeof before?.volume === 'number' && before.volume >= 0 && before.volume <= 1 ? before.volume : null;
  const group = (k: SoundGroup): GroupPrefs => { const g = (s[k] ?? {}) as Partial<GroupPrefs>, d = D[k]; return { on: typeof g.on === 'boolean' ? g.on : d.on, v: typeof g.v === 'number' && g.v >= 0 && g.v <= 1 ? g.v : k !== 'screen' && old != null && !saved ? old : d.v }; };
  return { mute: s.mute === true, set: (s.set as string) in SET_NAMES ? s.set as EventSet : D.set, screenSet: (s.screenSet as string) in SCREEN_NAMES ? s.screenSet as ScreenSet : D.screenSet, trade: group('trade'), alert: group('alert'), screen: group('screen'), repeat: s.repeat === 1 || s.repeat === 2 || s.repeat === 3 ? s.repeat : D.repeat };
}
/** How loud this sound is now, 0 to 1 (0: it is not played). */
export const levelOf = (p: SoundPrefs, id: SoundId): number => { const g = p[groupOf(id)]; return p.mute || !g.on ? 0 : g.v; };
/** The packs a player needs. */
export const packsOf = (p: SoundPrefs): string[] => [...new Set([...Object.values(EVENT_SETS[p.set]), ...Object.values(SCREEN_SETS[p.screenSet])].flat().map(x => x[0].split('/')[0]))];
/** The sources, as their licences ask for. */
export const CREDITS: [string, string, string][] = [['Ocean Sound Theme', 'https://invent.kde.org/plasma/ocean-sound-theme', 'KDE, CC BY-SA 4.0'], ['Yaru', 'https://github.com/ubuntu/yaru', 'Ubuntu, CC BY-SA 4.0'], ['SND', 'https://snd.dev', 'Yasuhiro Tsuchiya and Ayako Taniguchi, Dentsu'], ['Interface Sounds', 'https://kenney.nl/assets/interface-sounds', 'Kenney, CC0']];

/** The sounds of each set: [pack/sound, seconds after the start]. For toggle and panel: the first when it goes on or opens, the second when it goes off or closes. */
export const EVENT_SETS: Record<EventSet, Record<EventSound, [string, number][]>> = {
  ocean: { placed: [['ocean/message-new-email', 0]], filled: [['ocean/completion-success', 0]], rejected: [['ocean/completion-fail', 0]], tp: [['ocean/game-over-winner', 0]], sl: [['ocean/outcome-failure', 0]], alert: [['ocean/dialog-warning-auth', 0]], margin: [['ocean/battery-low', 0]], square: [['ocean/dialog-error-critical', 0]], live: [['ocean/power-plug', 0]], join: [['ocean/message-new-instant', 0]], approved: [['ocean/device-added', 0]], role: [['ocean/outcome-success', 0]], count: [['ocean/audio-volume-change', 0]], start: [['ocean/desktop-login-095', 0]], end: [['ocean/desktop-logout-095', 0]] },
  yaru: { placed: [['yaru/message', 0]], filled: [['yaru/message-new-instant', 0]], rejected: [['yaru/dialog-error', 0]], tp: [['yaru/complete', 0]], sl: [['yaru/power-unplug', 0]], alert: [['yaru/bell', 0], ['yaru/bell', 0.17], ['yaru/bell', 0.34]], margin: [['yaru/battery-low', 0]], square: [['yaru/dialog-warning', 0], ['yaru/dialog-error', 0.2]], live: [['yaru/power-plug', 0]], join: [['yaru/dialog-question', 0]], approved: [['yaru/message', 0], ['yaru/message-new-instant', 0.12]], role: [['yaru/message-new-instant', 0], ['yaru/complete', 0.2]], count: [['yaru/bell', 0]], start: [['yaru/power-plug', 0], ['yaru/complete', 0.3]], end: [['yaru/complete', 0], ['yaru/power-unplug', 0.35]] },
  snd: { placed: [['snd02/button', 0]], filled: [['snd02/toggle_on', 0]], rejected: [['snd02/disabled', 0]], tp: [['snd02/celebration-095', 0]], sl: [['snd02/transition_down', 0]], alert: [['snd02/ringtone_loop-095', 0]], margin: [['snd02/caution', 0], ['snd02/caution', 0.28]], square: [['snd02/caution', 0], ['snd02/toggle_off', 0.25]], live: [['snd02/transition_up', 0]], join: [['snd02/notification-08', 0]], approved: [['snd02/toggle_on', 0], ['snd02/button', 0.22]], role: [['snd02/transition_up', 0], ['snd02/notification-06', 0.3]], count: [['snd02/select', 0]], start: [['snd02/transition_up', 0], ['snd02/celebration-07', 0.25]], end: [['snd02/celebration-06', 0], ['snd02/transition_down', 0.38]] }
};
export const SCREEN_SETS: Record<ScreenSet, Record<ScreenSound, [string, number][]>> = {
  kenney: { click: [['kenney/click_001-ui', 0]], tab: [['kenney/select_001-ui', 0]], toggle: [['kenney/toggle_001-ui', 0], ['kenney/toggle_002-ui', 0]], panel: [['kenney/open_001-ui', 0], ['kenney/close_001-ui', 0]] },
  snd1: { click: [['snd01/tap_01-ui', 0]], tab: [['snd01/select-ui', 0]], toggle: [['snd01/toggle_on-ui', 0], ['snd01/toggle_off-ui', 0]], panel: [['snd01/transition_up-ui', 0], ['snd01/transition_down-ui', 0]] },
  snd: { click: [['snd02/tap_01-ui', 0]], tab: [['snd02/select-ui', 0]], toggle: [['snd02/toggle_on-ui', 0], ['snd02/toggle_off-ui', 0]], panel: [['snd02/transition_up-ui', 0], ['snd02/transition_down-ui', 0]] }
};
