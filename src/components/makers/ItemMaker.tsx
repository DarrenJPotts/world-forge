import { useEffect, useMemo, useRef, useState } from 'react';
import { copyHandoutPng, printHandout, saveHandoutPng } from '../../handoutImage';
import { renderItemCard } from '../../../shared/card';
import { iconFor } from '../../../shared/icons';
import { addPart, gmParts, headTitle, newId, type Part, type PartOf } from '../../../shared/makers';
import type { Frontmatter } from '../../../shared/markdown';
import { imageTarget } from '../../../shared/render';
import { Picture } from '../DetailsForm';
import type { TableProps } from '../tableParts';
import { AbilityList, Area, Detail, MarkList, SectionHead, TextSection } from './fields';
import type { Making } from './useMaker';

const GEAR = [['damage', 'Damage', '2D8'], ['grip', 'Grip', 'Two-handed'], ['range', 'Range', '30 metres'], ['durability', 'Durability', '12'], ['weight', 'Weight', '1'], ['value', 'Worth', '40 gold']];
/** What a new section goes before, so the item keeps its usual order. */
const AFTER_POWERS = /^(consequences?|corruption|awakening|history|(gm|dm)\b)/i;
const AFTER_MARKS = /^(history|(gm|dm)\b)/i;

export function ItemForm(props: TableProps & { path: string; making: Making; data: Frontmatter }) {
  const { making, data, ctx } = props;
  const { parts, edit, setField } = making;
  const gm = gmParts(parts);
  const intro = parts.find((p): p is PartOf<'text'> => p.kind === 'text' && p.head === null);
  const has = (re: RegExp) => parts.some((p) => 'head' in p && p.head !== null && re.test(headTitle(p.head)));
  const add = (part: Part, before: RegExp) => edit((ps) => addPart(ps, part, before));
  const image = imageTarget(data.image);
  const field = (name: string, label: string, placeholder?: string) => <Detail key={name} name={name} label={label} type="item" data={data} onSet={setField} placeholder={placeholder} />;
  return (
    <>
      <div className="mk-item-top">
        <Picture label="Picture" value={data.image} url={image ? ctx.fileUrl(image) : null} crest={iconFor('item')} onSet={(v) => setField('image', v)} notePath={props.path} files={props.files} onUploaded={props.onUploaded} />
        <div className="mk-details">
          {field('item_type', 'What it is', 'Pendant, bow, book…')}
          {field('rarity', 'Rarity')}
          {field('owner', 'Who has it')}
          {field('creator', 'Who made it')}
          <Detail name="summary" label="Summary" long type="item" data={data} onSet={setField} placeholder="One sentence, shown on its card" />
        </div>
      </div>
      <details className="mk-gear" open={GEAR.some(([k]) => data[k] != null && data[k] !== '') || undefined}>
        <summary>Weapon and gear numbers</summary>
        <div className="mk-details">{GEAR.map(([k, label, eg]) => field(k, label, eg))}</div>
      </details>
      <Area label="What it’s like" rows={3} value={intro?.text ?? ''} placeholder="What it looks like, and how it feels to hold" onChange={(text) => edit((ps) => (intro ? ps.map((p) => (p.id === intro.id ? { ...intro, text, src: undefined } : p)) : [{ id: newId(), kind: 'text', head: null, text } as Part, ...ps]))} />
      {parts.map((p) => {
        if (p.kind === 'abilities')
          return (
            <section key={p.id} className="mk-section">
              <SectionHead part={p} edit={edit} gm={gm.has(p.id)} />
              <AbilityList part={p} edit={edit} hides={!gm.has(p.id)} add="Power" />
            </section>
          );
        if (p.kind === 'marks')
          return (
            <section key={p.id} className="mk-section">
              <SectionHead part={p} edit={edit} gm={gm.has(p.id)} />
              <MarkList part={p} edit={edit} add={/^conseq/i.test(headTitle(p.head)) ? 'Consequence' : /^(awak|trial|task)/i.test(headTitle(p.head)) ? 'Trial' : 'Mark'} />
            </section>
          );
        return p.kind === 'text' && p.head !== null ? <TextSection key={p.id} part={p} edit={edit} gm={gm.has(p.id)} /> : null;
      })}
      <div className="mk-adds">
        {!parts.some((p) => p.kind === 'abilities') && <button type="button" onClick={() => add({ id: newId(), kind: 'abilities', head: '## Powers', tier: null, pre: { text: '' }, list: [] }, AFTER_POWERS)}>+ Powers</button>}
        {!has(/^(awakening|trials?|tasks)/i) && <button type="button" title="Deeds that wake its powers, each ticked off when done" onClick={() => add({ id: newId(), kind: 'marks', head: '## Awakening', pre: { text: '' }, list: [] }, /^(consequences?|corruption|history|(gm|dm)\b)/i)}>+ Awakening</button>}
        {!has(/^(consequences?|corruption)/i) && <button type="button" title="What using it does to its bearer" onClick={() => add({ id: newId(), kind: 'marks', head: '## Consequences', pre: { text: '' }, list: [] }, AFTER_MARKS)}>+ Consequences</button>}
        {!has(/^history/i) && <button type="button" onClick={() => add({ id: newId(), kind: 'text', head: '## History', text: '' }, /^(gm|dm)\b/i)}>+ History</button>}
        {!gm.size && <button type="button" title="Only you see this section" onClick={() => edit((ps) => [...ps, { id: newId(), kind: 'text', head: '## GM Notes', text: '' }])}>+ GM Notes</button>}
        <button type="button" onClick={() => add({ id: newId(), kind: 'text', head: '## Notes', text: '' }, /^(gm|dm)\b/i)}>+ Section</button>
      </div>
    </>
  );
}

/** The item as a card, with only what players may see on it. */
export function ItemCard({ title, raw, ctx }: Pick<TableProps, 'ctx'> & { title: string; raw: string }) {
  const [rules, setRules] = useState(() => localStorage.getItem('wf.card.rules') !== '0');
  const [status, setStatus] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => localStorage.setItem('wf.card.rules', rules ? '1' : '0'), [rules]);
  const html = useMemo(() => renderItemCard(title, raw, ctx.env, { rules }), [title, raw, ctx, rules]);
  const run = async (busy: string, done: string, job: (sheet: HTMLElement) => Promise<unknown> | void) => {
    const sheet = box.current?.querySelector<HTMLElement>('.ho');
    if (!sheet) return;
    setStatus(busy);
    try {
      await job(sheet);
      setStatus(done);
    } catch (e) {
      setStatus(`That didn’t work: ${(e as Error).message}`);
    }
  };
  return (
    <div className="mk-card">
      <div className="mk-card-bar">
        <button type="button" onClick={() => void run('', '', (s) => printHandout(s, title))}>Print</button>
        <button type="button" onClick={() => void run('Making the picture…', 'Saved to your downloads.', (s) => saveHandoutPng(s, title))}>Save as picture</button>
        <button type="button" onClick={() => void run('Copying…', 'Copied.', copyHandoutPng)}>Copy picture</button>
        <label className="mk-check"><input type="checkbox" checked={rules} onChange={(e) => setRules(e.target.checked)} /> Full text</label>
        <span className="muted small" role="status">{status || 'Hidden powers and GM sections are left off.'}</span>
      </div>
      <div ref={box} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

/** For the list: its picture, or the crest of an item. */
export function ItemThumb({ url }: { url: string | null }) {
  return url ? <img src={url} alt="" loading="lazy" /> : <span className="mk-thumb" aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconFor('item') }} />;
}
