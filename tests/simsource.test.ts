import { describe, it, expect } from 'vitest';
import { SimSource } from '../src/core/data/SimSource';

describe('SimSource (DataSource plug)', () => {
  it('history, tick, option chain, paper order and balance', () => {
    const src = new SimSource(7);
    const m1 = src.getHistory(1), m15 = src.getHistory(15), d = src.getHistory('D');
    expect(m1.length).toBeGreaterThan(7000);
    expect(m15.length).toBeGreaterThan(400);
    expect(d.length).toBeGreaterThan(1500);
    const ticks: number[] = [];
    const off = src.subscribe(t => ticks.push(t.spot));
    src.advance(); src.advance();
    off(); src.advance();
    expect(ticks.length).toBe(3);
    const ch = src.getOptionChain(3);
    expect(ch.rows.length).toBe(7);
    expect(ch.atm % 50).toBe(0);
    const bal0 = src.getBalance().available;
    expect(bal0).toBe(500000);
    const ex = src.mk.expiries()[0].d;
    const res = src.placeOrder({ instrument: { type: 'CE', strike: ch.atm, expiry: ex }, side: 1, lots: 1, type: 'MKT' });
    expect(res.ok).toBe(true);
    const pos = src.getPositions();
    expect(pos.length).toBe(1);
    expect(pos[0].qty).toBe(65);
    expect(src.getBalance().available).toBe(Math.round(500000 - pos[0].avg * 65));
  });

  it('resume: same seed + saved steps gives the exact same market', () => {
    const a = new SimSource(42);
    for (let i = 0; i < 37; i++) a.advance(20);
    const b = new SimSource(42);
    b.advanceTo(a.steps);
    expect(b.steps).toBe(a.steps);
    expect(b.tick().spot).toBe(a.tick().spot);
    expect(b.tick().time).toBe(a.tick().time);
    const fa = a.chartFeed().bars(5), fb = b.chartFeed().bars(5);
    expect(fb.n).toBe(fa.n);
    expect(fb.bars[fb.n - 1].c).toBe(fa.bars[fa.n - 1].c);
  });
  it('capital is editable and the chart feed exposes bars', () => {
    const s = new SimSource(3);
    s.setCapital(250000);
    expect(s.getBalance().available).toBe(250000);
    const f = s.chartFeed();
    for (const tf of [1, 5, 15, 60, 240, 'D', 'W', 'M'] as const) expect(f.bars(tf).n).toBeGreaterThan(0);
    expect(f.label).toBe('NIFTY SIM');
  });

  it('real-time speed: 1x = one sim minute per real minute, driven by the clock', () => {
    let now = 0; const s = new SimSource(11, () => now);
    s.play(1); s.pause(); // sets the clock base without a timer
    const st0 = s.steps;
    (s as any).last = 0; now = 30_000; s.pump();          // 30 s → 10 steps
    expect(s.steps - st0).toBe(10);
    now = 60_000; s.pump();                                // 60 s → 20 steps = 1 candle
    expect(s.steps - st0).toBe(20);
    s.setSpeed(60); now = 61_000; s.pump();                // 60x: 1 s → 1 minute
    expect(s.steps - st0).toBe(40);
    expect(s.tick().clock).toMatch(/^\d\d:\d\d:\d\d$/);
  });
  it('a throttled tab (one pump per minute) still keeps exact sim time', () => {
    let now = 0; const s = new SimSource(12, () => now);
    s.play(5); s.pause(); (s as any).last = 0;
    const st0 = s.steps;
    for (let i = 1; i <= 3; i++) { now = i * 60_000; s.pump(); }   // 3 real minutes at 5x = 15 sim minutes
    expect(s.steps - st0).toBe(15 * 20);
  });
  it('market closes at 15:30, waits the break, then opens the next session', () => {
    let now = 0; const s = new SimSource(13, () => now);
    const day = 20 * 375;
    s.advanceTo(Math.ceil(s.steps / day) * day - 40);     // two minutes before the close
    s.breakMs = 10_000;
    s.play(18000); s.pause(); (s as any).last = 0;
    now = 1_000; s.pump();                                // far more than 2 minutes of sim time
    expect(s.steps % day).toBe(0);
    expect(s.atClose).toBe(true);
    expect(s.tick().market).toBe('closed');
    expect(s.tick().clock).toBe('15:30:00');
    const d0 = s.mk.now().d;
    expect(s.session().nextOpen).toMatch(/09:15$/);
    now = 6_000; s.pump();                                // still inside the break
    expect(s.atClose).toBe(true);
    expect(s.session().reopensInMs).toBe(5_000);
    now = 11_001; s.pump();                               // break over → first step of the next day
    expect(s.atClose).toBe(false);
    expect(s.tick().market).toBe('open');
    expect(s.mk.now().d).toBe(d0 + 1);
    expect(s.tick().time).toBe('09:15');
  });
  it('Open now skips the break', () => {
    let now = 0; const s = new SimSource(14, () => now);
    const day = 20 * 375;
    s.advanceTo(Math.ceil(s.steps / day) * day);
    expect(s.atClose).toBe(true);
    s.openNextSession();
    expect(s.atClose).toBe(false);
    expect(s.tick().time).toBe('09:15');
  });

  it('a long-running saved world (160 sim days) resumes and keeps playing (calendar bug fix)', () => {
    let now = 0; const s = new SimSource(20261220, () => now);
    s.advanceTo(7500 * 160 + 1234);
    expect(s.tick().date).toMatch(/\d\d \w{3}/);
    s.play(1); s.pause(); (s as any).last = 0;
    const st0 = s.steps; now = 9_000; s.pump();
    expect(s.steps - st0).toBe(3);
    expect(s.getOptionChain(6).rows.length).toBe(13);
  });
  it('the clock moves every real second at 1x, between the 3-second engine steps', () => {
    let now = 0; const s = new SimSource(15, () => now);
    s.play(1); (s as any).last = 0; (s as any).acc = 0;
    const secOf = (c: string) => { const [h, m, x] = c.split(':').map(Number); return h * 3600 + m * 60 + x; };
    now = 0; s.pump(); const c0 = secOf(s.fineClock());
    now = 1_000; const c1 = secOf(s.fineClock());
    now = 2_000; const c2 = secOf(s.fineClock());
    now = 3_000; s.pump(); const c3 = secOf(s.fineClock());
    now = 4_500; s.pause(); const c4 = secOf(s.fineClock());        // pause keeps 4 s, no jump back
    now = 9_000; const c5 = secOf(s.fineClock());                     // paused: clock stands still
    expect([c1 - c0, c2 - c0, c3 - c0, c4 - c0, c5 - c0]).toEqual([1, 2, 3, 4, 4]);
  });
});
