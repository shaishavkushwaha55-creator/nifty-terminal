// The window before tools and templates come in from a link or a file (0.48.1, chart/toolpack.ts): what is in it, what it replaces, and which
// parts to take. Nothing changes before Import is pressed, and it can be undone.
import { useState } from 'react';
import { presetsFor, toolWord, type Preset, type ToolKind } from '../chart/drawings';
import { sameNames, type PackParts, type ToolPack } from '../chart/toolpack';
import { useDialog } from './inputs';
import { LookIcon } from './TemplateMenu';

const n = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`, cap = (t: string) => t[0].toUpperCase() + t.slice(1);
export function ImportTools({ pack, presets, ready, id, onImport, onClose }: { /** 'bad': nothing usable in it */ pack: ToolPack | 'bad'; presets: Preset[]; /** the user's own templates are loaded */ ready: boolean; id: string; onImport: (p: ToolPack, take: PackParts) => void; onClose: () => void }) {
  const [take, setTake] = useState<PackParts>({ tools: true, templates: true, looks: true }), box = useDialog(onClose);
  if (pack === 'bad') return (<div className="overlay"><div className="dialog small-dialog" role="dialog" aria-modal="true" aria-label="Import tools and templates" tabIndex={-1} ref={box}><h2>Nothing to import</h2><p className="note">There are no tools or templates in this link or file, or a part of it is missing. Ask for it again.</p><div className="row-gap"><button className="btn primary" onClick={onClose}>Close</button></div></div></div>);
  const many = (k: ToolKind) => pack.templates.filter(t => t.kind === k).length, kinds = [...new Set(pack.templates.map(t => t.kind))].sort((a, b) => many(b) - many(a)), tools = Object.keys(pack.tools) as ToolKind[], same = take.templates ? sameNames(pack, presets) : [];
  const part = (k: keyof PackParts, title: string, words: string, more?: React.ReactNode) => <section className="it-part"><label className="check"><input type="checkbox" checked={take[k]} onChange={e => setTake({ ...take, [k]: e.target.checked })} /> <b>{title}</b></label><p className="note tight">{words}</p>{more}</section>;
  const some = (pack.templates.length > 0 && take.templates) || (tools.length > 0 && take.tools) || (pack.looks.length > 0 && take.looks);
  return (<div className="overlay"><div className="dialog it-dialog" role="dialog" aria-modal="true" aria-label="Import tools and templates" tabIndex={-1} ref={box}>
    <div className="dialog-head"><h2>Import tools and templates</h2><button className="icon-btn" aria-label="Close" onClick={onClose}>×</button></div>
    <div className="it-body">
      <p className="note">From <b>{pack.from}</b> into <b>{id}</b>. Your drawings, trades and money are not touched.</p>
      {pack.templates.length > 0 && part('templates', n(pack.templates.length, 'template'), kinds.map(k => `${many(k)} for ${toolWord(k, 2)}`).join(' · '),
        <div className="it-chips">{kinds.flatMap(k => presetsFor(pack.templates.filter(t => t.kind === k), k)).map(t => <span key={t.id} className="it-chip" title={t.text ? `Writes “${t.text}”` : undefined}><LookIcon p={t} />{t.name}</span>)}</div>)}
      {tools.length > 0 && part('tools', `Default look of ${n(tools.length, 'tool')}`, `${cap(tools.map(k => toolWord(k)).join(', '))}. New drawings start like this; the ones on your chart stay as they are.${pack.tools.long || pack.tools.short ? ' Patches take their colours at once.' : ''}`)}
      {pack.looks.length > 0 && part('looks', `${n(pack.looks.length, 'look')} of the chart`, `${pack.looks.map(l => l.name).join(', ')}: in Chart settings › Template. Your chart looks the same until you pick one.`)}
      {same.length > 0 && <p className="note warn-t">{same.length === 1 ? 'You already have a template with this name for the same tool; it is replaced' : `You already have ${same.length} templates with these names for the same tools; they are replaced`}: {same.slice(0, 8).map(t => t.name).join(', ')}{same.length > 8 ? '…' : ''}.</p>}
    </div>
    <div className="row-gap it-foot"><button className="btn primary big" disabled={!ready || !some} onClick={() => onImport(pack, take)}>{ready ? 'Import' : 'Loading…'}</button><button className="btn" onClick={onClose}>Cancel</button></div>
  </div></div>);
}
