/** The few pages guests get besides the world itself: the way in, and a player's own page. They look like the player site. */
import { escapeHtml } from '../shared/markdown';

const shell = (title: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="/guest.css">
</head>
<body class="wfg">
${body}
<script src="/guest.js"></script>
</body>
</html>
`;

export const LOGIN_HTML = shell('Come in', `<main class="wfg-door"><form id="wfg-login">
<h1>Come in</h1>
<label for="wfg-code">Your code, from the game master</label>
<input id="wfg-code" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="40" required>
<button type="submit">Open</button>
<p class="wfg-msg" role="status"></p>
</form></main>`);

export const meHtml = (world: string, player: string) => shell(`${player} · ${world}`, `<header class="wfg-top"><a href="/">← ${escapeHtml(world)}</a><button type="button" id="wfg-out" class="wfg-quiet">Sign out</button></header>
<main class="wfg-me">
<h1>${escapeHtml(player)}’s journal</h1>
<p class="wfg-msg" role="status"></p>
<form id="wfg-entry">
<h2>New entry</h2>
<label>Title <input name="title" maxlength="120" placeholder="Today’s date, if left empty"></label>
<label>What happened <textarea name="text" rows="8" maxlength="20000" required></textarea></label>
<p class="wfg-hint">**bold**, *italic*, a list with - at the start of a line, and [[Name]] to link to a page of the world.</p>
<div class="wfg-row"><button type="submit">Save</button><button type="button" class="wfg-quiet" id="wfg-cancel" hidden>Cancel</button></div>
</form>
<label class="wfg-check"><input type="checkbox" id="wfg-share"> The other players can read my journal</label>
<section id="wfg-entries" aria-label="Entries"></section>
<section id="wfg-ideas" hidden><h2>What you suggested</h2><ul></ul></section>
</main>`);

export const GUEST_CSS = `
.wfg, .wfg-tools, .wfg-ask { --i: #ece4d4; --d: #a9b0ae; --l: #3b4447; --p: #1a1f21; --r: #b0402f; font: 17px/1.55 'EB Garamond', Georgia, serif; }
body.wfg { margin: 0; min-height: 100vh; background: #111517; color: var(--i); }
.wfg *, .wfg-tools *, .wfg-ask * { box-sizing: border-box; }
.wfg [hidden] { display: none !important; }
.wfg h1 { margin: 0 0 14px; font: 400 32px/1.15 'IM Fell English', Georgia, serif; }
.wfg h2 { margin: 0 0 8px; font: 400 23px/1.2 'IM Fell English', Georgia, serif; }
.wfg a { color: #e08a6d; }
.wfg-door { display: grid; place-items: center; min-height: 100vh; padding: 16px; }
.wfg-door form { width: min(380px, 100%); padding: 26px; background: var(--p); border: 1px solid var(--l); border-top: 3px solid var(--r); }
.wfg label, .wfg-ask label { display: block; margin: 0 0 12px; color: var(--d); font-size: 15px; }
.wfg input:not([type=checkbox]), .wfg textarea, .wfg-ask textarea { display: block; width: 100%; margin-top: 4px; padding: 10px 12px; border: 1px solid var(--l); border-radius: 3px; background: #0d1011; color: var(--i); font: inherit; font-size: 17px; }
.wfg textarea, .wfg-ask textarea { resize: vertical; }
.wfg button, .wfg-tools button, .wfg-tools a, .wfg-ask button { min-height: 42px; padding: 8px 18px; border: 1px solid var(--r); border-radius: 3px; background: var(--r); color: #fff; font: 600 15px/1.4 system-ui, sans-serif; text-decoration: none; cursor: pointer; }
.wfg button.wfg-quiet, .wfg-ask button.wfg-quiet, .wfg-tools button, .wfg-tools a { background: var(--p); border-color: var(--l); color: var(--i); }
.wfg button:focus-visible, .wfg input:focus-visible, .wfg textarea:focus-visible, .wfg-tools :focus-visible, .wfg-ask :focus-visible { outline: 2px solid #e08a6d; outline-offset: 1px; }
.wfg-msg { min-height: 1.5em; margin: 10px 0; color: #e9b48f; }
.wfg-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 18px; background: var(--p); border-bottom: 1px solid var(--l); }
.wfg-me { width: min(740px, 100%); margin: 0 auto; padding: 24px 18px 60px; }
.wfg-me form { padding: 18px; background: var(--p); border: 1px solid var(--l); }
.wfg-hint { margin: 0 0 12px; color: var(--d); font-size: 15px; }
.wfg-row { display: flex; flex-wrap: wrap; gap: 8px; }
.wfg-check { display: flex !important; align-items: center; gap: 10px; margin: 16px 0 !important; color: var(--i) !important; font-size: 17px !important; }
.wfg-check input { width: 20px; height: 20px; }
.wfg-entry { margin: 18px 0; padding: 0 0 14px; border-bottom: 1px solid var(--l); }
.wfg-entry small { color: var(--d); }
.wfg-entry p { margin: 8px 0 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.wfg-entry button { min-height: 34px; padding: 4px 12px; font-size: 13px; }
#wfg-ideas li { margin-bottom: 8px; overflow-wrap: anywhere; }
#wfg-ideas small { color: var(--d); }
.wfg-tools { position: fixed; right: 14px; bottom: 14px; z-index: 40; display: flex; gap: 8px; }
.wfg-tools button, .wfg-tools a { box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5); }
.wfg-ask { width: min(480px, 94vw); padding: 20px; background: var(--p); color: var(--i); border: 1px solid var(--l); border-top: 3px solid var(--r); }
.wfg-ask::backdrop { background: rgba(0, 0, 0, 0.6); }
.wfg-ask h2 { margin: 0 0 10px; font: 400 23px/1.2 'IM Fell English', Georgia, serif; }
.wfg-ask div { display: flex; justify-content: flex-end; gap: 8px; }
@media print { .wfg-tools { display: none; } }
`;

/** Everything players wrote is put on the page as text, never as HTML. */
export const GUEST_JS = `(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var el = function (tag, text, cls) { var e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  var post = function (url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
      if (r.status === 401) { location.href = '/login'; throw new Error('Enter your code again.'); }
      if (!r.ok) return r.text().then(function (t) { throw new Error(t); });
      return r.json();
    });
  };
  var say = function (t) { var m = $('.wfg-msg'); if (m) m.textContent = t; };

  var login = $('#wfg-login');
  if (login) {
    var enter = function (code) { say(''); post('/login', { code: code }).then(function () { location.replace('/'); }, function (e) { say(e.message); }); };
    login.addEventListener('submit', function (e) { e.preventDefault(); enter($('#wfg-code').value); });
    // A link with the code in it: used once, and taken out of the address.
    var k = /^#k=([\\w-]+)$/.exec(location.hash);
    if (k) { history.replaceState(null, '', '/login'); $('#wfg-code').value = k[1]; enter(k[1]); }
    return;
  }

  var form = $('#wfg-entry');
  if (!form) {
    // On a page of the world.
    var tools = el('div', '', 'wfg-tools');
    var mine = el('a', 'My journal'); mine.href = '/me';
    var ask = el('button', 'Suggest a change'); ask.type = 'button';
    tools.append(mine, ask);
    document.body.append(tools);
    ask.addEventListener('click', function () {
      var d = el('dialog', '', 'wfg-ask');
      var f = el('form');
      var l = el('label', 'What should be added or put right on this page? Only the game master sees it.');
      var t = el('textarea'); t.rows = 6; t.maxLength = 5000; t.required = true; l.append(t);
      var m = el('p'); m.setAttribute('role', 'status');
      var row = el('div'); var no = el('button', 'Cancel', 'wfg-quiet'); no.type = 'button'; var yes = el('button', 'Send'); yes.type = 'submit'; row.append(no, yes);
      f.append(el('h2', 'Suggest a change'), l, m, row); d.append(f); document.body.append(d); d.showModal();
      no.addEventListener('click', function () { d.close(); });
      d.addEventListener('close', function () { d.remove(); });
      f.addEventListener('submit', function (e) {
        e.preventDefault(); yes.disabled = true;
        post('/me/suggest', { page: decodeURIComponent(location.pathname.slice(1)) || 'index.html', text: t.value }).then(function () {
          l.remove(); yes.remove(); no.textContent = 'Close'; m.textContent = 'Sent. You can see what became of it on your journal page.';
        }, function (err) { yes.disabled = false; m.textContent = err.message; });
      });
    });
    return;
  }

  var editing = null;
  var stopEditing = function () { editing = null; form.reset(); form.querySelector('h2').textContent = 'New entry'; $('#wfg-cancel').hidden = true; };
  var draw = function () {
    return fetch('/me/state').then(function (r) { if (r.status === 401) location.href = '/login'; return r.json(); }).then(function (s) {
      $('#wfg-share').checked = s.shared;
      var box = $('#wfg-entries'); box.textContent = '';
      s.entries.slice().reverse().forEach(function (e) {
        var a = el('article', '', 'wfg-entry');
        var change = el('button', 'Change', 'wfg-quiet'); change.type = 'button';
        var gone = el('button', 'Delete', 'wfg-quiet'); gone.type = 'button';
        var row = el('div', '', 'wfg-row'); row.append(change, gone);
        a.append(el('h2', e.title), el('small', e.when), el('p', e.text), row); box.append(a);
        change.addEventListener('click', function () {
          editing = e.id; form.title.value = e.title; form.text.value = e.text;
          form.querySelector('h2').textContent = 'Change “' + e.title + '”'; $('#wfg-cancel').hidden = false; form.scrollIntoView(); form.text.focus();
        });
        gone.addEventListener('click', function () {
          if (gone.textContent === 'Delete') { gone.textContent = 'Really delete it?'; return; }
          post('/me/journal', { id: e.id, remove: true }).then(function () { if (editing === e.id) stopEditing(); say('Deleted.'); return draw(); }).catch(function (x) { say(x.message); });
        });
      });
      var list = $('#wfg-ideas ul'); list.textContent = ''; $('#wfg-ideas').hidden = !s.suggestions.length;
      s.suggestions.forEach(function (x) {
        var li = el('li', x.text); li.append(el('br'), el('small', (x.title || 'The world') + ' · ' + (x.state === 'new' ? 'waiting for the game master' : x.state === 'taken' ? 'used' : 'not used'))); list.append(li);
      });
    });
  };
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var b = { title: form.title.value, text: form.text.value }; if (editing) b.id = editing;
    post('/me/journal', b).then(function () { stopEditing(); say('Saved.'); return draw(); }).catch(function (x) { say(x.message); });
  });
  $('#wfg-cancel').addEventListener('click', stopEditing);
  $('#wfg-share').addEventListener('change', function () {
    var on = this.checked;
    post('/me/share', { on: on }).then(function () { say(on ? 'The other players can read it now.' : 'Only you and the game master can read it.'); }, function (x) { say(x.message); draw(); });
  });
  $('#wfg-out').addEventListener('click', function () { post('/logout', {}).then(function () { location.href = '/login'; }); });
  draw();
})();
`;
