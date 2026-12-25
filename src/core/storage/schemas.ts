// The documents the terminal saves (R1). New fields get defaults automatically;
// changes in shape bump the version and add a migration.
import type { ClockPrefs } from '../clocks';
import type { MoneyPrefs } from '../money';
import type { DocDef } from './docs';
import type { Timeframe } from '../data/DataSource';
import { SMART_DEFAULTS, type WorldAction } from '../sim/lab';
import type { PaperSnapshot } from '../data/SimSource';
import type { IndKind, Indicator } from '../../chart/indicators';
import type { ChartLook, ChartTemplate, ChartType } from '../../chart/look';
import type { Drawing, Folder, MagnetMode, Preset, ToolDefault, ToolKind } from '../../chart/drawings';
import type { AlertPrefs } from '../alerts';
import type { SoundPrefs } from '../sounds';
import type { Workspace } from '../workspaces';
import type { FxPrefs, MarketId } from '../markets';

export type ThemeName = 'graphite' | 'paper' | 'midnight' | 'contrast';
export interface ChartColors { bg: string; grid: string; text: string; up: string; down: string }

/** Current settings shape (version 2). v1 had sim: { speed } (speed in sim minutes per real second). */
export interface SettingsV2 {
  theme: ThemeName;
  customColors: Partial<ChartColors> | null;   // user overrides on top of the theme
  chart: {
    tf: Timeframe; type: ChartType; volume: boolean; vwap: boolean; xray: boolean; magnet: boolean; /** liquidity heatmap (0.36.0) */ heat?: boolean;
    /** Drawing tools (0.9.0+): show drawings; magnet off/weak/strong (0.10.0; old magnet:true = strong); favourites bar. */
    drawings?: boolean; magnetMode?: MagnetMode; favorites?: string[]; favBar?: boolean; favPos?: { x: number; y: number };
    /** Where the bar of the selected drawing floats (0.29.0). */
    selPos?: { x: number; y: number };
    /** Patch details panel (0.13.0): width in px and minimized. */
    patchPanel?: { w?: number; min?: boolean };
    /** Mini live monitor open (0.14.0). */
    monitor?: boolean;
    /** Two charts (0.17.0): one chart, two side by side, or two stacked; the second chart's timeframe and type. */
    layout?: 'one' | 'side' | 'stack'; tf2?: Timeframe; type2?: ChartType;
    /** Share of the first chart in a two-chart layout, 0.2–0.8 (0.17.1). */
    split?: number;
    /** Each drawing tool's own default look (0.18.0, "Save as default" in a drawing's settings). */
    toolDefaults?: Partial<Record<ToolKind, ToolDefault>>;
    /** Stay in drawing mode (0.24.0): the tool stays on after each drawing, for several levels in a row. */
    stayDraw?: boolean;
    /** 0.31.0: the tool each group of the drawing rail shows (the one used last), and "Lock all drawings". */
    lastTools?: Record<string, ToolKind>; lockAll?: boolean;
    /** 0.32.0: how the chart looks and measures (Chart settings), and the buttons 1D…All under it. */
    look?: ChartLook; ranges?: boolean;
    /** The timeframes on the toolbar, when the user changed them (0.32.0). */
    tfs?: Timeframe[];
    /** Indicators on the chart, the user's defaults for new ones, and saved sets (0.32.0). */
    indicators?: Indicator[]; indDefaults?: Partial<Record<IndKind, Pick<Indicator, 'p' | 's'>>>; indSets?: { id: string; name: string; list: Indicator[] }[];
  };
  paper: { capital: number };
  /** Between two sessions of SIM (15:30 → next 09:15). timer on: the market is closed for breakSec seconds, with a countdown. Off (the default
   *  since 0.35.1): the next session opens at once and the market runs until the user pauses it. */
  sim: { breakSec: number; timer?: boolean };
  risk: { minLoss: number; maxLoss: number; rr: number; chargesInPnl: boolean;
    /** Daily guardrails (0.22.0): max loss and max trades per trading day; missing or 0 = off. */
    day?: { maxLoss?: number; maxTrades?: number; rule?: 'warn' | 'block' } };
  /** Keyboard shortcuts the user changed: action → keys, '' = none (0.32.0). */
  keys?: Record<string, string>;
  /** Saved looks of the chart (0.32.0). */
  chartTemplates?: ChartTemplate[];
  /** Patch alerts (0.15.0); missing fields take the defaults (alertPrefsOf). */
  alerts?: Partial<AlertPrefs>;
  /** A trade that is filled gets its patch on the chart by itself (0.40.0; on unless set to false). */
  autoPatch?: boolean;
  /** The time zone of every time on the screen (0.39.0): a name of the time zone database; Kolkata unless set. */
  zone?: string;
  /** Sounds (0.38.0): sets, volumes, mute; missing fields take the defaults (soundPrefsOf). */
  sounds?: SoundPrefs;
  /** Screen layout. Added in app 0.2.3 as a new field (defaults fill it in, no version bump). */
  layout: { dockWidth: number; dockOpen: boolean; chartHeight: number; /** the side panel's side (0.32.0; right unless set) */ dockSide?: 'left' | 'right' };
  /** Real charts (0.53.0): the one that was opened last, and those he keeps at hand. */
  real?: { last?: string; favs?: string[]; /** 0.57.0: his trades at the broker go into the Journal by themselves (absent: yes), and into which portfolio */ noJournal?: true; pf?: string; /** 0.58.0: patches on real prices count with his money at the broker, not with the paper account's */ purse?: 'own' };
  /** 0.59.0, BACKTEST: the market that was open last, and the practice money of a new backtest (absent: as much as in SIM) */ past?: { last?: 'nifty' | 'nas100' | 'nas100us'; capital?: number };
  /** The clocks at the bottom (0.55.0); absent: New York and London beside his own. */
  clocks?: ClockPrefs;
  /** How amounts are written (0.55.0): the currency he reads in, in full or in words, his own rates. Accounts stay in ₹. */
  money?: MoneyPrefs;
  /** The Journal (0.55.0): how it looks; absent: Liquid Glass. */
  journal?: { look?: string };
  /** Which market SIM shows (0.43.0), the same on every device; absent: NIFTY. */
  market?: MarketId;
  /** A market in dollars (0.43.0): the rate, lot, margin, commission and contracts a day that a new one, or a new competition, starts with (Master Control). */
  fx?: Partial<Record<MarketId, Partial<FxPrefs>>>;
  /** Saved layouts, and the one that was opened or saved last (0.32.0). */
  workspaces?: Workspace[]; workspace?: string;
}

export const SETTINGS: DocDef<SettingsV2> = {
  schema: 'settings',
  version: 2,
  defaults: () => ({
    theme: 'graphite',
    customColors: null,
    chart: { tf: 5, type: 'candle', volume: true, vwap: true, xray: false, magnet: false },
    paper: { capital: 500000 },
    sim: { breakSec: 10 },
    risk: { minLoss: 20000, maxLoss: 30000, rr: 2, chargesInPnl: true },
    layout: { dockWidth: 340, dockOpen: true, chartHeight: 520 }
  }),
  migrations: {
    // v1 → v2: the sim always opens at real-time speed now, so the saved speed is dropped.
    1: (old) => ({ ...old, sim: { breakSec: 10 } })
  }
};

/** The break between two sessions in ms. */
export const breakMsOf = (s: Pick<SettingsV2, 'sim'>) => (s.sim.timer ? s.sim.breakSec * 1000 : 0);

export interface SimWorldV1 { seed: number; steps: number; createdAt: string; engine: string }
/** v2 (Release 3): every Market Lab change and command with its step, for exact replay. */
export interface SimWorldV2 extends SimWorldV1 {
  actions: WorldAction[];
  /** Paper account (R4, app 0.7.0): positions, orders and closed trades at the saved step. New field, no version bump. */
  paper?: PaperSnapshot | null;
  /** Another market than NIFTY (0.43.0), and the rate, lot, margin and contracts a day it was started with: they stay for its whole life. */
  market?: MarketId; fx?: FxPrefs;
  /** NIFTY's futures and options trade after 15:30 as since August 2026 (0.60.0); absent: this market began before and closes at 15:30. */
  late?: true;
  /** What expires is settled at the average of NIFTY from 15:00 to 15:30 (0.62.0); absent: this market began before and settles at NIFTY's last price. */
  mean?: true;
}

export const SIM_WORLD: DocDef<SimWorldV2> = {
  schema: 'sim-world',
  version: 2,
  defaults: () => ({ seed: 20261220, steps: 0, createdAt: new Date().toISOString(), engine: 'smart@1', actions: [] }),
  migrations: {
    // v1 → v2: the saved market keeps its past; smart bots and real-like events start from where it stopped
    1: (old) => ({ ...old, engine: 'smart@1', actions: [{ step: old.steps || 0, kind: 'ctl', data: { ...SMART_DEFAULTS } }] })
  }
};

/** Drawing tools (app 0.9.0): one document per drawing, plus one for the folders. */
export const DRAWING: DocDef<Drawing> = {
  schema: 'drawing', version: 1,
  defaults: () => ({ id: '', kind: 'trend', pts: [], style: { color: '#2962ff', width: 2, dash: false, fill: true }, folder: null, hidden: false, locked: false, tfs: null, tf0: 5, created: '', updated: '' }),
  migrations: {}
};
export const DRAWING_FOLDERS: DocDef<{ folders: Folder[] }> = { schema: 'drawing-folders', version: 1, defaults: () => ({ folders: [] }), migrations: {} };

/** Drawing templates (0.10.0), shared by every market and device. seeded: the starter templates were added once. */
export const DRAWING_PRESETS: DocDef<{ presets: Preset[]; seeded: boolean }> = { schema: 'drawing-presets', version: 1, defaults: () => ({ presets: [], seeded: false }), migrations: {} };

/** Live sync (0.14.0): where the device that runs the market is now, written every 2 s while it plays; on that device itself twice a second (0.33.0).
 *  k: which market, a: how many Market Lab actions it had by then. With both the same as in the saved market, an opening goes on from here. */
export interface SimLive { steps: number; playing: boolean; speed: number; at: string; k?: string; a?: number }
export const SIM_LIVE: DocDef<SimLive> = { schema: 'sim-live', version: 1, defaults: () => ({ steps: 0, playing: false, speed: 1, at: '' }), migrations: {} };

/** Bar Replay (0.27.0): one document per replay, with where it stands, its practice account and its own drawings. */
export interface ReplayDoc {
  id: string; created: string; updated: string;
  /** Minutes in the market's numbering: where it started, where it is, and the last one its account changed. */
  startG: number; g: number; lockG: number | null;
  /** The last minute is not finished: so many of its ticks were shown (0.34.0). */
  k?: number;
  capital: number; paper: unknown; drawings: Drawing[]; folders: Folder[];
  /** For the list: closed trades, and "Thu 14 Mar '24 · 10:35". */
  trades: number; label: string;
  /** Which of the three logs of its market it is (0.64.0, core/replayLogs.ts), and his name for it. 0: its log was given to a newer one. Absent: from before. */
  slot?: 0 | 1 | 2 | 3; name?: string;
  /** How he played it: steps a second, and what one step shows. */
  rate?: number; unit?: 'candle' | 'minute';
}
export const REPLAY: DocDef<ReplayDoc> = { schema: 'replay', version: 1,
  defaults: () => ({ id: '', created: '', updated: '', startG: 0, g: 0, lockG: null, capital: 500000, paper: null, drawings: [], folders: [], trades: 0, label: '' }), migrations: {} };
export const replayPrefix = (wk: string) => `replay/${wk}/`;

export const PATHS = { settings: 'settings/main', world: 'sim/worlds/default', live: 'sim/live' };
/** Every market of SIM has its own saved world (0.43.0); drawings, journal and replays hang on it. Where the running market is (sim/live) is one place for all:
 *  one market runs at a time, it says which one it is (k), and the gatekeeper keeps exactly this path in its fast memory. */
export const worldPath = (m: MarketId = 'nifty') => (m === 'nifty' ? PATHS.world : `sim/worlds/${m}`);
