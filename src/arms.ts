import { armsApi, armsHref } from './api';
import { armsColours, newArms, type Arms } from '../shared/arms';
import { setFrontmatterField } from '../shared/frontmatter';
import { safeFileName } from '../shared/templates';
import type { NoteMeta } from '../shared/types';
import { editNote } from './components/tableParts';
import { imageLink } from './components/ImagePicker';

export const svgUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/** Starts a coat of arms, for a note when one is given (it goes in its `arms` property), and gives its address in the maker. */
export async function startArms(whose: NoteMeta | string, files: string[], from?: Arms): Promise<string> {
  const note = typeof whose === 'string' ? null : whose;
  const name = safeFileName(note ? `Arms of ${note.title.replace(/^the /i, 'the ')}` : (whose as string)) || 'Coat of arms';
  const { path } = await armsApi.create(name, note?.path ?? null, from ?? { ...newArms(), field: armsColours(name) });
  if (note) await editNote(note.path, (raw) => setFrontmatterField(raw, 'arms', imageLink(path, [...files, path])));
  return armsHref(path);
}
