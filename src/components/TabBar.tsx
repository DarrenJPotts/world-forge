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
}) {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const dragId = useRef<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);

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
    <div className="tab-bar" role="tablist" aria-label="Open pages">
      <div
        className="tab-strip"
        ref={strip}
        onWheel={(e) => {
          if (strip.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) strip.current.scrollLeft += e.deltaY;
        }}
        onDragOver={(e) => {
          if (dragId.current && e.target === e.currentTarget) {
            e.preventDefault();
            setDropAt(props.tabs.tabs.length);
          }
        }}
        onDrop={(e) => {
          if (dragId.current && dropAt !== null) props.onMove(dragId.current, dropAt);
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
              }}
              onDragEnd={() => {
                dragId.current = null;
                setDropAt(null);
              }}
              onDragOver={(e) => {
                if (!dragId.current) return;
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
      {menu && (
        <div className="tab-menu" style={{ left: menu.x, top: menu.y }} role="menu" onMouseDown={(e) => e.stopPropagation()}>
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
