# Exporting

An export starts from a set of **roots** and grows downwards through their dependencies. You can start one from any of these:

- Right-click a note in the file explorer and choose **Export with dependencies**.
- Right-click a folder — every note inside it becomes a root of its own.
- Select several files, then right-click — each selected file is a root.
- Run the `Export active note with its dependencies` command.
- Run the `Export the whole vault` command — every note in the vault becomes a root.

```code-button
---
caption: Open the export dialog for the example note
---
await require('/demoSetup.ts').openExportDialogForExampleNote(app);
```

Manual equivalent: right-click `Example/A.md` in the file explorer and choose **Export with dependencies**.

## The defaults, and why

Attachments arrive **checked**; linked notes arrive **unchecked**.

That asymmetry is the point of the plugin. An embedded image is part of the note — send the note without it and the recipient gets a broken page. A linked note is a separate document: it may be relevant background, or it may be a private journal entry you never meant to hand over. Worse, including it drags in *its* attachments and *its* links, so a default of "include everything" quietly turns one note into a hundred.

Both defaults are settings, so if your vault works the other way round you can flip them — see [03 Settings](<./03 Settings.md>).

## Depth is something you do, not something you type

There is no "export to depth 3" box to guess at. Tick a linked note and it expands, applying the same rule one level further down: its attachments come in checked, its own linked notes do not. Keep ticking and the tree keeps growing.

The **Maximum traversal depth** setting is only a safety cap on that growth, not the control. Nothing is walked until you ask for it, which is what keeps a folder of a few thousand notes from freezing the dialog when you open it.

## What the dialog tells you

Above the tree is a running **file count and total size**, updated as you tick. It is the answer to "is this export getting huge?" — the question that decides whether you send a folder or reconsider what you included, and the one thing no comparable plugin shows you.

Along the top are the bulk actions:

- **Expand all** / **Collapse all** — expand-all is bounded by the traversal cap, which is the other job that setting does.
- **Check attachments** — ticks every attachment currently in the tree, wherever it sits.
- **Invert** — swaps checked for unchecked across everything that has a file behind it.
- **Clear** — unticks everything. With nothing selected there is nothing to export, so the **Export** button turns itself off.

## Unticking takes back what ticking brought in

Ticking a note pulls its attachments in with it. Unticking it puts them back — but only the ones nothing else still wants. If `A1.png` hangs off both `A` and `C` and you untick `C`, `A1.png` stays, because `A` is still checked and still needs it.

Roots are the exception: those are your explicit picks, so unticking something else never drops one.

## Files that appear more than once

A graph is not a tree. The same file can be reached by two different paths, or a chain of links can lead back where it started.

The first place a file appears **owns** it: that is the live checkbox, and that is where its dependencies expand. Anywhere else it turns up — down a second path, or looping back on itself — it renders greyed out and disabled, mirroring whatever the first occurrence says. Click it to jump to the one that counts.

So a cycle cannot expand forever, a file is never exported twice, and the checkbox for a given file never moves around on you.

## What you get

By default the bundle keeps the folder structure it had in the vault, so links between the files you included resolve after unzipping without being touched, and two files that share a name cannot overwrite each other.

The **Layout** dropdown under the tree changes that for one export, and the **Layout** setting picks where it starts:

- **Vault folders**: every file at its vault path. This is the default.
- **Vault folders, shared parents removed**: the parent folders that every exported file shares are left out. Export `Example/A.md` with its images and you get `A.md` and `Attachments/A1.png`, not `Example/A.md` and `Example/Attachments/A1.png`.
- **One folder**: every file side by side in the bundle itself.

Links pointing at files you left out are the one case that needs a decision — the **Dangling links** setting makes it.

### Names that carry their context

A file that leaves the vault leaves its folder and its note behind. `Scan.pdf` meant something next to the note that embeds it. In someone's downloads folder it means nothing. The **File name pattern** setting names every exported file instead, from these tokens:

- `{{fileName}}`: the file's own name, without its extension.
- `{{folderName}}`: the name of the folder it sits in.
- `{{noteFileName}}`: the name of the note it belongs to. For a note that is the note itself. For an attachment it is the note it was reached from in the tree.
- `{{noteTitle}}`: that note's `title` property, or its name when it has none.
- `{{date:YYYY-MM-DD}}`: the date of the export, in any [moment.js format](https://momentjs.com/docs/#/displaying/format/).

The tokens are written the way `Custom Attachment Location` writes them, so a pattern from one plugin reads the same in the other. The default is `{{fileName}}`, which keeps every name. With `{{noteTitle}} - {{fileName}}`, a `Scan.pdf` embedded in a note titled `Passport renewal` travels as `Passport renewal - Scan.pdf`. The extension always stays. Characters that a file system does not accept, such as `:` or `/`, become `-`.

When a file lands anywhere but its vault path, its row in the tree shows where, after an arrow: `→ Passport renewal - Scan.pdf`. The pencil on a row renames that one file for this export. Clear the name to go back to the pattern's.

A detached signature follows its file. `Scan.pdf.p7s` (or `.sig`, `.asc`) next to `Scan.pdf` becomes `Passport renewal - Scan.pdf.p7s`, so renaming never splits the pair. It has no pencil of its own.

When two files would land under one name in one folder, which happens easily in **One folder**, both get their folder names in front, nearest first, until they differ: `X/A.png` and `Y/A.png` become `X - A.png` and `Y - A.png`. If even the whole path cannot tell them apart, a number is added: `A (2).png`. Both rows are marked in the tree, so nothing is renamed behind your back.

Whenever a file moves or is renamed, every link to it from another exported note is rewritten to point at its new place. A wikilink gets the full path from the bundle's top, as `[[Notes - B]]`. A markdown link gets the path from the linking note, as `[text](<../Other/B.md>)`. Its heading, its alias and the `!` of an embed are kept. The vault itself never changes. Only the copies are named and linked differently.

### One attachment on its own

Right-click an attachment and choose **Export a renamed copy** to send just that file, without its note. It takes the same pattern, with `{{noteFileName}}` and `{{noteTitle}}` taken from a note that links to it. On the desktop a save dialog opens with the new name filled in. On mobile the copy goes where an EPUB would. A detached signature next to it is written alongside under the same new name.

That rewriting applies to markdown. Every other file is copied byte for byte, a canvas included — so a canvas node pointing at a file you excluded keeps that node as it was, whatever the setting says.

### `Dataview` and `Tasks` queries

A note built on a `Dataview` or `Tasks` query is only a query on disk. Send it to someone without that plugin and they get the query text, not the list it shows you.

Turn on **Render plugin code blocks** and each such block is replaced in the exported note by what it renders, converted to markdown: a table stays a table, a task list stays a list. The **Rendered code block languages** setting says which blocks count; it starts with `dataview`, `dataviewjs` and `tasks`. Links inside the rendered output follow the **Dangling links** setting like any other link.

It is off by default, because a recipient who has the plugin may want the live query rather than a snapshot. Only blocks at the start of a line are rendered: a query inside a list, a quote or a callout stays as written. A block whose plugin is not installed, or that renders nothing, also stays as written.

### Telling the reader what they got

Three extras help when the export goes to someone else:

1. **Write a README into the bundle** adds a `README.md` at the bundle's top. It links every file and says what it is: a note you picked, or a file that came along with one, and which one. It is written last, and not at all when you cancel, so it never lists a file that is missing.
2. **Copy message text**, next to **Export** in the dialog, copies a short description of the export as it stands: what it holds, how big it is and the notes in it, plus a pointer to the README when one is written. Paste it into the e-mail the export travels with.
3. **Log exports in the note** adds a line under `## Export log` at the end of the note you exported, such as `- 2026-12-04 09:05: exported as a ZIP archive with 3 files (A.md, B.md, map.png), sent to Ann`. The plugin cannot know who the export is for, so the dialog shows a **Sent to** field while this setting is on. The file names are plain text, not links, so the log never adds dependencies to the next export. A folder or whole-vault export logs nothing.

## One document instead of a bundle: EPUB and PDF

The **Format** dropdown under the tree decides what the selection becomes. **Markdown files** is the bundle described above. The other two turn the checked notes into a single document, rendered the way Reading view shows them:

- **EPUB book** — a chapter per note, in tree order, with a table of contents. Images the notes embed are packed into the book. Works on every platform.
- **PDF document** — each note starts on a new page, printed in the light theme with your theme and snippets applied, on the **PDF page size** you chose. On a phone it opens the system print dialog, where **Save as PDF** saves the file and picks where it goes; that needs Obsidian 1.15.0 or later, and an older phone app does not offer the format.

When you export a single note as an EPUB book, that note's properties describe the book, each falling back on its own when it is missing:

- `title`: the title an e-reader shelves the book under. Without it, the book is named after the note.
- `author` (or `authors`): one name or a list of them. A wikilink to a person's note gives its display text.
- `language` (or `lang`): a language tag such as `en` or `pt-BR`. Without one, Obsidian's interface language is used.
- `cover`: an image in your vault, given as a path, a wikilink or an embed, for example `"[[Cover.png]]"`. A web address is not fetched.

A folder or a multi-selection has no single note to speak for it, so its book takes the defaults.

Only notes become chapters or pages. An attachment travels only as what a note embeds, so ticking an image on its own adds nothing.

Links are settled for a document that has no vault around it. A link to another checked note jumps to that note inside the document. A link or embed whose target you left out follows **Dangling links**: kept as it is (a link then opens the note in Obsidian through an `obsidian://` link, and an embed stays rendered), replaced by its text, or removed. A link that points at nothing becomes its text.

`Dataview` and `Tasks` blocks render here whatever **Render plugin code blocks** says, because the document is what Reading view shows.

## Where it goes

On the desktop, choosing **Export** opens a system directory picker, so the bundle can land anywhere — including outside your vault. An EPUB or a PDF gets the system save dialog instead, named by the **File name pattern** applied to what you exported. A folder fills `{{fileName}}` and `{{noteTitle}}` with its own name, and a multi-selection with `Export`.

On mobile there is no such picker, so the bundle goes to a vault-relative folder instead: the **Output folder** setting if you have set one, otherwise a folder you are asked to name once per export. Turn on **Create a ZIP archive** and you get a single `.zip` instead of a folder, on either platform. An EPUB lands in the same place, as `<name>.epub`.

## A long export

A long export shows its progress in a notice with a **Cancel** button: the files written so far, or the notes rendered so far for an EPUB or a PDF. **Cancel** stops between files, never in the middle of one. A bundle keeps the files already written, and a ZIP is written with them. An EPUB or a PDF is written only once every note is rendered, so a cancelled one writes nothing.

## After the export

Once the export is written it opens, as Obsidian's own **Export to PDF** opens the PDF it writes. On the desktop a bundle folder opens in your file manager, and a ZIP, an EPUB or a PDF opens in the app your system uses for it. On mobile the file goes to the app that opens its type, and a bundle folder is revealed in the file explorer.

The **After export** setting picks something else: **Show it in its folder** shows the result selected in the folder that holds it, and **Do nothing** leaves it alone. Whatever it says, the notice reporting the export carries an **Open** and a **Show in folder** button, so the other choice is one click away while the notice is up. A cancelled export opens nothing.
