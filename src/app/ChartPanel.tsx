import { readIndicators, titleOf, type Indicator } from '../chart/indicators';
import { actionOf, comboOf, keyText } from './keys';
import { FX_ICON, IndRows, IndicatorSettings, IndicatorsWindow } from './Indicators';
import { ask, isRead, sayChart } from './chartData';
import { OFFERED, parseInterval, sortTfs, tfName, toolbarTfs } from '../chart/timeframes';
import { Front } from './Front';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chart, type ChartFeed } from '../chart/Chart';
import type { ChartPalette } from '../chart/themes';
import type { SettingsV2 } from '../core/storage/schemas';
import { ZoneMenu } from './ZoneMenu';
import { SPEEDS, opensWords, speedLabel } from './format';
import type { SessionInfo, SimSource } from '../core/data/SimSource';
import { FollowState, RunState, SimClock, type Following } from './SimClock';
import { ReplayBar } from './ReplayBar';
import type { ReplayCtl } from './useReplay';
import type { MarkBook } from './TradeMarks';
import { cloneDrawings, pasteShift } from '../chart/clipboard';

/** Copied drawings (Ctrl+C), for Ctrl+V on either chart; kept while the terminal is open. */
let clip: Drawing[] | null = null;
/** What the right-click menu can do on the chart (0.29.0). */
export const chartActions: { current: DrawingActions | null } = { current: null };
import type { DrawingActions } from './chartMenu';
import { Splitter } from './Splitter';
import { DrawingSettings, type SettingsTab } from './DrawingSettings';
import { typeIcon } from './ChartSettings';
import { CHART_TYPES, RANGES, lookOf, type ChartType } from '../chart/look';
import { favPreset, favTool, groupOf, isLocked, defaultFrom, defaultPatch, isPatch, lockAll, newId, presetPatch, SL_COL, TP_COL, type Anchor, type DrawingSet, type DrawStyle, type MagnetMode, type Preset, type ToolKind } from '../chart/drawings';
import { PatchPanel } from './PatchPanel';
import { MiniMonitor } from './MiniMonitor';
import { barsBetween, contractText, futuresContract, geoOf, minutesText, newPatchPoints, nextPid, patchProgress, planPatch, sinceFill, pnlAt, type MonitorRow, pts as ptsText, signedMoney, tpForRupeeRR, whenText, type PatchMarket, type PatchPlan, type RiskPrefs } from '../core/patch';
import { openPnl } from '../core/calc/pnl';
import type { Drawing } from '../chart/drawings';
import type { TF } from '../chart/Chart';
import type { PatchView } from '../chart/Chart';
import { allOf, liveSides, tradeAct, tradeMarks, whyNot, type Trades } from './tradeLines';
import { isOwn } from '../core/real/kept';
import { DrawingToolbar, FavoritesBar, LevelsDialog, SelectionBar, TemplatesPanel, TextDialog } from './DrawingToolbar';

interface Props {
  feed: ChartFeed; pal: ChartPalette; chart: SettingsV2['chart']; tickKey: number;
  playing: boolean; speed: number; live: boolean; session: SessionInfo; onOpenNow: () => void; src: SimSource;
  /** A break with a countdown between two sessions of SIM, or none (0.35.1). */
  timer: boolean; /** the time zone of all times on the screen (0.39.0) */ zone: string; /** changes when amounts are written another way (0.55.0) */ money: string; onZone: (zone: string) => void; onTimer: (on: boolean) => void;
  /** Multiplayer (0.21.0): the gatekeeper runs the market on the real clock, so there is no play, pause or speed. */
  multi?: { state: 'live' | 'closed' | 'wait'; text: string; extra?: string; /** the real market, through a broker (0.57.0): only to look at */ real?: true; /** candles from a file without a replay (0.59.0): nothing goes on */ past?: true } | null;
  /** This device follows the market of another one (0.27.1): its state instead of play, speed and +1 min, which would move only this screen's copy. */
  follow?: Following | null;
  onChart: (c: Partial<SettingsV2['chart']>) => void;
  onPlay: () => void; onSpeed: (s: number) => void; onStep: () => void;
  onContext: (info: { x: number; y: number; price: number | null; g: number | null; drawing?: string; plus?: boolean }) => void;
  /** The chart settings window (0.32.0); told which of two charts is the active one. */
  /** Saved layouts, and which side the side panel is on (0.32.0). */
  saved: SavedLayouts;
  onAlertAt?: (price: number) => void; /** the user's own keys, and what the app does for the others (0.32.0) */ keys?: Record<string, string>; onAction: (id: string) => void;
  onChartSettings: () => void; onActive?: (i: 0 | 1) => void;
  /** The shortcuts window, go to date, save the chart as an image (0.29.0). */
  onHelp: () => void; onGoTo: () => void; onSnapshot: () => void;
  /** Bar Replay (0.27.0): its controls, and the live market behind it. feed, src and ds are the replay's while it is on. */
  replay: ReplayCtl; /** false: real prices whose minutes are not here yet (0.57.0) */ canReplay: boolean; /** null: nothing goes on behind it (0.59.0) */ behind: { spot: number; open: number; pnl: number } | null;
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
  presets: Preset[]; onPresets: (p: Preset[]) => void; /** tools and templates from a file, or as a file or a link (0.48.1) */ onImportTools: (f: File) => void; onExportTools: (how: 'file' | 'link') => void;
  // Long/Short patch (0.12.0)
  risk: RiskPrefs; onRisk: (r: Partial<RiskPrefs>) => void; picked: { type: 'CE' | 'PE'; K: number } | null;
  /** "Trade this patch": fill the paper order ticket from a patch (0.13.0). */
  /** patches on real prices count with this money (0.58.0) */ onPurse?: (k: 'paper' | 'own') => void;
  onTradePatch: (d: Drawing, r: PatchPlan, /** which sides go into the order ticket (0.40.0) */ with_: { tp: boolean; sl: boolean }) => void;
  /** Orders can be sent from this device; something about a trade was changed on the chart (0.35.0). */
  canTrade: boolean; onTraded?: () => void; /** Google is asked where the market stands; it goes on in a moment (0.66.0) */ starting?: boolean;
  /** New Long and Short patches plan futures, because the order ticket stands on FUT. */
  futures?: boolean;
  /** A line at the bottom of the screen, with something to undo it (0.31.0). */
  onNote?: (text: string, act?: { label: string; run: () => void }) => void;
}
type IndRow = { id: string; y: number };
export interface SavedLayouts { list: { id: string; name: string }[]; now: string | null; changed: boolean; open: (id: string) => void; save: (name: string, id?: string) => void; remove: (id: string) => void; dockLeft: boolean; onDockLeft: (left: boolean) => void }
/** Favourites until the user picks their own: the bar of the owner's TradingView, in its order, and the zone templates (0.31.0). */
export const FULL_FAVS = [...(['fib', 'short', 'long', 'rect', 'trend', 'fibext', 'gann', 'vline', 'hline', 'path', 'circle', 'frvp', 'text', 'hray'] as ToolKind[]).map(favTool), favPreset('p-fvg'), favPreset('p-ob'), favPreset('p-liq')];
const DEFAULT_FAVS = FULL_FAVS;
export const magnetModeOf = (c: SettingsV2['chart']): MagnetMode => c.magnetMode ?? (c.magnet ? 'strong' : 'off');

/** Timer on: the market closes at the end of a session and a countdown runs. Off: the next session opens by itself. */
const TimerSwitch = ({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) => (
  <button className={'timer-switch' + (on ? ' on' : '')} role="switch" aria-checked={on} onClick={() => onChange(!on)} title={on ? 'The market waits for the countdown. Off: the next session opens by itself' : 'The next session opens by itself. On: the market is closed until the countdown ends'}>Timer <i aria-hidden="true" /><b>{on ? 'On' : 'Off'}</b></button>);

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
  // Footprint needs who bought and who sold at each price: SIM has it, a competition since 0.36.0. X-ray needs the simulator's own bots.
  const flow = p.src.hasFlow, bots = !p.multi;
  const viewOf = (i: 0 | 1, c = p.chart) => (i === 0 ? { tf: c.tf, type: (flow || c.type !== 'flow' ? c.type : 'candle') as ChartType } : { tf: c.tf2 ?? 240, type: (flow || c.type2 !== 'flow' ? c.type2 ?? 'candle' : 'candle') as ChartType });
  const tfList = toolbarTfs(p.chart.tfs), setTf = (t: TF) => p.onChart(act === 1 ? { tf2: t } : { tf: t });
  const viewOfRef = useRef(viewOf); viewOfRef.current = viewOf;
  useEffect(() => { ask.draw = () => { for (const c of charts.current) c?.requestDraw(); }; return () => { ask.draw = null; }; }, []);
  const onActive = useRef(p.onActive); onActive.current = p.onActive; useEffect(() => { onActive.current?.(act); }, [act]);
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
  // 0.27.0: the toolbar gets denser when its buttons do not fit (the side panel's width and the list of timeframes are the user's choice),
  // so it stays on one row as long as it can. Steps: no "Replay" word, "+1m" and tighter buttons, Play as an icon. After that it has two rows
  // in every state: room is kept for the buttons that only a paused market shows, so the chart keeps its height. 0.32.0: measured, not guessed.
  const toolsRef = useRef<HTMLDivElement | null>(null), more = !p.replay.src && !p.multi && !p.follow && p.playing;
  useLayoutEffect(() => {
    const el = toolsRef.current; if (!el) return;
    const fit = () => {
      const a = el.querySelector<HTMLElement>('.ct-chart'), z = el.querySelector<HTMLElement>('.ct-sim'), w = el.clientWidth - 18; if (!a || !z) return;
      for (const d of ['0', '1', '2', '3']) { el.dataset.dense = d; if (a.scrollWidth + z.scrollWidth + 4 + (more ? (d < '2' ? 88 : 66) : 0) <= w) return; } el.dataset.dense = 'rows';
    };
    fit(); let last = el.clientWidth; const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (el.clientWidth !== last) { last = el.clientWidth; fit(); } }) : null; ro?.observe(el); void document.fonts?.ready.then(fit);
    const letters = () => { fit(); for (const c of charts.current) c?.requestDraw(); }; document.fonts?.addEventListener?.('loadingdone', letters);      // the page does not wait for its fonts (0.66.0): the toolbar and the charts take them when they are there
    return () => { ro?.disconnect(); document.fonts?.removeEventListener?.('loadingdone', letters); };
  }, [more, !!p.starting, String(p.chart.tfs ?? ''), viewOf(act).tf, !!p.replay.src, !!p.multi, !!p.follow, p.playing]);
  const textChart = useRef<0 | 1>(0);
  const allCharts = () => charts.current.filter((c): c is Chart => !!c);
  // the patch's market: the sim option model, refreshed every tick (balance, IV, expiries)
  const mkt = useMemo<PatchMarket>(() => p.src.patchMarket(), [p.src, p.tickKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const mktRef = useRef(mkt); mktRef.current = mkt;
  // the mini monitor: every IN patch (or one on an open position) with live ₹ and where NIFTY is between SL and TP
  const monitorRows = useMemo<MonitorRow[]>(() => {
    const m = mkt, positions = allOf(p.src), m1 = p.src.mk.bars(1) as { bars: { g: number; h: number; l: number }[]; n: number };
    const out: MonitorRow[] = [];
    for (const d of p.ds.list()) {
      if (!d.patch || d.patch.closed) continue;
      const geo = geoOf(d.kind as 'long' | 'short', d.pts), r = planPatch(geo, d.patch, m, p.risk), linked = r.mode === 'POSITION';
      if (!d.patch.inTrade && !linked) continue;
      const at = sinceFill(geo, d.patch), pr = patchProgress(at, barsBetween(m1.bars, m1.n, at.g0, Math.min(at.g1, m.now + 1)), linked, m.now < geo.g1 ? m.spot : null, !!d.patch.pos && !d.patch.closed);
      let pnl: number | null = null;
      if (linked) {
        const ps = positions.find(x => x.key === d.patch!.pos?.key) ?? positions.find(x => x.type === r.c.type && (r.c.type === 'FUT' || (x.K === r.c.K && x.exp === r.c.exp)) && (x.qty > 0) === (r.c.side === 'buy'));
        if (ps) pnl = Math.round((r.c.type === 'FUT' ? ps.pnl : openPnl(ps, p.risk.charges)) * 100) / 100;
      } else if (pr.started) pnl = pnlAt(r, r.c.type === 'FUT' ? m.spot : m.prem(r.c, m.spot, m.now), p.risk.charges, m.rates);
      out.push({ id: d.id, pid: d.patch.pid, side: geo.side, contract: contractText(r.c, m.name).replace(' · Buy', '').replace(' · Sell', ' sell'), lots: r.lots,
        pending: !pr.started, away: Math.abs(m.spot - geo.en), decided: pr.decided, favPct: pr.favPct, advPct: pr.advPct, nowPct: pr.nowPct,
        pnl, risk: p.risk.charges ? r.riskNet : r.grossRisk, warn: !r.rrOk, rr: r.rr, ...(d.patch.pos && !isOwn(d.patch.pos.key) && !positions.find(x => x.key === d.patch!.pos!.key)?.sl ? { noSl: true } : {}) });
    }
    return out;
  }, [mkt, p.dsVersion, p.risk]); // eslint-disable-line react-hooks/exhaustive-deps

  // a trade was closed while its patch was open: the patch goes with it (0.35.0)
  const wasOpen = useRef<string | null>(null);
  useEffect(() => { const id = p.selected.length === 1 ? p.selected[0] : null, d = id ? p.ds.items[id] : null; if (id && d?.patch?.closed && wasOpen.current === id) { wasOpen.current = null; p.onSelect([]); } else wasOpen.current = id && d?.patch?.pos && !d.patch.closed ? id : null; }, [p.dsVersion, p.selected]); // eslint-disable-line react-hooks/exhaustive-deps

  type TextReq = { anchor: Anchor } | { id: string } | { label: string } | { group: string[] };
  const [textReq, setTextReq] = useState<TextReq | null>(null);
  const [levelsFor, setLevelsFor] = useState<string | null>(null);
  const [settingsFor, setSettingsFor] = useState<{ id: string; tab: SettingsTab } | null>(null);
  const [tplOpen, setTplOpen] = useState(false);
  // indicators (0.32.0): the same list on both charts; each one can be limited to some timeframes
  const inds = useMemo(() => readIndicators(p.chart.indicators), [p.chart.indicators]), [indWin, setIndWin] = useState(false), [indFor, setIndFor] = useState<string | null>(null), [rows, setRows] = useState<[IndRow[], IndRow[]]>([[], []]), putInds = (l: Indicator[]) => p.onChart({ indicators: l });
  /** From the buttons at the names: removing one can be taken back. */
  const changeInds = (l: Indicator[]) => { const gone = inds.filter(x => !l.some(y => y.id === x.id)), at = inds.findIndex(x => x === gone[0]); putInds(l); if (gone.length === 1) p.onNote?.(`${titleOf(gone[0])} removed.`, { label: 'Undo', run: () => { const now = readIndicators(cbs.current.chart.indicators); cbs.current.onChart({ indicators: [...now.slice(0, at), gone[0], ...now.slice(at)] }); } }); };
  const [activePreset, setActivePreset] = useState<string | null>(null);
  /** The default look of one drawing's tool (0.48.1): is there one of the user's own; save this look as it; give it to the drawing. */
  const defaultOf = (id: string) => { const d = p.ds.items[id], all = p.chart.toolDefaults ?? {}, patch = isPatch(d.kind); return { own: !!all[d.kind], onDefault: () => { p.onChart({ toolDefaults: { ...all, [d.kind]: defaultFrom(patch ? { ...d, opt: colsOf(d) } : d) } }); if (patch) p.ds.update(id, { opt: undefined }, false); }, onUseDefault: () => p.ds.update(id, patch ? { opt: undefined } : defaultPatch(d.kind, all[d.kind])) }; };
  /** The two colours a patch shows (Chart.ts patchCols). */
  const colsOf = (d: Drawing) => { const own = p.chart.toolDefaults?.[d.kind]?.opt; return { tp: String(d.opt?.tp ?? own?.tp ?? TP_COL), sl: String(d.opt?.sl ?? own?.sl ?? SL_COL) }; };
  const favorites = p.chart.favorites ?? DEFAULT_FAVS, favBar = p.chart.favBar !== false, favPos = p.chart.favPos ?? { x: 0.9, y: 0 };
  // starring a tool or template shows the floating favourites bar again (even after it was closed with ×)
  const setFavs = (f: string[]) => p.onChart({ favorites: f, ...(f.length > favorites.length ? { favBar: true } : {}) });
  // 0.31.0: each group of the rail shows the tool used last; "Measure" and "Zoom in" wait for one drag or two clicks; "Lock all"
  const [aid, setAid] = useState<'measure' | 'zoom' | null>(null), [canOut, setCanOut] = useState(false);
  const lastTools = p.chart.lastTools ?? {}, remember = (k: ToolKind) => { const g = groupOf(k); if (g !== 'icons' && lastTools[g] !== k) p.onChart({ lastTools: { ...lastTools, [g]: k } }); };
  const startAid = (a: 'measure' | 'zoom' | null) => { if (a && p.tool) p.onTool(null); setAid(a); for (const c of allCharts()) c.setAid(a); };
  lockAll.on = p.chart.lockAll === true;
  const pickTool = (k: ToolKind) => { for (const c of allCharts()) { c.oneShot = null; if (c.aid) c.setAid(null); } setAid(null); setActivePreset(null); remember(k); p.onTool(k); };
  /** An icon from the list: the next click puts it on the chart. */
  const pickIcon = (icon: string) => { pickTool('icon'); for (const c of allCharts()) { c.setTool('icon'); const s = p.chart.toolDefaults?.icon?.style; c.oneShot = { style: { ...p.drawStyle, textSize: 26, ...s }, text: icon }; } };
  const planAt = (kind: 'long' | 'short', price: number) => {
    const c = charts.current[0]; if (!c?.patchFactory) return; const now = new Date().toISOString(), id = newId(), g = mktRef.current.now;
    p.ds.add({ id, kind, ...c.patchFactory(kind, { g, p: price }), style: { ...p.drawStyle }, folder: null, hidden: false, locked: false, tfs: null, tf0: viewOf(act).tf, created: now, updated: now }); p.onSelect([id]);
  };
  const removeAll = () => {
    const ids = p.ds.list().filter(d => !isLocked(d, p.ds.folders)).map(d => d.id); if (!ids.length) return;
    p.ds.remove(ids); p.onSelect([]); p.onNote?.(`${ids.length} drawing${ids.length === 1 ? '' : 's'} removed.`, { label: 'Undo', run: () => p.ds.undo() });
  };
  const pickToolRef = useRef(pickTool); pickToolRef.current = pickTool; const startAidRef = useRef(startAid); startAidRef.current = startAid; const removeAllRef = useRef(removeAll); removeAllRef.current = removeAll;
  const pickPreset = (pr: Preset) => {
    const cs = allCharts(); if (!cs.length) return;
    const { style, ...rest } = presetPatch(pr);
    for (const c of cs) { if (c.tool !== pr.kind) c.setTool(pr.kind); c.oneShot = { style: style ?? { ...pr.style }, ...rest }; }
    setActivePreset(pr.id); p.onTool(pr.kind);
  };
  useEffect(() => { if (!p.tool) setActivePreset(null); }, [p.tool]);
  const tradesNow = (): Trades => ({ src: cbs.current.src, ds: cbs.current.ds, m: mktRef.current, risk: cbs.current.risk, can: cbs.current.canTrade, tf: cbs.current.chart.tf }), redrawAll = () => { for (const c of allCharts()) c.requestDraw(); cbs.current.onTraded?.(); };
  const makeChart = (el: HTMLElement, i: 0 | 1) => {
    const c = new Chart(el, p.feed, p.pal, {
      onContext: info => cbs.current.onContext(info),
      onCross: at => { const other = charts.current[i === 0 ? 1 : 0]; if (other) other.setExternalCross(at); },
      onDrawingSettings: (id, tab) => { cbs.current.onSelect([id]); setSettingsFor({ id, tab }); },
      onDrawingSelect: ids => cbs.current.onSelect(ids),
      onToolDone: () => cbs.current.onTool(null),
      onAidDone: () => { setAid(null); for (const x of charts.current) if (x && x.aid) x.setAid(null); setCanOut(charts.current.some(x => !!x?.canZoomOut)); },
      onIndRows: r => setRows(x => (i === 0 ? [r, x[1]] : [x[0], r])), onIndicator: id => setIndFor(id), onData: d => { if (actRef.current === i) sayChart(d); }, wantsData: isRead,
      onPaneHeight: (id, h) => cbs.current.onChart({ indicators: readIndicators(cbs.current.chart.indicators).map(x => (x.id === id ? { ...x, h } : x)) }),
      onAway: on => setAway(a => (a[i] === on ? a : i === 0 ? [on, a[1]] : [a[0], on])),
      onClone: ids => putCopies(ids.map(id => cbs.current.ds.items[id]).filter(Boolean), 0, viewOfRef.current(i).tf),
      onTextRequest: r => { textChart.current = i; setTextReq(r); },
      sessionSeconds: () => cbs.current.src.sessionSeconds(),
      snapLevels: () => allOf(cbs.current.src).filter(x => x.qty && x.spotIn != null).map(x => x.spotIn as number),
      // open trades and waiting futures orders with their lines and buttons (one truth: the account; 0.35.0)
      trades: () => tradeMarks(tradesNow()), onTrade: a => { void tradeAct(tradesNow(), a, (text, bad) => { cbs.current.onNote?.(text); void bad; }, redrawAll); }, onTradeNote: text => cbs.current.onNote?.(text), onDropped: () => cbs.current.onTraded?.()
    });
    const P = cbs.current;
    c.set({ ...viewOf(i, P.chart), look: lookOf(P.chart.look), inds: readIndicators(P.chart.indicators), vol: P.chart.volume, vwap: P.chart.vwap, xray: P.chart.xray && !P.multi, heat: !!P.chart.heat && P.src.hasFlow, magnet: P.chart.magnet, magnetMode: magnetModeOf(P.chart) });
    c.style = P.drawStyle; c.toolDefaults = P.chart.toolDefaults ?? {}; c.stay = P.chart.stayDraw === true; c.showDrawings = P.chart.drawings !== false; c.setDrawings(P.ds); c.select(P.selected); if (P.tool) c.setTool(P.tool);
    c.patchFactory = (kind, at) => {
      const P = cbs.current, m = mktRef.current, pk = P.picked, want = kind === 'long' ? 'CE' : 'PE';
      const patch = { pid: nextPid(P.ds.every().map(x => x.patch?.pid)),
        contract: P.futures ? futuresContract(kind) : pk && pk.type === want ? { type: pk.type, K: pk.K, exp: m.expiryFor(at.g), side: 'buy' as const } : null, lots: null, inTrade: false };
      const pts = newPatchPoints(kind, at, P.risk.rr, m.day, m.stop, m.dayLen, m.most);
      const tp = tpForRupeeRR(geoOf(kind, pts), patch, m, P.risk); if (tp != null) pts[1].p = tp;          // RR in ₹, like the panel shows it
      return { pts, patch };
    };
    c.patchView = (d): PatchView | null => {
      if (!d.patch) return null;
      const m = mktRef.current, geo = geoOf(d.kind as 'long' | 'short', d.pts), r = planPatch(geo, d.patch, m, cbs.current.risk);
      const w = (g: number) => whenText(m, g, geo.g0);
      const at = (late: boolean, t: number) => (late ? w(geo.g1) : w(geo.g0 + t));
      const avg = (late: boolean, t: number) => (late ? 'after the patch' : w(geo.g0 + t)), fut = r.c.type === 'FUT';
      const pos = d.patch.closed ? null : d.patch.pos, x = pos ? cbs.current.src.positionsDetailed().find(q => q.key === pos.key && (!q.n || !pos.n || q.n === pos.n)) : null, why = x ? whyNot(tradesNow()) : '', sides = x ? liveSides(x) : null;
      return {
        ...(x && sides ? { live: { key: x.key, ...sides, can: !why, why } } : {}), slLock: !!sides?.sl && r.slNet > 0,
        pid: d.patch.pid, inTrade: d.patch.inTrade || r.mode === 'POSITION', warn: !r.rrOk, isDefault: r.isDefault, linked: r.mode === 'POSITION', closed: !!d.patch.closed,
        result: (() => { const x = d.patch.closed ? d.patch.pos?.res : null; if (!x) return null; const v = x[0] - (cbs.current.risk.charges ? x[1] : 0); return { text: signedMoney(v, m), up: v >= 0 }; })(),
        tpL1: `TP ${ptsText(geo.tp)} · ${ptsText(r.a)} pts`, tpL2: `${signedMoney(r.tpNet, m)}${fut ? '' : ` · ${at(r.tpLate, r.tpT)}`}`, tpPos: r.tpNet >= 0,
        slL1: `SL ${ptsText(geo.sl)} · ${ptsText(r.b)} pts`, slL2: `${signedMoney(r.slNet, m)}${fut ? '' : ` · ${at(r.slLate, r.slT)}`}`, slPos: r.slNet >= 0,
        chip: `${d.patch.pid} · ${fut ? `${m.fx ? '' : 'FUT '}${geo.side === 'long' ? 'long' : 'short'}` : `${r.c.K.toLocaleString('en-IN')} ${r.c.type}${r.c.side === 'sell' ? ' sell' : ''}`} ×${r.lots} lots · RR ${Number.isFinite(r.rr) ? r.rr.toFixed(2) : '∞'}`, chipMode: r.mode,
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
    const c = makeChart(host.current!, 0), feed = p.feed, inReplay = !!p.replay.src; charts.current[0] = c; setAway([false, false]); placeView(c, 0, inReplay);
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
  useEffect(() => { for (const c of allCharts()) c.setPick(p.replay.state === 'pick' ? g => startRef.current(g) : null, p.replay.src ? 'Crop here' : undefined); if (p.replay.state === 'pick' && p.tool) p.onTool(null); }, [p.replay.state, p.feed, p.ds, two]); // eslint-disable-line react-hooks/exhaustive-deps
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
    const P = cbs.current, copies = cloneDrawings(items, shift, P.ds.every().map(d => d.patch?.pid), undefined, { folders: P.ds.folders, tf });
    copies.forEach((c, i) => P.ds.add(c, i === 0)); const ids = copies.map(c => c.id); P.onSelect(ids); return ids;
  };
  const paste = (items: Drawing[]) => { const tf = viewOfRef.current(actRef.current).tf; putCopies(items, pasteShift(tf), tf); };
  const pasteRef = useRef(paste); pasteRef.current = paste;
  const copyIds = (ids: string[]) => { clip = ids.map(id => cbs.current.ds.items[id]).filter(Boolean).map(d => JSON.parse(JSON.stringify(d))); };
  const cloneSelected = () => paste(p.selected.map(id => p.ds.items[id]).filter(Boolean));
  const editText = (id: string) => setTextReq(['text', 'note', 'callout'].includes(p.ds.items[id]?.kind) ? { id } : { label: id });
  chartActions.current = { clone: ids => paste(ids.map(id => p.ds.items[id]).filter(Boolean)), copy: copyIds, paste: () => { if (clip?.length) paste(clip); }, canPaste: () => !!clip?.length, settings: (id, tab) => setSettingsFor({ id, tab }), editText, removeAll, planAt, lockCursor: g => { for (const c of allCharts()) { c.lockG = g; c.requestDraw(); } }, locked: () => charts.current[0]?.lockG != null };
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
      if (R.src && e.shiftKey && plain && e.key === 'ArrowUp') { e.preventDefault(); if (R.state === 'pick') R.cancelPick(); else R.pickAgain(); return; }
      if (R.state === 'on' && e.shiftKey && plain && /^Arrow(Right|Left|Down)$/.test(e.key)) { e.preventDefault(); if (e.key === 'ArrowRight') R.step(); else if (e.key === 'ArrowLeft') R.back(); else R.playPause(); return; }
      if (plain && !e.shiftKey && (/^[0-9]$/.test(e.key) || (/^[dwm]$/i.test(e.key) && !P.tool))) { e.preventDefault(); setIvText(e.key.toUpperCase()); resetIv(); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'c' || e.key === 'C') && P.selected.length && !window.getSelection()?.toString()) {
        e.preventDefault(); copyIds(P.selected); return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'v' || e.key === 'V') && clip && clip.length) { e.preventDefault(); pasteRef.current(clip); return; }
      if (e.key === 'Enter' && plain && allCharts().map(x => x.finishPath()).some(Boolean)) { e.preventDefault(); return; }      // Enter ends a path
      if (e.key === 'Escape') { let cancelled = false; for (const x of allCharts()) if (x.cancelDrawing() || x.cancelQuick()) cancelled = true; if (cancelled) return; if (allCharts().some(x => x.aid)) { setAid(null); for (const x of allCharts()) x.setAid(null); return; } if (P.tool) P.onTool(null); else if (P.selected.length) { for (const x of allCharts()) x.select(null); P.onSelect([]); } return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && P.selected.length) { e.preventDefault(); deleteSelectedRef.current(); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) P.ds.redo(); else P.ds.undo(); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); P.ds.redo(); return; }
      const id = actionOf(comboOf(e), P.keys);
      if (id) {
        e.preventDefault();
        if (id.startsWith('tool:')) pickToolRef.current(id.slice(5) as ToolKind);
        else if (id === 'hide') P.onChart({ drawings: P.chart.drawings === false });
        else if (id === 'indicators') setIndWin(true);
        else if (id === 'alert') { const c = charts.current[actRef.current] ?? charts.current[0], at = c?.crossPrice(); if (at != null) P.onAlertAt?.(at); }
        else if (id === 'solo') { if ((P.chart.layout ?? 'one') !== 'one') setSolo(s => !s); }
        else if (id === 'magnet') { const m = ({ off: 'weak', weak: 'strong', strong: 'off' } as const)[magnetModeOf(P.chart)]; P.onChart({ magnetMode: m, magnet: m !== 'off' }); }
        else if (id === 'stay') P.onChart({ stayDraw: !P.chart.stayDraw });
        else if (id === 'lockall') P.onChart({ lockAll: !P.chart.lockAll });
        else if (id === 'measure') startAidRef.current('measure');
        else if (id === 'removeall') removeAllRef.current();
        else if (id === 'replay') P.replay.toggle();
        else P.onAction(id);
        return;
      }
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
    else {
      const now = new Date().toISOString(), id = newId();
      p.ds.add({ id, kind: 'text', pts: [r.anchor], text, style: { ...p.drawStyle }, folder: null, hidden: false, locked: false, tfs: null, tf0: viewOf(two ? textChart.current : 0).tf, created: now, updated: now });
      p.onSelect([id]);
    }
  };

  useEffect(() => { for (const c of allCharts()) c.setPalette(p.pal); }, [p.pal, p.zone, p.money]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const common = { look: lookOf(p.chart.look), inds, vol: p.chart.volume, vwap: p.chart.vwap, xray: p.chart.xray && bots, heat: !!p.chart.heat && flow, magnet: p.chart.magnet, magnetMode: magnetModeOf(p.chart) };
    charts.current[0]?.set({ ...viewOf(0), ...common });
    charts.current[1]?.set({ ...viewOf(1), ...common });
    for (const c of allCharts()) { c.toolDefaults = p.chart.toolDefaults ?? {}; c.stay = p.chart.stayDraw === true; }
  }, [p.chart, two]); // eslint-disable-line react-hooks/exhaustive-deps
  // On a phone the favourites bar lies at the top of the chart: the candles and the entry label stay below it (0.30.0).
  const topPad = narrow && favBar && p.replay.state !== 'pick' ? 38 : 0;
  useEffect(() => { charts.current[0]?.set({ topPad }); }, [topPad, p.feed, p.ds]);
  useEffect(() => { for (const c of allCharts()) c.requestDraw(); }, [p.tickKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => p.replay.src?.onFrame(() => { for (const c of charts.current) c?.requestDraw(); }), [p.replay.src]);      // a playing replay moves the chart with every picture; the rest of the screen follows ten times a second (0.34.0)

  /** 1D, 5D, 1M…: its timeframe, then its candles fill the width. */
  const showRange = (id: string) => { const r = RANGES.find(x => x.id === id)!, i = act; p.onChart(i === 1 ? { tf2: r.tf } : { tf: r.tf }); requestAnimationFrame(() => requestAnimationFrame(() => { const c = charts.current[i]; if (!c) return; if (c.st.tf !== r.tf) c.set({ tf: r.tf }); c.showRange(id); })); };

  const monRight = !(p.selected.length === 1 && p.ds.items[p.selected[0]]?.patch && (() => { const sp = p.chartRef.current?.drawingSpan(p.selected[0]); return !(sp && (sp.x0 + sp.x1) / 2 > 0.5); })());
  /** Back to the latest candle, on a chart that was scrolled away from it (0.29.0, TradingView's » button). */
  const toLast = (i: 0 | 1) => away[i] && <button className={'to-last' + (monRight && monitorRows.length ? ' mid' : '')} onClick={() => charts.current[i]?.goLive()} aria-label="Scroll to the latest candle" title={p.replay.src ? 'Scroll to the latest candle' : 'Scroll to the latest candle (Alt+R also resets the zoom)'}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 5l7 7-7 7M13 5l7 7-7 7" /></svg></button>;

  return (
    <section className={'chart-card' + (p.fullscreen ? ' fs' : '')} aria-label="Chart" ref={el => { p.cardRef.current = el; }} style={p.height ? { height: p.height } : undefined}>
      <div className={'chart-tools' + (p.replay.src || p.multi?.past ? ' in-rp' : '')} ref={toolsRef}>
        <div className="ct-chart" ref={ctChartRef}>
        <div className="seg" role="group" aria-label="Timeframe">
          {(tfList.includes(viewOf(act).tf) ? tfList : sortTfs([...tfList, viewOf(act).tf])).map(t => <button key={String(t)} className={viewOf(act).tf === t ? 'on' : ''} aria-pressed={viewOf(act).tf === t} onClick={() => setTf(t)}>{tfName(t)}</button>)}
          <TfMenu value={viewOf(act).tf} list={tfList} onPick={setTf} onList={l => p.onChart({ tfs: l })} />
        </div>
        <TypeMenu flow={flow} value={viewOf(act).type} onPick={t => p.onChart(act === 1 ? { type2: t } : { type: t })} />
        <button className={'tb ind-btn' + (inds.length || p.chart.vwap || p.chart.volume ? ' on' : '')} aria-haspopup="dialog" onClick={() => setIndWin(true)} title="Indicators: averages, levels, volume profile, RSI, MACD…">{FX_ICON}<span>Indicators</span></button>
        {p.canReplay && <button className={'tb rp-btn' + (p.replay.state !== 'off' ? ' on' : '')} aria-pressed={p.replay.state !== 'off'} onClick={p.replay.toggle} aria-label="Bar Replay"
          title={p.replay.state !== 'off' ? 'Bar Replay is on: click to go back to the live market' : p.multi?.past ? 'Bar Replay: choose any candle of these years and trade from there with practice money' : p.multi?.real ? 'Bar Replay: go back to any past candle of the last year and let it form again. To look and to plan, without an account' : 'Bar Replay: go back to any past candle and play the market from there, with its own practice account'}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M11 5v14L2.5 12zM20.5 5v14L12 12z" /></svg><span className="rp-lbl">Replay</span>
        </button>}
        </div>
        <div className="ct-sim">
        {p.replay.src ? null : p.multi?.past ? (
          <div className="sim-ctl go-test" role="group" aria-label="Backtest">{p.replay.state !== 'pick' && <button className="btn primary" onClick={p.replay.toggle} title="Choose the candle to start from. What came after it is hidden then">Start a backtest</button>}</div>
        ) : p.multi ? (
          <div className="sim-ctl" role="group" aria-label={p.multi.real ? 'Real market' : 'Multiplayer market'}>
            <span className={'run-state ' + (p.multi.state === 'live' ? 'live' : 'closed') + (p.multi.real ? ' real' : ' multi')} role="status" aria-label={(p.multi.real ? 'Real market ' : 'Multiplayer ') + p.multi.text}>
              <i aria-hidden="true" />{p.multi.real ? 'REAL' : 'MULTI'} {p.multi.state === 'live' ? <>LIVE <SimClock src={p.src} />{p.multi.extra && <b className="x-speed">{p.multi.extra}</b>}</> : p.multi.text}
            </span>
          </div>
        ) : p.follow ? (
          <div className="sim-ctl" role="group" aria-label="Market on another device">
            <FollowState src={p.src} follow={p.follow} closed={p.session.market === 'closed'} />
          </div>
        ) : (
        <div className="sim-ctl" role="group" aria-label="Simulator controls">
          <RunState src={p.src} playing={p.playing} closed={p.session.market === 'closed'} starting={p.starting} />
          <button className={'btn ' + (p.playing ? '' : 'primary')} onClick={p.onPlay} aria-label={p.playing ? 'Pause the simulation' : 'Play the simulation'}>
            <span aria-hidden="true">{p.playing ? '❚❚' : '▶'}</span><span className="lbl"> {p.playing ? 'Pause' : 'Play'}</span>
          </button>
          <select aria-label="Simulation speed" title="Simulation speed (1x = real time)" value={p.speed} onChange={e => p.onSpeed(+e.target.value)}>
            {SPEEDS.map(s => <option key={s} value={s}>{s === 1 ? '1x' : speedLabel(s)}</option>)}
          </select>
          {!narrow && <button className={'icon-btn' + (p.timer ? ' on' : '')} onClick={() => p.onTimer(!p.timer)} aria-pressed={p.timer} aria-label="Timer between sessions" title={p.timer ? 'Timer between sessions: ON. After the close the market waits and a countdown runs. Click to turn it off' : 'Timer between sessions: OFF. After the close the next session opens by itself, the market runs until you pause it. Click to turn it on'}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5" /><path d="M12 9.5v4l2.5 2M9.5 3h5" />{!p.timer && <path d="M4 4l16 17" />}</svg>
          </button>}
          {!p.playing && !p.starting && <button className="btn" onClick={p.onStep} title="Advance one minute (opens the next session when the market is closed)" aria-label="Advance one minute">+1<span className="u-long"> min</span><span className="u-short">m</span></button>}
        </div>)}
        <div className="view-ctl" role="group" aria-label="Layout">
          <LayoutMenu layout={layout} solo={alone} onSolo={() => setSolo(s => !s)} onLayout={l => { p.onChart({ layout: l }); setSolo(false); if (l === 'one') setActive(0); }} saved={p.saved} narrow={narrow} onSettings={p.onChartSettings} />
          {!narrow && <button className="icon-btn" onClick={p.onChartSettings} aria-label="Chart settings" title="Chart settings: candles, scales, colours, templates">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M7.5 4h9l4.5 8-4.5 8h-9L3 12zM12 9a3 3 0 100 6 3 3 0 000-6z" /></svg>
          </button>}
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
          favorites={favorites} onFavorites={setFavs} stay={p.chart.stayDraw === true} onStay={on => p.onChart({ stayDraw: on })}
          last={lastTools} onIcon={pickIcon} aid={aid} onAid={startAid} canZoomOut={canOut} onZoomOut={() => { const c = charts.current[act] ?? charts.current[0]; c?.zoomOut(); setCanOut(allCharts().some(x => x.canZoomOut)); }}
          lockAll={p.chart.lockAll === true} onLockAll={on => p.onChart({ lockAll: on })} onRemoveAll={removeAll} />
        {tplOpen && <TemplatesPanel presets={p.presets} onPresets={p.onPresets} favorites={favorites} onFavorites={setFavs}
          favBar={favBar} onFavBar={on => p.onChart({ favBar: on })} onPickTool={k => { pickTool(k); setTplOpen(false); }} onPickPreset={pr => { pickPreset(pr); setTplOpen(false); }} onImport={p.onImportTools} onExport={p.onExportTools} onFull={() => setFavs([...FULL_FAVS, ...favorites.filter(f => !FULL_FAVS.includes(f))])} onClose={() => setTplOpen(false)} />}
        {favBar && p.replay.state !== 'pick' && <FavoritesBar favorites={favorites} presets={p.presets} tool={p.tool} activePreset={activePreset} onPickTool={k => (p.tool === k && !activePreset ? p.onTool(null) : pickTool(k))}
          onPickPreset={pr => (activePreset === pr.id ? p.onTool(null) : pickPreset(pr))} pos={favPos} onPos={pos => p.onChart({ favPos: pos })} onHide={() => p.onChart({ favBar: false })} pinned={narrow} />}
        <div className={'chart-hosts ' + (alone ? 'one solo' + act : shape)} ref={hostsRef}
          style={!two || alone ? undefined : narrow ? { gridTemplateRows: 'minmax(0, 1fr) 6px minmax(0, 1fr)' }
            : shape === 'side' ? { gridTemplateColumns: `minmax(0, ${split}fr) 8px minmax(0, ${1 - split}fr)` } : { gridTemplateRows: `minmax(0, ${split}fr) 8px minmax(0, ${1 - split}fr)` }}>
          <div className={'chart-host' + (two && act === 0 ? ' active' : '')} onPointerDownCapture={() => { if (two) setActive(0); }}><div className="chart-canvas" ref={host} /><IndRows rows={rows[0]} inds={inds} onChange={changeInds} onSettings={setIndFor} />{toLast(0)}</div>
          {two && narrow && !alone && <div aria-hidden="true" />}
          {two && !narrow && !alone && (() => {
            const total = (shape === 'side' ? hostsRef.current?.clientWidth : hostsRef.current?.clientHeight) || 1000, px = Math.round(split * (total - 8));
            const toRatio = (v: number) => Math.round(Math.max(0.2, Math.min(0.8, v / Math.max(1, total - 8))) * 1000) / 1000;
            return <Splitter orientation={shape === 'side' ? 'vertical' : 'horizontal'} value={px} min={Math.round(0.2 * (total - 8))} max={Math.round(0.8 * (total - 8))} dir={1}
              label="Size of the two charts" onChange={v => setLiveSplit(toRatio(v))} onCommit={v => { setLiveSplit(null); p.onChart({ split: toRatio(v) }); }}
              onReset={() => { setLiveSplit(null); p.onChart({ split: 0.5 }); }} />;
          })()}
          {two && <div className={'chart-host' + (act === 1 ? ' active' : '')} onPointerDownCapture={() => setActive(1)}><div className="chart-canvas" ref={host2} /><IndRows rows={rows[1]} inds={inds} onChange={changeInds} onSettings={setIndFor} />{toLast(1)}</div>}
        </div>
        {(p.chart.ranges === false || narrow || p.replay.state !== 'off') && <ZoneMenu corner at={p.src.mk.utc(p.src.mk.S.cursor)} onPick={p.onZone} />}
        {alone && <button className="solo-chip" onClick={() => setSolo(false)} title="Alt+Enter">Show both charts</button>}
        <MiniMonitor rows={monitorRows} open={p.chart.monitor !== false} onOpen={o => p.onChart({ monitor: o })} onPick={id => p.onSelect([id])} selected={p.selected.length === 1 ? p.selected[0] : null}
          side={monRight ? 'right' : 'left'} />
        {p.selected.length === 1 && p.ds.items[p.selected[0]]?.patch && (
          <PatchPanel d={p.ds.items[p.selected[0]]} ds={p.ds} m={mkt} risk={p.risk} onRisk={p.onRisk} onPurse={p.onPurse}
            look={{ presets: p.presets, onPresets: p.onPresets, favorites, onStar: f => setFavs(favorites.includes(f) ? favorites.filter(x => x !== f) : [...favorites, f]), onNote: t => p.onNote?.(t), ...defaultOf(p.selected[0]), cols: colsOf(p.ds.items[p.selected[0]]), onCols: opt => p.ds.update(p.selected[0], { opt }), onApply: pr => p.ds.update(p.selected[0], { opt: pr.opt ? { ...pr.opt } : undefined }) }}
            strikes={exp => p.src.strikes(exp, 12)} expiries={p.src.expiryList()} onClose={() => p.onSelect([])} onDelete={deleteSelected} onClone={cloneSelected}
            side={(() => { const sp = p.chartRef.current?.drawingSpan(p.selected[0]); return sp && (sp.x0 + sp.x1) / 2 > 0.5 ? 'left' : 'right'; })()}
            prefs={p.chart.patchPanel ?? {}} onPrefs={pp => p.onChart({ patchPanel: pp })}
            progress={(() => { const d = p.ds.items[p.selected[0]]; if (!d?.patch) return null; const plan = geoOf(d.kind as 'long' | 'short', d.pts), geo = sinceFill(plan, d.patch);
              const m1 = p.src.mk.bars(1) as { bars: { g: number; h: number; l: number }[]; n: number }, bars = barsBetween(m1.bars, m1.n, geo.g0, geo.g1);
              if (!bars.length) return null; const last = m1.bars[m1.n - 1];
              return patchProgress(geo, bars, planPatch(plan, d.patch, mkt, p.risk).mode === 'POSITION', last && last.g < geo.g1 ? mkt.spot : null, !!d.patch.pos && !d.patch.closed); })()}
            trade={(() => { const d = p.ds.items[p.selected[0]], pos = d?.patch?.pos; if (!pos || d.patch!.closed) return null; const x = p.src.positionsDetailed().find(q => q.key === pos.key && (!q.n || !pos.n || q.n === pos.n)); return x ? { t: tradesNow(), x, onSay: (text: string) => { if (text) p.onNote?.(text); }, onChanged: redrawAll } : null; })()}
            onTrade={w => { const d = p.ds.items[p.selected[0]]; if (!d?.patch) return; const r = planPatch({ ...geoOf(d.kind as 'long' | 'short', d.pts), g0: mkt.now, en: mkt.spot }, d.patch, mkt, p.risk); p.onTradePatch(d, r, w); }} />
        )}
        {p.selected.length > 0 && p.ds.items[p.selected[p.selected.length - 1]] && !(p.selected.length === 1 && p.ds.items[p.selected[0]]?.patch) && (
          <SelectionBar alerts={!p.replay.src} pos={p.chart.selPos ?? { x: 0.5, y: 1 }} onPos={pos => p.onChart({ selPos: pos })} pinned={narrow} ds={p.ds} ids={p.selected.filter(id => p.ds.items[id])} version={p.dsVersion} onStyle={p.onDrawStyle} onDelete={deleteSelected} onClone={cloneSelected} onClose={() => p.onSelect([])}
            onEditText={() => editText(p.selected[p.selected.length - 1])}
            presets={p.presets} onPresets={p.onPresets} favorites={favorites} onFavorites={setFavs} onNote={t => p.onNote?.(t)} {...defaultOf(p.selected[p.selected.length - 1])} onGroup={() => setTextReq({ group: [...p.selected] })}
            onSettings={() => setSettingsFor({ id: p.selected[p.selected.length - 1], tab: 'style' })} onLevels={() => setLevelsFor(p.selected[p.selected.length - 1])} />
        )}
        {settingsFor && p.ds.items[settingsFor.id] && !p.ds.items[settingsFor.id].patch && (
          <DrawingSettings ds={p.ds} id={settingsFor.id} version={p.dsVersion} tab={settingsFor.tab} mk={p.src.mk}
            defaults={p.chart.toolDefaults ?? {}} onDefaults={t => p.onChart({ toolDefaults: t })} presets={p.presets} onPresets={p.onPresets} favorites={favorites} onFavorites={setFavs}
            onLevels={() => setLevelsFor(settingsFor.id)} onClose={() => setSettingsFor(null)} />
        )}
        {indWin && <IndicatorsWindow chart={p.chart} onChart={p.onChart} flow={flow} bots={bots} dry={!!p.src.chartFeed().dry?.()} onSettings={setIndFor} onClose={() => setIndWin(false)} />}
        {indFor && inds.some(x => x.id === indFor) && <IndicatorSettings key={indFor} ind={inds.find(x => x.id === indFor)!} chart={p.chart} onChart={p.onChart} onClose={() => setIndFor(null)} />}
        {levelsFor && p.ds.items[levelsFor] && <LevelsDialog d={p.ds.items[levelsFor]} onCancel={() => setLevelsFor(null)} onSave={patch => { p.ds.update(levelsFor, patch); setLevelsFor(null); }} />}
        {textReq && ('group' in textReq
          ? <TextDialog title={`Group ${textReq.group.length} drawings`} label="Folder name" initial="" onSave={saveText} onCancel={() => setTextReq(null)} />
          : 'label' in textReq
            ? <TextDialog title="Text on the drawing" label="Text" allowEmpty initial={p.ds.items[textReq.label]?.text ?? ''} onSave={saveText} onCancel={() => setTextReq(null)} />
            : <TextDialog initial={'id' in textReq ? (p.ds.items[textReq.id]?.text ?? '') : ''} onSave={saveText} onCancel={() => setTextReq(null)} />)}
        {ivText != null && (
          <div className="iv-box" role="status" aria-live="polite">
            Timeframe <b className="mono">{ivText}</b>
            <span className="muted">{parseInterval(ivText) != null ? 'Enter to apply · Esc to cancel' : 'Minutes (3, 5, 75), hours (1H), D, W, M'}</span>
          </div>)}
        {p.session.market === 'closed' && p.multi && !p.multi.real && !p.multi.past && !p.replay.src && (
          <div className="closed-chip" role="status"><b>{/^(MARKET )?CLOSED|^Starts/.test(p.multi.text) ? 'Market closed' : /^RECONN/.test(p.multi.text) ? 'No connection' : 'No trading now'}</b><span className="muted">{/^RECONN/.test(p.multi.text) ? 'trying again…' : opensWords(p.multi.text)}</span></div>
        )}
        {p.session.market === 'closed' && !p.multi && (
          <div className="closed-chip" role="status">
            <b>Market closed</b>
            <span className="muted">{p.session.nextOpen ? 'Next session ' + p.session.nextOpen : 'Next session'}
              {p.playing && p.session.reopensInMs != null ? ` · opens in ${Math.ceil(p.session.reopensInMs / 1000)} s` : p.playing || p.follow ? '' : ' · paused'}</span>
            {!p.follow && <TimerSwitch on={p.timer} onChange={p.onTimer} />}
            {!p.follow && <button className="btn primary" onClick={p.onOpenNow}>Open now</button>}
          </div>
        )}
      </div>
      {p.chart.ranges !== false && !narrow && p.replay.state === 'off' && (
        <div className="range-bar" role="toolbar" aria-label="How far back">
          {RANGES.map(r => <button key={r.id} data-r={r.id} title={r.title} onClick={() => showRange(r.id)}>{r.label}</button>)}
          <span className="db-sep v" /><button className="rb-go" onClick={p.onGoTo} aria-label="Go to date" title={`Go to date${keyText('goto') ? ` (${keyText('goto')})` : ''}`}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M9 15h6M12.5 12.5L15 15l-2.5 2.5" /></svg></button>
          <span className="spacer" />
          {lookOf(p.chart.look).quick && p.src.fx && !p.multi?.past && (() => { const q = p.src.quote({ type: 'FUT' }); return <>{([['buyce', 'Buy', q.ask, 'up'], ['buype', 'Sell', q.bid, 'down']] as const).map(([id, t, v, c]) => <button key={id} className={'rb-buy ' + c} title={`Fill the order ticket: ${t.toLowerCase()} ${p.src.def.name} at market${keyText(id) ? ` (${keyText(id)})` : ''}. You send it from the ticket.`} onClick={() => p.onAction(id)}>{t} <b className="mono">{v.toLocaleString('en-IN')}</b></button>)}</>; })()}
          {lookOf(p.chart.look).quick && !p.src.fx && !p.multi?.past && (() => { const ch = p.src.getOptionChain(0), r = ch.rows.find(x => x.K === ch.atm); if (!r) return null; return <>{([['buyce', 'CE', r.ce.ltp, 'up'], ['buype', 'PE', r.pe.ltp, 'down']] as const).map(([id, t, v, c]) => <button key={id} className={'rb-buy ' + c} title={p.multi?.real && !p.canTrade ? `Choose the ${ch.atm.toLocaleString('en-IN')} ${t}${keyText(id) ? ` (${keyText(id)})` : ''}: its bid, ask and Greeks, and the next patch plans with it. MAARG sends no order.` : `Fill the ${p.multi?.real ? 'paper ' : ''}order ticket: buy the ${ch.atm.toLocaleString('en-IN')} ${t}${keyText(id) ? ` (${keyText(id)})` : ''}. You send it from the ticket.`} onClick={() => p.onAction(id)}>{(!p.multi?.real || p.canTrade) && <span className="rb-w">{p.multi?.real ? 'Paper ' : 'Buy '}</span>}{ch.atm.toLocaleString('en-IN')} {t} <b className="mono">{v.toFixed(2)}</b></button>)}</>; })()}
          <span className="spacer" />
          {([['percent', '%', 'Percent scale: change since the first candle on the screen'], ['log', 'log', 'Logarithmic scale']] as const).map(([m, l, t]) => <button key={m} className={'rb-sc' + (lookOf(p.chart.look).scale === m ? ' on' : '')} aria-pressed={lookOf(p.chart.look).scale === m} title={t} onClick={() => p.onChart({ look: { ...p.chart.look, scale: lookOf(p.chart.look).scale === m ? 'linear' : m } })}>{l}</button>)}
          <button className="rb-auto" aria-label="Automatic price scale" title="Automatic price scale: all candles on the screen are in sight (double-click the price axis)" onClick={() => charts.current[act]?.autoScale()}>auto</button>
          <ZoneMenu at={p.src.mk.utc(p.src.mk.S.cursor)} onPick={p.onZone} />
        </div>)}
      {p.replay.state !== 'off' && <ReplayBar r={p.replay} tf={viewOf(act).tf} live={p.behind} narrow={narrow} marks={p.marks} />}
    </section>
  );
}

/** Every timeframe, with a star for the ones on the toolbar, and any other number of minutes (0.32.0). */
function TfMenu({ value, list, onPick, onList }: { value: TF; list: TF[]; onPick: (t: TF) => void; onList: (l: TF[]) => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null), [own, setOwn] = useState(''), btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLSpanElement>(null), typed = parseInterval(own);
  useEffect(() => {
    if (!at) return;
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null); }, k = (e: KeyboardEvent) => { if (e.key === 'Escape') setAt(null); };
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k); return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k); };
  }, [at]);
  return (<>
    <button ref={btn} className="tf-more" aria-haspopup="menu" aria-expanded={!!at} aria-label="More timeframes" title="More timeframes, and which ones the toolbar shows" onClick={() => { const r = btn.current!.getBoundingClientRect(); setOwn(''); setAt(at ? null : { x: Math.min(r.left, window.innerWidth - 230), y: r.bottom + 6 }); }}>▾</button>
    {at && <Front><span ref={box} className="db-menu tf-menu" role="menu" aria-label="Timeframes" style={{ left: at.x, top: at.y }}>
      <span className="tf-grid">{sortTfs([...OFFERED, ...list, value]).map(t => { const on = list.includes(t); return <span key={String(t)} className="lay-row"><button role="menuitemradio" aria-checked={t === value} className={t === value ? 'on' : ''} onClick={() => { onPick(t); setAt(null); }}>{tfName(t)}</button>
        <button className={'rm-star' + (on ? ' on' : '')} aria-pressed={on} disabled={on && list.length === 1} aria-label={`${on ? 'Take' : 'Put'} ${tfName(t)} ${on ? 'off' : 'on'} the toolbar`} title={on ? 'On the toolbar' : 'Put on the toolbar'} onClick={() => onList(on ? list.filter(x => x !== t) : sortTfs([...list, t]))}><svg width="13" height="13" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" /></svg></button></span>; })}</span>
      <form className="ind-save" onSubmit={e => { e.preventDefault(); if (typed == null) return; onPick(typed); if (!list.includes(typed)) onList(sortTfs([...list, typed])); setAt(null); }}><input value={own} onChange={e => setOwn(e.target.value)} placeholder="Other: 7, 90, 3h" aria-label="Another timeframe" aria-invalid={own !== '' && typed == null} maxLength={4} /><button className="btn small primary" disabled={typed == null}>Add</button></form>
      <small>Or type it on the chart: 3, then Enter.</small>
    </span></Front>}
  </>);
}

/** Candles, hollow candles, bars, line, area, Heikin Ashi, footprint (0.32.0). */
function TypeMenu({ value, onPick, flow }: { value: ChartType; onPick: (t: ChartType) => void; flow: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null), btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!at) return;
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null); }, k = (e: KeyboardEvent) => { if (e.key === 'Escape') setAt(null); };
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k); return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k); };
  }, [at]);
  const list = CHART_TYPES.filter(t => flow || t.v !== 'flow'), cur = list.find(t => t.v === value) ?? list[0];
  return (<>
    <button ref={btn} className="tb ct-type" aria-haspopup="menu" aria-expanded={!!at} aria-label={`Chart type: ${cur.label}`} title={`Chart type: ${cur.label}`} onClick={() => { const r = btn.current!.getBoundingClientRect(); setAt(at ? null : { x: r.left, y: r.bottom + 4 }); }}>{typeIcon(cur.v)}<span aria-hidden="true">▾</span></button>
    {at && <Front><span ref={box} className="db-menu" role="menu" aria-label="Chart type" style={{ left: at.x, top: at.y, minWidth: 190 }}>{list.map(t => <button key={t.v} role="menuitemradio" aria-checked={t.v === value} className={'lay-item' + (t.v === value ? ' on' : '')} title={t.hint} onClick={() => { onPick(t.v); setAt(null); }}>{typeIcon(t.v)} {t.label}</button>)}</span></Front>}
  </>);
}

/** One chart, two side by side or two stacked (0.17.0). */
const LAYOUTS: { v: 'one' | 'side' | 'stack'; name: string; icon: React.ReactNode }[] = [
  { v: 'one', name: '1 chart', icon: <rect x="4" y="5" width="16" height="14" rx="2" /> },
  { v: 'side', name: '2 charts side by side', icon: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M12 5v14" /></> },
  { v: 'stack', name: '2 charts stacked', icon: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 12h18" /></> }
];
function LayoutMenu({ layout, onLayout, solo, onSolo, saved, narrow, onSettings }: { onSettings: () => void; layout: 'one' | 'side' | 'stack'; onLayout: (l: 'one' | 'side' | 'stack') => void; solo: boolean; onSolo: () => void; saved: SavedLayouts; narrow: boolean }) {
  const [name, setName] = useState<string | null>(null), mine = saved.list.find(w => w.id === saved.now);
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
    <button ref={btn} className={'icon-btn' + (layout !== 'one' ? ' on' : '')} aria-haspopup="menu" aria-expanded={!!at} aria-label={`Chart layout: ${cur.name}`} title={`Layout: ${cur.name}${mine ? ` · ${mine.name}${saved.changed ? ' (changed)' : ''}` : ''}`}
      onClick={() => { const r = btn.current!.getBoundingClientRect(); setName(null); setAt(at ? null : { x: Math.max(8, r.right - 260), y: r.bottom + 4 }); }}>{svg(cur.icon)}</button>
    {at && (
      <Front><span ref={box} className="db-menu" role="menu" aria-label="Chart layout" style={{ left: at.x, top: at.y, width: 260 }}>
        {LAYOUTS.map(l => (
          <button key={l.v} role="menuitemradio" aria-checked={layout === l.v} className={'lay-item' + (layout === l.v ? ' on' : '')} onClick={() => { onLayout(l.v); setAt(null); }}>
            {svg(l.icon)} {l.name}
          </button>
        ))}
        {layout !== 'one' && <button role="menuitemcheckbox" aria-checked={solo} className={'lay-item' + (solo ? ' on' : '')} onClick={() => { onSolo(); setAt(null); }}>{svg(<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />)} Active chart alone (Alt+Enter)</button>}
        {narrow && <button role="menuitem" className="lay-item" onClick={() => { setAt(null); onSettings(); }}>{svg(<path d="M7.5 4h9l4.5 8-4.5 8h-9L3 12zM12 9a3 3 0 100 6 3 3 0 000-6z" />)} Chart settings…</button>}
        {!narrow && <button role="menuitemcheckbox" aria-checked={saved.dockLeft} className={'lay-item' + (saved.dockLeft ? ' on' : '')} onClick={() => { saved.onDockLeft(!saved.dockLeft); setAt(null); }}>{svg(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></>)} Side panel on the left</button>}
        <b className="lay-h">Saved layouts</b>
        {saved.list.map(w => <span key={w.id} className="lay-row"><button role="menuitemradio" aria-checked={w.id === saved.now} className={'lay-item' + (w.id === saved.now ? ' on' : '')} title="Open this layout" onClick={() => { saved.open(w.id); setAt(null); }}>{w.name}{w.id === saved.now && saved.changed && <small> changed</small>}</button>
          {w.id === saved.now && saved.changed && <button className="lay-s" title="Save the changes in this layout" aria-label={`Save the changes in ${w.name}`} onClick={() => saved.save(w.name, w.id)}>Save</button>}<button className="lay-x" title="Delete this layout" aria-label={`Delete the layout ${w.name}`} onClick={() => saved.remove(w.id)}>×</button></span>)}
        {name == null ? <button role="menuitem" className="lay-item" onClick={() => setName('')}>Save this layout as…</button>
          : <form className="ind-save" onSubmit={e => { e.preventDefault(); if (name.trim()) { saved.save(name.trim()); setName(null); } }}><input autoFocus maxLength={40} value={name} onChange={e => setName(e.target.value)} placeholder="Name of the layout" aria-label="Name of the layout" /><button className="btn primary small" disabled={!name.trim()}>Save</button></form>}
        <small>A layout keeps the timeframe, chart type, indicators, chart settings, colours and panels. Drawings are the same in every layout.{layout !== 'one' && ' Of two charts, the one you clicked last is active: timeframe, chart type and Alt+R act on it.'}</small>
      </span></Front>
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
