// Google Drive storage through the user's Google Sheets connector in Claude (Release 2, 20 Dec 2026).
// Why a spreadsheet: the Drive connector can create files but cannot rewrite a file's content, while the
// Sheets connector can rewrite cells. So every saved document is one row of the spreadsheet
// "NIFTY_Terminal_Data" in the user's Drive folder NIFTY_Terminal:
//   A = path, B = saved at, C… = the document's JSON (split into 45,000-character pieces; a cell holds 50,000).
// No passwords or keys are ever stored here.
import type { Envelope } from './Store';
import type { RemoteStore } from './SyncStore';

export interface McpLike {
  callTool(server: string, tool: string, input?: unknown, options?: unknown): Promise<{ payload?: unknown; content?: unknown[] }>;
}

const SERVER = 'Google Sheets';
const CHUNK = 45_000;
const MAX_COLS = 26;                 // A…Z: up to 24 pieces, about 1 MB per document
const col = (n: number) => String.fromCharCode(64 + n);   // 1 → A

function valuesOf(res: { payload?: unknown; content?: unknown[] }): unknown[][] {
  const p = res.payload as { values?: unknown[][]; content?: { values?: unknown[][] } } | undefined;
  if (p && Array.isArray(p.values)) return p.values;
  if (p && p.content && Array.isArray(p.content.values)) return p.content.values;
  for (const c of res.content || []) {          // some answers come only as text blocks
    const t = (c as { text?: string }).text;
    if (typeof t === 'string') { try { const j = JSON.parse(t); if (Array.isArray(j.values)) return j.values; } catch { /* not JSON */ } }
  }
  return [];
}

export class SheetStore implements RemoteStore {
  readonly kind = 'drive' as const;
  private rows = new Map<string, { row: number; pieces: number; env: Envelope }>();
  private nextRow = 2;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private mcp: McpLike, readonly sheetId: string) {}

  /** Reads the whole sheet (it is small). Call at start and whenever fresh data is needed. */
  async load() {
    const res = await this.mcp.callTool(SERVER, 'get_values', { spreadsheetId: this.sheetId, range: `A1:${col(MAX_COLS)}5000` }, { cache: false });
    const vals = valuesOf(res);
    this.rows.clear();
    this.nextRow = Math.max(2, vals.length + 1);
    vals.forEach((r, i) => {
      if (i === 0 || !r || typeof r[0] !== 'string' || !r[0] || r[0].startsWith('_')) return;
      const pieces = r.slice(2).map(x => (x == null ? '' : String(x)));
      const json = pieces.join('');
      if (!json) return;
      try { this.rows.set(r[0], { row: i + 1, pieces: pieces.filter(Boolean).length, env: JSON.parse(json) as Envelope }); }
      catch { /* a damaged row is skipped, never overwritten silently */ }
    });
    if (vals.length === 0) await this.write(`A1:C1`, [['path', 'savedAt', 'json']]);
  }

  async get<T>(path: string) { return (this.rows.get(path)?.env as Envelope<T>) ?? null; }
  async list(prefix: string) { return [...this.rows.keys()].filter(k => k.startsWith(prefix)).sort(); }

  async put<T>(path: string, env: Envelope<T>) {
    const json = JSON.stringify(env);
    const pieces: string[] = [];
    for (let i = 0; i < json.length; i += CHUNK) pieces.push(json.slice(i, i + CHUNK));
    if (pieces.length > MAX_COLS - 2) throw new Error(`${path} is too large to save to Drive (${json.length} characters).`);
    const old = this.rows.get(path);
    const row = old ? old.row : this.nextRow++;
    const width = Math.max(pieces.length, old ? old.pieces : 0);
    const cells = [path, env.savedAt, ...pieces, ...Array(width - pieces.length).fill('')];
    this.rows.set(path, { row, pieces: pieces.length, env: env as Envelope });
    await this.write(`A${row}:${col(2 + width)}${row}`, [cells]);
  }

  async remove(path: string) {
    const old = this.rows.get(path); if (!old) return;
    this.rows.delete(path);
    await this.write(`A${old.row}:${col(2 + Math.max(1, old.pieces))}${old.row}`, [Array(2 + Math.max(1, old.pieces)).fill('')]);
  }

  /** Writes go one at a time, in order. */
  private write(range: string, values: unknown[][]) {
    const run = () => this.mcp.callTool(SERVER, 'update_values', { spreadsheetId: this.sheetId, range, values }, { cache: false });
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }
}
