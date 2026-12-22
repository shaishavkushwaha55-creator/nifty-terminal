// What a player paid until 0.40.0: an order that fills in many parts, against the rule "brokerage once per order".
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { cup, buy, sell, FUT, ce, futCh, optCh } from '../tests/arenaCup';
it('charges of large orders', () => {
  const out: string[] = [];
  for (const [role, lots] of [['retail', 2], ['big', 100], ['big', 300], ['hedge', 500]] as const) for (const kind of ['FUT', 'CE'] as const) {
    const c = cup(3); c.join(1, role); c.go(60); const i = kind === 'FUT' ? FUT : ce(c); c.ask(role === 'retail' ? { uid: 'u1', name: 'Player 1', lid: 'ABCD0001', admin: false } : { uid: 'u1', name: 'Player 1', lid: 'ABCD0001', admin: false }, buy(i, lots)); c.go(120); c.ask({ uid: 'u1', name: 'Player 1', lid: 'ABCD0001', admin: false }, sell(i, lots)); c.go(120);
    const A = c.A(1), x = A.closed, gross = x.reduce((n, t) => n + t.gross, 0), ch = x.reduce((n, t) => n + t.charges, 0), t = x[0], parts = A.trades.map(q => q.fills?.length ?? 1), q = x.reduce((n, z) => n + z.qty, 0); if (!t) { out.push(`${role} ${kind} ${lots}: no trade ${A.note?.text}`); continue; }
    const en = x.reduce((n, z) => n + z.entry * z.qty, 0) / q, ex = x.reduce((n, z) => n + z.exit * z.qty, 0) / q, right = kind === 'FUT' ? futCh(en, ex, q) : optCh(en, ex, q); out.push(`${role} ${kind} ${lots} lots: lines ${x.length}, fills buy ${parts[parts.length - 1]} sell ${parts[0]} · paid ${ch.toFixed(0)} · right ${right.toFixed(0)} · too much ${(ch - right).toFixed(0)} · gross ${gross.toFixed(0)}`);
  }
  writeFileSync('/tmp/str/charges.txt', out.join('\n'));
});
it('charges of orders that close a position in many parts', () => {
  const out: string[] = [], me = { uid: 'u1', name: 'Player 1', lid: 'ABCD0001', admin: false };
  const close = (name: string, lots: number, how: (c: ReturnType<typeof cup>) => any, steps = 400) => {
    const c = cup(5); c.join(1, 'hedge'); c.go(60); c.ask(me, buy(FUT, lots)); c.go(100); const r = c.ask(me, how(c)); for (let i = 0; i < steps && c.A(1).pos.FUT?.q; i++) c.go(5); const A = c.A(1), x = A.closed, ch = x.reduce((n, t) => n + t.charges, 0), q = x.reduce((n, z) => n + z.qty, 0); if (!q) { out.push(`${name} ${lots}: nothing closed ${JSON.stringify(r)}`); return; }
    const right = futCh(x.reduce((n, z) => n + z.entry * z.qty, 0) / q, x.reduce((n, z) => n + z.exit * z.qty, 0) / q, q); out.push(`${name} ${q / 65} of ${lots} lots: paid ${ch.toFixed(0)} · right (two orders) ${right.toFixed(0)} · too much ${(ch - right).toFixed(0)}`);
  };
  close('limit', 100, c => sell(FUT, 100, { type: 'LMT', px: Math.round(c.h.E.d.last) + 6 })); close('market exit', 100, () => ({ a: 'exit', key: 'FUT' })); close('twap', 300, () => ({ a: 'adv', k: 'twap', side: -1, lots: 300, mins: 20, exit: true })); close('iceberg', 300, c => ({ a: 'adv', k: 'ice', side: -1, lots: 300, px: Math.round(c.h.E.d.last) + 1, show: 10, exit: true })); close('ladder', 300, c => ({ a: 'adv', k: 'lad', side: -1, lots: 300, p1: Math.round(c.h.E.d.last) + 1, p2: Math.round(c.h.E.d.last) + 10, n: 10, exit: true }));
  writeFileSync('/tmp/str/charges2.txt', out.join('\n'));
});
