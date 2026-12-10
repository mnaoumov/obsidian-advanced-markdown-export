# Advanced Export

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/mnaoumov) [![GitHub release](https://img.shields.io/github/v/release/mnaoumov/obsidian-advanced-markdown-export)](https://github.com/mnaoumov/obsidian-advanced-markdown-export/releases) [![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%27advanced-markdown-export%27%5D.downloads&label=Obsidian%20downloads)](https://community.obsidian.md/plugins/advanced-markdown-export) [![Minimum Obsidian version](https://img.shields.io/github/manifest-json/minAppVersion/mnaoumov/obsidian-advanced-markdown-export?label=Obsidian)](https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/main/manifest.json) [![Coverage: 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)](https://github.com/mnaoumov/obsidian-advanced-markdown-export)

Exports a note together with the files it depends on, picked in a tree of checkboxes, and writes the bundle with its links still working.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/images/films/export-note.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/mnaoumov/obsidian-advanced-markdown-export/HEAD/images/films/export-note.png"><img src="images/films/export-note.gif" alt="A note is right-clicked in the Files pane and exported with dependencies: its pictures arrive ticked in the tree, a linked note is ticked and brings its receipt, and Export writes five files to a folder" width="600"></picture></a>

<!-- markdownlint-enable MD033 -->

- Attachments arrive ticked and linked notes wait, so you decide how deep the export goes, one tick at a time.
- Links between exported files keep working, and links to files you left out follow a policy you choose.
- Start from a note, a selection, a folder or the whole vault, on desktop and on mobile.
- Write a folder, a ZIP, an EPUB book or a PDF document from the same selection.

## Quick start

1. Install `Advanced Export` (formerly `Advanced Markdown Export`) from [the official Community Plugins repository](https://community.obsidian.md/plugins/advanced-markdown-export) and enable it.
2. Right-click a note in the Files pane and choose `Export with dependencies`, tick what should travel with it, and press `Export`.

The documentation is an interactive demo vault, with a worked example graph to export yourself. You can open it by:

1. [Browsing it online](https://mnaoumov.dev/obsidian-advanced-markdown-export/), with nothing installed.
2. Running the `Advanced Export: Open demo vault` command, on desktop.
3. Downloading `advanced-markdown-export-demo-vault.zip` from the [Releases](https://github.com/mnaoumov/obsidian-advanced-markdown-export/releases).

## Feature tour

### A tree of what the note depends on

Attachments are part of a note, so they arrive ticked; a linked note is a separate document, so it arrives unticked. Tick one and it expands, with the same rule one level deeper, and untick it to take back what it brought in. A file reached twice is listed once and mirrored where it repeats, and a live count and size sit above the tree.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/images/screenshots/screenshot-desktop-3.png"><img src="images/screenshots/screenshot-desktop-3.png" alt="Listed once, and mirrored wherever it repeats" width="600"></a>

<!-- markdownlint-enable MD033 -->

More: [Exporting](https://mnaoumov.dev/obsidian-advanced-markdown-export/guides/exporting/), [Example graph](https://mnaoumov.dev/obsidian-advanced-markdown-export/guides/example-graph/)

### Many roots: notes, selections, folders, the vault

Start from a note, a multi-selection in the Files pane, a folder or the whole vault, and every note in it becomes a root of its own. **Offer backlinks** also lists the notes that link to a note, so a hub note can travel with the notes that point at it.

More: [Exporting](https://mnaoumov.dev/obsidian-advanced-markdown-export/guides/exporting/), [What arrives checked](https://mnaoumov.dev/obsidian-advanced-markdown-export/guides/settings/#what-arrives-checked)

### Links that survive the trip

Links between exported files are rewritten to resolve inside the bundle, and links to files you left out are kept, turned into text or removed, as you choose. Pick a **Layout** and a **File name pattern** such as `{{noteTitle}} - {{fileName}}`, and `Scan.pdf` from a note titled `Passport renewal` travels as `Passport renewal - Scan.pdf`, with every link following it.

More: [Names that carry their context](https://mnaoumov.dev/obsidian-advanced-markdown-export/guides/exporting/#names-that-carry-their-context)

### A folder, a ZIP, an EPUB or a PDF

The **Format** dropdown turns the same selection into an **EPUB book** with a chapter per note or a **PDF document** with each note on a new page, rendered as Reading view shows it. A book exported from one note takes its title, author, language and cover from that note's properties. On a phone the PDF goes through the system print dialog.

More: [One document instead of a bundle](https://mnaoumov.dev/obsidian-advanced-markdown-export/guides/exporting/#one-document-instead-of-a-bundle-epub-and-pdf)

### An export that explains itself

The bundle can carry a `README.md` saying what each file is, **Copy message text** copies a short description for the e-mail it travels with, and **Log exports in the note** records when and to whom a note was sent. `Dataview` and `Tasks` queries can travel as their rendered results.

More: [Telling the reader what they got](https://mnaoumov.dev/obsidian-advanced-markdown-export/guides/exporting/#telling-the-reader-what-they-got), [`Dataview` and `Tasks` queries](https://mnaoumov.dev/obsidian-advanced-markdown-export/guides/exporting/#dataview-and-tasks-queries)

## Documentation

- [Documentation](https://mnaoumov.dev/obsidian-advanced-markdown-export/): the demo vault as a website, one guide per feature.
- [Settings](https://mnaoumov.dev/obsidian-advanced-markdown-export/guides/settings/): every option, from what arrives checked to what gets written.
- [Where it goes](https://mnaoumov.dev/obsidian-advanced-markdown-export/guides/exporting/#where-it-goes) and [After the export](https://mnaoumov.dev/obsidian-advanced-markdown-export/guides/exporting/#after-the-export): the destination on desktop and mobile, and what opens when it is written.
- [Screenshots](https://github.com/mnaoumov/obsidian-advanced-markdown-export/tree/HEAD/images/screenshots): the export tree on desktop and on a phone.
- [Debugging](https://mnaoumov.dev/obsidian-lib/guides/debugging/): debug messages for this plugin (id: `advanced-markdown-export`) are hidden by default.
- [Changelog](https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/CHANGELOG.md)
- [Contributing](https://github.com/mnaoumov/obsidian-advanced-markdown-export/blob/HEAD/CONTRIBUTING.md)
- [Beta versions](https://github.com/mnaoumov/obsidian-advanced-markdown-export/releases): install the latest beta with [BRAT](https://community.obsidian.md/plugins/obsidian42-brat), by clicking [Install via BRAT](https://intradeus.github.io/http-protocol-redirector?r=obsidian://brat?plugin=https://github.com/mnaoumov/obsidian-advanced-markdown-export).

## See also

[My other Obsidian resources](https://mnaoumov.dev/obsidian/)

| Plugin | Features | How `Advanced Export` differs |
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

## Support

<!-- markdownlint-disable MD033 -->

<a href="https://www.buymeacoffee.com/mnaoumov" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="60" width="217"></a>

<!-- markdownlint-enable MD033 -->

### Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-advanced-markdown-export/issues/new/choose), not as blank issues.

To report a bug from inside Obsidian, run the `Advanced Export: Report a bug` command. It opens the bug form with the plugin version, the Obsidian version and your operating system already filled in.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-advanced-markdown-export/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

## License

© [Michael Naumov](https://github.com/mnaoumov/)
