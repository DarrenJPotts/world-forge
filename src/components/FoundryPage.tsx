import { useState } from 'react';
import { foundry, useShared } from '../table';
import { Bar, Face } from './tableParts';

/** Pairing with Foundry, and what it is showing right now. */
export function FoundryPage({ onError }: { onError: (m: string) => void }) {
  const s = useShared(foundry);
  const [copied, setCopied] = useState('');
  const address = `http://127.0.0.1:${window.location.port || '80'}`;
  const copy = (what: string, text: string) => navigator.clipboard.writeText(text).then(() => setCopied(what), () => onError('Could not copy.'));
  return (
    <div className="tb-page tb-foundry">
      <header className="tb-head">
        <h1>Foundry</h1>
        <span className={`tb-status${s.connected ? ' on' : ''}`}>{s.connected ? `Connected to ${s.game?.world ?? 'your world'}` : 'Not connected'}</span>
      </header>
      {s.connected && s.game ? (
        <>
          <p className="muted">{s.game.scene ? `Scene: ${s.game.scene}. ` : ''}{s.game.combat ? `In a fight, round ${s.game.combat.round}.` : 'No fight running.'}</p>
          <h2>Party</h2>
          <ul className="tb-party wide">
            {s.game.party.map((a) => (
              <li key={a.uuid}>
                <Face name={a.name} img={a.img} />
                <div>
                  <span>{a.name}</span>
                  <small className="muted">{a.player}</small>
                  {a.hp !== null && <span className="tb-bars"><Bar label="HP" value={a.hp} max={a.max} kind="hp" />{a.wp != null && <Bar label="WP" value={a.wp} max={a.wpMax ?? null} kind="wp" />}</span>}
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <h2>What it does</h2>
      <ul className="tb-plain">
        <li>The party’s hit points, willpower and conditions show on the campaign page, the planner and in fights.</li>
        <li>A handout’s <b>Send to Foundry</b> button puts it on every player’s screen and in the journal.</li>
        <li>Recaps go to the journal, and a prepared fight goes to the open scene as hidden tokens with a combat ready to start.</li>
        <li>The Table Companion shows those same handouts and recaps on the players’ phones.</li>
      </ul>
      <h2>Set it up once</h2>
      <ol className="tb-plain">
        <li>Install the <b>Worldforge Link</b> module in Foundry and turn it on in your world.</li>
        <li>In Foundry, open Game Settings, then Worldforge Link, and paste this address and key.</li>
        <li>Keep Foundry open as the game master on this computer. It connects by itself. If your browser asks to reach devices on your local network, allow it.</li>
      </ol>
      <dl className="tb-pair">
        <dt>Address</dt>
        <dd><code>{address}</code> <button type="button" onClick={() => void copy('address', address)}>{copied === 'address' ? 'Copied' : 'Copy'}</button></dd>
        <dt>Key</dt>
        <dd><code>••••••••••••</code> <button type="button" disabled={!s.key} onClick={() => void copy('key', s.key!)}>{copied === 'key' ? 'Copied' : 'Copy'}</button>{' '}
          <button type="button" className="quiet" title="The old key stops working" onClick={() => void fetch('/api/foundry/new-key', { method: 'POST', headers: { 'X-Worldforge': '1' } }).then(() => { setCopied(''); return foundry.load(); })}>Make a new key</button></dd>
      </dl>
    </div>
  );
}
