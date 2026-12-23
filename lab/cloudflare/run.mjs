// Measures the prototype on this computer: 30 players on WebSockets, one order every 0.1 seconds for a minute. No Cloudflare account is needed.
//   cd lab/cloudflare; npm i --no-save miniflare@4 ws esbuild; npx esbuild live.ts --bundle --format=esm --target=es2022 --external:cloudflare:workers --outfile=live.mjs; node run.mjs
import { Miniflare } from 'miniflare';
import WebSocket from 'ws';
const mf = new Miniflare({ modules: true, scriptPath: 'live.mjs', compatibilityDate: '2026-08-01', durableObjects: { MARKET: { className: 'Market', useSQLite: true } } }), url = String(await mf.ready).replace(/\/$/, ''), sleep = ms => new Promise(r => setTimeout(r, ms));
console.log('make', await (await fetch(url + '/make')).json()); const N = 30, S = [], wait = new Map(), ack = [], fill = []; let bytes = 0, msgs = 0, id = 0;
for (let k = 0; k < N; k++) { const ws = new WebSocket(url.replace('http', 'ws') + '/?u=' + k); await new Promise(r => ws.on('open', r)); const me = { ws, pos: null, asked: null }; S.push(me);
  ws.on('message', d => { bytes += d.length; msgs++; const x = JSON.parse(d); if (x.id != null) { const t = wait.get(x.id); if (t) { ack.push(performance.now() - t); wait.delete(x.id); } } if (x.v?.acct) { const q = x.v.acct.state?.pos?.FUT?.q ?? 0; if (me.asked != null && q !== me.pos) { fill.push(performance.now() - me.asked); me.asked = null; } me.pos = q; } }); }
await sleep(1500); const b0 = bytes, m0 = msgs, t0 = performance.now(); let side = 1;
while (performance.now() - t0 < 60_000) { const s = S[Math.floor(Math.random() * N)]; if (s.asked == null) { const i = ++id; wait.set(i, performance.now()); s.asked = performance.now(); s.ws.send(JSON.stringify({ id: i, m: { a: 'order', rid: 'r' + i, o: { inst: { type: 'FUT' }, side: (s.pos ?? 0) > 0 ? -1 : 1, lots: 2, type: 'MKT' } } })); } await sleep(100); }
const st = await (await fetch(url + '/stats')).json(), q = (v, p) => +(v.sort((a, b) => a - b)[Math.floor(p * (v.length - 1))] ?? NaN).toFixed(1), sec = (performance.now() - t0) / 1000;
console.log(JSON.stringify({ orders: ack.length, 'answer ms (median, p95, max)': [q(ack, .5), q(ack, .95), q(ack, 1)], 'filled and on the screen ms': [q(fill, .5), q(fill, .95), q(fill, 1)], fills: fill.length, 'KB/s per player': +((bytes - b0) / 1024 / sec / N).toFixed(2), 'messages/s per player': +((msgs - m0) / sec / N).toFixed(1), ...st }, null, 1));
for (const s of S) s.ws.close(); await sleep(600); await mf.dispose(); process.exit(0);
