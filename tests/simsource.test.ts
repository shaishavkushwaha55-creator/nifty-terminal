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
    expect(src.getBalance().available).toBe(Math.round(500000 - pos[0].avg * 65 - src.positionsDetailed()[0].paid));      // the charges of the buy are paid with it (0.41.0)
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
  it('a slow device: the highest speed gets slower, the screen stays free; a tab in the background still catches up', () => {
    let now = 0; const s = new SimSource(7, () => now); (s as any).speed = 18_000; (s as any).last = 0; const real = s.mk.liveSteps; let slow = 0.4; (s.mk as any).liveSteps = (n: number) => { const t = performance.now(); real(n); while (performance.now() - t < n * slow); };
    const did: number[] = []; for (let i = 0; i < 12; i++) { const a = s.steps; now += 100; s.pump(); did.push(s.steps - a); } expect(did[0]).toBe(600); expect(did.at(-1)!).toBeLessThan(220); expect(did.at(-1)!).toBeGreaterThan(60);      // 60 of every 100 ms: about 150 steps of 0.4 ms
    slow = 0; s.setSpeed(60); const a = s.steps; now += 60_000; s.pump(); expect(s.steps - a).toBe(1200);
  });
  it('timer off: the next session opens in the same moment and the market goes on; switched off during a countdown it opens at once', () => {
    let now = 0; const s = new SimSource(13, () => now), day = 20 * 375, seen: string[] = []; s.advanceTo(Math.ceil(s.steps / day) * day - 40); s.breakMs = 0; s.play(18000); clearInterval((s as any).timer); (s as any).last = 0;
    const d0 = s.mk.now().d; now = 100; s.pump(); expect(s.atClose).toBe(false); expect(s.mk.now().d).toBe(d0 + 1); expect(s.steps % day).toBe(600 - 40); expect(s.playing).toBe(true);      // 100 ms at 18,000x are 600 steps: 40 to the close, the rest in the next session
    for (let i = 0; i < 40; i++) { now += 100; s.pump(); seen.push(s.session().market); } expect(seen.every(x => x === 'open')).toBe(true); expect(s.mk.now().d).toBeGreaterThanOrEqual(d0 + 4);
    s.breakMs = 10_000; for (let i = 0; i < 40 && !s.atClose; i++) { now += 100; s.pump(); } expect(s.atClose).toBe(true); now += 3000; s.pump(); expect(s.atClose).toBe(true); s.breakMs = 0; now += 100; s.pump(); expect(s.atClose).toBe(false); s.pause();
  });
  it('left alone it pauses after 250 sessions without a break; Play and a new speed count from zero again', () => {
    let now = 0, rest = 0; const s = new SimSource(15, () => now); s.breakMs = 0; s.onRest = () => { rest++; }; s.play(18000); clearInterval((s as any).timer); (s as any).alone = 248; const go = () => { const d = s.mk.now().d; for (let i = 0; i < 60 && s.playing && s.mk.now().d === d; i++) { now += 100; s.pump(); } };
    go(); expect(rest).toBe(0); s.setSpeed(18000); expect((s as any).alone).toBe(0); (s as any).alone = 249; for (let i = 0; i < 60 && s.playing; i++) { now += 100; s.pump(); } expect(rest).toBe(1); expect(s.playing).toBe(false); expect(s.atClose).toBe(true); s.play(1); expect(s.playing).toBe(true); s.pause();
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
