import type { ReadonlyDeep } from 'type-fest';

import { PATH_ENTRY_SYNTAX_VERSION } from './legacy-ignored-folders.ts';

/**
 * What happens once an export has been written. Stored by value. Whichever it is, the completion notice
 * still offers its Open and Show in folder buttons.
 */
export enum AfterExportAction {
  /**
   * Nothing: the notice's buttons are the only way to the result.
   */
  DoNothing = 'DoNothing',

  /**
   * Open the result with the system's default app - a folder in the file manager, a PDF in the PDF
   * viewer. The default, because Obsidian's own **Export to PDF** always opens what it wrote.
   */
  Open = 'Open',

  /**
   * Show the result selected in its folder.
   */
  ShowInFolder = 'ShowInFolder'
}

/**
 * What the export produces. Stored by value, so it needs no serializer of its own.
 */
export enum ExportFormat {
  /**
   * One `.epub` book, a chapter per note, its embedded images packed in. Works on every platform.
   */
  Epub = 'Epub',

  /**
   * The chosen files themselves, structure and links kept - the plugin's original output.
   */
  Markdown = 'Markdown',

  /**
   * One `.pdf` document, a note per page run. Printed by Electron on desktop, and by the system print dialog on a phone (Obsidian 1.15.0 or later).
   */
  Pdf = 'Pdf'
}

/**
 * Where each file of a Markdown bundle lands inside it. Stored by value.
 */
export enum ExportLayout {
  /**
   * Every file in one folder, the bundle itself.
   */
  Flat = 'Flat',

  /**
   * The vault's folders, minus the parent folders every exported file shares.
   */
  Trimmed = 'Trimmed',

  /**
   * Every file at its vault path - the plugin's original output.
   */
  VaultStructure = 'VaultStructure'
}

/**
 * Where the title a PDF or an EPUB shows above each note comes from, as an order of sources: the first
 * one the note has wins. Stored by value.
 *
 * The leading heading is a level-1 heading that is the first content after the frontmatter. Whichever
 * source wins, the title is shown once: a leading heading that already carries it is the title, and no
 * heading is added above it.
 */
export enum NoteTitleSource {
  /**
   * The file name only.
   */
  FileName = 'FileName',

  /**
   * The leading heading, else the file name.
   */
  HeadingFileName = 'HeadingFileName',

  /**
   * The leading heading, else the `title` property, else the file name. The default, because the leading
   * heading is what the note itself shows its reader.
   */
  HeadingTitleFileName = 'HeadingTitleFileName',

  /**
   * No title is added. The note's own headings are all the document shows.
   */
  None = 'None',

  /**
   * The `title` property, else the file name.
   */
  TitleFileName = 'TitleFileName',

  /**
   * The `title` property, else the leading heading, else the file name.
   */
  TitleHeadingFileName = 'TitleHeadingFileName'
}

/**
 * The paper sizes Electron's `printToPDF` knows by name.
 */
export enum PdfPageSize {
  A3 = 'A3',
  A4 = 'A4',
  A5 = 'A5',
  Legal = 'Legal',
  Letter = 'Letter',
  Tabloid = 'Tabloid'
}

/**
 * The settings as every consumer sees them. `PluginSettingsComponentBase.settings` hands out a deeply
 * readonly view, so taking that type rather than the mutable class keeps a consumer from writing back
 * into the live settings by accident.
 */
export type ReadonlyPluginSettings = ReadonlyDeep<PluginSettings>;

/**
 * What to do with a link that points at a file the user chose NOT to export.
 */
export class DanglingLinkAction {
  /**
   * Keep the link exactly as it is. The bundle carries a link that does not resolve, which is the right
   * answer when the recipient has the rest of the vault, or when the export will be re-imported later.
   */
  public static readonly KeepAsIs = new DanglingLinkAction('KeepAsIs');

  /**
   * Remove the link and its display text entirely.
   */
  public static readonly Remove = new DanglingLinkAction('Remove');

  /**
   * Replace the link with just its display text, so the prose still reads correctly and nothing looks
   * clickable that is not.
   */
  public static readonly ReplaceWithDisplayText = new DanglingLinkAction('ReplaceWithDisplayText');

  public constructor(public readonly name: string) {}

  public static deserialize(name: string): DanglingLinkAction {
    const actions = [this.KeepAsIs, this.Remove, this.ReplaceWithDisplayText];
    const action = actions.find((candidate) => candidate.name === name);

    if (action === undefined) {
      throw new Error(`Unknown dangling link action: ${name}`);
    }

    return action;
  }
}

export class PluginSettings {
  /**
   * What happens once an export has been written.
   */
  public afterExportAction: AfterExportAction = AfterExportAction.Open;

  /**
   * What happens to a link pointing at a file the user left out of the export.
   */
  public danglingLinkAction: DanglingLinkAction = DanglingLinkAction.KeepAsIs;

  /**
   * The format the tree modal starts on. The modal can switch it for one export.
   */
  public exportFormat: ExportFormat = ExportFormat.Markdown;

  /**
   * Where each file of a Markdown bundle lands. The tree modal can switch it for one export.
   */
  public exportLayout: ExportLayout = ExportLayout.VaultStructure;

  /**
   * The name each exported file takes, without its extension, as a pattern of `{{token}}`s. The default
   * keeps every name as it is in the vault.
   */
  public fileNamePattern = '{{fileName}}';

  /**
   * Paths whose files are never offered as dependencies, in the `PathSettings` syntax: plain paths and folders, globs
   * and `/regular expressions/flags`, all case-insensitive.
   */
  public ignoredFolders: readonly string[] = [];

  /**
   * Tags whose notes are never offered as dependencies.
   */
  public ignoredTags: readonly string[] = [];

  /**
   * A hard cap on how deep the tree may grow. This is a safety valve, NOT the depth control — depth is
   * driven by which notes the user ticks. The cap only stops a pathological graph from expanding without
   * bound.
   */
  /* eslint-disable-next-line no-magic-numbers -- In plugin settings magic numbers are allowed. */
  public maxTraversalDepth = 10;

  /**
   * Where the title a PDF or an EPUB shows above each note comes from.
   */
  public noteTitleSource: NoteTitleSource = NoteTitleSource.HeadingTitleFileName;

  /**
   * Where bundles are written. Empty means ask every time.
   */
  public outputFolderPath = '';

  /**
   * The syntax {@link ignoredFolders} is written in. Saved data without it predates `PathSettings` there, and is
   * converted once at load.
   */
  public pathEntrySyntaxVersion = PATH_ENTRY_SYNTAX_VERSION;

  /**
   * The paper size of a PDF export. Letter by default, as Obsidian's own **Export to PDF**.
   */
  public pdfPageSize: PdfPageSize = PdfPageSize.Letter;

  /**
   * The code block languages whose blocks are rendered into the export when
   * {@link PluginSettings.shouldRenderPluginCodeBlocks} is on.
   */
  public renderedCodeBlockLanguages: readonly string[] = ['dataview', 'dataviewjs', 'tasks'];

  /**
   * Whether an attachment arrives already checked. On by default: an embedded image is part of the note.
   */
  public shouldCheckAttachmentsByDefault = true;

  /**
   * Whether a linked note arrives already checked. Off by default: a linked note is a separate document,
   * and pulling it in pulls in its own dependencies too.
   */
  public shouldCheckLinkedNotesByDefault = false;

  /**
   * Whether to compress the bundle into a single `.zip` instead of writing a folder.
   */
  public shouldCreateZip = false;

  /**
   * Whether a folder root pulls in the notes of its subfolders as roots too.
   */
  public shouldIncludeSubfolders = true;

  /**
   * Whether a successful export adds a line to the log of each note it was started from: when, as what,
   * which files and, when typed, to whom. Off by default: it changes the vault note.
   */
  public shouldLogExports = false;

  /**
   * Whether a note's tree also offers the notes that link TO it, beside the ones it links to. Off by
   * default: a hub note can have hundreds of backlinks. A backlink row always arrives unchecked.
   */
  public shouldOfferBacklinks = false;

  /**
   * Whether a plugin code block - a `Dataview` or `Tasks` query - is replaced in the exported note by what it
   * renders, converted to markdown. Off by default: it changes the exported bytes, and a recipient who has
   * the plugin may want the live query.
   */
  public shouldRenderPluginCodeBlocks = false;

  /**
   * Whether an embedded markdown note counts as an attachment rather than as a linked note, and so
   * inherits the attachment default. An embed reads as part of the host note, which is the argument for
   * turning this on.
   */
  public shouldTreatEmbedsAsAttachments = false;

  /**
   * Whether a Markdown bundle carries a README at its top that says what each file is. Off by default: it
   * adds a file the user did not pick.
   */
  public shouldWriteContextReadme = false;
}
