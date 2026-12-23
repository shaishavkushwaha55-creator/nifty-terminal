// The templates of one drawing tool (0.48.1): the same list in the bar of the selected drawing, in its settings window and on a patch, like
// TradingView's Template button. Save this look under a name (with its words, if it has some), make it the look new ones start with, go back
// to that look, or take a saved one. A template keeps colours, lines, levels, the tool's own settings and where the words stand.
import { useState, type FormEvent } from 'react';
import { TOOL_OPTIONS, hasLevels, hasWords, hasZoneFill, isPatch, levelsOf, lineOf, presetFrom, presetsFor, putPreset, sameTemplate, toolWord, type Drawing, type OptValue, type Preset } from '../chart/drawings';
import { seenOn } from '../chart/look';
import { onChart } from '../chart/themes';

/** A small picture of a look, on the background of the chart: a line in its colour and style, a zone, the two sides of a patch, or the levels. */
export function LookIcon({ p }: { p: Pick<Preset, 'kind' | 'style' | 'opt' | 'levels'> }) {
  const s = p.style, line = lineOf(s), dash = line === 'dashed' ? '5 3' : line === 'dotted' ? '1.5 3' : undefined, w = Math.min(3, s.width), opt = (k: string): OptValue => p.opt?.[k] ?? TOOL_OPTIONS[p.kind]?.find(o => o.key === k)?.def ?? '';
  const see = (c: string) => seenOn(c, onChart.bg, onChart.ink), zone = s.fill ? Math.max(0.35, Math.min(1, (s.fillOpacity ?? 0.16) * 2.4)) : 0;      // the picture is small: the colour a little stronger than on the chart
  return (<svg className="look-ico" style={{ background: onChart.bg }} width="30" height="16" viewBox="0 0 30 16" aria-hidden="true">
    {isPatch(p.kind) ? <><rect x="3" y={p.kind === 'long' ? 1 : 8} width="24" height="7" fill={see(String(opt('tp')))} fillOpacity=".55" /><rect x="3" y={p.kind === 'long' ? 8 : 1} width="24" height="7" fill={see(String(opt('sl')))} fillOpacity=".55" /></>
      : p.kind === 'text' || p.kind === 'note' || p.kind === 'callout' ? <text x="15" y="13" textAnchor="middle" fontSize="13" fontWeight={s.bold === false ? 400 : 700} fontStyle={s.italic ? 'italic' : undefined} fill={see(s.textColor ?? s.color)}>T</text>
      : hasLevels(p.kind) ? levelsOf(p).filter(l => l.on).slice(0, 5).map((l, i) => <path key={i} d={`M3 ${2 + i * 3}h24`} stroke={see(l.color)} strokeWidth="1.4" />)
      : hasZoneFill(p.kind) ? <rect x="3.5" y="2.5" width="23" height="11" rx="1" fill={see(s.fillColor ?? s.color)} fillOpacity={zone} stroke={s.opacity === 0 ? 'none' : see(s.color)} strokeOpacity={s.opacity ?? 1} strokeDasharray={dash} />
      : <path d={`M3 ${w % 2 ? 8.5 : 8}h24`} stroke={see(s.color)} strokeOpacity={s.opacity ?? 1} strokeWidth={w} strokeDasharray={dash} strokeLinecap={line === 'dotted' ? 'round' : 'butt'} />}
  </svg>);
}

export interface TemplateMenuProps {
  d: Drawing; presets: Preset[]; onPresets: (l: Preset[]) => void; onApply: (p: Preset) => void;
  /** the tool has a default of the user's own */ own: boolean; onDefault: () => void; onUseDefault: () => void;
  /** starred templates: they stand on the favourites bar */ favorites?: string[]; onStar?: (id: string) => void;
  /** said after something was saved */ onNote?: (text: string) => void; locked?: boolean;
}
export function TemplateMenu({ d, presets, onPresets, onApply, own, onDefault, onUseDefault, favorites, onStar, onNote, locked }: TemplateMenuProps) {
  const [name, setName] = useState<string | null>(null), [words, setWords] = useState(true), [find, setFind] = useState(''), [gone, setGone] = useState<{ list: Preset[]; p: Preset } | null>(null);
  const mine = presetsFor(presets, d.kind), q = find.trim().toLowerCase(), shown = q ? mine.filter(p => `${p.name} ${p.text ?? ''}`.toLowerCase().includes(q)) : mine, tools = toolWord(d.kind, 2), text = hasWords(d.kind) ? d.text : undefined;
  const old = name != null && presets.find(p => sameTemplate(p, { name, kind: d.kind }));
  const save = (e: FormEvent) => { e.preventDefault(); const n = (name ?? '').trim(); if (!n) return; onPresets(putPreset(presets, presetFrom(n, d, words))); setName(null); setFind(''); onNote?.(old ? `Template “${n}” replaced.` : `Template “${n}” saved.`); };
  return (<div className="tpm">
    {name == null ? <button className="sb-item tpm-save" onClick={() => setName(text && !presets.some(p => sameTemplate(p, { name: text, kind: d.kind })) ? text.slice(0, 40) : '')}><i className="ctx-tick" aria-hidden="true">＋</i>Save as template…</button>
      : <form className="tpm-form" onSubmit={save}>
          <input autoFocus value={name} maxLength={40} placeholder="Name of the template" aria-label="Template name" onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setName(null); } }} />
          {text && <label className="check small"><input type="checkbox" checked={words} onChange={e => setWords(e.target.checked)} /> <span>With its text “{text.length > 24 ? text.slice(0, 23) + '…' : text}”</span></label>}
          <div className="row-gap tight"><button className="btn small primary" type="submit" disabled={!name.trim()}>{old ? 'Replace' : 'Save'}</button><button className="btn small" type="button" onClick={() => setName(null)}>Cancel</button></div>
        </form>}
    <button className="sb-item" title={`New ${tools} start with this look`} onClick={() => { onDefault(); onNote?.(`New ${tools} start like this.`); }}><i className="ctx-tick" />Save as default</button>
    <button className="sb-item" disabled={locked} title={own ? 'Give this drawing the look you saved as the default' : 'Give this drawing the normal look'} onClick={onUseDefault}><i className="ctx-tick" />Use default</button>
    <b className="sb-cap">{mine.length ? `Templates · ${mine.length}` : 'Templates'}</b>
    {mine.length > 8 && <input className="tpm-find" type="search" value={find} placeholder="Find a template" aria-label="Find a template" onChange={e => setFind(e.target.value)} />}
    {!mine.length && <span className="muted sb-empty">None for {tools} yet</span>}{mine.length > 0 && !shown.length && <span className="muted sb-empty">No template with “{find.trim()}”</span>}
    <div className="tpm-list" role="group" aria-label={`Templates for ${tools}`}>{shown.map(p => { const f = `preset:${p.id}`, on = !!favorites?.includes(f); return (
      <span key={p.id} className="tpm-row"><button className="sb-item" disabled={locked} onClick={() => onApply(p)} title={p.text && p.text !== p.name ? `Writes “${p.text}”` : undefined}><LookIcon p={p} /><span className="tpm-name">{p.name}</span></button>
        {onStar && <button className={'tpm-i' + (on ? ' on' : '')} aria-pressed={on} aria-label={`${on ? 'Remove' : 'Add'} ${p.name} ${on ? 'from' : 'to'} the favourites bar`} title={on ? 'On the favourites bar' : 'Put it on the favourites bar'} onClick={() => onStar(f)}>{on ? '★' : '☆'}</button>}
        <button className="tpm-i" aria-label={`Delete template ${p.name}`} title="Delete this template" onClick={() => { setGone({ list: presets, p }); onPresets(presets.filter(x => x.id !== p.id)); }}>×</button></span>); })}</div>
    {gone && <span className="tpm-gone small" role="status">“{gone.p.name}” deleted. <button className="link-btn" onClick={() => { onPresets(gone.list); setGone(null); }}>Undo</button></span>}
  </div>);
}
