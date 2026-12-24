import { describe, it, expect } from 'vitest';
import { AlertEngine, DEFAULT_ALERTS, alertPrefsOf, levelsOf, rearmPts, type AlertPatch, type Bar1 } from '../src/core/alerts';
import type { PatchGeo } from '../src/core/patch';

// A long patch: entry 100, SL 70, TP 160 (1:2). Gann 0.5 = 115, halfway to SL = 85, re-arm distance 7.5.
const GEO: PatchGeo = { side: 'long', g0: 10, g1: 200, en: 100, tp: 160, sl: 70 };
const patch = (o: Partial<AlertPatch> = {}): AlertPatch => ({ id: 'd1', pid: 'P1', geo: GEO, linked: false, inTrade: true, muted: false, label: '24,150 CE ×2', ...o });

/** 1-minute bars from closes: each bar runs from the last close to its own close. */
function market(start: number, closes: number[]) {
  const bars: Bar1[] = []; let prev = start;
  closes.forEach((c, i) => { bars.push({ g: i, h: Math.max(prev, c), l: Math.min(prev, c), c }); prev = c; });
  return bars;
}
/** Walks the market minute by minute (like real time) and collects what rang. */
function walk(eng: AlertEngine, bars: Bar1[], from: number, to: number, p: AlertPatch[] = [patch()], prefs = DEFAULT_ALERTS) {
  const out: string[] = [];
  for (let n = from; n <= to; n++) out.push(...eng.check(p, bars, n, bars[n - 1].g, bars[n - 1].c, prefs).map(e => `${e.g}:${e.kind}`));
  return out;
}
const flat = (v: number, k: number) => Array(k).fill(v);

describe('patch alerts (0.15.0)', () => {
  it('uses the trading system levels: Gann 0.5 is the middle of TP and SL, halfway to SL is 50% of entry to SL', () => {
    expect(levelsOf(GEO)).toEqual({ en: 100, gann: 115, half: 85 });
    expect(rearmPts(GEO)).toBe(7.5);
    expect(rearmPts({ ...GEO, sl: 90 })).toBe(5);
  });

  it('rings nothing for what happened before the terminal was opened (first check only notes where things are)', () => {
    const bars = market(130, [...flat(130, 10), 120, 110, 100, 95, 120, 140, 160, 165]);
    const eng = new AlertEngine();
    expect(eng.check([patch()], bars, bars.length, bars[bars.length - 1].g, 165, DEFAULT_ALERTS)).toEqual([]);
    expect(walk(eng, bars, bars.length, bars.length)).toEqual([]);
  });

  it('a plan: Entry reached once, then TP hit once, and nothing after TP', () => {
    // price above the patch comes down to the entry at minute 13, then runs to TP at minute 19
    const bars = market(130, [...flat(130, 10), 125, 118, 108, 100, 110, 125, 140, 150, 158, 161, 150, 115, 100, 80]);
    const eng = new AlertEngine();
    const rang = walk(eng, bars, 1, bars.length, [patch({ inTrade: false })]);
    expect(rang).toContain('13:entry');
    expect(rang).toContain('19:tp');
    expect(rang.filter(r => r.endsWith(':entry')).length).toBe(1);
    expect(rang.filter(r => r.endsWith(':tp')).length).toBe(1);
    // the Gann 0.5 crossing on the way down (before the entry) is reported as "back inside", the one after the entry toward TP too
    expect(rang).toContain('12:gann');
    expect(rang).toContain('15:gann');
    // after TP: no back at entry, no halfway to SL, no SL
    expect(rang.filter(r => +r.split(':')[0] > 19)).toEqual([]);
  });

  it('an IN trade: halfway to SL, back at entry from below, Gann 0.5 toward TP, back at entry from above, halfway again, then SL hit', () => {
    // on a position from minute 10 at 100
    const bars = market(100, [...flat(100, 11), 95, 90, 85, 88, 95, 100, 108, 115, 112, 100, 85, 78, 70]);
    const eng = new AlertEngine();
    const p = [patch({ linked: true })];
    const evs: { g: number; kind: string; title: string; text: string }[] = [];
    for (let n = 1; n <= bars.length; n++) evs.push(...eng.check(p, bars, n, bars[n - 1].g, bars[n - 1].c, DEFAULT_ALERTS));
    expect(evs.map(e => `${e.g}:${e.kind}`)).toEqual(['13:half-sl', '16:back-entry', '18:gann', '20:back-entry', '21:half-sl', '23:sl']);
    expect(evs[1].text).toContain('from the SL side');
    expect(evs[2].title).toBe('P1 · Gann 0.5 crossed toward TP');
    expect(evs[3].text).toContain('from the TP side');
    expect(evs[5].title).toBe('P1 · SL hit');
  });

  it('a level rings again only after price moved away by the re-arm distance', () => {
    // Gann 0.5 = 115: touch at 12, wobble within 7.5 pts (no ring), go 10 pts away, come back (ring)
    const bars = market(100, [...flat(100, 11), 115, 112, 116, 110, 105, 110, 115]);
    const eng = new AlertEngine();
    const rang = walk(eng, bars, 1, bars.length, [patch({ linked: true })]).filter(r => r.endsWith(':gann'));
    expect(rang).toEqual(['11:gann', '17:gann']);
  });

  it('reads every bar since the last check, so a jump of many minutes (3,600x) misses nothing and keeps the order', () => {
    const bars = market(100, [...flat(100, 11), 95, 90, 85, 88, 95, 100, 108, 115, 112, 100, 85, 78, 70]);
    const eng = new AlertEngine();
    eng.check([patch({ linked: true })], bars, 11, 10, 100, DEFAULT_ALERTS);
    const evs = eng.check([patch({ linked: true })], bars, bars.length, bars[bars.length - 1].g, 70, DEFAULT_ALERTS);
    expect(evs.map(e => `${e.g}:${e.kind}`)).toEqual(['13:half-sl', '16:back-entry', '18:gann', '20:back-entry', '21:half-sl', '23:sl']);
  });

  it('a muted patch is watched but silent, and switching the bell back on does not ring the past', () => {
    const bars = market(100, [...flat(100, 11), 90, 85, 80, 75, 70, 65]);
    const eng = new AlertEngine();
    expect(walk(eng, bars, 1, 14, [patch({ linked: true, muted: true })])).toEqual([]);
    expect(walk(eng, bars, 15, bars.length, [patch({ linked: true })])).toEqual(['15:sl']);
  });

  it('moving or resizing a patch only notes the new levels (no ring while dragging across the price)', () => {
    const bars = market(100, [...flat(100, 20)]);
    const eng = new AlertEngine();
    walk(eng, bars, 1, 15, [patch({ linked: true })]);
    // dragged so that its TP, SL and entry sit at and around the price now
    const moved = patch({ linked: true, geo: { ...GEO, en: 100, tp: 100.5, sl: 99.5 } });
    expect(walk(eng, bars, 16, bars.length, [moved])).toEqual([]);
  });

  it('time up: an IN patch that ends without TP or SL rings once at its end; a plan does not', () => {
    const geo = { ...GEO, g1: 20 };
    const bars = market(100, [...flat(100, 11), 102, 104, 103, 101, 102, 103, 104, 103, 102, 101, 102, 103]);
    const engIn = new AlertEngine(), engPlan = new AlertEngine();
    expect(walk(engIn, bars, 1, bars.length, [patch({ linked: true, geo })])).toEqual(['20:time']);
    expect(walk(engPlan, bars, 1, bars.length, [patch({ inTrade: false, geo })])).toEqual(['10:entry']);
  });

  it('types switched off do not ring; Near TP is off by default and rings once at its % when on', () => {
    const bars = market(100, [...flat(100, 11), 110, 120, 130, 140, 150, 145, 151, 140]);
    const off = walk(new AlertEngine(), bars, 1, bars.length, [patch({ linked: true })]);
    expect(off.some(r => r.endsWith(':near-tp'))).toBe(false);
    const prefs = alertPrefsOf({ kinds: { ...DEFAULT_ALERTS.kinds, 'near-tp': true, gann: false }, nearTpPct: 80 });
    const on = walk(new AlertEngine(), bars, 1, bars.length, [patch({ linked: true })], prefs);
    expect(on.filter(r => r.endsWith(':near-tp'))).toEqual(['15:near-tp']);     // 80% of 60 pts = 148, first reached at 150
    expect(on.some(r => r.endsWith(':gann'))).toBe(false);
    expect(walk(new AlertEngine(), bars, 1, bars.length, [patch({ linked: true })], { ...DEFAULT_ALERTS, on: false })).toEqual([]);
  });

  it('a short patch works the other way round', () => {
    const geo: PatchGeo = { side: 'short', g0: 10, g1: 200, en: 100, tp: 40, sl: 130 };   // Gann 85, halfway to SL 115
    const bars = market(100, [...flat(100, 11), 108, 115, 105, 95, 85, 60, 40]);
    const evs = walk(new AlertEngine(), bars, 1, bars.length, [patch({ linked: true, geo })]);
    expect(evs).toEqual(['12:half-sl', '14:back-entry', '15:gann', '17:tp']);
  });

  it('two devices reading the same market ring the same alerts (the follower rings too)', () => {
    const bars = market(100, [...flat(100, 11), 95, 90, 85, 88, 95, 100, 108, 115, 112, 100, 85, 78, 70]);
    const pc = walk(new AlertEngine(), bars, 1, bars.length, [patch({ linked: true })]);
    // the phone gets the market in jumps of a few minutes
    const phone = new AlertEngine(), got: string[] = [];
    for (const n of [5, 12, 13, 17, 22, bars.length]) got.push(...phone.check([patch({ linked: true })], bars, n, bars[n - 1].g, bars[n - 1].c, DEFAULT_ALERTS).map(e => `${e.g}:${e.kind}`));
    expect(got).toEqual(pc);
  });

  it('old settings without alerts get the defaults', () => {
    expect(alertPrefsOf(undefined)).toEqual(DEFAULT_ALERTS);
    expect(alertPrefsOf({ sound: false }).kinds.tp).toBe(true);
  });
});

describe('patch alerts and the paper position (0.15.0)', () => {
  it('the SL that closes the position still rings, and nothing rings after the close', () => {
    const bars = market(100, [...flat(100, 11), 90, 80, 70, 100, 115, 160]);
    const eng = new AlertEngine();
    const rang = walk(eng, bars, 1, 13, [patch({ linked: true })]);
    // the stop order closed the position in the same minute the SL was touched (minute 13)
    rang.push(...walk(eng, bars, 14, bars.length, [patch({ linked: true, closed: true })]));
    expect(rang).toEqual(['12:half-sl', '13:sl']);
  });
  it('opening the position or switching IN does not start the patch over (no repeat of entry)', () => {
    const bars = market(130, [...flat(130, 11), 110, 100, 104, 106, 104, 120]);
    const eng = new AlertEngine();
    const a = walk(eng, bars, 1, 13, [patch({ inTrade: false })]);
    const b = walk(eng, bars, 14, bars.length, [patch({ inTrade: true, linked: true })]);
    expect(a).toEqual(['11:gann', '12:entry']);
    expect(b).toEqual(['16:gann']);
  });
});

describe('a patch made for a fill that reaches the alerts late (0.15.0)', () => {
  const bars = market(100, [...flat(100, 11), 90, 85, 80, 75, 70, 65, 60]);
  it('rings what happened since the fill (the patch was made after the drawings loaded, or came from the other device)', () => {
    const eng = new AlertEngine();
    walk(eng, bars, 1, 11, []);                                   // watching from minute 0, no patch yet
    // the position was opened at minute 10; its patch shows up at minute 16, after SL (minute 15)
    const evs = eng.check([patch({ linked: true, from: 10, closed: true })], bars, 17, 16, 65, DEFAULT_ALERTS).map(e => `${e.g}:${e.kind}`);
    expect(evs).toEqual(['12:half-sl', '15:sl']);
  });
  it('but not what happened before this device started watching (a reload)', () => {
    const eng = new AlertEngine();
    expect(eng.check([patch({ linked: true, from: 10 })], bars, 17, 16, 65, DEFAULT_ALERTS)).toEqual([]);
    const e2 = new AlertEngine(); e2.check([], bars, 14, 13, 80, DEFAULT_ALERTS);   // started watching at minute 13 (after halfway, before SL)
    expect(e2.check([patch({ linked: true, from: 10 })], bars, 17, 16, 65, DEFAULT_ALERTS).map(e => `${e.g}:${e.kind}`)).toEqual(['15:sl']);
  });
});

describe('the terminal opened before its drawings arrived (0.15.0)', () => {
  it('a fill made while the drawings were loading still rings from the fill', () => {
    const bars = market(100, [...flat(100, 11), 90, 85, 80, 75, 70, 65, 60]);
    const eng = new AlertEngine(5);                               // opened at minute 5; drawings (and the fill's patch) arrive at minute 16
    expect(eng.check([patch({ linked: true, from: 10, closed: true })], bars, 17, 16, 65, DEFAULT_ALERTS).map(e => `${e.g}:${e.kind}`)).toEqual(['12:half-sl', '15:sl']);
  });
  it('a trade that was closed before this device began to watch does not ring again after a reload (0.58.0)', () => {
    const bars = market(100, [...flat(100, 11), 90, 85, 80, 75, 70, 65, 60]), gone = (out: number, closedBy: 'tp' | 'sl' | undefined = 'sl') => patch({ linked: true, trade: true, from: 10, closed: true, closedBy, out });
    for (const by of ['sl', 'tp', undefined] as const) expect(new AlertEngine(16).check([gone(15, by)], bars, 17, 16, 65, DEFAULT_ALERTS)).toEqual([]);
    expect(new AlertEngine(16).check([gone(16)], bars, 17, 16, 65, DEFAULT_ALERTS)).toEqual([]);
    const eng = new AlertEngine(14); expect(eng.check([gone(15)], bars, 17, 16, 65, DEFAULT_ALERTS).filter(e => e.kind === 'sl')).toHaveLength(1); expect(eng.check([gone(15)], bars, 18, 17, 60, DEFAULT_ALERTS)).toEqual([]);      // it was open and closed while the drawings were loading
  });
  it('a stop filled inside one minute rings although the candle ended above it; a trade closed by hand rings nothing (0.30.0)', () => {
    const bars = [{ g: 10, h: 101, l: 99, c: 100 }, { g: 11, h: 101, l: 99, c: 100 }];
    for (const [by, want] of [['sl', ['11:sl']], ['tp', ['11:tp']], [undefined, []]] as const) { const eng = new AlertEngine(9); eng.check([patch({ linked: true })], bars, 1, 10, 100, DEFAULT_ALERTS); expect(eng.check([patch({ linked: true, closed: true, closedBy: by })], bars, 2, 11, 100, DEFAULT_ALERTS).map(e => `${e.g}:${e.kind}`)).toEqual(want); expect(eng.check([patch({ linked: true, closed: true, closedBy: by })], bars, 2, 11, 100, DEFAULT_ALERTS)).toEqual([]); }
    { const eng = new AlertEngine(9), A = { ...DEFAULT_ALERTS }; eng.check([patch({ linked: true })], bars, 1, 10, 100, A); expect(eng.check([patch({ linked: true, closed: true, closedBy: 'sl' })], bars, 2, 11, 100, A)).toHaveLength(1); const p = patch({ linked: true, closed: true, closedBy: 'sl' }); expect(eng.check([{ ...p, geo: { ...p.geo, g1: p.geo.g1 - 3 } }], bars, 2, 11, 100, A)).toEqual([]); expect(eng.check([{ ...p, geo: { ...p.geo, g1: p.geo.g1 - 3, sl: p.geo.sl - 1 } }], bars, 2, 12, 100, A)).toEqual([]); }      // its shape changes after that: not a second time
  });
});
