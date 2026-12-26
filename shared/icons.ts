/** Original inline SVG artwork: category icons and the world emblem. All use currentColor. */

const svg = (body: string, size = 48) =>
  `<svg class="wa-icon" viewBox="0 0 ${size} ${size}" aria-hidden="true" fill="currentColor">${body}</svg>`;

const ICONS: Record<string, string> = {
  people: svg(
    '<circle cx="24" cy="14" r="7"/><path d="M11 41c0-8 6-14 13-14s13 6 13 14z"/>' +
      '<g opacity=".65"><circle cx="10" cy="18" r="5"/><path d="M1 40c0-6 4-11 9-11 2 0 3.5.5 5 1.4C12 33 10.5 36.5 10.5 40z"/>' +
      '<circle cx="38" cy="18" r="5"/><path d="M47 40c0-6-4-11-9-11-2 0-3.5.5-5 1.4 3 2.6 4.5 6.1 4.5 9.6z"/></g>',
  ),
  castle: svg('<path d="M6 43V17h6v5h4v-5h6v5h4v-5h6v5h4v-5h6v26H28V33a4 4 0 0 0-8 0v10z"/><path d="M22 6l6 3-6 3z"/><rect x="21" y="6" width="1.6" height="11"/>'),
  map: svg(
    '<path d="M5 11l12-5 14 5 12-5v31l-12 5-14-5-12 5z" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/>' +
      '<path d="M17 6v31M31 11v31" stroke="currentColor" stroke-width="2.2"/><circle cx="36" cy="20" r="3.2"/><path d="M9 28c3-2 5 1 8-1" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  ),
  shield: svg('<path d="M24 4l16 6v12c0 11-7 18-16 22C15 40 8 33 8 22V10z"/><path d="M24 11l9 3.4V22c0 6.5-4 11-9 13.6z" fill="#000" opacity=".22"/>'),
  ring: svg('<circle cx="24" cy="30" r="11.5" fill="none" stroke="currentColor" stroke-width="4"/><path d="M17.5 13.5L24 5l6.5 8.5L24 19z"/><path d="M38 6l1.2 3.6L43 11l-3.8 1.2L38 16l-1.2-3.8L33 11l3.8-1.4z" opacity=".7"/>'),
  hourglass: svg('<path d="M11 4h26v4h-2.5c-.3 7-5 11-8.5 16 3.5 5 8.2 9 8.5 16H37v4H11v-4h2.5c.3-7 5-11 8.5-16-3.5-5-8.2-9-8.5-16H11z"/><path d="M18 38c1-4 4-6 6-8 2 2 5 4 6 8z" fill="#000" opacity=".25"/>'),
  sparkles: svg(
    '<path d="M22 3l3.4 11.6L37 18l-11.6 3.4L22 33l-3.4-11.6L7 18l11.6-3.4z"/>' +
      '<path d="M38 27l1.8 5.4L45 34l-5.2 1.8L38 41l-1.8-5.2L31 34l5.2-1.6z"/><path d="M11 33l1.3 4L16 38.3l-3.7 1.3L11 44l-1.3-4.4L6 38.3l3.7-1.3z"/>',
  ),
  sun: svg(
    '<circle cx="24" cy="24" r="8.5"/>' +
      Array.from({ length: 12 }, (_, i) => `<path d="M23 3h2l-1 9z" transform="rotate(${i * 30} 24 24)"/>`).join(''),
  ),
  claw: svg('<path d="M13 5c5 11 5 23-3 38 11-10 14-25 3-38z"/><path d="M24 4c5 12 5 24-2 39 10-11 13-26 2-39z"/><path d="M35 5c5 11 5 23-3 38 11-10 14-25 3-38z"/>'),
  book: svg('<path d="M3 10c7-2.5 14-1.5 19.5 3v30C17 39 10 38 3 40zM45 10c-7-2.5-14-1.5-19.5 3v30C31 39 38 38 45 40z"/>'),
  scroll: svg(
    '<path d="M13 7h23a4 4 0 0 1 4 4v3h-6V11H17v27a5 5 0 0 1-10 0v-3h6z"/><path d="M17 11h17v27a5 5 0 0 1-5 5H12a5 5 0 0 0 5-5z" opacity=".55"/>' +
      '<path d="M21 18h9M21 23h9M21 28h7" stroke="currentColor" stroke-width="1.8"/>',
  ),
  folder: svg('<path d="M4 12a3 3 0 0 1 3-3h11l4 4h19a3 3 0 0 1 3 3v22a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z"/>'),
};

const RULES: [RegExp, string][] = [
  [/charact|npc|people|person|famil|noble|house of|hero(?!ic path)/i, 'people'],
  [/\bmaps?\b|atlas|geograph|cartograph/i, 'map'],
  [/locat|settle|city|cities|town|place|region|land|building|landmark|kingdom/i, 'castle'],
  [/organi[sz]|faction|guild|order|house|clan|militar/i, 'shield'],
  [/item|artifact|artefact|treasure|equipment|vehicle|ship|weapon/i, 'ring'],
  [/histor|event|conflict|war|era|timeline|chronic/i, 'hourglass'],
  [/magic|spell|arcan|ritual|path|power|abilit/i, 'sparkles'],
  [/relig|deit|god|faith|church|pantheon|divine/i, 'sun'],
  [/species|creature|bestiar|monster|beast|race|nature|flora|fauna|encounter/i, 'claw'],
  [/session|report|document|prose|letter|handout|journal|note|resource|rule|quest|plot/i, 'scroll'],
  [/lore|myth|legend|world|culture|language|tradition/i, 'book'],
];

/** Picks an icon for a category label (or type). */
export function iconFor(label: string): string {
  for (const [re, key] of RULES) if (re.test(label)) return ICONS[key];
  return ICONS.book;
}

/** Stands in for a picture an article doesn't have: the icon of its kind on a shield. */
export const crest = (label: string) =>
  `<div class="wa-crest" aria-hidden="true"><svg class="wa-crest-shield" viewBox="0 0 96 112"><path d="M48 3l42 13v38c0 27-18 44-42 55C24 98 6 81 6 54V16z"/><path d="M48 10l35 11v33c0 23-15 38-35 48-20-10-35-25-35-48V21z"/></svg>${iconFor(label)}</div>`;

export const FOLDER_ICON = ICONS.folder;

/** The default world emblem: an eight-pointed compass rose. */
export const EMBLEM = `<svg class="wa-emblem" viewBox="0 0 200 200" aria-hidden="true" fill="currentColor">
<circle cx="100" cy="100" r="62" fill="none" stroke="currentColor" stroke-width="9"/>
<circle cx="100" cy="100" r="49" fill="none" stroke="currentColor" stroke-width="2.5"/>
${[0, 90, 180, 270].map((r) => `<path d="M100 4 L114 86 L100 100 L86 86 Z" transform="rotate(${r} 100 100)"/>`).join('')}
${[45, 135, 225, 315].map((r) => `<path d="M100 34 L109 90 L100 100 L91 90 Z" transform="rotate(${r} 100 100)" opacity=".85"/>`).join('')}
<circle cx="100" cy="100" r="22" fill="none" stroke="currentColor" stroke-width="4"/>
<path d="M100 84 L104 96 L116 100 L104 104 L100 116 L96 104 L84 100 L96 96 Z"/>
${[0, 90, 180, 270].map((r) => `<circle cx="100" cy="48" r="3.5" transform="rotate(${r + 45} 100 100)"/>`).join('')}
</svg>`;

/** A flourish used either side of featured content. */
export const FLOURISH = `<svg class="wa-flourish" viewBox="0 0 120 240" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
<path d="M110 10 V230"/><path d="M110 70 C70 90 70 150 110 170"/><path d="M110 85 C82 102 82 138 110 155"/>
${Array.from({ length: 11 }, (_, i) => {
  const a = (-75 + i * 15) * (Math.PI / 180);
  const x1 = 110 - Math.cos(a) * 46;
  const y1 = 120 + Math.sin(a) * 46;
  const x2 = 110 - Math.cos(a) * (i % 2 ? 78 : 100);
  const y2 = 120 + Math.sin(a) * (i % 2 ? 78 : 100);
  return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)}"/>`;
}).join('')}
</svg>`;
