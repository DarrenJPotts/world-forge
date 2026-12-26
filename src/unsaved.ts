/** Text being written outside the note editor (in a maker), so the app can save it before moving on. */
export const unsaved: { flush: (() => Promise<void>) | null; dirty: () => boolean } = { flush: null, dirty: () => false };
