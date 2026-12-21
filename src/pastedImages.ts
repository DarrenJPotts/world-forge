import { IMAGE_TYPES, type AssistantImage } from '../shared/assistant';

/** Providers shrink anything bigger than this on its longest side anyway, so send no more. */
const MAX_SIDE = 1568;
/** Pictures over this size are re-encoded even when they're small enough on screen. */
const MAX_BYTES = 3 * 1024 * 1024;

export interface PendingImage extends AssistantImage {
  /** For the thumbnail. */
  url: string;
}

const readAsDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('Could not read the picture'));
    r.readAsDataURL(blob);
  });

const loadImage = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That picture could not be opened'));
    img.src = url;
  });

/** A pasted or dropped picture, made ready to send: shrunk if it is huge, and turned into PNG or JPEG if the type isn't one every provider takes. */
export async function prepareImage(file: Blob): Promise<PendingImage> {
  let url = await readAsDataUrl(file);
  let mediaType = file.type;
  const img = await loadImage(url);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  // Animated GIFs would lose their animation in a redraw; send them as they are when small enough.
  const keep = IMAGE_TYPES.includes(mediaType) && file.size <= MAX_BYTES && (scale === 1 || mediaType === 'image/gif');
  if (!keep) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    // Screenshots stay sharp as PNG; photos are much smaller as JPEG.
    const png = canvas.toDataURL('image/png');
    const asJpeg = mediaType === 'image/jpeg' || png.length * 0.75 > MAX_BYTES;
    url = asJpeg ? canvas.toDataURL('image/jpeg', 0.88) : png;
    mediaType = asJpeg ? 'image/jpeg' : 'image/png';
  }
  return { url, mediaType, data: url.slice(url.indexOf(',') + 1) };
}

/** The picture files in a paste or drop. */
export function imageFiles(data: DataTransfer | null): File[] {
  if (!data) return [];
  return [...data.files].filter((f) => f.type.startsWith('image/'));
}
