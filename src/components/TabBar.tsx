import { useEffect, useRef, useState } from 'react';
import type { Tabs } from './tabs';

/** The row of open tabs above the page. */
export function TabBar(props: {
  tabs: Tabs;
  titleFor: (hash: string) => { title: string; detail?: string };
  /** The active tab has typing that hasn't saved yet. */
  dirty: boolean;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onCloseOthers: (id: string) => void;
  onMove: (id: string, to: number) => void;
  onNew: () => void;
  /** Open a tab's page in the other pane: the side pane, or from it the main one. */
  onToOther?: (id: string) => void;
  otherLabel?: string;
  /** In the main pane: show the active page to the side. */
  onSplit?: () => void;
  /** In the side pane: close it. */
  onCloseSplit?: () => void;
  /** Drag and drop between panes: the data type this bar's tabs carry (their page's address)... */
  dragType?: string;
  /** ...and the other pane's, whose tabs dropped here move here, at that position. */
  foreignType?: string;
  onDropForeign?: (hash: string, at: number) => void;
  /** Open a tab's page in a floating window. */
  onFloat?: (id: string) => void;
  /** In a floating window in the desktop app: whether it stays on top, and its pin button. */
  pinned?: boolean;
  onPin?: () => void;
}) {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const dragId = useRef<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  // A tab from the other pane is being dragged over this bar.
  const isForeign = (e: React.DragEvent) => !!props.foreignType && e.dataTransfer.types.includes(props.foreignType);

  // Keep the active tab in view when there are more tabs than fit.
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [props.tabs.active]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('mousedown', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('blur', close);
    };
  }, [menu]);

  return (
    <div
      className="tab-bar"
      role="tablist"
      aria-label="Open pages"
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null);
      }}
    >
      <div
        className="tab-strip"
        ref={strip}
        onWheel={(e) => {
          if (strip.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) strip.current.scrollLeft += e.deltaY;
        }}
        onDragOver={(e) => {
          if ((dragId.current || isForeign(e)) && e.target === e.currentTarget) {
            e.preventDefault();
            setDropAt(props.tabs.tabs.length);
          }
        }}
        onDrop={(e) => {
          // A tab from the other pane first: only those carry its type.
          if (isForeign(e)) {
            const hash = e.dataTransfer.getData(props.foreignType!);
            if (hash) props.onDropForeign?.(hash, dropAt ?? props.tabs.tabs.length);
          } else if (dragId.current && dropAt !== null) props.onMove(dragId.current, dropAt);
          dragId.current = null;
          e.preventDefault();
          setDropAt(null);
        }}
      >
        {props.tabs.tabs.map((tab, i) => {
          const active = tab.id === props.tabs.active;
          const { title, detail } = props.titleFor(tab.hash);
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              className={`tab${active ? ' active' : ''}${dropAt === i ? ' drop-before' : ''}${dropAt === i + 1 && i === props.tabs.tabs.length - 1 ? ' drop-after' : ''}`}
              title={detail ? `${title}\n${detail}` : title}
              draggable
              onMouseDown={(e) => {
                if (e.button === 0) props.onSelect(tab.id);
                if (e.button === 1) e.preventDefault(); // no autoscroll
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  props.onClose(tab.id);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ id: tab.id, x: e.clientX, y: e.clientY });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Delete') props.onClose(tab.id);
              }}
              onDragStart={(e) => {
                dragId.current = tab.id;
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', title);
                if (props.dragType) e.dataTransfer.setData(props.dragType, tab.hash);
              }}
              onDragEnd={() => {
                dragId.current = null;
                setDropAt(null);
              }}
              onDragOver={(e) => {
                if (!dragId.current && !isForeign(e)) return;
                e.preventDefault();
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                setDropAt(e.clientX < r.left + r.width / 2 ? i : i + 1);
              }}
            >
              <span className="tab-title">{title}</span>
              {active && props.dirty ? (
                <span className="tab-dirty" title="Saving…">●</span>
              ) : null}
              <button
                type="button"
                className="tab-close"
                aria-label={`Close ${title}`}
                title="Close (Ctrl+W, or middle-click the tab)"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => props.onClose(tab.id)}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      <button type="button" className="tab-new" onClick={props.onNew} title="Open a note in a new tab (Ctrl+T)" aria-label="New tab">
        +
      </button>
      {props.onPin && (
        <button
          type="button"
          className={`tab-new tab-split tab-pin${props.pinned ? ' on' : ''}`}
          onClick={props.onPin}
          aria-pressed={!!props.pinned}
          title={props.pinned ? 'Kept on top of other programs: click to stop (Ctrl+Shift+P)' : 'Keep this window on top of other programs, such as Foundry (Ctrl+Shift+P)'}
          aria-label="Keep on top"
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 1.5h4l-.6 4.2 2.6 2.3v1H9v5.5l-1 1-1-1V9H4V8l2.6-2.3z" fill={props.pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeLinejoin="round" /></svg>
        </button>
      )}
      {props.onSplit && (
        <button type="button" className="tab-new tab-split" onClick={props.onSplit} title="Show this page side by side (or Alt+click a link)" aria-label="Open to the side">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="currentColor" /><line x1="8" y1="2.5" x2="8" y2="13.5" stroke="currentColor" /></svg>
        </button>
      )}
      {props.onCloseSplit && (
        <button type="button" className="tab-new tab-split" onClick={props.onCloseSplit} title="Close the side pane" aria-label="Close the side pane">
          ✕
        </button>
      )}
      {menu && (
        <div className="tab-menu" style={{ left: menu.x, top: menu.y }} role="menu" onMouseDown={(e) => e.stopPropagation()}>
          {props.onFloat && (
            <button role="menuitem" onClick={() => (props.onFloat!(menu.id), setMenu(null))}>
              Open in a floating window
            </button>
          )}
          {props.onToOther && (
            <button role="menuitem" onClick={() => (props.onToOther!(menu.id), setMenu(null))}>
              {props.otherLabel ?? 'Open to the side'}
            </button>
          )}
          <button role="menuitem" onClick={() => (props.onClose(menu.id), setMenu(null))}>
            Close
          </button>
          <button role="menuitem" disabled={props.tabs.tabs.length < 2} onClick={() => (props.onCloseOthers(menu.id), setMenu(null))}>
            Close others
          </button>
        </div>
      )}
    </div>
  );
}
