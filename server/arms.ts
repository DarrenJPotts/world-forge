import express, { type Express } from 'express';
import { lookupIn, makeArms, renderArms, type Arms, type Lookup } from '../shared/arms';
import { fromIcon } from '../shared/armsDrawn';
import { HttpError, type Vault } from './vault';

let lookup: Promise<Lookup> | null = null;
/** Worldforge's drawings, with the borrowed ones read when they are first needed. */
export const allDrawings = (): Promise<Lookup> => (lookup ??= import('../shared/armsIcons.json').then((m) => lookupIn(m.default.map(fromIcon))));

/** The picture is always drawn here from the design, so nothing else can end up in it. */
async function draw(body: unknown): Promise<string> {
  const arms: Arms | null = makeArms(body);
  if (!arms) throw new HttpError(400, 'Not a coat of arms');
  return renderArms(arms, await allDrawings());
}

/** Coats of arms: SVG pictures in the vault with their design inside (shared/arms.ts). */
export function mountArms(app: Express, vault: Vault) {
  const json = express.json({ limit: '20mb' });
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  app.get('/api/arms', async (_req, res) => {
    res.json(await vault.listArms());
  });
  // A new one, beside the vault's other attachments: ?name=<file name without .svg>&note=<whose they are>.
  app.post('/api/arms', json, async (req, res) => {
    const name = text(req.query.name).trim() || 'Coat of arms';
    res.status(201).json({ path: await vault.upload(`${name}.svg`, Buffer.from(await draw(req.body), 'utf8'), text(req.query.note) || null) });
  });
  // ?base= is the time of change it was read with.
  app.put('/api/arms', json, async (req, res) => {
    res.json({ mtime: await vault.writeArms(text(req.query.path), await draw(req.body), Number(req.query.base) || 0) });
  });
}
