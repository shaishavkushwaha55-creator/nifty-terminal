import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chart, type ChartFeed } from '../chart/Chart';
import type { ChartPalette } from '../chart/themes';
import type { SettingsV2 } from '../core/storage/schemas';
import { SPEEDS, TF_LIST, speedLabel } from './format';
import type { SessionInfo, SimSource } from '../core/data/SimSource';
import { FollowState, RunState, SimClock, type Following } from './SimClock';
import { ReplayBar } from './ReplayBar';
import type { ReplayCtl } from './useReplay';
import type { MarkBook } from './TradeMarks';
import { cloneDrawings, parseInterval, pasteShift } from '../chart/clipboard';

/** Copied drawings (Ctrl+C), for Ctrl+V on either chart; kept while the terminal is open. */
let clip: Drawing[] | null = null;
/** What the right-click menu can do on the chart (0.29.0). */
export const chartActions: { current: DrawingActions | null } = { current: null };
import type { DrawingActions } from './chartMenu';
import { Splitter } from './Splitter';
import { DrawingSettings, type SettingsTab } from './DrawingSettings';
import { favPreset, favTool, isLocked, newId, presetFrom, presetPatch, type Anchor, type DrawingSet, type DrawStyle, type MagnetMode, type Preset, type ToolKind } from '../chart/drawings';
import { PatchPanel } from './PatchPanel';
import { MiniMonitor } from './MiniMonitor';
import { barsBetween, contractText, geoOf, minutesText, newPatchPoints, nextPid, patchProgress, planPatch, pnlAt, type MonitorRow, pts as ptsText, signedRupees, tpForRupeeRR, whenText, type PatchMarket, type PatchPlan, type RiskPrefs } from '../core/patch';
import { openPnl } from '../core/calc/pnl';
import type { Drawing } from '../chart/drawings';
import type { TF } from '../chart/Chart';
import type { PatchView } from '../chart/Chart';
import { DrawingToolbar, FavoritesBar, LevelsDialog, SelectionBar, TemplatesPanel, TextDialog } from './DrawingToolbar';

interface Props {
  feed: ChartFeed; pal: ChartPalette; chart: SettingsV2['chart']; tickKey: number;
  playing: boolean; speed: number; live: boolean; session: SessionInfo; onOpenNow: () => void; src: SimSource;
  /** Multiplayer (0.21.0): the gatekeeper runs the market on the real clock, so there is no play, pause or speed. */
  multi?: { state: 'live' | 'closed' | 'wait'; text: string; extra?: string } | null;
  /** This device follows the market of another one (0.27.1): its state instead of play, speed and +1 min, which would move only this screen's copy. */
  follow?: Following | null;
  onChart: (c: Partial<SettingsV2['chart']>) => void;
  onPlay: () => void; onSpeed: (s: number) => void; onStep: () => void;
  onContext: (info: { x: number; y: number; price: number | null; g: number | null; drawing?: string }) => void;
  /** The shortcuts window, go to date, save the chart as an image (0.29.0). */
  onHelp: () => void; onGoTo: () => void; onSnapshot: () => void;
  /** Bar Replay (0.27.0): its controls, and the live market behind it. feed, src and ds are the replay's while it is on. */
  replay: ReplayCtl; behind: { spot: number; open: number; pnl: number };
  /** Quick marks when the replay stops at a target or a stop (0.28.0). */
  marks?: MarkBook;
  chartRef: React.MutableRefObject<Chart | null>;
  cardRef: React.MutableRefObject<HTMLElement | null>;
  fullscreen: boolean; onFullscreen: () => void;
  height?: number;                      // fixed chart height on narrow screens
  dockOpen: boolean | null;             // null = side panel button not shown (narrow screens)
  onDock: () => void;
  // drawing tools
  ds: DrawingSet; dsVersion: number; tool: ToolKind | null; onTool: (t: ToolKind | null) => void;
  selected: string[]; onSelect: (ids: string[]) => void;
  drawStyle: DrawStyle; onDrawStyle: (s: DrawStyle) => void;
  presets: Preset[]; onPresets: (p: Preset[]) => void;
  // Long/Short patch (0.12.0)
  risk: RiskPrefs; onRisk: (r: Partial<RiskPrefs>) => void; picked: { type: 'CE' | 'PE'; K: number } | null;
  /** "Trade this patch": fill the paper order ticket from a patch (0.13.0). */
  onTradePatch: (d: Drawing, r: PatchPlan) => void;
}
/** Favourites until the user picks their own: the most used tools and the zone templates. */
const DEFAULT_FAVS = [favTool('trend'), favTool('hline'), favTool('rect'), favPreset('p-fvg'), favPreset('p-ob'), favPreset('p-liq')];
export const magnetModeOf = (c: SettingsV2['chart']): MagnetMode => c.magnetMode ?? (c.magnet ? 'strong' : 'off');

export function ChartPanel(p: Props) {
  const host = useRef<HTMLDivElement>(null), host2 = useRef<HTMLDivElement>(null);
  const cbs = useRef(p);
  cbs.current = p;
  // Two charts (0.17.0): the same market, drawings, selection and tools; each its own timeframe and type. The toolbar,
  // Go live and Alt+R act on the active chart (the one last clicked); p.chartRef always points at it.
  const charts = useRef<(Chart | null)[]>([null, null]);
  const narrow = useNarrow();
  const layout = p.chart.layout ?? 'one', two = layout !== 'one', shape = layout === 'side' && narrow ? 'stack' : layout;   // a phone stacks them
  const hostsRef = useRef<HTMLDivElement>(null);
  const [liveSplit, setLiveSplit] = useState<number | null>(null);         // while the border is dragged
  const split = Math.max(0.2, Math.min(0.8, liveSplit ?? p.chart.split ?? 0.5));
  const [activeIdx, setActive] = useState<0 | 1>(0);
  const act: 0 | 1 = two ? activeIdx : 0;
  const [away, setAway] = useState<[boolean, boolean]>([false, false]);
  const [solo, setSolo] = useState(false), alone = two && solo;          // Alt+Enter: the active one of two charts takes the whole space, and back (0.29.0)
  // Footprint and X-ray need the simulator's own bots; a shared market has neither (0.30.0: they were offered there and showed nothing)
  const flow = !p.multi;
  const viewOf = (i: 0 | 1, c = p.chart) => (i === 0 ? { tf: c.tf, type: flow ? c.type : 'candle' as const } : { tf: c.tf2 ?? 240, type: flow ? c.type2 ?? 'candle' as const : 'candle' as const });
  const viewOfRef = useRef(viewOf); viewOfRef.current = viewOf;
  // 0.26.0: a row of the chart toolbar that scrolls sideways (phones) fades at the right edge while more is hidden there
  const ctChartRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ctChartRef.current; if (!el) return;
    const upd = () => { if (el.scrollLeft + el.clientWidth < el.scrollWidth - 2) el.setAttribute('data-more', ''); else el.removeAttribute('data-more'); };
    upd(); el.addEventListener('scroll', upd, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(upd) : null; ro?.observe(el);
    return () => { el.removeEventListener('scroll', upd); ro?.disconnect(); };
  }, []);
  p.replay.tf.current = viewOf(act).tf;                          // a "candle" step follows the active chart
  // 0.27.0: the toolbar gets denser with its own width (not the window's: the side panel's width is the user's choice), so it
  // stays on one row down to a chart of about 840 px. Steps: no "Replay" word, "+1m" and tighter buttons, Play as an icon.
  // Below that it has two rows in every state, so the chart keeps its height when the market is paused or played.
  const toolsRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = toolsRef.current; if (!el) return;
    const fit = () => { const w = el.clientWidth; el.dataset.dense = w >= 980 ? '0' : w >= 935 ? '1' : w >= 885 ? '2' : w >= 836 ? '3' : 'rows'; };
    fit(); const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null; ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const textChart = useRef<0 | 1>(0);
  const allCharts = () => charts.current.filter((c): c is Chart => !!c);
  // the patch's market: the sim option model, refreshed every tick (balance, IV, expiries)
  const mkt = useMemo<PatchMarket>(() => p.src.patchMarket(), [p.src, p.tickKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const mktRef = useRef(mkt); mktRef.current = mkt;
  // the mini monitor: every IN patch (or one on an open position) with live ₹ and where NIFTY is between SL and TP
  const monitorRows = useMemo<MonitorRow[]>(() => {
    const m = mkt, positions = p.src.positionsDetailed(), m1 = p.src.mk.bars(1) as { bars: { g: number; h: number; l: number }[]; n: number };
    const out: MonitorRow[] = [];
    for (const d of p.ds.list()) {
      if (!d.patch || d.patch.closed) continue;
      const geo = geoOf(d.kind as 'long' | 'short', d.pts), r = planPatch(geo, d.patch, m, p.risk), linked = r.mode === 'POSITION';
      if (!d.patch.inTrade && !linked) continue;
      const pr = patchProgress(geo, barsBetween(m1.bars, m1.n, geo.g0, Math.min(geo.g1, m.now + 1)), linked, m.now < geo.g1 ? m.spot : null);
      let pnl: number | null = null;
      if (linked) {
        const ps = positions.find(x => x.K === r.c.K && x.type === r.c.type && x.exp === r.c.exp && (x.qty > 0) === (r.c.side === 'buy'));
        if (ps) pnl = Math.round(openPnl(ps, p.risk.charges));
      } else if (pr.started) pnl = pnlAt(r, m.prem(r.c, m.spot, m.now), p.risk.charges);
      out.push({ id: d.id, pid: d.patch.pid, side: geo.side, contract: contractText(r.c).replace(' · Buy', '').replace(' · Sell', ' sell'), lots: r.lots,
        pending: !pr.started, away: Math.abs(m.spot - geo.en), decided: pr.decided, favPct: pr.favPct, advPct: pr.advPct, nowPct: pr.nowPct,
        pnl, risk: p.risk.charges ? r.riskNet : r.grossRisk, warn: !r.rrOk, rr: r.rr });
    }
    return out;
  }, [mkt, p.dsVersion, p.risk]); // eslint-disable-line react-hooks/exhaustive-deps

  type TextReq = { anchor: Anchor } | { id: string } | { label: string } | { template: string } | { group: string[] };
  const [textReq, setTextReq] = useState<TextReq | null>(null);
  const [levelsFor, setLevelsFor] = useState<string | null>(null);
  const [settingsFor, setSettingsFor] = useState<{ id: string; tab: SettingsTab } | null>(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const favorites = p.chart.favorites ?? DEFAULT_FAVS, favBar = p.chart.favBar !== false, favPos = p.chart.favPos ?? { x: 0.5, y: 0 };
  // starring a tool or template shows the floating favourites bar again (even after it was closed with ×)
  const setFavs = (f: string[]) => p.onChart({ favorites: f, ...(f.length > favorites.length ? { favBar: true } : {}) });
  const pickTool = (k: ToolKind) => { for (const c of allCharts()) c.oneShot = null; setActivePreset(null); p.onTool(k); };
  const pickToolRef = useRef(pickTool); pickToolRef.current = pickTool;
  const pickPreset = (pr: Preset) => {
    const cs = allCharts(); if (!cs.length) return;
    const { style, ...rest } = presetPatch(pr);
    for (const c of cs) { if (c.tool !== pr.kind) c.setTool(pr.kind); c.oneShot = { style: style ?? { ...pr.style }, ...rest }; }
    setActivePreset(pr.id); p.onTool(pr.kind);
  };
  useEffect(() => { if (!p.tool) setActivePreset(null); }, [p.tool]);
  const makeChart = (el: HTMLElement, i: 0 | 1) => {
    const c = new Chart(el, p.feed, p.pal, {
      onContext: info => cbs.current.onContext(info),
      onCross: at => { const other = charts.current[i === 0 ? 1 : 0]; if (other) other.setExternalCross(at); },
      onDrawingSettings: (id, tab) => { cbs.current.onSelect([id]); setSettingsFor({ id, tab }); },
      onDrawingSelect: ids => cbs.current.onSelect(ids),
      onToolDone: () => cbs.current.onTool(null),
      onAway: on => setAway(a => (a[i] === on ? a : i === 0 ? [on, a[1]] : [a[0], on])),
      onClone: ids => putCopies(ids.map(id => cbs.current.ds.items[id]).filter(Boolean), 0, viewOfRef.current(i).tf),
      onTextRequest: r => { textChart.current = i; setTextReq(r); },
      sessionSeconds: () => cbs.current.src.sessionSeconds(),
      snapLevels: () => cbs.current.src.positionsDetailed().filter(x => x.qty && x.spotIn != null).map(x => x.spotIn as number),
      // open paper positions: a thin line at the NIFTY level of the entry, with NIFTY points and live ₹ (one truth: the position)
      positionLines: () => {
        const P = cbs.current, spot = P.src.tick().spot;
        return P.src.positionsDetailed().filter(x => x.qty && x.spotIn != null).map(x => {
          const opt = x.type === 'CE' || x.type === 'PE', up = x.type === 'PE' ? x.qty < 0 : x.qty > 0;
          const ptsMove = (spot - (x.spotIn as number)) * (up ? 1 : -1);
          const pnl = openPnl(x, P.risk.charges);                       // the same ₹ as the Positions card and the monitor (0.26.0)
          const name = opt ? `${(x.K as number).toLocaleString('en-IN')} ${x.type}` : 'FUT';
          return { g0: x.g0, p: x.spotIn as number, pnl,
            text: `${x.qty > 0 ? 'BUY' : 'SELL'} ${name} ×${Math.abs(x.lots)} @${x.avg.toFixed(2)}`,
            pnlText: `NIFTY ${ptsMove >= 0 ? '+' : '−'}${Math.abs(ptsMove).toFixed(1)} · ${signedRupees(pnl)}` };
        });
      }
    });
    const P = cbs.current;
    c.set({ ...viewOf(i, P.chart), vol: P.chart.volume, vwap: P.chart.vwap, xray: P.chart.xray && !P.multi, magnet: P.chart.magnet, magnetMode: magnetModeOf(P.chart) });
    c.style = P.drawStyle; c.toolDefaults = P.chart.toolDefaults ?? {}; c.stay = P.chart.stayDraw === true; c.showDrawings = P.chart.drawings !== false; c.setDrawings(P.ds); c.select(P.selected); if (P.tool) c.setTool(P.tool);
    c.patchFactory = (kind, at) => {
      const P = cbs.current, m = mktRef.current, pk = P.picked, want = kind === 'long' ? 'CE' : 'PE';
      const patch = { pid: nextPid(P.ds.list().map(x => x.patch?.pid)),
        contract: pk && pk.type === want ? { type: pk.type, K: pk.K, exp: m.expiryFor(at.g), side: 'buy' as const } : null, lots: null, inTrade: false };
      const pts = newPatchPoints(kind, at, P.risk.rr, m.day);
      const tp = tpForRupeeRR(geoOf(kind, pts), patch, m, P.risk); if (tp != null) pts[1].p = tp;          // RR in ₹, like the panel shows it
      return { pts, patch };
    };
    c.patchView = (d): PatchView | null => {
      if (!d.patch) return null;
      const m = mktRef.current, geo = geoOf(d.kind as 'long' | 'short', d.pts), r = planPatch(geo, d.patch, m, cbs.current.risk);
      const w = (g: number) => whenText(m, g, geo.g0);
      const at = (late: boolean, t: number) => (late ? w(geo.g1) : w(geo.g0 + t));
      const avg = (late: boolean, t: number) => (late ? 'after the patch' : w(geo.g0 + t));
      return {
        pid: d.patch.pid, inTrade: d.patch.inTrade || r.mode === 'POSITION', warn: !r.rrOk, isDefault: r.isDefault, linked: r.mode === 'POSITION', closed: !!d.patch.closed,
        result: (() => { const x = d.patch.closed ? d.patch.pos?.res : null; if (!x) return null; const v = x[0] - (cbs.current.risk.charges ? x[1] : 0); return { text: signedRupees(v), up: v >= 0 }; })(),
        tpL1: `TP ${ptsText(geo.tp)} · ${ptsText(r.a)} pts`, tpL2: `${signedRupees(r.tpNet)} · ${at(r.tpLate, r.tpT)}`, tpPos: r.tpNet >= 0,
        slL1: `SL ${ptsText(geo.sl)} · ${ptsText(r.b)} pts`, slL2: `${signedRupees(r.slNet)} · ${at(r.slLate, r.slT)}`, slPos: r.slNet >= 0,
        chip: `${d.patch.pid} · ${r.c.K.toLocaleString('en-IN')} ${r.c.type}${r.c.side === 'sell' ? ' sell' : ''} ×${r.lots} lots · RR ${Number.isFinite(r.rr) ? r.rr.toFixed(2) : '∞'}`, chipMode: r.mode,
        tpAvgG: r.tpLate ? null : geo.g0 + r.h.tTP, slAvgG: r.slLate ? null : geo.g0 + r.h.tSL,
        ruler: `${w(geo.g0)} → ${w(geo.g1)} · ${minutesText(r.dur)}   SL avg ${avg(r.slLate, r.h.tSL)}   TP avg ${avg(r.tpLate, r.h.tTP)}`
      };
    };
    return c;
  };
  // The live chart comes back from a replay as it was left; a replay opens with the same zoom, its last candle at about 70%
  // of the width, so there is room to plan a patch.
  const kept = useRef<({ feed: ChartFeed; views: Chart['st']['views'] } | null)[]>([null, null]);
  const placeView = (c: Chart, i: 0 | 1, inReplay: boolean) => {
    const k = kept.current[i];
    if (inReplay) { c.rightSpace = 0.3; if (k) c.st.views = Object.fromEntries(Object.entries(k.views).map(([n, v]) => [n, { ...v, end: null, follow: true, off: 0, autoY: true }])); else c.st.views = {}; }
    else if (k && k.feed === p.feed) c.st.views = k.views;
    c.requestDraw();
  };
  useEffect(() => {
    const c = makeChart(host.current!, 0), feed = p.feed, inReplay = !!p.replay.src; charts.current[0] = c; placeView(c, 0, inReplay);
    return () => { if (!inReplay) kept.current[0] = { feed, views: c.st.views }; c.destroy(); charts.current[0] = null; if (p.chartRef.current === c) p.chartRef.current = null; };
  }, [p.feed, p.ds]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!two || !host2.current) return;
    const c = makeChart(host2.current, 1), feed = p.feed, inReplay = !!p.replay.src; charts.current[1] = c; placeView(c, 1, inReplay);
    return () => { if (!inReplay) kept.current[1] = { feed, views: c.st.views }; c.destroy(); charts.current[1] = null; if (p.chartRef.current === c) p.chartRef.current = null; };
  }, [p.feed, p.ds, two]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { p.chartRef.current = charts.current[act] ?? charts.current[0]; });   // the active chart, after every change
  useEffect(() => { for (const c of allCharts()) if (c.tool !== p.tool) c.setTool(p.tool); }, [p.tool]); // eslint-disable-line react-hooks/exhaustive-deps
  const startRef = useRef(p.replay.startAt); startRef.current = p.replay.startAt;
  useEffect(() => { for (const c of allCharts()) c.setPick(p.replay.state === 'pick' ? g => startRef.current(g) : null); if (p.replay.state === 'pick' && p.tool) p.onTool(null); }, [p.replay.state, p.feed, p.ds, two]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { for (const c of allCharts()) c.select(p.selected); }, [p.selected]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { for (const c of allCharts()) c.style = p.drawStyle; }, [p.drawStyle]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { for (const c of allCharts()) c.requestDraw(); }, [p.dsVersion, p.risk]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const cs = allCharts(); for (const c of cs) { c.showDrawings = p.chart.drawings !== false; c.requestDraw(); } if (cs.length && p.chart.drawings === false) p.onSelect([]); }, [p.chart.drawings]); // eslint-disable-line react-hooks/exhaustive-deps
  const deleteSelected = () => {
    const ids = p.selected.filter(id => p.ds.items[id] && !isLocked(p.ds.items[id], p.ds.folders));
    if (ids.length) { p.ds.remove(ids); p.onSelect(p.selected.filter(id => !ids.includes(id))); }
  };
  // 0.23.0: copy and paste drawings (TradingView's Ctrl+C / Ctrl+V), and a typed timeframe ("15" Enter, "4h", "D")
  const [ivText, setIvText] = useState<string | null>(null);
  const ivTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ivRef = useRef<string | null>(null); ivRef.current = ivText;
  const actRef = useRef(act); actRef.current = act;
  /** Copies of drawings, `shift` minutes to the right, selected; one undo step for all of them. */
  const putCopies = (items: Drawing[], shift: number, tf: TF): string[] => {
    const P = cbs.current, copies = cloneDrawings(items, shift, P.ds.list().map(d => d.patch?.pid), undefined, { folders: P.ds.folders, tf });
    copies.forEach((c, i) => P.ds.add(c, i === 0)); const ids = copies.map(c => c.id); P.onSelect(ids); return ids;
  };
  const paste = (items: Drawing[]) => { const tf = viewOfRef.current(actRef.current).tf; putCopies(items, pasteShift(tf), tf); };
  const pasteRef = useRef(paste); pasteRef.current = paste;
  const copyIds = (ids: string[]) => { clip = ids.map(id => cbs.current.ds.items[id]).filter(Boolean).map(d => JSON.parse(JSON.stringify(d))); };
  const cloneSelected = () => paste(p.selected.map(id => p.ds.items[id]).filter(Boolean));
  const editText = (id: string) => setTextReq(p.ds.items[id]?.kind === 'text' ? { id } : { label: id });
  chartActions.current = { clone: ids => paste(ids.map(id => p.ds.items[id]).filter(Boolean)), copy: copyIds, paste: () => { if (clip?.length) paste(clip); }, canPaste: () => !!clip?.length, settings: (id, tab) => setSettingsFor({ id, tab }), editText };
  // the arrow keys belong to the chart only after a click on it, not while the side panel or a window is in use
  const onChart = useRef(true);
  useEffect(() => { const h = (e: PointerEvent) => { onChart.current = !!(e.target as HTMLElement | null)?.closest?.('.chart-card'); }; window.addEventListener('pointerdown', h, true); return () => window.removeEventListener('pointerdown', h, true); }, []);
  // keyboard: the same keys as TradingView (the full list is in Shortcuts.tsx)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[aria-modal="true"]')) return;          // a dialog is open: its keys are its own
      const P = cbs.current;
      const iv = ivRef.current, plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      const resetIv = () => { if (ivTimer.current) clearTimeout(ivTimer.current); ivTimer.current = setTimeout(() => setIvText(null), 4000); };
      if (iv != null && plain) {                                          // typing a timeframe
        if (e.key === 'Escape') { e.preventDefault(); setIvText(null); return; }
        if (e.key === 'Enter') {
          e.preventDefault(); const tf = parseInterval(iv); setIvText(null);
          if (tf != null) P.onChart(actRef.current === 1 ? { tf2: tf } : { tf });
          return;
        }
        if (e.key === 'Backspace') { e.preventDefault(); setIvText(iv.length > 1 ? iv.slice(0, -1) : null); resetIv(); return; }
        if (/^[0-9hdwmHDWM]$/.test(e.key) && iv.length < 4) { e.preventDefault(); setIvText(iv + e.key.toUpperCase()); resetIv(); return; }
      }
      const R = P.replay;
      if (R.state === 'pick' && e.key === 'Escape') { e.preventDefault(); R.cancelPick(); return; }
      if (R.state === 'on' && e.shiftKey && plain && /^Arrow(Right|Left|Down)$/.test(e.key)) { e.preventDefault(); if (e.key === 'ArrowRight') R.step(); else if (e.key === 'ArrowLeft') R.back(); else R.playPause(); return; }
      if (plain && !e.shiftKey && (/^[0-9]$/.test(e.key) || (/^[dwm]$/i.test(e.key) && !P.tool))) { e.preventDefault(); setIvText(e.key.toUpperCase()); resetIv(); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'c' || e.key === 'C') && P.selected.length && !window.getSelection()?.toString()) {
        e.preventDefault(); copyIds(P.selected); return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'v' || e.key === 'V') && clip && clip.length) { e.preventDefault(); pasteRef.current(clip); return; }
      if (e.key === 'Escape') { let cancelled = false; for (const x of allCharts()) if (x.cancelDrawing() || x.cancelQuick()) cancelled = true; if (cancelled) return; if (P.tool) P.onTool(null); else if (P.selected.length) { for (const x of allCharts()) x.select(null); P.onSelect([]); } return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && P.selected.length) { e.preventDefault(); deleteSelectedRef.current(); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) P.ds.redo(); else P.ds.undo(); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); P.ds.redo(); return; }
      const letter = /^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : e.key.toLowerCase();      // on a Mac, Option + letter types another sign
      if (e.altKey && (e.ctrlKey || e.metaKey) && letter === 'h') { e.preventDefault(); P.onChart({ drawings: P.chart.drawings === false }); return; }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const m: Record<string, ToolKind> = { t: 'trend', h: 'hline', v: 'vline', f: 'fib', j: 'hray' }, tool = e.shiftKey ? (letter === 'r' ? 'rect' as const : undefined) : m[letter];
        if (tool) { e.preventDefault(); pickToolRef.current(tool); return; }
        if (letter === 'g' && !e.shiftKey) { e.preventDefault(); P.onGoTo(); return; }
        if (letter === 's' && !e.shiftKey) { e.preventDefault(); P.onSnapshot(); return; }
        if (e.key === 'Enter' && (P.chart.layout ?? 'one') !== 'one') { e.preventDefault(); setSolo(s => !s); return; }
      }
      if (e.key === '?' && plain) { e.preventDefault(); P.onHelp(); return; }
      if (/^Arrow/.test(e.key) && !e.altKey && !e.shiftKey && onChart.current && !t?.closest?.('[role="separator"],[role="slider"],[role="menu"],[role="listbox"],[role="tablist"]')) {
        const c = charts.current[actRef.current] ?? charts.current[0]; if (!c) return;
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, dy = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
        if (e.ctrlKey || e.metaKey) { e.preventDefault(); if (dx) c.scrollScreens(dx * 0.5); else c.zoomBy(dy > 0 ? 1.25 : 0.8); return; }
        if (P.selected.length && c.nudge(dx, dy)) { e.preventDefault(); return; }        // selected drawings move; otherwise the chart scrolls
        if (dx) { e.preventDefault(); c.scrollBars(dx); }
      }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const deleteSelectedRef = useRef(deleteSelected); deleteSelectedRef.current = deleteSelected;
  // a selected drawing that was undone or deleted elsewhere is no longer selected
  useEffect(() => { if (p.selected.some(id => !p.ds.items[id])) p.onSelect(p.selected.filter(id => p.ds.items[id])); }, [p.dsVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveText = (text: string) => {
    const r = textReq; setTextReq(null); if (!r) return;
    if ('id' in r) p.ds.update(r.id, { text });
    else if ('label' in r) p.ds.update(r.label, { text: text || undefined });
    else if ('group' in r) { if (text) p.ds.groupInto(text, r.group); }
    else if ('template' in r) { const d = p.ds.items[r.template]; if (d && text) p.onPresets([...p.presets, presetFrom(text, d)]); }
    else {
      const now = new Date().toISOString(), id = newId();
      p.ds.add({ id, kind: 'text', pts: [r.anchor], text, style: { ...p.drawStyle }, folder: null, hidden: false, locked: false, tfs: null, tf0: viewOf(two ? textChart.current : 0).tf, created: now, updated: now });
      p.onSelect([id]);
    }
  };

  useEffect(() => { for (const c of allCharts()) c.setPalette(p.pal); }, [p.pal]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const common = { vol: p.chart.volume, vwap: p.chart.vwap, xray: p.chart.xray && flow, magnet: p.chart.magnet, magnetMode: magnetModeOf(p.chart) };
    charts.current[0]?.set({ ...viewOf(0), ...common });
    charts.current[1]?.set({ ...viewOf(1), ...common });
    for (const c of allCharts()) { c.toolDefaults = p.chart.toolDefaults ?? {}; c.stay = p.chart.stayDraw === true; }
  }, [p.chart, two]); // eslint-disable-line react-hooks/exhaustive-deps
  // On a phone the favourites bar lies at the top of the chart: the candles and the entry label stay below it (0.30.0).
  const topPad = narrow && favBar && p.replay.state !== 'pick' ? 38 : 0;
  useEffect(() => { charts.current[0]?.set({ topPad }); }, [topPad, p.feed, p.ds]);
  useEffect(() => { for (const c of allCharts()) c.requestDraw(); }, [p.tickKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const monRight = !(p.selected.length === 1 && p.ds.items[p.selected[0]]?.patch && (() => { const sp = p.chartRef.current?.drawingSpan(p.selected[0]); return !(sp && (sp.x0 + sp.x1) / 2 > 0.5); })());
  /** Back to the latest candle, on a chart that was scrolled away from it (0.29.0, TradingView's » button). */
  const toLast = (i: 0 | 1) => away[i] && <button className={'to-last' + (monRight && monitorRows.length ? ' mid' : '')} onClick={() => charts.current[i]?.goLive()} aria-label="Scroll to the latest candle" title={p.replay.src ? 'Scroll to the latest candle' : 'Scroll to the latest candle (Alt+R also resets the zoom)'}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 5l7 7-7 7M13 5l7 7-7 7" /></svg></button>;

  return (
    <section className={'chart-card' + (p.fullscreen ? ' fs' : '')} aria-label="Chart" ref={el => { p.cardRef.current = el; }} style={p.height ? { height: p.height } : undefined}>
      <div className={'chart-tools' + (p.replay.src ? ' in-rp' : '')} ref={toolsRef}>
        <div className="ct-chart" ref={ctChartRef}>
        <div className="seg" role="group" aria-label="Timeframe">
          {TF_LIST.map(t => <button key={String(t.tf)} className={viewOf(act).tf === t.tf ? 'on' : ''} aria-pressed={viewOf(act).tf === t.tf} onClick={() => p.onChart(act === 1 ? { tf2: t.tf } : { tf: t.tf })}>{t.label}</button>)}
        </div>
        {flow && <select className="ct-type" aria-label="Chart type" title="Chart type. Footprint: bought and sold volume at each price" value={viewOf(act).type} onChange={e => p.onChart(act === 1 ? { type2: e.target.value as typeof p.chart.type } : { type: e.target.value as typeof p.chart.type })}>
          <option value="candle">Candles</option><option value="flow">Footprint</option>
        </select>}
        <OverlaysMenu flow={flow} chart={p.chart} onChart={p.onChart} />
        <button className={'tb rp-btn' + (p.replay.state !== 'off' ? ' on' : '')} aria-pressed={p.replay.state !== 'off'} onClick={p.replay.toggle} aria-label="Bar Replay"
          title={p.replay.state !== 'off' ? 'Bar Replay is on: click to go back to the live market' : 'Bar Replay: go back to any past candle and play the market from there, with its own practice account'}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M11 5v14L2.5 12zM20.5 5v14L12 12z" /></svg><span className="rp-lbl">Replay</span>
        </button>
        </div>
        <div className="ct-sim">
        {p.replay.src ? null : p.multi ? (
          <div className="sim-ctl" role="group" aria-label="Multiplayer market">
            <span className={'run-state ' + (p.multi.state === 'live' ? 'live' : 'closed') + ' multi'} role="status" aria-label={'Multiplayer ' + p.multi.text}>
              <i aria-hidden="true" />MULTI {p.multi.state === 'live' ? <>LIVE <SimClock src={p.src} />{p.multi.extra && <b className="x-speed">{p.multi.extra}</b>}</> : p.multi.text}
            </span>
          </div>
        ) : p.follow ? (
          <div className="sim-ctl" role="group" aria-label="Market on another device">
            <FollowState src={p.src} follow={p.follow} closed={p.session.market === 'closed'} />
          </div>
        ) : (
        <div className="sim-ctl" role="group" aria-label="Simulator controls">
          <RunState src={p.src} playing={p.playing} closed={p.session.market === 'closed'} />
          <button className={'btn ' + (p.playing ? '' : 'primary')} onClick={p.onPlay} aria-label={p.playing ? 'Pause the simulation' : 'Play the simulation'}>
            <span aria-hidden="true">{p.playing ? '❚❚' : '▶'}</span><span className="lbl"> {p.playing ? 'Pause' : 'Play'}</span>
          </button>
          <select aria-label="Simulation speed" title="Simulation speed (1x = real time)" value={p.speed} onChange={e => p.onSpeed(+e.target.value)}>
            {SPEEDS.map(s => <option key={s} value={s}>{s === 1 ? '1x' : speedLabel(s)}</option>)}
          </select>
          {!p.playing && <button className="btn" onClick={p.onStep} title="Advance one minute (opens the next session when the market is closed)" aria-label="Advance one minute">+1<span className="u-long"> min</span><span className="u-short">m</span></button>}
        </div>)}
        <div className="view-ctl" role="group" aria-label="Layout">
          <LayoutMenu layout={layout} solo={alone} onSolo={() => setSolo(s => !s)} onLayout={l => { p.onChart({ layout: l }); setSolo(false); if (l === 'one') setActive(0); }} />
          {p.dockOpen !== null && !p.fullscreen && (
            <button className={'icon-btn' + (p.dockOpen ? '' : ' on')} onClick={p.onDock} aria-pressed={!p.dockOpen}
              aria-label={p.dockOpen ? 'Hide side panel' : 'Show side panel'} title={p.dockOpen ? 'Hide side panel (wider chart)' : 'Show side panel'}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" />{p.dockOpen && <path d="M17.5 9l1.5 3-1.5 3" />}</svg>
            </button>
          )}
          <button className={'icon-btn' + (p.fullscreen ? ' on' : '')} onClick={p.onFullscreen} aria-pressed={p.fullscreen}
            aria-label={p.fullscreen ? 'Exit full screen' : 'Full screen chart'} title={(p.fullscreen ? 'Exit full screen' : 'Full screen chart') + ' (Shift+F)'}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">{p.fullscreen
              ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
              : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}</svg>
          </button>
        </div>
        </div>
      </div>
      <div className="chart-wrap">
        <DrawingToolbar tool={p.tool} onTool={t => (t ? pickTool(t) : p.onTool(null))} ds={p.ds} version={p.dsVersion} shown={p.chart.drawings !== false}
          onShown={on => p.onChart({ drawings: on })} selected={p.selected} onDelete={deleteSelected} templatesOpen={tplOpen} onTemplates={() => setTplOpen(!tplOpen)}
          magnet={magnetModeOf(p.chart)} onMagnet={m => p.onChart({ magnetMode: m, magnet: m !== 'off' })}
          favorites={favorites} onFavorites={setFavs} stay={p.chart.stayDraw === true} onStay={on => p.onChart({ stayDraw: on })} />
        {tplOpen && <TemplatesPanel presets={p.presets} onPresets={p.onPresets} favorites={favorites} onFavorites={setFavs}
          favBar={favBar} onFavBar={on => p.onChart({ favBar: on })} onPickTool={k => { pickTool(k); setTplOpen(false); }} onPickPreset={pr => { pickPreset(pr); setTplOpen(false); }} onClose={() => setTplOpen(false)} />}
        {favBar && p.replay.state !== 'pick' && <FavoritesBar favorites={favorites} presets={p.presets} tool={p.tool} activePreset={activePreset} onPickTool={k => (p.tool === k && !activePreset ? p.onTool(null) : pickTool(k))}
          onPickPreset={pr => (activePreset === pr.id ? p.onTool(null) : pickPreset(pr))} pos={favPos} onPos={pos => p.onChart({ favPos: pos })} onHide={() => p.onChart({ favBar: false })} pinned={narrow} />}
        <div className={'chart-hosts ' + (alone ? 'one solo' + act : shape)} ref={hostsRef}
          style={!two || alone ? undefined : narrow ? { gridTemplateRows: 'minmax(0, 1fr) 6px minmax(0, 1fr)' }
            : shape === 'side' ? { gridTemplateColumns: `minmax(0, ${split}fr) 8px minmax(0, ${1 - split}fr)` } : { gridTemplateRows: `minmax(0, ${split}fr) 8px minmax(0, ${1 - split}fr)` }}>
          <div className={'chart-host' + (two && act === 0 ? ' active' : '')} onPointerDownCapture={() => { if (two) setActive(0); }}><div className="chart-canvas" ref={host} />{toLast(0)}</div>
          {two && narrow && !alone && <div aria-hidden="true" />}
          {two && !narrow && !alone && (() => {
            const total = (shape === 'side' ? hostsRef.current?.clientWidth : hostsRef.current?.clientHeight) || 1000, px = Math.round(split * (total - 8));
            const toRatio = (v: number) => Math.round(Math.max(0.2, Math.min(0.8, v / Math.max(1, total - 8))) * 1000) / 1000;
            return <Splitter orientation={shape === 'side' ? 'vertical' : 'horizontal'} value={px} min={Math.round(0.2 * (total - 8))} max={Math.round(0.8 * (total - 8))} dir={1}
              label="Size of the two charts" onChange={v => setLiveSplit(toRatio(v))} onCommit={v => { setLiveSplit(null); p.onChart({ split: toRatio(v) }); }}
              onReset={() => { setLiveSplit(null); p.onChart({ split: 0.5 }); }} />;
          })()}
          {two && <div className={'chart-host' + (act === 1 ? ' active' : '')} onPointerDownCapture={() => setActive(1)}><div className="chart-canvas" ref={host2} />{toLast(1)}</div>}
        </div>
        {alone && <button className="solo-chip" onClick={() => setSolo(false)} title="Alt+Enter">Show both charts</button>}
        <MiniMonitor rows={monitorRows} open={p.chart.monitor !== false} onOpen={o => p.onChart({ monitor: o })} onPick={id => p.onSelect([id])} selected={p.selected.length === 1 ? p.selected[0] : null}
          side={monRight ? 'right' : 'left'} />
        {p.selected.length === 1 && p.ds.items[p.selected[0]]?.patch && (
          <PatchPanel d={p.ds.items[p.selected[0]]} ds={p.ds} m={mkt} risk={p.risk} onRisk={p.onRisk}
            strikes={exp => p.src.strikes(exp, 12)} expiries={p.src.expiryList()} onClose={() => p.onSelect([])} onDelete={deleteSelected} onClone={cloneSelected}
            side={(() => { const sp = p.chartRef.current?.drawingSpan(p.selected[0]); return sp && (sp.x0 + sp.x1) / 2 > 0.5 ? 'left' : 'right'; })()}
            prefs={p.chart.patchPanel ?? {}} onPrefs={pp => p.onChart({ patchPanel: pp })}
            progress={(() => { const d = p.ds.items[p.selected[0]]; if (!d?.patch) return null; const geo = geoOf(d.kind as 'long' | 'short', d.pts);
              const m1 = p.src.mk.bars(1) as { bars: { g: number; h: number; l: number }[]; n: number }, bars = barsBetween(m1.bars, m1.n, geo.g0, geo.g1);
              if (!bars.length) return null; const last = m1.bars[m1.n - 1];
              return patchProgress(geo, bars, planPatch(geo, d.patch, mkt, p.risk).mode === 'POSITION', last && last.g < geo.g1 ? mkt.spot : null); })()}
            onTrade={() => { const d = p.ds.items[p.selected[0]]; if (!d?.patch) return; const r = planPatch({ ...geoOf(d.kind as 'long' | 'short', d.pts), g0: mkt.now, en: mkt.spot }, d.patch, mkt, p.risk); p.onTradePatch(d, r); }} />
        )}
        {p.selected.length > 0 && p.ds.items[p.selected[p.selected.length - 1]] && !(p.selected.length === 1 && p.ds.items[p.selected[0]]?.patch) && (
          <SelectionBar pos={p.chart.selPos ?? { x: 0.5, y: 1 }} onPos={pos => p.onChart({ selPos: pos })} pinned={narrow} ds={p.ds} ids={p.selected.filter(id => p.ds.items[id])} version={p.dsVersion} onStyle={p.onDrawStyle} onDelete={deleteSelected} onClone={cloneSelected} onClose={() => p.onSelect([])}
            onEditText={() => editText(p.selected[p.selected.length - 1])}
            presets={p.presets} onSaveTemplate={() => setTextReq({ template: p.selected[p.selected.length - 1] })} onGroup={() => setTextReq({ group: [...p.selected] })}
            onSettings={() => setSettingsFor({ id: p.selected[p.selected.length - 1], tab: 'style' })} onLevels={() => setLevelsFor(p.selected[p.selected.length - 1])} />
        )}
        {settingsFor && p.ds.items[settingsFor.id] && !p.ds.items[settingsFor.id].patch && (
          <DrawingSettings ds={p.ds} id={settingsFor.id} version={p.dsVersion} tab={settingsFor.tab} days={p.src.mk.days as Date[]}
            defaults={p.chart.toolDefaults ?? {}} base={p.drawStyle} onDefaults={t => p.onChart({ toolDefaults: t })}
            onLevels={() => setLevelsFor(settingsFor.id)} onClose={() => setSettingsFor(null)} />
        )}
        {levelsFor && p.ds.items[levelsFor] && <LevelsDialog d={p.ds.items[levelsFor]} onCancel={() => setLevelsFor(null)} onSave={patch => { p.ds.update(levelsFor, patch); setLevelsFor(null); }} />}
        {textReq && ('group' in textReq
          ? <TextDialog title={`Group ${textReq.group.length} drawings`} label="Folder name" initial="" onSave={saveText} onCancel={() => setTextReq(null)} />
          : 'template' in textReq
          ? <TextDialog title="Save as a template" label="Template name" initial="" onSave={saveText} onCancel={() => setTextReq(null)} />
          : 'label' in textReq
            ? <TextDialog title="Text on the drawing" label="Text" allowEmpty initial={p.ds.items[textReq.label]?.text ?? ''} onSave={saveText} onCancel={() => setTextReq(null)} />
            : <TextDialog initial={'id' in textReq ? (p.ds.items[textReq.id]?.text ?? '') : ''} onSave={saveText} onCancel={() => setTextReq(null)} />)}
        {ivText != null && (
          <div className="iv-box" role="status" aria-live="polite">
            Timeframe <b className="mono">{ivText}</b>
            <span className="muted">{parseInterval(ivText) != null ? 'Enter to apply · Esc to cancel' : '1, 5, 15, 1h (60), 4h (240), D, W, M'}</span>
          </div>)}
        {p.session.market === 'closed' && p.multi && !p.replay.src && (
          <div className="closed-chip" role="status"><b>{/^CLOSED|^Starts/.test(p.multi.text) ? 'Market closed' : /^RECONN/.test(p.multi.text) ? 'No connection' : 'No trading now'}</b><span className="muted">{/^RECONN/.test(p.multi.text) ? 'trying again…' : p.multi.text.replace('CLOSED · ', '')}</span></div>
        )}
        {p.session.market === 'closed' && !p.multi && (
          <div className="closed-chip" role="status">
            <b>Market closed</b>
            <span className="muted">{p.session.nextOpen ? 'Next session ' + p.session.nextOpen : 'Next session 09:15'}
              {p.playing && p.session.reopensInMs != null ? ` · opens in ${Math.ceil(p.session.reopensInMs / 1000)} s` : p.playing || p.follow ? '' : ' · paused'}</span>
            {!p.follow && <button className="btn primary" onClick={p.onOpenNow}>Open now</button>}
          </div>
        )}
      </div>
      {p.replay.state !== 'off' && <ReplayBar r={p.replay} tf={viewOf(act).tf} live={p.behind} narrow={narrow} marks={p.marks} />}
    </section>
  );
}

/** Volume, VWAP and X-ray in one menu (0.16.0): one button instead of three keeps the chart toolbar on one row. */
const OVERLAYS: { k: 'volume' | 'vwap' | 'xray'; name: string; hint: string }[] = [
  { k: 'volume', name: 'Volume', hint: 'Volume bars under the candles' },
  { k: 'vwap', name: 'VWAP', hint: 'Session VWAP' },
  { k: 'xray', name: 'X-ray', hint: 'Hidden stop orders and large-player activity (simulator only)' }
];
function OverlaysMenu({ chart, onChart, flow }: { chart: Props['chart']; onChart: Props['onChart']; flow: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!at) return;
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setAt(null); };
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k);
    return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k); };
  }, [at]);
  const all = flow ? OVERLAYS : OVERLAYS.filter(o => o.k !== 'xray'), on = all.filter(o => chart[o.k]);
  return (<>
    <button ref={btn} className={'tb' + (on.length ? ' on' : '')} aria-haspopup="menu" aria-expanded={!!at}
      title={on.length ? 'Overlays: ' + on.map(o => o.name).join(', ') : 'Overlays: none'}
      onClick={() => { const r = btn.current!.getBoundingClientRect(); setAt(at ? null : { x: r.left, y: r.bottom + 4 }); }}>
      Overlays <span aria-hidden="true">▾</span>
    </button>
    {at && (
      <span ref={box} className="db-menu" role="menu" aria-label="Overlays" style={{ left: at.x, top: at.y }}>
        {all.map(o => (
          <button key={o.k} role="menuitemcheckbox" aria-checked={!!chart[o.k]} className={chart[o.k] ? 'on' : ''} title={o.hint} onClick={() => onChart({ [o.k]: !chart[o.k] })}>
            <span aria-hidden="true">{chart[o.k] ? '✓' : '\u00a0\u00a0'}</span> {o.name}
          </button>
        ))}
      </span>
    )}
  </>);
}

/** One chart, two side by side or two stacked (0.17.0). */
const LAYOUTS: { v: 'one' | 'side' | 'stack'; name: string; icon: React.ReactNode }[] = [
  { v: 'one', name: '1 chart', icon: <rect x="4" y="5" width="16" height="14" rx="2" /> },
  { v: 'side', name: '2 charts side by side', icon: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M12 5v14" /></> },
  { v: 'stack', name: '2 charts stacked', icon: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 12h18" /></> }
];
function LayoutMenu({ layout, onLayout, solo, onSolo }: { layout: 'one' | 'side' | 'stack'; onLayout: (l: 'one' | 'side' | 'stack') => void; solo: boolean; onSolo: () => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!at) return;
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setAt(null); };
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k);
    return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k); };
  }, [at]);
  const cur = LAYOUTS.find(l => l.v === layout) ?? LAYOUTS[0];
  const svg = (icon: React.ReactNode) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">{icon}</svg>;
  return (<>
    <button ref={btn} className={'icon-btn' + (layout !== 'one' ? ' on' : '')} aria-haspopup="menu" aria-expanded={!!at} aria-label={`Chart layout: ${cur.name}`} title={`Chart layout: ${cur.name}`}
      onClick={() => { const r = btn.current!.getBoundingClientRect(); setAt(at ? null : { x: Math.max(8, r.right - 210), y: r.bottom + 4 }); }}>{svg(cur.icon)}</button>
    {at && (
      <span ref={box} className="db-menu" role="menu" aria-label="Chart layout" style={{ left: at.x, top: at.y, minWidth: 210 }}>
        {LAYOUTS.map(l => (
          <button key={l.v} role="menuitemradio" aria-checked={layout === l.v} className={'lay-item' + (layout === l.v ? ' on' : '')} onClick={() => { onLayout(l.v); setAt(null); }}>
            {svg(l.icon)} {l.name}
          </button>
        ))}
        {layout !== 'one' && <button role="menuitemcheckbox" aria-checked={solo} className={'lay-item' + (solo ? ' on' : '')} onClick={() => { onSolo(); setAt(null); }}>{svg(<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />)} Active chart alone (Alt+Enter)</button>}
        <small>Two charts share the market, drawings and tools. Click a chart to make it active: the timeframe, chart type, Go live and Alt+R act on it.</small>
      </span>
    )}
  </>);
}

/** A phone-size screen (side-by-side charts are stacked there). */
function useNarrow() {
  const q = '(max-width: 640px)';
  const [n, setN] = useState(() => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(q).matches);
  useEffect(() => {
    if (!window.matchMedia) return;
    const m = window.matchMedia(q), h = () => setN(m.matches);
    m.addEventListener('change', h); return () => m.removeEventListener('change', h);
  }, []);
  return n;
}
