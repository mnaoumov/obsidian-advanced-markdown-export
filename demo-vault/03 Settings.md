# Settings

Open **Settings -> Community plugins -> `Advanced Export`**. Each option below lists the setting key stored in the plugin's `data.json`.

## What arrives checked

- `shouldCheckAttachmentsByDefault`
  - whether an attachment is checked when it first appears. On, because an embedded image is part of the note.
- `shouldCheckLinkedNotesByDefault`
  - whether a linked note is checked when it first appears. Off, because a linked note is a separate document and pulling it in pulls in its dependencies too.
- `shouldTreatEmbedsAsAttachments`
  - whether an embedded markdown note counts as an attachment rather than a linked note, and so takes the attachment default instead. An embed reads as part of its host note, which is the argument for turning this on.

## How far the walk goes

- `maxTraversalDepth`
  - a safety cap on how deep the tree may grow. Not the depth control — depth is driven by which notes you tick. The cap only stops a pathological graph from expanding without bound.
- `shouldIncludeSubfolders`
  - whether a folder root also takes the notes of its subfolders as roots.
- `shouldOfferBacklinks`
  - whether a note's row also offers the notes that link **to** it, marked `Links here`, beside the ones it links to. Off by default, because a hub note can have hundreds of backlinks. A backlink row always arrives unchecked, whatever `shouldCheckLinkedNotesByDefault` says; tick one to include it, and it expands like any other note.
- `ignoredFolders`
  - files matching these are never offered as dependencies. One entry per line: a vault-relative path or folder (`Archive`), a glob (`**/*.canvas`, where `*` is part of a name, `**` any folders, `?` one character and `[abc]` one of them; a glob with no `/` matches a name in any folder), or a regular expression between slashes (`/draft\.md$/`). Letter case is ignored. Write a literal `*`, `?`, `[` or `\` in a folder name with a `\` before it (`Notes \[old]`); entries saved by an earlier version are converted that way when the plugin loads.
- `ignoredTags`
  - notes carrying these tags are never offered as dependencies.

## What gets written

- `afterExportAction`
  - what happens once an export is written: `Open` (the default, as Obsidian's own **Export to PDF** opens the PDF it writes), `ShowInFolder` or `DoNothing`. The notice that reports the export offers **Open** and **Show in folder** buttons either way. See [01 Exporting](<./01 Exporting.md>).
- `exportFormat`
  - the format the export dialog starts on: `Markdown` (the bundle), `Epub` or `Pdf`. You can still switch it in the dialog for one export. `Pdf` on a phone needs Obsidian 1.15.0 or later; an older phone app starts the dialog on `Markdown` instead.
- `exportLayout`
  - where the files of a Markdown bundle land: `VaultStructure` (every file at its vault path, the default), `Trimmed` (the parent folders all files share are left out) or `Flat` (every file in one folder). You can still switch it in the dialog for one export. See [01 Exporting](<./01 Exporting.md>).
- `fileNamePattern`
  - the name each exported file takes, without its extension. `{{fileName}}` by default, which keeps every name. The tokens are `{{fileName}}`, `{{folderName}}`, `{{noteFileName}}`, `{{noteTitle}}` and `{{date:<format>}}`. It also names an EPUB or a PDF, and the file that **Export a renamed copy** writes. A token the plugin does not know is refused when you type it.
- `pdfPageSize`
  - the paper size of a PDF export: `A3`, `A4`, `A5`, `Legal`, `Letter` or `Tabloid`. `Letter` by default, as Obsidian's own **Export to PDF**.
- `noteTitleSource`
  - where the title a PDF or an EPUB shows above each note comes from, as an order: the first source the note has wins. `HeadingTitleFileName` by default (its leading level-1 heading, then its `title` property, then its file name); also `TitleHeadingFileName`, `HeadingFileName`, `TitleFileName`, `FileName`, and `None`, which adds no title. The title is shown once: a note that opens with a heading saying it gets no second heading above it, where Obsidian's own **Include file name as title** prints it twice. A note whose file name, `title` and leading heading disagree is named in the completion notice, ignoring case, spacing and the characters a file name cannot hold.
- `outputFolderPath`
  - the vault-relative folder bundles and EPUB books are written to **on mobile**, where there is no system directory picker. Leave it empty to be asked to name one each time. On the desktop it is not read at all: choosing Export opens a directory picker, so the bundle can land anywhere, including outside the vault.
- `shouldCreateZip`
  - compress the bundle into a single `.zip` instead of writing a folder.
- `shouldWriteContextReadme`
  - add a `README.md` at the top of a Markdown bundle that links each file and says what it is: a note you picked, or a file that came along with one. Off by default. If the bundle already has a `README.md` at its top, the plugin's one is called `README (export).md`.
- `shouldLogExports`
  - after an export, add a line under `## Export log` at the end of the note you exported: when, as what, which files and who it was for. The export dialog then shows a **Sent to** field for that last part. Off by default, because it changes the note. A folder or whole-vault export logs nothing, and a cancelled export logs nothing. The line is written after the export, so the exported copy never carries it.
- `shouldRenderPluginCodeBlocks`
  - replace each plugin code block, such as a `Dataview` or `Tasks` query, with what it renders, converted to markdown. Off by default: a recipient who has the plugin may want the live query.
- `renderedCodeBlockLanguages`
  - the code block languages that count as plugin code blocks. Starts as `dataview`, `dataviewjs` and `tasks`.
- `danglingLinkAction`
  - what happens to a link pointing at a file you left out: keep it as it is, replace it with its display text, or remove it entirely.
