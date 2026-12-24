// Patch alerts (app 0.15.0). Pure logic, no browser: the screen, sound and notifications live in src/app/Alerts.tsx.
//
// The levels come from the trading system, not from round numbers:
//  - Entry: "Entry reached" for a patch whose entry was not filled yet; "Back at entry" after it was.
//  - Gann 0.5: the middle of TP and SL (Missed Move Check, Gann Box 0.5 from Original TP to Original SL).
//  - Halfway to SL: 50% of the distance from entry to SL (Missed Move Protocol step 3, 50% add/square-off).
//  - TP hit, SL hit: decided by 1-minute bars exactly like the patch's water levels (patchProgress), once each.
//  - Time up: an IN patch reached its end without TP or SL.
//  - Near TP: an optional % of the way to TP (off by default).
// Rules that keep alerts honest:
//  - A patch seen for the first time (page opened, patch made, moved or resized) is only noted, never alerted,
//    so a reload or a drag across the price does not ring anything.
//  - A level rings once when touched, and again only after price has moved away from it by H points
//    (H = 25% of entry-to-SL, at least 5) and come back. TP, SL, entry, near TP and time up ring once per patch.
//  - Only inside the patch's time (start to end). Every 1-minute bar since the last check is read, so nothing is
//    missed at 3,600x, and a device that follows another one rings for the same moves.
import { patchProgress, barsBetween, type PatchGeo, type PatchProgress } from './patch';

export type AlertKind = 'entry' | 'back-entry' | 'gann' | 'half-sl' | 'near-tp' | 'tp' | 'sl' | 'time' | 'line';
export const ALERT_KINDS: { kind: AlertKind; name: string; hint: string }[] = [
  { kind: 'entry', name: 'Entry reached', hint: 'Price touches the entry of a patch whose entry was not filled yet' },
  { kind: 'back-entry', name: 'Back at entry', hint: 'Price comes back to the entry after the entry was filled' },
  { kind: 'gann', name: 'Gann 0.5', hint: 'Price crosses the middle of TP and SL (missed move check)' },
  { kind: 'half-sl', name: 'Halfway to SL', hint: '50% of the way from entry to SL' },
  { kind: 'near-tp', name: 'Near TP', hint: 'A set % of the way from entry to TP (off by default)' },
  { kind: 'tp', name: 'TP hit', hint: 'Target reached (first touch, 1-minute bars)' },
  { kind: 'sl', name: 'SL hit', hint: 'Stop-loss reached (first touch, 1-minute bars)' },
  { kind: 'time', name: 'Time up', hint: 'An IN patch reached its end without TP or SL' },
  { kind: 'line', name: 'Lines with a bell', hint: 'Price touches a line or zone whose alert is on (right-click the price axis or the line)' }
];
export type AlertTone = 'tp' | 'sl' | 'info' | 'warn';
export const TONE_OF: Record<AlertKind, AlertTone> = { entry: 'info', 'back-entry': 'info', gann: 'info', 'half-sl': 'warn', 'near-tp': 'info', tp: 'tp', sl: 'sl', time: 'warn', line: 'warn' };

export interface AlertPrefs {
  /** Alerts at all. */
  on: boolean;
  kinds: Record<AlertKind, boolean>;
  /** Near TP at this % of the way from entry to TP. */
  nearTpPct: number;
  sound: boolean; volume: number;
  /** Desktop notifications while the terminal is in the background. */
  desktop: boolean;
  /** Pause the market (only on the device that runs it): off, on TP/SL, on every alert. */
  pause: 'off' | 'tpsl' | 'all';
}
export const DEFAULT_ALERTS: AlertPrefs = {
  on: true,
  kinds: { entry: true, 'back-entry': true, gann: true, 'half-sl': true, 'near-tp': false, tp: true, sl: true, time: true, line: true },
  nearTpPct: 80, sound: true, volume: 0.6, desktop: false, pause: 'off'
};
/** Saved prefs with any missing field filled in (older settings have none). */
export const alertPrefsOf = (a: Partial<AlertPrefs> | undefined): AlertPrefs =>
  ({ ...DEFAULT_ALERTS, ...(a ?? {}), kinds: { ...DEFAULT_ALERTS.kinds, ...(a?.kinds ?? {}) } });

/** One patch as the alerts see it. */
export interface AlertPatch {
  id: string; pid: string; geo: PatchGeo;
  /** On a paper position (its entry is the fill). */
  linked: boolean;
  inTrade: boolean;
  /** The bell on the patch is off: watched but silent. */
  muted: boolean;
  /** Its paper position was closed: this check is the last look (the SL or TP that closed it still rings). */
  closed?: boolean;
  /** The order that closed it (0.30.0): a target or stop filled inside one minute rings even when the minute's candle does not show it. */
  closedBy?: 'tp' | 'sl';
  /** The minute it was closed in: what was over before this device began to watch rang then, and not again after a reload (0.58.0). */
  out?: number;
  /** The fill minute of its paper position. A patch made for a fill can reach this device a little later (made after
   *  the drawings loaded, or sent from the device that runs the market); what happened since the fill still rings,
   *  as long as it happened after this device started watching. */
  from?: number;
  /** An open trade whose target and stop are orders (0.35.0): only what is set rings, and TP or SL ring when the order was filled. */
  live?: { tp: boolean; sl: boolean };
  /** The patch of a trade in the account, open or closed (0.40.0): only its orders decide it. The price at a side that is only drawn is no hit. */
  trade?: boolean;
  /** Contract and lots, for the message. */
  label: string;
}
export interface AlertEvent {
  key: string; id: string; pid: string; kind: AlertKind; tone: AlertTone;
  /** Global minute of the bar that touched it, and the level (NIFTY points). */
  g: number; level: number;
  title: string; text: string;
}
export interface Bar1 { g: number; h: number; l: number; c: number }

type Lv = 'en' | 'gann' | 'half';
interface LevelState { armed: boolean; lastTouch: number }
interface PState {
  sig: string; started: boolean; decided: PatchProgress['decided']; gEntry: number | null; nearDone: boolean; timeDone: boolean;
  lv: Record<Lv, LevelState>; prevClose: number; nextG: number;
}

// only where the patch is: switching IN, opening or closing its position does not start it over
const sigOf = (p: AlertPatch) => `${p.geo.g0}|${p.geo.g1}|${p.geo.en}|${p.geo.tp}|${p.geo.sl}`;
export const levelsOf = (geo: PatchGeo) => ({ en: geo.en, gann: (geo.tp + geo.sl) / 2, half: (geo.en + geo.sl) / 2 });
/** How far price must go from a level before the level can ring again. */
export const rearmPts = (geo: PatchGeo) => Math.max(5, 0.25 * Math.abs(geo.en - geo.sl));
const fmt = (v: number) => (Math.round(v * 100) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export class AlertEngine {
  private st = new Map<string, PState>();
  private lastNow: number | null = null;
  /** The minute this device started watching: nothing before it ever rings. */
  private startG: number | null = null;
  /** `watchFrom`: the market minute when the terminal opened, so a fill made while the drawings were still loading rings too. */
  constructor(watchFrom: number | null = null, /** the market, for the messages (0.43.0) */ private name = 'NIFTY') { this.startG = watchFrom; }

  /** Forget everything (another market, or time went backwards): the next check only notes where things are. */
  reset() { this.st.clear(); this.lastNow = null; this.startG = null; }

  /**
   * Reads the 1-minute bars since the last check and returns what rang. `bars`/`n` are the market's 1-minute series
   * (the last one is the minute being formed), `now` its global minute, `spot` NIFTY now.
   */
  check(patches: AlertPatch[], bars: Bar1[], n: number, now: number, spot: number, prefs: AlertPrefs): AlertEvent[] {
    if ((this.lastNow != null && now < this.lastNow) || (this.startG != null && now < this.startG)) { this.st.clear(); this.startG = null; }
    this.lastNow = now;
    if (this.startG == null) this.startG = now;
    const out: AlertEvent[] = [], seen = new Set<string>();
    for (const p of patches) {
      seen.add(p.id);
      const geo = p.geo, sig = sigOf(p), lv = levelsOf(geo), H = rearmPts(geo), up = geo.side === 'long';
      const inWin = (g: number) => g >= geo.g0 && g < geo.g1;
      const pr = patchProgress(geo, barsBetween(bars, n, geo.g0, Math.min(geo.g1, now + 1)), p.linked, now < geo.g1 ? spot : null, !!p.live || !!p.trade), hasTp = !p.live || p.live.tp, hasSl = !p.live || p.live.sl;
      let s = this.st.get(p.id);
      if (!s || s.sig !== sig) {
        // first sight: note where things are and ring nothing — except for a patch made for a fill that is seen late:
        // it starts from the fill (or from when this device started watching, if later) and reads on from there
        const late = !s && p.from != null && p.from < now ? Math.max(p.from, this.startG!) : null;
        const at = late ?? now;
        const ref = late != null ? patchProgress(geo, barsBetween(bars, n, geo.g0, Math.min(geo.g1, at + 1)), p.linked, null, !!p.live || !!p.trade) : pr;
        const cur = barsBetween(bars, n, at, at + 1)[0] ?? null, px = late != null && cur ? cur.c : spot;
        const lvState = (L: number): LevelState => {
          const touchedNow = !!cur && cur.l <= L && cur.h >= L;
          return { armed: !touchedNow && Math.abs(px - L) > H, lastTouch: touchedNow ? at : -1 };
        };
        const rung = p.closed ? s?.decided ?? null : null;      // the patch of a closed trade takes its last shape a moment after the order that closed it rang: that is no second hit (0.42.0)
        const before = !s && p.closed && p.out != null && p.out <= this.startG! ? p.closedBy ?? 'both' : null;
        s = { sig, started: ref.started, decided: ref.decided ?? rung ?? before, gEntry: ref.gEntry, nearDone: ref.favPct * 100 >= prefs.nearTpPct, timeDone: at >= geo.g1,
          lv: { en: lvState(lv.en), gann: lvState(lv.gann), half: lvState(lv.half) }, prevClose: px, nextG: at };
        if (ref.gEntry != null && !p.linked) s.lv.en = { armed: false, lastTouch: Math.max(s.lv.en.lastTouch, ref.gEntry) };
        this.st.set(p.id, s);
        if (late == null) continue;
      }
      const ring = (kind: AlertKind, g: number, level: number, title: string, text: string, tone: AlertTone = TONE_OF[kind]) => {
        if (!prefs.on || p.muted || !prefs.kinds[kind]) return;
        out.push({ key: `${p.id}:${kind}:${g}`, id: p.id, pid: p.pid, kind, tone, g, level, title: `${p.pid} · ${title}`, text: `${p.label} · ${text}` });
      };
      const finished = s.decided != null || (s.timeDone && !(p.closed && p.closedBy));
      let stopG = Infinity;          // TP or SL decided in this check: the levels are read only up to that minute
      // 1) entry, TP and SL: the same truth as the patch's water levels
      if (!finished) {
        if (!s.started && pr.started && !p.linked) ring('entry', pr.gEntry ?? now, geo.en, 'Entry reached', `${this.name} at entry ${fmt(geo.en)}`);
        if (pr.started && pr.gEntry != null && !p.linked) s.lv.en = { armed: false, lastTouch: Math.max(s.lv.en.lastTouch, pr.gEntry) };
        s.started = pr.started; s.gEntry = pr.gEntry;
        if (!s.decided && pr.decided) {
          const g = pr.gHit ?? now; stopG = g;
          if (pr.decided === 'tp') ring('tp', g, geo.tp, 'TP hit', `${this.name} reached ${fmt(geo.tp)}`);
          else if (pr.decided === 'sl') ring('sl', g, geo.sl, 'SL hit', `${this.name} reached ${fmt(geo.sl)}`);
          else ring('tp', g, geo.tp, 'TP and SL in one minute', `Both ${fmt(geo.tp)} and ${fmt(geo.sl)} were touched in the same 1-minute bar; which came first is not known`, 'warn');
          s.decided = pr.decided;
        } else if (!s.decided && p.closed && p.closedBy) {
          stopG = now; s.decided = p.closedBy;
          if (p.closedBy === 'tp') ring('tp', now, geo.tp, 'TP hit', 'the target order was filled'); else ring('sl', now, geo.sl, 'SL hit', 'the stop order was filled');
        }
        if (!s.decided && hasTp && pr.started && !s.nearDone && pr.favPct * 100 >= prefs.nearTpPct) {
          s.nearDone = true; ring('near-tp', now, geo.en + (geo.tp - geo.en) * prefs.nearTpPct / 100, `${prefs.nearTpPct}% to TP`, `TP ${fmt(geo.tp)} is ${fmt(Math.abs(geo.tp - spot))} pts away`);
        }
      }
      // 2) the levels that can ring more than once: read every 1-minute bar since the last check
      if (!finished) {
        for (const b of barsBetween(bars, n, s.nextG, Math.min(now + 1, stopG))) {
          if (!inWin(b.g)) { if (b.g < now) s.prevClose = b.c; continue; }
          const partial = b.g === now;
          const touch = (k: Lv, L: number) => {
            const st = s!.lv[k];
            if (st.armed && st.lastTouch !== b.g && b.l <= L && b.h >= L) {
              st.armed = false; st.lastTouch = b.g;
              return s!.prevClose < L ? 'up' : 'down';
            }
            if (!partial && !st.armed && b.g > st.lastTouch && Math.abs(b.c - L) > H) st.armed = true;
            return null;
          };
          const towardTp = (dir: 'up' | 'down') => (dir === 'up') === up;
          if (s.started && s.gEntry != null && b.g > s.gEntry) {
            const d = touch('en', lv.en);
            if (d) ring('back-entry', b.g, lv.en, 'Back at entry', `${this.name} back at ${fmt(lv.en)}, from the ${towardTp(d) ? 'SL' : 'TP'} side`);
            const h = touch('half', lv.half);
            if (h && hasSl && !towardTp(h)) ring('half-sl', b.g, lv.half, 'Halfway to SL', `${this.name} at ${fmt(lv.half)}, 50% of the way to SL ${fmt(geo.sl)}`);
          } else { touch('en', lv.en); touch('half', lv.half); }
          const gd = touch('gann', lv.gann);
          if (gd && hasTp && hasSl) {
            const tt = towardTp(gd);
            ring('gann', b.g, lv.gann, `Gann 0.5 crossed toward ${tt ? 'TP' : 'SL'}`,
              s.started ? `${this.name} at ${fmt(lv.gann)}, the middle of TP and SL`
                : tt ? `${this.name} at ${fmt(lv.gann)} before the entry was filled (missed move check)` : `${this.name} back inside ${fmt(lv.gann)}, entry not filled yet`);
          }
          if (!partial) s.prevClose = b.c;
        }
      }
      s.nextG = now;
      if (p.closed) { s.timeDone = true; continue; }
      // 3) the patch's time is over
      if (!s.timeDone && now >= geo.g1) {
        s.timeDone = true;
        if (s.started && !s.decided && (p.inTrade || p.linked)) ring('time', geo.g1, geo.en, 'Time up', `Patch ended without TP or SL; ${this.name} ${fmt(spot)}`);
      }
    }
    for (const id of [...this.st.keys()]) if (!seen.has(id)) this.st.delete(id);
    return out.sort((a, b) => a.g - b.g);
  }
}
