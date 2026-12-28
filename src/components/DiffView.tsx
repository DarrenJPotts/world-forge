import { useMemo } from 'react';
import { diffLines, type DiffRow } from '../../shared/diff';

/** What changed between two texts: red lines went, green lines came. */
export function DiffView({ before, after, same = 'Nothing is different.' }: { before: string; after: string; same?: string }) {
  const rows = useMemo(() => diffLines(before, after), [before, after]);
  if (!rows.some((r) => r.kind === 'added' || r.kind === 'removed')) return <p className="muted pad">{same}</p>;
  return <DiffRows rows={rows} />;
}

export function DiffRows({ rows }: { rows: DiffRow[] }) {
  return (
    <div className="diff">
      {rows.map((r, i) =>
        r.kind === 'gap' ? (
          <div key={i} className="diff-gap">{r.lines} unchanged line{r.lines === 1 ? '' : 's'}</div>
        ) : (
          <div key={i} className={`diff-line ${r.kind}`}>
            <span className="diff-mark" aria-label={r.kind === 'added' ? 'Added' : r.kind === 'removed' ? 'Removed' : undefined}>{r.kind === 'added' ? '+' : r.kind === 'removed' ? '−' : ''}</span>
            <span>{r.parts.map((p, j) => (p.changed && r.kind !== 'same' ? <mark key={j}>{p.text}</mark> : <span key={j}>{p.text}</span>))}</span>
          </div>
        ),
      )}
    </div>
  );
}
