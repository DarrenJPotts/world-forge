import { useState, type FormEvent } from 'react';
import { api, boardHref } from '../api';
import { boardName, canvasText, EMPTY } from '../../shared/canvas';
import type { TableProps } from './tableParts';

/** Every whiteboard in the vault, and a way to start one. */
export function BoardsPage(props: TableProps) {
  const [name, setName] = useState('');
  const boards = props.files.filter((f) => /\.canvas$/i.test(f)).sort((a, b) => boardName(a).localeCompare(boardName(b)));
  const create = async (e: FormEvent) => {
    e.preventDefault();
    const clean = name.replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Whiteboard';
    const taken = new Set(props.files.map((f) => f.toLowerCase()));
    let path = `Whiteboards/${clean}.canvas`;
    for (let i = 2; taken.has(path.toLowerCase()); i++) path = `Whiteboards/${clean} ${i}.canvas`;
    try {
      await api.saveBoard(path, canvasText(EMPTY), 0);
      await props.onUploaded();
      window.location.hash = boardHref(path);
    } catch (err) {
      props.onError(`Could not make the whiteboard: ${(err as Error).message}`);
    }
  };
  return (
    <div className="tb-page">
      <header className="tb-head"><h1>Whiteboards</h1></header>
      <p className="muted">Lay notes, ideas and pictures out side by side and join them up: plots, families, who knows what. Boards are saved as Obsidian canvas files, so both apps can open them. Players never see them.</p>
      <form className="tb-add wb-new" onSubmit={(e) => void create(e)}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name of a new board" aria-label="Name of a new board" />
        <button type="submit" className="primary">Make a whiteboard</button>
      </form>
      {boards.length > 0 && (
        <ul className="wb-list">
          {boards.map((f) => (
            <li key={f}>
              <a href={boardHref(f)}>{boardName(f)}</a>
              {f.includes('/') && <small className="muted">{f.slice(0, f.lastIndexOf('/'))}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
