/** Small, comment-preserving frontmatter edits (used by the image picker). */
import YAML from 'yaml';

const FM_RE = /^---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

/** Sets (or with `null`, removes) one frontmatter key, keeping the rest as written. */
export function setFrontmatterField(raw: string, key: string, value: string | number | boolean | string[] | null): string {
  if (value === null && !FM_RE.test(raw)) return raw;
  return editFrontmatter(raw, (doc) => {
    if (value === null) doc.delete(key);
    else if (Array.isArray(value)) {
      // A list written on one line stays on one line.
      const old = doc.get(key, true);
      const list = doc.createNode(value) as YAML.YAMLSeq;
      list.flow = value.length === 0 || (YAML.isSeq(old) && !!old.flow);
      doc.set(key, list);
    } else doc.set(key, value);
  });
}

/** Changes the frontmatter through `change`, keeping comments and the note's line endings. */
export function editFrontmatter(raw: string, change: (doc: YAML.Document) => void): string {
  const fm = FM_RE.exec(raw);
  const doc = YAML.parseDocument(fm?.[1] ?? '') as unknown as YAML.Document;
  if (!YAML.isMap(doc.contents)) doc.contents = doc.createNode({});
  change(doc);
  // Keep the note's own line endings (Windows-made vaults often use CRLF).
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const yamlText = doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd().replace(/\r?\n/g, eol);
  const rest = fm ? raw.slice(fm[0].length) : raw;
  if (!yamlText || yamlText === '{}') return rest;
  return `---${eol}${yamlText}${eol}---${eol}${rest}`;
}

export const IMAGE_FILE_RE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;

/** The first image embedded in a note body (`![[x.png]]` or `![](x.png)`), if any. */
export function firstEmbeddedImage(body: string): string | null {
  const re = /!\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]|!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (let m = re.exec(body); m; m = re.exec(body)) {
    const target = (m[1] ?? decodeURIComponent(m[2] ?? '')).trim();
    if (IMAGE_FILE_RE.test(target) && !/^[a-z]+:\/\//i.test(target)) return target;
  }
  return null;
}

/** Adds a value to a field, making it a list when it already holds something else. */
export function addToField(raw: string, key: string, value: string): string {
  return editFrontmatter(raw, (doc) => {
    const old = doc.get(key);
    const list = YAML.isSeq(old) ? (old.toJSON() as unknown[]).map(String) : old === undefined || old === null || old === '' ? [] : [String(old)];
    if (list.includes(value)) return;
    if (!list.length) return void doc.set(key, value);
    const node = doc.createNode([...list, value]) as YAML.YAMLSeq;
    node.flow = YAML.isSeq(old) ? !!old.flow : true;
    doc.set(key, node);
  });
}
