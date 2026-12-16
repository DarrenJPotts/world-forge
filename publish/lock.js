// Password-protected site: each page's content is encrypted (AES-GCM, key from
// PBKDF2-SHA-256). This decrypts it in the browser and starts the page.
(async () => {
  const L = window.WF_LOCK;
  if (!L) return;
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const toB64 = (u8) => btoa(String.fromCharCode(...u8));
  const store = 'wf-key-' + L.salt;
  const form = document.getElementById('wf-lock-form');
  const input = document.getElementById('wf-lock-pw');
  const msg = document.getElementById('wf-lock-msg');
  const remember = document.getElementById('wf-lock-remember');

  if (!window.crypto || !crypto.subtle) {
    msg.textContent = 'This browser cannot open the site here. Open it over https (or from localhost).';
    form.querySelector('button').disabled = true;
    return;
  }

  async function keyFrom(pw) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: b64(L.salt), iterations: L.iter, hash: 'SHA-256' }, base, 256);
    return new Uint8Array(bits);
  }
  async function decrypt(raw, blob) {
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(blob.iv) }, key, b64(blob.ct));
    return new TextDecoder().decode(plain);
  }
  async function open(raw) {
    const page = JSON.parse(await decrypt(raw, L));
    const search = window.WF_SEARCH_LOCKED ? JSON.parse(await decrypt(raw, window.WF_SEARCH_LOCKED)) : [];
    document.title = page.title;
    document.body.innerHTML = page.body;
    window.WF_SEARCH = search;
    window.WF_AUTO_INIT = true;
    for (const src of ['site.js', 'interactive.js']) {
      await new Promise((done) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = s.onerror = done;
        document.body.appendChild(s);
      });
    }
    if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  }

  // The derived key (not the password) is kept for this tab, or on this device if asked.
  const saved = sessionStorage.getItem(store) || localStorage.getItem(store);
  if (saved) {
    try {
      await open(b64(saved));
      return;
    } catch {
      sessionStorage.removeItem(store);
      localStorage.removeItem(store);
    }
  }
  document.documentElement.classList.add('wf-locked-ready');
  input.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = 'Opening…';
    try {
      const raw = await keyFrom(input.value);
      await open(raw);
      (remember && remember.checked ? localStorage : sessionStorage).setItem(store, toB64(raw));
    } catch {
      msg.textContent = 'That password is not right.';
      input.select();
    }
  });
})();
