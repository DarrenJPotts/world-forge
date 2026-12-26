import { api } from './api';
import { IMAGE_FILE_RE } from '../shared/frontmatter';
import { imageLink } from './components/ImagePicker';

const isImage = (f: File) => f.type.startsWith('image/') || IMAGE_FILE_RE.test(f.name);

/** The picture in a drop or a paste, if there is one. */
export function pictureIn(data: DataTransfer | null): File | null {
  return data ? [...data.files].find(isImage) ?? null : null;
}
/** Whether something being dragged could be a picture file (its name isn't known until it is dropped). */
export const dragsFile = (data: DataTransfer | null) => !!data?.types.includes('Files');

/** Saves a picture with the vault's other attachments and gives the link to write in the note. */
export async function uploadPicture(file: File, notePath: string, files: string[]): Promise<string> {
  // A pasted screenshot is always called image.png: name it after the note.
  const name = file.name && !/^image\.\w+$/i.test(file.name) ? file.name : `${notePath.split('/').pop()!.replace(/\.md$/i, '')}.${(file.type.split('/')[1] ?? 'png').replace('jpeg', 'jpg').replace(/\+.*/, '')}`;
  const path = await api.upload(new File([file], name, { type: file.type }), notePath);
  return imageLink(path, files.includes(path) ? files : [...files, path]);
}
