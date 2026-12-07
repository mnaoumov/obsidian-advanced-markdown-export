# Advanced Markdown Export

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/mnaoumov) [![GitHub release](https://img.shields.io/github/v/release/mnaoumov/obsidian-advanced-markdown-export)](https://github.com/mnaoumov/obsidian-advanced-markdown-export/releases) [![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%27advanced-markdown-export%27%5D.downloads&label=Obsidian%20downloads)](https://community.obsidian.md/plugins/advanced-markdown-export) [![Minimum Obsidian version](https://img.shields.io/github/manifest-json/minAppVersion/mnaoumov/obsidian-advanced-markdown-export?label=Obsidian)](https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/main/manifest.json) [![Coverage: 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)](https://github.com/mnaoumov/obsidian-advanced-markdown-export)

Send someone a note and it arrives broken: the images are missing and every `[[link]]` is dead. Copying the whole folder over-shares, and copying just the `.md` under-shares. This plugin walks the note's dependencies for you and shows them as a tree of checkboxes, so you decide exactly what travels with it — then writes the bundle out with its links still working.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/images/screenshots/screenshot-desktop-1.png"><img src="images/screenshots/screenshot-desktop-1.png" alt="Attachments arrive checked, linked notes do not" width="600"></a>

<details>
<summary>More screenshots</summary>

<div>
<a href="https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/images/screenshots/screenshot-desktop-2.png"><img src="images/screenshots/screenshot-desktop-2.png" alt="Tick a linked note and it expands one level deeper" width="600"></a>
<a href="https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/images/screenshots/screenshot-desktop-3.png"><img src="images/screenshots/screenshot-desktop-3.png" alt="Listed once, and mirrored wherever it repeats" width="600"></a>
<a href="https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/images/screenshots/screenshot-desktop-4.png"><img src="images/screenshots/screenshot-desktop-4.png" alt="Export a folder and every note in it is a root" width="600"></a>
<a href="https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/images/screenshots/screenshot-desktop-5.png"><img src="images/screenshots/screenshot-desktop-5.png" alt="Bulk selection, without ticking a hundred boxes" width="600"></a>
<a href="https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/images/screenshots/screenshot-mobile-1.png"><img src="images/screenshots/screenshot-mobile-1.png" alt="Attachments arrive checked, linked notes do not" width="270"></a>
<a href="https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/images/screenshots/screenshot-mobile-2.png"><img src="images/screenshots/screenshot-mobile-2.png" alt="Tick a linked note and it expands one level deeper" width="270"></a>
<a href="https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/images/screenshots/screenshot-mobile-3.png"><img src="images/screenshots/screenshot-mobile-3.png" alt="Listed once, and mirrored wherever it repeats" width="270"></a>
<a href="https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/images/screenshots/screenshot-mobile-4.png"><img src="images/screenshots/screenshot-mobile-4.png" alt="Export a folder and every note in it is a root" width="270"></a>
<a href="https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/images/screenshots/screenshot-mobile-5.png"><img src="images/screenshots/screenshot-mobile-5.png" alt="No folder picker on a phone, so it asks" width="270"></a>
</div>

</details>

<!-- markdownlint-enable MD033 -->

## Demo vault

**The documentation is a demo vault.** Every feature has a note that explains what it does, with a worked example graph you can export yourself.

**[Start reading here](<./demo-vault/00 Start.md>)** — it is plain markdown, so it works on `GitHub` with nothing installed.

A copy of the vault ships with every release. You can access it via any of the following:

1. Running the `Advanced Markdown Export: Open demo vault` command, on desktop. The command is not available on mobile, so use the next option there.
2. Downloading `advanced-markdown-export-demo-vault.zip` from the [Releases](https://github.com/mnaoumov/obsidian-advanced-markdown-export/releases). It unzips into a single `advanced-markdown-export-demo-vault-<version>` folder.
3. Browsing its source in [`demo-vault/`](./demo-vault/README.md) in this repository.

## What it does

**Attachments and linked notes are not the same thing, so they do not get the same default.** An embedded image is part of the note; a linked note is a separate document you may or may not want to hand over. So attachments arrive **checked** and linked notes arrive **unchecked**:

```text
[x] A.md
  [x] A1.jpg
  [x] A2.jpg

  [ ] B.md
```

**Depth is driven by your ticks, not by a number you guess up front.** Tick `B.md` and it expands, applying the same rule one level deeper — `B`'s attachments come in checked, `B`'s own linked notes do not:

```text
[x] A.md
  [x] A1.jpg
  [x] A2.jpg
  [x] B.md
    [x] B3.jpg
    [x] B4.jpg
    [ ] C.md
```

**The export has many roots.** Start from one note, from a multi-selection in the file explorer, or from a whole folder — every note in it becomes a root, and the tree becomes a forest.

**The notes that point at a note can travel with it.** A hub or topic note is usually shared together with the notes that link to it. Turn on **Offer backlinks** and each note's row also lists the notes linking to it, marked **Links here**. They arrive unchecked whatever the linked-note default says, and one expands only when you tick it.

**A running total, before you commit to it.** The dialog keeps a live file count and total size above the tree, so "is this export getting huge?" is answered while you are still ticking rather than after the bundle is written.

**Links that survive the trip.** By default the bundle keeps its vault-relative structure, so links between included files still resolve after extraction. Links to files you left out are handled by a policy you choose rather than silently breaking.

**Names that carry their context.** A copy that leaves the vault leaves its folder and its note behind, so it can take them along in its name. Set a **File name pattern** such as `{{noteTitle}} - {{fileName}}`, and `Scan.pdf` from a note titled `Passport renewal` travels as `Passport renewal - Scan.pdf`. Pick a **Layout**: the vault's folders, the vault's folders minus the parents every file shares, or one flat folder. The tree shows each file's outgoing name and lets you rename any one of them. When two names meet in one folder, both get their folder names in front, and the rows are marked. Links between exported files are rewritten to follow, a signature such as `Scan.pdf.p7s` keeps its file's new name, and the vault itself never changes.

**An export that explains itself.** Turn on **Write a README into the bundle**, and the bundle carries a `README.md` that lists each file and says what it is: a note you picked, or a file that came along with one. **Copy message text** in the dialog copies a short description of the export (what it holds, how big it is, the notes in it) to paste into the e-mail it travels with. And **Log exports in the note**, off by default, adds a line under `## Export log` at the end of the note you exported: when, as what, which files and, if you type it in the dialog's **Sent to** field, who it was for.

## Usage

- Right-click a note in the file explorer → **Export with dependencies**.
- Right-click a folder → every note in it becomes a root.
- Select several files, right-click → **Export with dependencies**.
- Command palette → **Export active note with its dependencies**.
- Command palette → **Export the whole vault**.
- Right-click an attachment → **Export a renamed copy**, which writes that one file, named by the pattern, without its note.

On the desktop, **Export** opens a system directory picker, so the bundle can land anywhere — including outside your vault. On mobile there is no such picker, so it goes to a vault-relative folder instead. Either way, turning on **Create a ZIP archive** gives you a single `.zip` rather than a folder.

The **Format** dropdown under the tree turns the same selection into one document instead of a bundle: an **EPUB book** with a chapter per checked note, or a **PDF document** with each note starting on a new page. On a phone the PDF goes through the system print dialog, where **Save as PDF** saves it; that needs Obsidian 1.15.0 or later. Both are rendered the way Reading view shows them, embedded images included, and a link to another checked note jumps to it inside the document. The **Export format** setting picks which one the dropdown starts on. A book exported from a single note takes its title, author, language and cover image from that note's `title`, `author`, `language` and `cover` properties. Each note is headed by its title once: the **Note title** setting picks it from the note's leading level-1 heading, its `title` property or its file name, in the order you choose, and a note whose own heading already says it gets no second heading above it. A note whose three disagree is named in the completion notice.

When the export is written, `Advanced Markdown Export` opens it, as Obsidian's own **Export to PDF** opens the PDF it writes: a bundle folder in your file manager, and a ZIP, an EPUB or a PDF in the app your system opens it with. The **After export** setting changes that to **Show it in its folder** or **Do nothing**. Whichever you pick, the notice that reports the export has **Open** and **Show in folder** buttons. On a phone, **Open** hands the file to the app that opens its type, and **Show in file explorer** reveals it in Obsidian's file explorer.

A long export shows its progress in a notice with a **Cancel** button: the files written so far, or the notes rendered so far for an EPUB or a PDF. **Cancel** stops between files. A bundle keeps the files already written, and a ZIP is written with them. An EPUB or a PDF is written only once every note is rendered, so a cancelled one writes nothing.

Notes built on `Dataview` or `Tasks` queries can travel as their results: turn on **Render plugin code blocks** and each query is replaced in the export by what it renders, converted to markdown, so a reader without the plugin sees the list rather than the query.

## See also

[My other Obsidian resources](https://mnaoumov.dev/obsidian/)

| Plugin | Features | How `Advanced Markdown Export` differs |
| --- | --- | --- |
| [`Canvas Bundle`](https://community.obsidian.md/plugins/canvas-bundle) | Canvas ZIP with its notes and attachments | Different starting point: notes/folders; copies canvases unchanged |
| [`Cluster Export`](https://community.obsidian.md/plugins/cluster-export) | Graph cluster pruning; Markdown/assets export; optional sync; desktop-only | Alternative selection: file tree; one-time export |
| [`Codex Share`](https://community.obsidian.md/plugins/codex-share) | Property-selected notes and embeds synced to an external AI folder; no link traversal | Alternative workflow: reviewed bundle export with linked-note traversal |
| [`Copy Notes to Vault`](https://community.obsidian.md/plugins/copy-notes-to-vault) | Tree-selected notes and attachments copied to another vault; no link traversal; desktop-only | Broader collection: follows links between notes |
| [`Document Exporter`](https://community.obsidian.md/plugins/document-exporter) | Selected notes, folders or query results; Markdown bundle, HTML, PDF, DOCX or EPUB; merged export; progress with cancel; no linked-note traversal | Overlapping formats (Markdown bundle, EPUB, PDF); adds: linked notes and attachments offered in a tree; no DOCX or HTML |
| [`EPUB Exporter`](https://community.obsidian.md/plugins/epub-exporter) | EPUB of a note, a book note's embedded chapters or a folder; chapter sidebar and reordering; book metadata from properties | Same EPUB output; different selection: notes reached through links, picked in a tree; also Markdown bundles and PDF |
| [`Export Markdown ZIP`](https://community.obsidian.md/plugins/export-markdown-zip) | Recursive note/attachment ZIP; relative-link rewrites; desktop-only | Same ZIP goal; per-file selection; mobile too |
| [`Inkbound`](https://community.obsidian.md/plugins/inkbound) | EPUB of a note, a book folder or a note plus its linked notes; preview; covers and metadata from properties; e-reader delivery | Same EPUB goal for linked notes; adds: per-file choices at any depth, Markdown bundles and PDF; no e-reader delivery |
| [`Kindle`](https://community.obsidian.md/plugins/obsidian-kindle-export) | One note with its embedded notes and images as EPUB, sent to a Kindle or PocketBook; merged Markdown | Different collection: linked notes become chapters or separate files; no e-reader delivery |
| [`Linked Note Exporter`](https://community.obsidian.md/plugins/linked-note-exporter) | Folder/ZIP export; notes and attachments; link-depth limit; backlinks; exclusions | Same bundle goal; reviewed file tree with per-file choices; no depth setting |
| [`markdown export`](https://community.obsidian.md/plugins/obsidian-markdown-export-plugin) | Note/folder export with images and embeds; Markdown or HTML; no linked-note traversal | Broader file collection: offers linked notes individually; EPUB and PDF instead of HTML |
| [`Markdown to CHM`](https://community.obsidian.md/plugins/md-to-chm) | One or many notes with attachments compiled to a CHM help file; links rewritten to its pages; Windows-only | Same rendered single-document idea; different formats: EPUB and PDF, and Markdown bundles; linked notes offered in a tree |
| [`Note Courier`](https://community.obsidian.md/plugins/note-courier) | One note and its images copied to another vault through the clipboard; desktop-only | Broader collection: linked notes and any attachment; writes a bundle rather than into a vault |
| [`NoteParcel`](https://community.obsidian.md/plugins/vault-bridge-toolkit) | Selected notes/folders and attachments copied to another vault; no link traversal; desktop-only | Broader collection: follows links between notes |
| [`Obsidian Bundler`](https://github.com/zombie110year/obsidian-bundler) | Unlisted; recursively flattens notes/attachments into one directory; no selection | Same bundle goal; preserves separate paths and offers per-file choices |
| [`Share as ZIP`](https://community.obsidian.md/plugins/share-as-zip) | Recursive linked-note/attachment ZIP; preset exclusions | Same ZIP goal; preview and per-file selection before writing |
| [`Smart Export`](https://community.obsidian.md/plugins/smart-export) | Depth-limited traversal; backlinks; merges notes into Markdown/XML for reading or AI | Different output: separate notes with attachments, or an EPUB or PDF; no merged Markdown or XML |
| [`Trans Vault`](https://community.obsidian.md/plugins/transvault) | Copy/move to another vault; reviewed direct-link tree; desktop-only | Broader destination: bundle anywhere; follows links as deep as selected |

Last searched for similar plugins on 2026-11-25.

## Installation

The plugin is available in [the official Community Plugins repository](https://community.obsidian.md/plugins/advanced-markdown-export).

### Beta versions

To install the latest beta release of this plugin (regardless if it is available in [the official Community Plugins repository](https://community.obsidian.md) or not), follow these steps:

1. Ensure you have the [BRAT plugin](https://community.obsidian.md/plugins/obsidian42-brat) installed and enabled.
2. Click [Install via BRAT](https://intradeus.github.io/http-protocol-redirector?r=obsidian://brat?plugin=https://github.com/mnaoumov/obsidian-advanced-markdown-export).
3. An Obsidian pop-up window should appear. In the window, click the `Add plugin` button once and wait a few seconds for the plugin to install.

## Debugging

By default, debug messages for this plugin (id: `advanced-markdown-export`) are hidden.

If you need to enable them, refer to the [documentation](https://mnaoumov.dev/obsidian-lib/guides/debugging/).

## Changelog

All notable changes to this project will be documented in the [CHANGELOG](./CHANGELOG.md).

## Contributing

Contributions are welcome — see [CONTRIBUTING](./CONTRIBUTING.md) to get set up.

## Support

<!-- markdownlint-disable MD033 -->

<a href="https://www.buymeacoffee.com/mnaoumov" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="60" width="217"></a>

<!-- markdownlint-enable MD033 -->

### Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-advanced-markdown-export/issues/new/choose), not as blank issues.

To report a bug from inside Obsidian, run the `Advanced Markdown Export: Report a bug` command. It opens the bug form with the plugin version, the Obsidian version and your operating system already filled in.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-advanced-markdown-export/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

## License

© [Michael Naumov](https://github.com/mnaoumov/)
