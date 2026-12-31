# Worldforge

A local-first worldbuilding wiki for game masters. You write in plain Markdown, in the same format as an Obsidian vault, so you can open your existing vaults directly. Worldforge turns them into a World Anvil-style codex, and publishes a read-only site for your players that never shows your secrets.

- **Editor**: Markdown editor with `[[wikilink]]` autocomplete, live preview, backlinks, "articles to write" (red links) and autosave.
- **World Anvil-style articles**: banner hero, epigraph quote, infobox sidebar with portrait, table of contents, "Mentioned in" cards and 26 article templates.
- **World views**: category pages, an automatic timeline, a home page with "Explore the world" tiles, and interactive maps with pins, travel distances and days.
- **The web of the world**: every note and tie as a graph you can drill into, with factions, plus whole family trees.
- **At the table**: a session screen, a separate screen for your players, and showing them notes, pictures and map pins as you play.
- **Makers**: forms for session prep, heroic paths, items, quests, monsters, encounters and handouts, with the finished page beside you as you fill them in, and a maker for coats of arms.
- **Your game's rules**: Dragonbane or Draw Steel, for fights, dice, stat blocks, monsters and encounters, with the rules in short to look up.
- **Nothing lost**: earlier versions of every note, and a daily copy of the vault.
- **Player view**: one toggle shows exactly what players will see.
- **Player site**: a static site you can host anywhere (GitHub Pages, Netlify, any web server).

## Quick start

```powershell
npm install
npm run dev
```

Open http://localhost:5173. The bundled sample world is in `sample-vault/`.

### Use your own vault

Point Worldforge at a vault folder with an environment variable:

```powershell
$env:WORLDFORGE_VAULT = "C:\path\to\My Vault"; npm run dev
```

Or write a config file and point at that instead. Relative paths are resolved from the config file's folder.

```powershell
$env:WORLDFORGE_CONFIG = "my-world.config.json"; npm run dev
```

> Worldforge saves your edits straight to the vault files. To try it on a vault you care about, copy the vault first.

## Desktop app

Worldforge also runs as a desktop app for Windows: one program, no terminal. It starts its own copy of the Worldforge server inside the app and shows the editor in its own window.

```
npm run desktop:dist      # builds release/Worldforge Setup <version>.exe, the installer
npm run desktop:pack      # or just release/win-unpacked/Worldforge.exe, to run without installing
npm run desktop           # or run it straight from the source
```

The installer puts Worldforge in the Start menu and on the desktop. It isn't code-signed, so the first time you run it Windows SmartScreen may warn you: choose **More info → Run anyway**.

- **Choosing a vault.** The first time, Worldforge asks for a vault folder or a config file. After that it opens the last one. **File → Open Vault Folder…**, **Open Config File…** and **Open Recent** switch vaults (the app restarts on the new one).
- **Folder or config file.** A plain folder gets default settings, with its player site built in `~/.worldforge/sites/<folder name>`. A config file (the same format as below, for example `~/.worldforge/marrow.config.json`) keeps your publishing settings.
- **Same data as the browser version.** Assistant providers, chats and the remembered vault (`desktop.json`) are all in `~/.worldforge`. The app answers only on this computer (127.0.0.1, port 4319, or another free port if that one is busy).
- Links to the web open in your normal browser.
- **Spellcheck.** The editor underlines misspelled words, using Windows' own dictionaries. Right-click one for suggestions or **Add to Dictionary**. **View → Check Spelling** turns it off and on.
- **Floating windows.** Right-click a tab or a note in the Files list and choose **Open in a floating window**, or press **Ctrl+Shift+N** for the page you're on. A floating window has its own tabs and opens in Read mode. Tick **Always on top** in its toolbar (or press **Ctrl+Shift+P**) to keep it above other programs, even a full-screen game, so you can read notes while Foundry is open. New floating windows start the way you last set it. **Window → Always on Top** does the same for whichever window is in front, the main window included. Floating windows close with the main window and open again next time, still on top if they were.

### Quick updates

Once the app is installed, most changes don't need the installer again:

```powershell
npm run desktop:update
```

This builds the editor and the server (a few seconds) and puts them in `~/.worldforge/app`. A running Worldforge shows **A Worldforge update is ready** with a **Restart now** button; it saves your typing first, and the restart takes a couple of seconds. Close the bar to restart later; the next start uses the new build anyway.

- **Help** in the menu shows which build is running, and whether it is a quick update.
- A new Electron version (or a new dependency with native code) still needs `npm run desktop:dist` and the installer. A quick update built for another Electron is ignored, and so is one older than the installed app.
- A quick update changes the icon on the app's windows. The icon on the `.exe` and its shortcuts only changes with the installer. Both are drawn by `desktop/make-icon.ts`.
- If a quick update fails to load, the app opens with the copy that came with the installer. Deleting `~/.worldforge/app` also goes back to that copy.
- Only the newest two quick updates are kept.

## Letting others in

**Let others in**, in the sidebar, opens a second door to Worldforge for your phone and your players. It is shut until you turn it on, works while Worldforge is running, and answers only people with a code. Each code comes with a link you can copy and send.

- **You, on your phone:** your own code opens the editor in a layout for small screens. You can read, write and add notes and pictures, and run a session. Saving coats of arms, deleting, renaming, find and replace, publishing, the assistant and the codes themselves stay on the computer.
- **Players:** a player's code opens their own edition of the world, the same one the player site would show them, always up to date. They can keep a **journal** (a note in `Player journals`, which you can read and the other players can't until its writer shares it) and **suggest a change** to any page. Suggestions wait for you under **Let others in**, where you can edit one, choose the section it goes under and add it, or turn it down.
- **What players write is only ever words:** HTML, code, embeds, hidden text and links to anything but web pages are taken out before it reaches your vault, as Obsidian and Worldforge would otherwise run some of them.
- **Codes:** making a new code, or removing one, signs out every device that used the old one. After eight wrong codes, a device has to wait ten minutes. The codes are kept in `~/.worldforge/guests`, not in the vault.
- **Outside your home:** addresses outside your home network are turned away unless you allow them, and then only players get in. The connection is plain http, so use a private network such as Tailscale rather than port forwarding if you can.

The door is on port 4330 unless you choose another one. Windows asks once whether to let Worldforge through its firewall; private networks are enough.

## Publishing the player site

**Publish**, in the sidebar, shows what would be different for players since you last published: pages that are new, changed or no longer there. Then one button makes the site and, once you have set it up, uploads it.

**To GitHub Pages:** under **Settings**, paste the address of a repository made just for the site. Publishing uses the git on this computer, which asks you to sign in to GitHub the first time; Worldforge never sees your sign-in. Then turn Pages on once, in the repository's Pages settings, for the `gh-pages` branch. GitHub Pages is free for public repositories, whose files anyone can read, so set a password if the world is private.

- Each upload replaces the one before as a single commit, so pages you have since hidden can't be read in the repository's history. Copies that others made, or that search engines keep, are out of reach.
- A branch that holds anything but a Worldforge site is never overwritten.
- If a note changes while you look at the list, publishing stops and shows you the new list.

**To another host:** without a repository, the button makes the site in a folder, for you to upload. Settings are kept in `~/.worldforge/publish`, not in the vault. Each player's own edition is made from the command line (see [Secrets for one player](#secrets-for-one-player)).

From the command line:

```powershell
npm run site:build
npm run site:serve
```

`site:build` writes the site to `site.outDir` (default `./site`), and `site:serve` previews it at http://127.0.0.1:4318. The site is plain static files, so any static host works. It includes `404.html`, a `.nojekyll` file for GitHub Pages, and a `robots.txt` that asks search engines to stay away (set `"indexable": true` under `site` to allow them).

### Putting it online

- **Netlify:** open app.netlify.com/drop and drag the site folder onto the page. Drag it again after each build to update it.
- **GitHub Pages:** use the **Publish** page, or push the *contents* of the site folder to a branch yourself. Keep the vault itself out of that repository.
- **Anywhere else:** copy the folder to any web server.

### Password

Set a password, on the **Publish** page or here, and the whole site is encrypted, not just hidden behind a form:

```powershell
$env:WORLDFORGE_SITE_PASSWORD = "choose-something-long"
npm run site:build
```

Every page's content, its title and the search index are encrypted with AES-256-GCM, using a key derived from the password (PBKDF2-SHA-256, 310,000 rounds). Visitors type the password once per tab, or tick *Remember on this device*. A player edition can have its own password: `WORLDFORGE_SITE_PASSWORD_ILSA` for Ilsa's edition. A `"password"` in the config also works, but the environment variable keeps it out of files you might share.

What is not encrypted: images and attachments, and page file names (made from note names, like `ilsa-varn.html`). Opening the site needs https (as on Netlify and GitHub Pages) or localhost.

### What players see

A note is published if any of these is true:

- It has `publish: true`.
- It is in one of `site.publishFolders` and doesn't say `publish: false`.
- It is the home note (`home: true`, or `site.home` in the config).

It is never published if it has `gm: true`, is in one of `site.excludeFolders`, is in your templates folder, or is an Excalidraw drawing.

Inside published notes, these are removed:

| Syntax | Example |
| --- | --- |
| Secret blocks | `:::secret` … `:::` |
| GM heading sections | `## GM Notes`, `#### Secrets`, `## GM Guidance: …`, `## DM only`, `## Session Notes` (down to the next heading of the same or higher level) |
| Obsidian comments | `%% only for me %%` |
| HTML comments | `<!-- … -->` |
| GM frontmatter fields | `gm_motive:`, `secret_goal:` |
| GM map pins | `{ x: 10, y: 20, label: Hideout, gm: true }` |

Links to unpublished notes become plain text, so players can't tell that a hidden article exists. Map pins that point to unpublished notes are dropped.

> Only text in those places is hidden. A secret written in an ordinary paragraph is published, so check articles with **Player view** before you publish.

### Hiding folders and notes from players

In the editor's **Files** tab, hover over a folder or note and click its eye:

- **Folders** cycle between hidden (nothing inside is published), shown (everything inside is published unless a note says `publish: false`) and the default.
- **Notes** switch between shown and hidden. The right-hand panel has the same button, plus **Reset**.

The most specific setting wins: a note's own toggle, then the nearest folder toggle, then the config file and `publish:`. Notes marked `gm: true` are never shown. Players never see subfolder names; each category is one flat page on the site.

Toggles are saved in the vault as `.worldforge/visibility.json`, so they travel with it. Obsidian ignores that folder, and your notes are not edited.

### Slash commands and GM-only blocks

In the editor, type **/** at the start of a line (or after a space) for a menu of blocks, like Homebrewery's snippets. Press **Tab** to jump between the parts of a block.

| Command | Inserts |
| --- | --- |
| `/secret` (also `/gm`, `/dm`, `/hidden`) | `:::secret Title` … `:::`, a GM-only block. The title is optional. |
| `/player` (also `/secretfor`) | `:::secret for=Ilsa` … `:::`, a block only Ilsa sees, in her edition of the site. `for="Ilsa, Bran"` shares it with several players. |
| `/gmnotes` | A `## GM Notes` section, hidden down to the next heading. |
| `/comment` | `%% … %%`, a note to yourself that is never shown. |
| `/note` `/tip` `/warning` `/quote` `/readaloud` | Callouts. |
| `/dialog` (also `/npc`, `/say`) | What an NPC says, set larger and in italics so it's easy to read out. The name can be a link: `> [!dialog] [[Ilsa]]`. Put how they say it in italics (`*quietly*`) and it stands upright, apart from the words. |
| `/table` `/statblock` `/divider` `/h2` `/h3` `/link` `/image` | The rest. |

The **+ GM only** button (or **Ctrl+Shift+G**) wraps the selected lines in a secret block. Everything players won't see is tinted red in the editor and labelled "GM only".

### Sessions and recaps

Folders or notes named like `Session 12 - The Joust` (or notes with `type: session`) make up the **Session log**. Write what players should remember under a `## Player recap` (or `## Recap`) heading, or in a `recap:` field. Recaps are meant for players: they appear on the player site's Session log, with secrets removed, even when the session notes themselves stay private. A session note with `gm: true` keeps its recap private too.

### Edit, Split and Read

The buttons above a note switch between the editor alone, the editor beside the finished page (**Split**), and the page alone. In Split view the two sides scroll together: scroll either one and the other moves to the same part of the note.

### Tabs

Open notes and pages in tabs, as in Obsidian or VS Code. Clicking a link or a sidebar entry changes the page in the current tab. **Ctrl+click** a link opens it in a new tab, and a **middle-click** opens it in the background. A page that's already open in a tab is brought forward rather than opened twice. **Ctrl+T** picks a note to open in a new tab, **Ctrl+W** closes the tab (in the desktop app; in a browser use the × or middle-click the tab), **Ctrl+Shift+T** reopens the last closed one, **Ctrl+Tab** and **Ctrl+1…9** switch between them. Drag tabs to reorder them; right-click for *Close others*. Tabs are remembered for each vault.

### Deleting

To make a copy of a note, right-click it in the sidebar and choose **Duplicate**, or use the copy button beside its name. Coats of arms, whiteboards and everything in the makers have a **Duplicate** button too. The copy goes beside the first, as “Name copy”, and opens. Links and other names stay with the first one, and a copy of something hidden from players is hidden too.

Right-click a note or folder in the sidebar and choose **Delete…** (or use **Delete…** in the Rename dialog). Before anything is deleted, Worldforge tells you which other notes link to it; those links stay and show as missing. Deleted things go to the vault's `.trash` folder, the same place Obsidian's trash uses, so nothing is gone for good: **Undo** in the bar that appears puts it straight back, and later you can move it back out of `.trash` yourself.

### Side panels

At the top of the sidebar are your **pinned** notes (the pin beside a note's name, or right-click it), the pages for running the game and for the world, and the notes you opened last. Click a group's heading to fold it away.

Below them are two views of the same tree. **Categories** groups articles by what they are; **Files** shows the vault's own folders, with the notes in them. Both work the same way: the arrow opens or closes an entry, its name opens its page, and hovering shows **+** to add something inside. In Files, hovering also shows the eye for players, and right-clicking a folder or note renames, moves or deletes it, or duplicates a note.

The sidebar follows the page you have open. In the Files tab it opens the folders around the note and scrolls to it; in the Categories tab it does the same for the note's category. It moves when you open another page, so you can still scroll away or close a folder in between.

The panel buttons at each end of the toolbar hide and show the sidebar and the links panel (**Ctrl+\\** and **Ctrl+Shift+\\**), so the note can have the whole window. Worldforge remembers which are open.

### Session prep that carries over

Make a new article (or folder) with the **Session prep** template and it starts from the last session's prep: the latest session before the one you name, or the latest of all if the name has no number. Everything is copied except *Where we left off*, the *Strong Start*, and scenes you ticked as complete. Untick **Carry over from …** in the dialog for an empty prep.

Session preps start with `publish: false`, so players don't see them. What you write in `recap:` still reaches the Session log. If you do show one to players, GM Notes, Secrets and Session Notes stay hidden, and so does anything in `:::secret` … `:::`.

Each scene has a **Scene complete** box under its heading, which you can tick in the Read view. A box under a smaller heading inside a scene (`- [x] Done` under Day 1, say) leaves out just that part. Scenes from older preps without a box get one when they are carried over.

### Collapsible sections

Every heading in an article can fold away the section under it, its subsections included. Hover a heading to see the arrow in its margin and click it; folded headings keep their arrow showing. **Alt+click** an arrow to fold or unfold every heading at that level. Worldforge remembers which sections you folded on each page (in this browser or app), and a link in **Contents** opens a folded section. The published player site works the same way for players.

In the editor, the arrows beside headings (and lists) fold the text too; **Ctrl+Shift+[** and **Ctrl+Shift+]** fold and unfold where the cursor is.

### Side by side

Open a second pane to the right, with its own tabs, to read or edit two notes at once:

- **Alt+click** a link anywhere (a page, a card, the sidebar) to open it in the other pane.
- The **split button** at the end of the tab bar shows the current page to the side.
- Right-click a tab for **Open to the side**, or a note in the Files list. In the side pane, a tab's menu has **Open in the main pane**.
- **Drag a tab** onto the right half of the page to split it off to the side, or onto the other pane (its page, or a place in its tab row) to move it there. A side-pane tab dragged onto its left half goes back to the main pane.
- Drag the divider to resize the panes; double-click it for half and half.
- Close the side pane with its **✕**, or by closing its last tab.

Both panes edit and save normally, even the same note: a change in one shows up in the other. The sidebar, the links panel and the assistant follow the main pane. Worldforge remembers whether the side pane was open and how wide it was.

### Editing in Obsidian at the same time

Worldforge watches the vault folder, so changes made in Obsidian, by git or a sync tool, or in another Worldforge window show up straight away without a reload: new and renamed notes, links, family trees and categories, and the open note itself. If the open note changes while you have unsaved typing in it, Worldforge keeps your version and tells you. Saving then replaces the other change.

### Live preview

The editor shows the note formatted as you type, the way Obsidian's live preview does: headings are sized, **bold** is bold, `[[links]]` show as links (click to follow), images and tables are drawn, and tasks are checkboxes you can tick. The markdown symbols are hidden except around the cursor, so the bit you're editing is always plain text. Frontmatter and code stay as written. The **Live preview** button above the editor switches to plain markdown and back, and the choice is remembered.

### New articles and folders

**+ New** in the sidebar makes an article anywhere. To add one inside a folder, hover over the folder in the sidebar (Categories or Files tab) and click its **+**, or use **+ New article here** and **+ New folder** at the top of a category page. A new folder is made with its first article: leave that article's title empty and it becomes the folder's own note (`Folder/Folder.md`).

### Handouts

A handout is a note drawn as the thing itself: a letter, book page, torn journal page, wanted poster, newspaper, royal decree, telegram or short note. Make one under **Make → Handouts**, where you choose the kind of sheet from pictures and get the form beside the finished sheet, with a box for notes only you see. You can also use **+ New** and the *Handout* template, or select text in the editor and click **Make handout**. You can also ask the assistant: "Write a letter from the miller warning the party about the mill, as a handout."

Only the words go in the note. The options above the sheet set how it looks: the writing, paper edges (clean, torn or burnt), a wax seal with a letter in it, the size of the paper, wear and tear, a picture, and the heading, date and signature. They are saved as frontmatter:

```yaml
type: handout
style: letter      # letter, book, journal, wanted, newspaper, decree, telegram, note
font: flowing      # print, flowing, hand, quill, scrawl, typed, blackletter
edges: burnt       # clean, torn, burnt
seal: red          # red, gold, green, blue, purple, black
seal_text: R
size: a5           # a3, a4, a5, a6, us-letter, square; leave out for a sheet as long as its text
landscape: true    # wider than it is high
stains: true
effects: blood, crumpled   # blood, ink, water, wax, prints, mould, crumpled, faded, nail
script: runes      # runes, ogham or elvish
heading: Of the Hollow Kings
dateline: Northgate, the third of Frost
signature: Marguerite
reward: 500 gold   # wanted posters
image: "[[Old Tom.png]]"
```

**Size** cuts the paper to A3, A4, A5, A6, US Letter or a square, and **Sideways** turns it. Text that doesn't fit runs on to another page by itself, with the signature and seal on the last. To start a page yourself, put `\page` on a line of its own; that works on any handout. Wear and tear go together as you like: stains, creases, blood, ink blots, water damage, candle wax, fingerprints, mould, crumpled paper, faded ink and a nail. Each page is worn in its own way.

The text box beside the sheet edits the words without opening the note. **Creases** adds fold lines, **Border** an ink frame, and **Envelope** seals the letter in an envelope the players click open, on the player site and in the *Show on screen* window (`folds: true`, `border: true`, `envelope: true`, and `to: Ada Moss` for the name on the front).

- **Export to Foundry** saves the sheet as a journal page (one for each page) to [import into Foundry](#export-to-foundry).
- **Show on screen** opens just the sheet in a window of its own. Drag it to the players' screen and press **F** for full screen. Click to zoom in, **←** and **→** to turn the page, **Esc** to close. It updates as you edit the note.
- **Save picture** makes a PNG for Discord or anything else, with nothing behind torn and burnt edges, one for each page. **Copy picture** puts it on the clipboard, with the pages under each other.
- **Print or PDF** prints only the sheet, each page on paper of its own size. Pick *Save as PDF* as the printer for a file.
- **Runes, ogham and Elvish** turn the text into a script the players have to work out. Elvish is English in the tengwar of *The Lord of the Rings*, spelt the usual way, so any tengwar chart for English helps: vowels are marks over the consonant after them, and *the*, *of* and *and* have signs of their own. Only you see what it says, under the sheet. On the player site the plain words are left out of the page, its card and the search. The note's title is still shown, so keep it vague. The Elvish letters are [Alcarin Tengwar](https://github.com/Tosche/Alcarin-Tengwar) by Toshi Omagari, under the Open Font License.
- **GM Notes**, `:::secret` blocks and `%% comments %%` never appear on the sheet. You see them under it.
- New handouts are private. Use **Show to players** in the right-hand panel to put one on the player site.

### Running the game

The **Run the game** group in the sidebar has the pages for prep and for the table. Fights and boards are kept in the vault, in `.worldforge/table`, so they are there tomorrow and every open window shows the same thing. None of it goes on the player site.

- **Run session**: one screen for the table, with your prep on one side and the party, the fight and quests on the other. Search looks through every note and opens it in place, **Back** returns to the spot you left, and quick notes go into the session's note. Dice and the world's date are there too.
- **Campaign**: every session, newest first, with its recap and scenes, who was there (`attended:`) and who died (`deaths:`), beside the party, active quests and house rules (notes with `type: rule`).
- **Planner**: a board with your prep, the party, quests, the fight, maps, jottings and any other note side by side. Drag a panel's title to move it and its corner to resize it. Links open inside the panel.
- **Fights**: turns, hit points and conditions, by the rules of your game (see below).
- **Rules**: which game you play, its rules in short, and your house rules first. The planner and the session screen can show it too.
- **Quests**: a board by status. Dragging a card changes `status:` in its note, and `- [ ] tick boxes` in the note show as progress. Quests can have `quest_giver`, `location` and `reward`.

- **Whiteboards**: see below.

Prepare a fight under **Make → Encounters**, or as a note with `type: encounter`, and press **Start this fight** on it. Its objective and clocks show above the fight, and those who come later wait there until you press **They arrive**:

```yaml
type: encounter
foes:
  - "[[Marsh Troll]]"       # numbers come from the troll's note
  - "[[Grey Wolf]] x3"
  - 2 Guards (12 HP)
objective: Get the ferryman across alive
waves:
  - Round 3 | [[Grey Wolf]] x2
clocks:
  - The bridge gives way | 0/4
```

The party is every character note with `player: Name` or `party: true`. If none has either, it is the notes in a Party folder, or in the Characters folder when NPCs have a folder of their own. `party: false`, or `status: Dead` or `Retired`, leaves someone out.

### Dragonbane and Draw Steel

Choose the game on the **Rules** page. The choice is kept with the vault, and Dragonbane is what you have until you choose. Fights already started keep the rules they began with, and a stat block is always drawn as the game it was written for.

| | Dragonbane | Draw Steel |
| --- | --- | --- |
| Turns | A card from 1 to 10 each round, two for Ferocity 2. Click a card, then another, to swap them. | The sides take turns. Choose or roll who begins, and press **Turn done**. Foes with the same number act together, and solos act twice. |
| Kept count of | HP, conditions, and three successes or failures at 0 HP. | Stamina, conditions, winded, dying and dead, Malice each round, hero tokens, and minions as squads of up to eight that share their Stamina. |
| Dice | Click a skill to roll it, then **+ Boon**, **+ Bane** or **Push**. | Click a power roll to get its tier, then **+ Edge** or **+ Bane**. |
| Encounters | Roughly how hard the fight is, worked out from hits and damage. | The book's budget: the foes' EV against the heroes, their level and Victories. |
| New monsters | Start from a beast, a brute, a mob or a sorcerer. | Start from a level, an organization and a role. These are typical numbers worked out from published creatures, not a rule from the book. |

The AI assistant is told which game it is, too.

The rules are short reminders, so you still need the books. Dragonbane belongs to Free League Publishing, who have nothing to do with Worldforge. Worldforge is an independent product published under the DRAW STEEL Creator License and is not affiliated with MCDM Productions, LLC. DRAW STEEL © 2026 MCDM Productions, LLC.

### Showing players things as you play

**Players' screen** is a window with nothing on it but what you send there: a map, a handout, a picture, or a note's name, picture and summary. Open it from the **Players** tab of **Run session**, drag it to a TV or share it in a call, and press **F** to fill the screen. It is always drawn as players see things, so hidden pins, fog and secrets stay hidden. Clear it and it shows the world's name.

The **Players** tab lists the notes linked in the session's prep, with two buttons each:

- **Show** puts it on their screen. This doesn't publish anything.
- **Reveal** lets players read the article: in Player view now, and on their site when you next publish. It also takes `gm: true` off the note.

Clicking a picture in the prep puts it on their screen. On a map, click a pin or region for **Show players** or **Hide from players**; a pin under fog gets a clearing around it, and its article is revealed with it. Everything shown or revealed is kept in **What they've learned at the table**, by session.

### What's going on

A faction's note can have a goal, a track of how far along it is, and a list of what it has done. **What's going on** shows all of them, to move forward between sessions. A new session prep gets a GM-only section with what changed. They are kept in the note as `gm_goal`, `gm_progress: 3/8` and `gm_moves`, which players never see.

### People, places, cultures and languages

**People and places** in the sidebar has a form for each kind of thing in the world, with its finished page beside it:

- **People**: what they do, where they are and what they believe, then what only you know: what they want, what they hide and how they talk. *Who they know* writes their `relations`.
- **Places**: who rules, what they trade, what's wrong there, the shops, and what people say. Rumours go under a `GM:` heading, so players don't see them.
- **Cultures, religions, species and languages**: customs, beliefs and rites, each as a list.

Boxes with **Suggest** beside them offer something to start from, and **Fill in what's empty** does it for a whole person or place. Everything is written into the note as plain text.

Join them up with a note's details (`culture`, `religion`, `species`, `languages`, `location`, `region`), and their pages say the rest: a town lists who lives there, whose people they are and what they believe; a religion lists who follows it, and where. Players only see the parts they may.

**Names** makes new names that sound like others. Give a culture a few names of its own under `## Names`, or start from a ready-made set. A language's `## Words` table (`| Word | Meaning |`) supplies place names that mean something: *var*, red, and *holt*, wood, give *Varholt*.

**Tables** (under **Make**) are for rolling on: rumours, loot, trouble on the road. Add rows by hand, from your world (rumours in your places, quests not begun, items nobody has) or from the idea lists; the die and the numbers follow.

### History

The **Timeline** gathers dated notes, ages and histories written in one note. Above it are **+ Event**, **+ Age** and **+ Who ruled**: an event becomes a note of its own, or goes into a written history under its year. The same history can be read three ways, on the player site too:

- **Story**: one event after another, age by age.
- **Side by side**: a row for each faction, with what it did, what its people did and what names it; then who ruled each place.
- **One year**: slide to a year to see who ruled what, what had just happened, who was alive and how old they were.

Rulers are written on the place or faction, with their years; leave a year out when it isn't known or hasn't come:

```yaml
rulers:
  - "[[Orla]] (1180–1204)"
  - "[[Bram]] (1204–)"
held_by:
  - "[[House Harrow]] (1150–1204)"   # whose land it was
```

`born` and `died` on people, and `founded` and `ended` on factions and places, are used too. `gm_rulers` and `gm_held_by` are for you alone. A faction's `color:` is used for its row.

### What's missing

**What's missing**, under **People and places**, asks what your world hasn't said yet: who rules a town, what a person wants, who stands in a faction's way, who follows a religion, what year something happened. The notes most linked to come first. Answer one and it's written into the note it belongs in, with a way back; put it off with **Later**, or say it doesn't matter and it isn't asked again.

### Making paths, items, quests, monsters and encounters

**Heroic paths**, **Items**, **Quest builder**, **Monsters**, **Encounters** and **Handouts** are in the sidebar under **Make**. Each lists the ones you have and makes new ones. Open one and you get a form with the finished page beside it. It saves as you go, into an ordinary note, and only the lines you change are touched, so you can keep writing the same note by hand or in Obsidian. Notes already written as one have an **Open in the … maker** button above the page.

- **Heroic paths**: the Dedicated Passive, Novice, Journeyman and Master tiers, each with its abilities, willpower costs, ranges and limits. It points out what is missing, such as an ability with no cost. **Compare** puts every path side by side. Tick which tiers each character has under **Who follows it**: that is written in the character's own note (`heroic_paths:`), where only one path at a time can be the dedicated one. A note is a path if it says `type: heroic-path`, or has headings for Novice and Journeyman or Master.
- **Items**: powers with their costs, consequences or trials to mark off, who holds it and what it is. Tick **Hidden from players** on a power to keep it in a `:::secret` block until it is found out. **Card** shows the item as a card to print, save or copy as a picture. Hidden powers and GM sections are never on it.
- **Session prep**: the next session, put together from pieces. **+ Add**, or `/` on a line of its own, adds text, a read-aloud box, dialog for an NPC, a table, a table to roll on, a checklist, a secret, or something from your vault: a fight, a creature, a person, a place, an item, a handout. Pick one you have, or type a name to make a new one. **+ Subheading** divides a scene or a section into smaller parts. **+ Journey leg** adds a scene for travelling from one place to the next. It is a scene like any other, with fields above it for the length, how they travel, the ground, the danger and your travel notes. **Roll for an event** writes what the dice bring under Events, and **Reset leg** takes it out again. What to write is a hint in each box, which goes once you write there and is never on the page. The next leg in the same group starts where the last one ended. Select words in a text box to make them bold, italic, struck through or a link, with the buttons above the form or Ctrl+B, Ctrl+I, Ctrl+Shift+X and Ctrl+K. Drag pieces and scenes to where you want them. A fight can be started from here, a table rolled on, and a quest's scenes added. A new prep can carry over from the last one (see [Session prep that carries over](#session-prep-that-carries-over)). It is all kept as ordinary Markdown, so you can go on in the editor or in Obsidian, and preps you already have open in it too.
- **Quest builder**: a quest as scenes, each with what the party finds, checks, loot and what it leads to. A map of the scenes draws itself from that. **Add to a session prep** copies the scenes not yet done into a prep, under the quest's name, leaving out any already there. If players can see the quest, they can read its scenes too.
- **Monsters**: numbers, skills, traits and a table of attacks, kept in the note's `stats:`. Start from a beast, a brute, a mob, a sorcerer or a creature you already have, then change anything. A creature already written with tables in its note is edited in those tables. It points out rolls where nothing happens, and **Compare** sorts them all by hit points, Ferocity or damage. Draw Steel creatures have a form of their own, with abilities, villain actions and traits.
- **Encounters**: what the party is trying to do, who is there, who comes later and when, and clocks for what is running out. It says roughly how hard the fight is for your party, and what it assumed. **Add to a session prep** and **Start this fight** use it from there. Players never see the foes, reinforcements or clocks, even if you publish the note.

In any of the text boxes, type `[[` to link another note.

### Coats of arms

**Coats of arms**, under **Make**, designs shields for houses, orders, towns and people. Start one there, or with **+ Coat of arms** above a faction, settlement or character.

- **The field**: one colour, or divided in any of 17 ways, in heraldic colours or a colour of your own.
- **Patterns**: any colour, on the field, a band or a charge, can have one of 19 patterns on it: ermine, vair, checks, stripes, waves, lattice, bricks, scales, stars, lilies, scrollwork and more. Choose both its colours and its size.
- **Charges**: about 390 drawings to search (beasts, birds, plants, weapons, buildings…), or a picture of your own. Choose how many, where, and their colours; drag them about on the shield. The detailed ones, first in each group, are shaded and have up to four colours each: a griffin's body, its wings, and its beak and claws.
- **Bands**: chiefs, chevrons, crosses, borders and the rest, with straight, wavy or battlemented edges, and charges on them.
- **Finish**: smooth, battered or cloth, in worn or bright colours or as an ink drawing. Something can go above the shield, and a motto below.

The arms are described in heraldic words as you go, with a hint when a charge would be hard to make out. **Save as PNG** and **Copy picture** are for using them elsewhere.

Each is an SVG picture in your attachment folder with its design inside, so it shows in Obsidian and on the player site like any other picture, and can be opened here and changed later. The note has it as `arms: "[[Arms of House Thornwick.svg]]"`. It shows in the infobox, on the note's cards when it has no `image:`, and under **What's going on**. You can also point `arms:` at a picture you already have.

The drawings come from three places:

- Worldforge's own: everything under **Detailed** and **Shapes**.
- 110 shaded drawings by people at [Heraldicon](https://heraldicon.org), recoloured and simplified. Each has a licence of its own: public domain, [CC BY](https://creativecommons.org/licenses/by/4.0/) or [CC BY-SA](https://creativecommons.org/licenses/by-sa/4.0/). `shared/armsHeraldicon.json` lists the artist, the page, the licence and what it was made from for every one, and each keeps that licence here.
- The plain ones, from [game-icons.net](https://game-icons.net) under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

The maker shows the credit for a shield below it, and keeps it inside the picture. If you use the picture somewhere else, such as a PNG, give the credit there too. A shield with a CC BY-SA drawing on it has to be shared under that licence as well; the credit says so when it applies.

### Whiteboards

Lay notes, ideas and pictures out on a board and join them up: a mystery, a family feud, who knows what. Double-click for a card, drag notes in from the sidebar, drop or paste pictures, and drag from the edge of one card to another to join them. Double-click a line to write on it. **+ Frame** goes around the cards you chose, and moves with them.

Drag the board to move around and scroll with **Ctrl** to zoom. **Shift+click** or **Shift+drag** chooses several cards, **Delete** removes them and **Ctrl+Z** undoes.

Boards are Obsidian `.canvas` files, in `Whiteboards` unless you move them, so both apps open them. If a board changes in Obsidian while you are working on it here, you are asked which version to keep. Boards are never published, even when a published note links to one.

### The calendar

**Calendar**, under World, makes a calendar of your own: months, weekdays, leap years, moons and the day it is now. **Next day** and **Move on** take the world forward and tell you what came up on the way. Click a day to add a festival (every year), an event, a reminder only you see, or a note, which then gets that date.

It is all kept in one note:

```yaml
type: calendar
today: 12 Thaw 1884
months: [{Midwinter: 30}, {Thaw: 30}, {Seedtime: 31}]
weekdays: [Moonday, Fireday, Restday]
moons:
  - {name: The Moon, cycle: 28, new: 1 Midwinter 1884}
holidays:
  - {name: Fair of Lamps, date: 5 Thaw}
events:
  - {name: The rent is due, date: 20 Thaw 1884, gm: true}
```

A note with `date: 12 Thaw 1884` shows on that day and in the right order on the timeline. Sessions use `world_date:`, because their `date:` is the evening you played. Players see the calendar once its note is published, without your reminders.

### Dice, tables and stat blocks

- Dice in a note, like `2d6+3`, are buttons that roll. The **Dice** button on the planner opens the tray for any other roll.
- A table whose first heading is a die (`| d6 | Tavern |`) rolls a row when you click the die. Rows can cover a range, like `2-4`, and a row that links to another table on the page (`[[#Rumours]]`) rolls on that one too.
- `stats:` in the frontmatter draws a Dragonbane stat block, with attacks to roll on and hit points to count down. Players only see it if it has `public: true`:

```yaml
stats:
  ferocity: 2
  size: Large
  movement: 12
  armour: 3
  hp: 48
  skills: { Awareness: 14, Sneaking: 12 }
  attacks:
    - Claws! | Hits everyone within 2 metres. 2D8 slashing damage.
```

A Draw Steel creature is written the same way. The first line of an ability is its name and what it takes, and the lines after it are its power roll and effects:

```yaml
stats:
  level: 1
  organization: Platoon
  role: Brute
  ev: 6
  stamina: 40
  speed: 5
  size: 1L
  stability: 1
  free_strike: 4
  might: 2
  agility: 0
  reason: -1
  intuition: 0
  presence: 0
  abilities:
    - |-
      Shell Slam | Main action · Melee 1 · One creature
      Power roll +2
      11 or lower: 6 damage
      12-16: 9 damage
      17+: 12 damage; M < 2 prone
      2 Malice: Everyone next to the target takes 2 damage.
  traits:
    Thick Shell: It can't be moved while it stands in water.
```

The `ds-statblock` and `ds-sb` blocks of Obsidian's Draw Steel plugin are drawn too, and bring their numbers to a fight. They are the GM's only.

### Export to Foundry

**Export to Foundry** is on every note and handout, on folder pages, on the World overview for everything at once, and on a session's recap on the campaign page (**Export recap**). It saves a journal file that Foundry reads by itself, with no module to install:

1. In Foundry's Journal tab, create a journal entry (any name).
2. Right-click it, choose **Import Data**, and pick the file. This replaces what was in that entry.
3. To let players read it, right-click it, choose **Configure Ownership**, and set it to Observer.

- A note becomes an HTML page. Dice turn into rolls players can click, and pictures travel inside the file.
- A handout becomes a picture of its sheet.
- A folder becomes one journal with a page for each note, and links between those notes keep working.
- GM-only text is left out, and so are a folder's private notes. Tick **Include GM-only text, as Foundry secrets** to bring them along in secret blocks that only you see until you reveal them. Page names are not hidden. A map with fog counts as GM-only, because its picture shows everything.
- **Copy HTML** copies one note, to paste into a journal page you already have.

It is a copy, so export again after changing a note. Table Companion 0.8 has a **Handouts** tab that shows players the imported journals they may read.

#### Campaign Codex

With the [Campaign Codex](https://campaigncodex.wgtngm.com) module (7.1 or later), choose **Campaign Codex sheets** in the same dialog. This needs a small add-on in Foundry, once: in the setup screen choose **Install Module**, paste the address below, and turn on **Worldforge for Campaign Codex** in your world.

`https://raw.githubusercontent.com/DarrenJPotts/world-forge/main/foundry/worldforge-codex/module.json`

Then choose **Import from Worldforge** in Foundry's Journal tab and pick the file. Before anything is made, you see what is in it (version 1.2 of the add-on):

- **New here, players can read them.** These are ticked, so **Import** brings in everything players can read that isn't in Foundry yet.
- **New here, hidden from players**, and **Here already, changed in Worldforge**, with what would change on each sheet. Tick a whole group, or single sheets by hand.
- **You made a sheet with this name.** Tick one to connect it to its article, so there is no second sheet. What you wrote on it stays.
- **Nothing to do** lists the rest.

A link to a sheet you leave out is plain text. When you import that sheet later, the ones that mention it show up as changed, and importing those puts the links in. In Worldforge, **See which** in the export dialog lists what goes into the file and what doesn't.

| In Worldforge | In Codex |
| --- | --- |
| Character | NPC |
| Organization | Faction |
| Settlement, location | Location |
| A region or country, a location of such a kind (`location_type: Kingdom`), or one that other places name as their `region` | Region |
| Building | Entry |
| Quest | Quest, with its tick boxes as objectives |

- **Links** come from the details: where somebody lives, allies, family and members, what a place lies in, who gave a quest. Relationships only the GM knows are not made into links. They stay in the text of the GM's notes.
- **Secrets** go on the sheet's **GM Notes** page, and what players may read goes on its first page. Every sheet starts closed to players. While importing you can open the ones whose articles players can read, and an article you hide later is closed again.
- **Importing again** updates the same sheets, once you tick them. What you changed in Foundry (text, picture, how a quest stands) is kept and listed, unless you tick **Replace what I changed in Foundry**. Shops' stock, rewards and links you made or removed there are never touched. A note that was renamed or moved in Worldforge counts as a new one.
- Pictures are stored in the world's folder, under `worldforge`.

##### Bringing changes back

What you change on the sheets in Foundry can go back into your articles. In Foundry's Journal tab choose **Save for Worldforge** (version 1.1 of the add-on). It saves a file with only what changed since the last import. In Worldforge open **From Foundry**, under World, and pick that file.

You see each change beside what the article says now, and choose which to take. Nothing in the vault changes before that, and each article's earlier version is kept.

- **Text and GM notes** go into the line or paragraph they came from. Links stay links, and the rest of the article stays as it is. When Worldforge can't tell where a change belongs, it says so, and you can copy the text.
- **Quests** bring back how they stand and which objectives are ticked, added or taken out.
- **Sheets made in Foundry** become new articles in the usual folder for their kind, with GM Notes in a `:::secret` block, and hidden from players if the sheet is. If you already have an article of that name and kind, the two are connected instead. The article remembers its sheet as `foundry_sheet`, so exporting doesn't make a second one.
- **New names** rename the article, and links to it follow.
- **What the GM keeps from players stays hidden**: a change that would bring it into the open is not made.
- Pictures, shop stock, rewards and characters' numbers stay in Foundry.

Sheets imported with version 1.0 of the add-on need one more import before changes to them can be told apart.

The add-on is in `foundry/worldforge-codex`. After changing it, raise its version and run `npm run foundry:pack`.

### Quick switcher

Press **Ctrl+K** (or Ctrl+O) anywhere to jump to a note or page by typing part of its name. If nothing matches, Enter offers to create the note. (In the editor, Ctrl+K with text selected makes it a link instead.)

### Keyboard shortcuts

The editor has the usual formatting keys, and each one toggles: press it again to take the format off. The **Shortcuts** button above the editor lists them all. On a Mac use Cmd for Ctrl.

| Keys | Does |
| --- | --- |
| Ctrl+B, Ctrl+I | Bold, italic (they stack: `***both***`) |
| Ctrl+Shift+X, Ctrl+Shift+H, Ctrl+E | Strikethrough, ==highlight==, `code` |
| Ctrl+K | Selection becomes a `[[link]]` (a web address becomes `[](url)`) |
| Tab or Enter | Takes the highlighted suggestion while typing a `[[link]]` or a `/` command (also @ notes in the assistant) |
| Ctrl+/ | GM-only comment `%%…%%` |
| Ctrl+Shift+1 … 6 | Heading level 1 to 6 |
| Ctrl+Shift+8, 7, 9 | Bullet, numbered or task list |
| Ctrl+Enter | Tick or untick a task |
| Ctrl+Shift+. | Quote |

With nothing selected, a format applies to the word under the cursor, or opens an empty pair to type into.

Task lists (`- [ ] Buy rope`, `- [x] Done`) show as checkboxes. In the editor preview, clicking one ticks the task in the note. On the player site they are read-only.

### Secrets for one player

List your players in the config (`"players": ["Ilsa", "Bran"]` under `site`). Then:

- `:::secret for=Ilsa` blocks are shown only in Ilsa's edition, labelled "Only you can see this".
- A note with `reveal_to: [Ilsa]` stays private but is published in Ilsa's edition (handouts, letters, visions).
- In the editor, turn on **Player view** and pick **As Ilsa** to see exactly her edition.
- `npm run site:build -- --player Ilsa` builds her edition into `<outDir>-ilsa`. `npm run site:build -- --players` builds the shared site and every player's edition. Give each player only the link to their own copy.

### AI assistant

Click **✦ Assistant** in the toolbar (or press Ctrl+Shift+L) to open a chat panel where an AI works inside your vault, like the Claudian plugin does in Obsidian. It can search and read your notes, answer questions about your world, write new notes, edit existing ones and move them (links are updated).

It works with whichever AI you choose. Click the ⚙ button in the panel and add a provider:

| Provider | What you need |
| --- | --- |
| Codex CLI (ChatGPT sign-in) | Your ChatGPT plan, no API key: install the Codex CLI and run `codex login` once. **Check Codex** in the dialog confirms it is signed in. |
| OpenAI (GPT models) | An API key from platform.openai.com. A ChatGPT Plus or Pro subscription does not include API use; the API is billed separately. |
| Anthropic (Claude) | An API key from console.anthropic.com. |
| Google Gemini | An API key from Google AI Studio. |
| OpenRouter | One key for hundreds of models from many companies. |
| Ollama or LM Studio | Nothing: free models running on your own computer. Start Ollama, pull a model that supports tools (for example `ollama pull qwen3`), then add it. |
| Anything else | Any service with an OpenAI-compatible address (Groq, Mistral, DeepSeek, xAI, Together…). Enter its base URL and key. |

**Load models** asks the provider which models it has, so you can tick the ones you want in the picker.

- **Keys:** stored on this computer in `~/.worldforge/assistant.json`, outside the vault and this repository, and never sent back to the browser. Instead of saving a key you can set the usual environment variable (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`) before starting Worldforge; with none saved, providers with a key in the environment show up on their own. Set `WORLDFORGE_HOME` to keep settings and chats somewhere else.
- **Context:** the panel tells the assistant which note you have open and what you selected in it. Select a paragraph, click **Ask AI about selection**, and say what to do with it. Type `@` to point it at other notes.
- **Pictures:** paste a screenshot or picture into the chat box (Ctrl+V), or drop image files on it, to ask about it: up to 6 per message, removable with the × on each thumbnail. Big pictures are shrunk to 1568 pixels on the longest side first, which is all the providers use anyway. The model has to support images (GPT, Claude, Gemini and Codex do; many local models don't, and will say so). Pictures are kept with the chat and go when you delete it.
- **Permissions:** *Ask before edits* (the default) shows each change as a word-by-word diff, with Allow, or Deny with a note saying what to do instead. *Auto-accept edits* lets changes through. *Plan only* lets it look but not change anything, and it answers with a plan. Whatever you approve, it can only touch Markdown notes inside the vault, never `.obsidian` or anything outside.
- **History:** **History** reopens earlier conversations in this vault. They are kept in `~/.worldforge/chats`.

**With Codex CLI**, Worldforge runs `codex exec` on this computer for each message, in Codex's read-only sandbox and without your own Codex config (so none of your other Codex tools or MCP servers come along). Codex reads and changes notes only through Worldforge's note tools, which it reaches over a private local address that lasts one message, so edits still show the same diff and Allow / Deny card. Chats continue Codex's own conversation, and usage counts against your ChatGPT plan.

**Chats from Claudian.** If you used the Claudian plugin in Obsidian, open **History** in the assistant and click **Import … chats from Claudian**. Worldforge finds Claudian's chat list in the vault (or the Obsidian vault folder above it), keeps the chats that belong to this vault, and copies them into its own history, tagged *Claudian*. You can read them and carry on with any provider. It only reads Claudian's and Codex's files.

- Codex chats come from Codex's own history on this computer.
- Claude chats need Claude Code's transcripts, which Claude Code deletes after 30 days by default, so older ones cannot be brought in. Worldforge says how many it had to skip.
- Importing again adds only new chats and leaves ones already here as they are.

Your messages and the notes the assistant reads are sent to the provider you picked (with Ollama or LM Studio they stay on your computer). Usage is billed by that provider.

### Relationships and family trees

**Relationships** draws every note and the ties between them. Click a note to see what it is tied to, double-click to make it the centre, and use the trail to go back. **Factions** groups people by the faction they belong to, by relationship, by link or by folder. **Add a relationship** writes the tie into the note. An article's *See its connections in the web* opens the web there.

**Family trees** draws each family whole, from `parents`, `children`, `spouse` and `siblings`.

### Find and replace

**Find and replace** changes words in every note, after showing each change. Links and property names are left alone unless you ask, so nothing breaks. **Undo** puts it all back.

### Earlier versions and backups

The clock button above a note shows its earlier versions, to compare or bring back. **Backups** keeps a copy of the whole vault for each day you use Worldforge: the last 14, then one a week for 12 weeks. A file that hasn't changed is stored once. Both are in `~/.worldforge/history`, on the same disk as everything else, so also keep a copy somewhere else.

### Images

- **Articles:** in the editor, click **+ Add image** above the preview. Choose an image from the vault, or upload one by choosing a file, dropping it or pasting it. It is saved as the portrait (`image:`) or the banner (`banner:`). Uploads go to Obsidian's attachment folder (Settings → Files and links), and existing files are never overwritten.
- **Drop or paste** a picture anywhere on an article to make it the portrait, or on the top of the page for the banner.
- **Cards** use `image:`, or else the first image players can see in the article. Articles without one get a crest.
- **Categories and folders:** on a category or subfolder page, click **+ Cover image**. It appears on that section's tile and banner. Without one, a `cover.png` or `folder.png` in the folder is used, or else the image of the folder's own note (`Marrowgate/Marrowgate.md`). Chosen covers are saved in `.worldforge/images.json`.

## Config file

```json
{
  "vault": "./my-vault",
  "port": 4317,
  "site": {
    "title": "My World",
    "outDir": "./site",
    "home": "Home.md",
    "publishFolders": ["Characters", "Locations", "Lore"],
    "excludeFolders": ["Secrets", "Sessions"],
    "players": ["Ilsa", "Bran"]
  }
}
```

## Article frontmatter

```yaml
---
type: character          # sets the category and template (character, settlement, organization, species, item, event, map…)
publish: true
summary: One line shown under the title and on cards.
quote: The sea doesn't care what you owe.
quote_author: Captain Ilsa Varn
image: "[[ilsa.png]]"    # portrait in the infobox and on cards
banner: "[[harbour.jpg]]" # wide header image
arms: "[[Arms of Ilsa.svg]]" # coat of arms, in the infobox
aliases: [Ilsa]
tags: [smuggler]
location: "[[Thornhaven]]" # any other field becomes an infobox row, and wikilinks work
gm_motive: Owes a debt…    # gm_/secret_ fields are GM only
date: 212 years ago        # for the timeline
year: -212                 # sort order on the timeline (otherwise taken from the first number in date)
---
```

The editor shows these as a form above the note; **Edit as text** switches to the lines themselves.

Notes without a `type` are grouped by their top-level folder, so `04 - NPCs/…` lands in the **NPCs** category.

Headings with nothing written under them yet, like a template's sections, are left out of the article and its contents list until you write something there. The vault health page doesn't count headings or `%% prompts %%` as writing either, so a note that is only a template still shows as empty.

### Maps

```yaml
---
type: map
image: "[[world-map.webp]]"
pins:
  - { x: 41.2, y: 55, link: "[[Marrowgate]]", label: Marrowgate }
---
```

In the editor's Read view:

- **+ Pin**, then click the map. Give the pin a category (town, ruin, tavern…) for its icon and the legend filters.
- **+ Region**: click around an area, then click the first point (or press Enter). Corners snap to the corners of regions already there, so borders meet.
- **+ Road**: click along a road, trail, river, sea route or wall, then press Enter. It snaps to pins.
- **+ Label**: write a name on the map, in any size and at an angle.
- **Move and reshape**: drag pins, labels and corners. Drag a faint dot to add a corner; double-click a corner to remove it. Where regions meet, their corners move together.
- Click anything on the map for **Change or remove**.
- **+ Fog of war**: covers the map for players. Click to reveal an area, Alt-click to cover it again. Pins under the fog are left out of the player page. The map image itself is not hidden: players who open the image file see all of it.

**Borders that change by year.** A region that links to a place takes the colour of whoever held or ruled that place (see [History](#history)); one that links to a faction, or has **Held by** filled in, takes that faction's colour. Give a region, road, label or pin a year it began or ended and it is only there in those years. A place with a `founded` year isn't on the map before it. As soon as something on the map has a year, a slider appears under it, for players too. When borders move, open the region, fill in the year under **It changed hands, or its borders moved**, and reshape the new one: the old one stays in the years before.

```yaml
regions:
  - { name: The Fens, link: "[[Marrowgate]]", points: [[10, 10], [30, 10], [30, 30]] }
  - { name: The Hills, held_by: "[[House Harrow]]", from: 1150, to: 1204, points: [[30, 10], [50, 10], [30, 30]] }
roads:
  - { name: The Salt Road, style: road, points: [[12, 14], [28, 22]] }   # road, trail, river, sea or wall
labels:
  - { text: The Grey Sea, x: 80, y: 40, size: 2.6, turn: -20 }
```

Obsidian Leaflet maps have the same tools, except fog. What you add there is kept in the note's frontmatter and shown in Worldforge, not by the Obsidian plugin.

**Maps within maps.** A place can have a map of its own: click **+ Add its map** on the place's page and choose a picture. Its pin on any other map then has **Go into its map** (or double-click the pin), and the way back up is shown above the map. This works for Leaflet maps as well. To set it by hand, write `map_of: "[[Ashford]]"` in the map's note, or `map: "[[Streets of Ashford]]"` in the place's; a map called "Ashford Map" or "Map of Ashford" is matched without either.

Add `layers: [{ name: Night, image: "[[map-night.png]]" }]` for switchable images. Leaflet blocks with several images get the same switcher.

#### Journeys

The dotted-path button on a map plans a journey. Click along the way: a pin is a stop, where one leg ends and the next begins, and anywhere else is a bend in the road. The last stop can be given a name if it has no pin. The journey is kept in the vault until you remove it.

A map needs a scale once. Click two places whose distance you know and type it in, or write `map_width: 900 miles` in the note: the distance from the map's left edge to its right.

Under the map, each leg shows its distance, its shifts (two of travel a day) and how it is travelled: on foot, riding, by cart or by boat, how far that goes in a day, the ground, and the danger. Then:

- **Write up this leg** adds it to a session prep as a journey leg: a scene like any other, with your travel notes above it. You can write in it here or in the session prep; it is the same scene. A leg called `Journey Leg: Ashford → Fenwick` that is already in the prep is used as it is.
- **Roll for an event** rolls a D6 against the danger, then who it falls to, and writes the event with the others. If the leg has a table of events for the roles, it uses that first.
- **Arrive** moves the calendar on and writes the leg in the session's quick notes.
- **Reset journey**, or **Reset leg**, starts over: rolled events are taken out, checklists are unticked, and the calendar goes back if you like. The route and everything you wrote stay. **Remove the route** takes it off the map, and leaves the prep alone.
- **Copy for Foundry** puts a whole leg on the clipboard, with its read-aloud text and events, to paste there. Its subheadings become the scenes of the days. It is on the leg in the session prep too.

Players see none of this. They can measure distances on the published map once it has a scale.

## Obsidian compatibility

- **Links:** `[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`, `![[image.png|300]]`, links to PDFs and other files, and links with extra or missing folder prefixes.
- **Formatting:** callouts (`> [!note]`), tables, frontmatter aliases and tags.
- **Templates:** the Obsidian templates folder setting, and `{{title}}` / `{{date}}` variables.
- **Plugins:** blocks from plugins such as Leaflet, Dataview and Excalidraw show a placeholder. Their contents are never published.

## Project layout

```
server/    local API that reads and writes the vault (it only answers requests from this computer)
shared/    Markdown parsing, link resolution, secrets, page layouts and theme (editor and site share these).
           Colours and fonts are at the top of theme.css; the drawings (forest, frames, sword, grain) are made
           by make-theme-art.mjs, which writes theme-art.css
src/       React editor
publish/   player site generator (site.ts), its command line (build.ts), and the styles and scripts it needs (kit.mjs)
desktop/   the Electron desktop app (main.ts starts the server and the window)
```
