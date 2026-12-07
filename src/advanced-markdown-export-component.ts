import type { CommandRegistrar } from '@mnaoumov/obsidian-lib/command-registrar';
import type {
  PluginNoticeComponent,
  PluginNoticeComponentDelayedNotice
} from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { MenuEventRegistrar } from '@mnaoumov/obsidian-lib/menu-event-registrar';
import type {
  App,
  Menu,
  TAbstractFile
} from 'obsidian';

import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';
import {
  isMarkdownFile,
  isNote,
  trimMarkdownExtension
} from '@mnaoumov/obsidian-lib/file-system';
import { invokeAsyncSafely } from '@mnaoumov/typescript-lib/async';
import { basename } from '@mnaoumov/typescript-lib/path';
import {
  Platform,
  TFile,
  TFolder
} from 'obsidian';

import type {
  RenderedNote,
  RenderedNotes
} from './document-export/note-renderer.ts';
import type {
  ExportDestination,
  ResolvedExportFile
} from './export-destination/export-destination.ts';
import type {
  ExportBundleResult,
  ExtraExportFile
} from './export-writer.ts';
import type { ExportChoice } from './modals/export-tree-modal.ts';
import type { ReadonlyPluginSettings } from './plugin-settings.ts';

import { DependencyResolver } from './dependency-resolver.ts';
import { resolveBookMetadata } from './document-export/book-metadata.ts';
import {
  buildEpubFromNotes,
  getChapterFileName
} from './document-export/epub-export.ts';
import {
  getNativePrintToPdf,
  printNotesToPdfOnMobile
} from './document-export/mobile-pdf-export.ts';
import { renderNotes } from './document-export/note-renderer.ts';
import { formatNoteTitleDisagreements } from './document-export/note-title.ts';
import { createExportDestination } from './export-destination/export-destination.ts';
import {
  appendExportLogLine,
  buildContextReadme,
  buildExportLogLine,
  describeExportedFiles,
  getFormatDescription,
  pickReadmePath
} from './export-extras.ts';
import { ExportForest } from './export-forest.ts';
import { resolveAvailableExportFormat } from './export-formats.ts';
import {
  applyNamePattern,
  findLinkingNote,
  getFileNamingTokens,
  getRootNamingTokens,
  SIDECAR_EXTENSIONS
} from './export-naming.ts';
import { showExportedNotice } from './export-result-notice.ts';
import { exportBundle } from './export-writer.ts';
import { showExportTreeModal } from './modals/export-tree-modal.ts';
import { ExportFormat } from './plugin-settings.ts';

/**
 * A single root is the spec's worked example, and its immediate dependencies are what the user came to
 * see - so that one gets opened for them. Any more than that and the tree stays closed, because a folder
 * root can be thousands of notes and opening them all would resolve the whole vault up front.
 */
const MAX_ROOTS_TO_AUTO_EXPAND = 1;

interface AdvancedMarkdownExportComponentConstructorParams {
  readonly app: App;
  readonly commandRegistrar: CommandRegistrar;
  readonly menuEventRegistrar: MenuEventRegistrar;
  readonly pluginNoticeComponent: PluginNoticeComponent;
  readonly settingsProvider: SettingsProvider;
}

interface AdvancedMarkdownExportComponentExportDocumentParams {
  readonly bundleName: string;
  readonly destination: ExportDestination;

  /**
   * The name the document file takes, without extension: the naming pattern applied to the root.
   */
  readonly fileName: string;
  readonly files: readonly TFile[];
  readonly format: ExportFormat.Epub | ExportFormat.Pdf;

  /**
   * The note the export was started from, whose properties give the book its metadata, or `null` when it
   * was started from a folder or a selection.
   */
  readonly rootNote: null | TFile;
  readonly settings: ReadonlyPluginSettings;
}

interface AdvancedMarkdownExportComponentExportPdfOnMobileParams {
  readonly exportParams: AdvancedMarkdownExportComponentExportDocumentParams;
  readonly noteCount: number;
}

interface AdvancedMarkdownExportComponentLogExportParams {
  readonly choice: ExportChoice;
  readonly roots: readonly TAbstractFile[];
  readonly settings: ReadonlyPluginSettings;
}

interface AdvancedMarkdownExportComponentWriteDocumentParams {
  readonly abortSignal: AbortSignal;
  readonly exportParams: AdvancedMarkdownExportComponentExportDocumentParams;
  readonly formatName: string;
  readonly noteCount: number;
  readonly progressNotice: PluginNoticeComponentDelayedNotice;
  readonly renderedNotes: RenderedNotes;
  readonly resolvedFile: ResolvedExportFile;
}

interface BuildExtraFilesParams {
  readonly bundleName: string;
  readonly choice: ExportChoice;
  readonly forest: ExportForest;
  readonly settings: ReadonlyPluginSettings;
}

interface DocumentWriteOutcome {
  readonly isWritten: boolean;
  readonly message: string;
}

type SettingsProvider = () => ReadonlyPluginSettings;

/**
 * Owns the plugin's entry points. Every one of them funnels into {@link startExport}, which takes the
 * export **roots** as a set — a single note, a multi-selection, and a folder are just different ways of
 * producing that set.
 */
export class AdvancedMarkdownExportComponent extends ComponentEx {
  private readonly app: App;
  private readonly commandRegistrar: CommandRegistrar;
  private readonly menuEventRegistrar: MenuEventRegistrar;
  private readonly pluginNoticeComponent: PluginNoticeComponent;
  private readonly settingsProvider: SettingsProvider;

  public constructor(params: AdvancedMarkdownExportComponentConstructorParams) {
    super();
    this.app = params.app;
    this.commandRegistrar = params.commandRegistrar;
    this.menuEventRegistrar = params.menuEventRegistrar;
    this.pluginNoticeComponent = params.pluginNoticeComponent;
    this.settingsProvider = params.settingsProvider;
  }

  public override onload(): void {
    super.onload();

    this.commandRegistrar.addCommand({
      checkCallback: this.exportActiveFile.bind(this),
      id: 'export-active-file',
      name: 'Export active note with its dependencies'
    });

    this.commandRegistrar.addCommand({
      callback: () => {
        this.startExport([this.app.vault.getRoot()]);
      },
      id: 'export-vault',
      name: 'Export the whole vault'
    });

    this.registerDisposable(this.menuEventRegistrar.registerFileMenuEventHandler(this.handleFileMenu.bind(this)));
    this.registerDisposable(this.menuEventRegistrar.registerFilesMenuEventHandler(this.handleFilesMenu.bind(this)));
  }

  private addMenuItem(menu: Menu, roots: TAbstractFile[]): void {
    menu.addItem((item) => {
      item
        .setTitle('Export with dependencies')
        .setIcon('package')
        .onClick(() => {
          this.startExport(roots);
        });
    });
  }

  /**
   * Whether this file is worth starting an export FROM. A folder is — every note inside it becomes a
   * root. A note is. A bare attachment is not: it has no links to walk, so offering the command on an
   * image would promise a dependency tree that can only ever hold the image itself.
   *
   * Note that this gates the ENTRY POINT, not what may be exported. An attachment picked as part of a
   * multi-selection is still carried along as a root of its own.
   */
  private canStartExportFrom(abstractFile: TAbstractFile): boolean {
    return abstractFile instanceof TFolder || isNote(abstractFile);
  }

  private exportActiveFile(isChecking: boolean): boolean {
    const activeFile = this.app.workspace.getActiveFile();
    if (!activeFile) {
      return false;
    }

    if (!isChecking) {
      this.startExport([activeFile]);
    }

    return true;
  }

  /**
   * Writes the chosen notes as one document. Only notes become chapters or pages: an attachment travels
   * only as what a note embeds.
   */
  private async exportDocument(params: AdvancedMarkdownExportComponentExportDocumentParams): Promise<boolean> {
    const isPdf = params.format === ExportFormat.Pdf;
    const formatName = isPdf ? 'PDF' : 'EPUB';
    const noteCount = params.files.filter((file) => isMarkdownFile(file)).length;

    if (noteCount === 0) {
      this.pluginNoticeComponent.showNotice(`Only notes can be exported to ${formatName}, and no note is checked.`);
      return false;
    }

    if (isPdf && !Platform.isDesktopApp) {
      await this.exportPdfOnMobile({ exportParams: params, noteCount });
      return false;
    }

    const resolvedFile = await params.destination.resolveFile({
      app: this.app,
      bundleName: params.fileName,
      extension: isPdf ? 'pdf' : 'epub',
      formatName,
      settings: params.settings
    });

    if (!resolvedFile) {
      return false;
    }

    const abortController = new AbortController();
    const progressNotice = this.pluginNoticeComponent.showNoticeAfterDelay({
      abortController,
      content: `Rendering ${formatCount(noteCount, 'note')} to ${formatName}...`
    });

    let outcome: DocumentWriteOutcome;

    try {
      const renderedNotes = await renderNotes({
        abortSignal: abortController.signal,
        app: this.app,
        files: params.files,
        noteHrefResolver: isPdf ? (anchorId): string => `#${anchorId}` : getChapterFileName,
        onProgress: ({ processed, total }) => {
          progressNotice.setContent(`Rendering ${String(processed)} of ${formatCount(total, 'note')} to ${formatName}...`);
        },
        settings: params.settings
      });

      try {
        outcome = await this.writeDocument({
          abortSignal: abortController.signal,
          exportParams: params,
          formatName,
          noteCount,
          progressNotice,
          renderedNotes,
          resolvedFile
        });
      } finally {
        renderedNotes.dispose();
      }
    } finally {
      progressNotice.dispose();
    }

    if (outcome.isWritten) {
      await showExportedNotice({
        afterExportAction: params.settings.afterExportAction,
        description: resolvedFile.description,
        message: outcome.message,
        opener: resolvedFile.opener,
        pluginNoticeComponent: this.pluginNoticeComponent
      });
    } else {
      this.pluginNoticeComponent.showNotice(outcome.message);
    }

    return outcome.isWritten;
  }

  /**
   * Prints the chosen notes to PDF on a phone, through the system print dialog Obsidian's own mobile
   * **Export to PDF** uses. The user picks **Save as PDF** and the place there, so no destination is asked
   * for here. The dialog reports nothing back - a saved PDF and a cancelled dialog look the same - so the
   * export is never logged as written.
   */
  private async exportPdfOnMobile(params: AdvancedMarkdownExportComponentExportPdfOnMobileParams): Promise<void> {
    const { exportParams, noteCount } = params;
    const printToPdf = getNativePrintToPdf();

    if (!printToPdf) {
      this.pluginNoticeComponent.showNotice('PDF export on a phone needs Obsidian 1.15.0 or later.');
      return;
    }

    const abortController = new AbortController();
    const progressNotice = this.pluginNoticeComponent.showNoticeAfterDelay({
      abortController,
      content: `Rendering ${formatCount(noteCount, 'note')} to PDF...`
    });

    let message: string;

    try {
      const renderedNotes = await renderNotes({
        abortSignal: abortController.signal,
        app: this.app,
        files: exportParams.files,
        noteHrefResolver: (anchorId): string => `#${anchorId}`,
        onProgress: ({ processed, total }) => {
          progressNotice.setContent(`Rendering ${String(processed)} of ${formatCount(total, 'note')} to PDF...`);
        },
        settings: exportParams.settings
      });

      try {
        if (renderedNotes.isCancelled || abortController.signal.aborted) {
          message = `Cancelled after rendering ${String(renderedNotes.notes.length)} of ${formatCount(noteCount, 'note')}. No PDF was printed.`;
        } else {
          progressNotice.setContent('Opening the print dialog...');
          await printNotesToPdfOnMobile({
            notes: renderedNotes.notes,
            pageSize: exportParams.settings.pdfPageSize,
            printToPdf,
            title: exportParams.fileName
          });
          if (renderedNotes.titleDisagreements.length > 0) {
            console.warn('Advanced Markdown Export: the title sources of these notes disagree', renderedNotes.titleDisagreements);
          }

          const disagreementClause = formatNoteTitleDisagreements(renderedNotes.titleDisagreements);
          message = `Sent ${formatCount(noteCount, 'note')} to the print dialog. Save as PDF there keeps the file.${disagreementClause === '' ? '' : ` ${disagreementClause}`}`;
        }
      } catch (error) {
        console.error(error);
        message = `Could not print the PDF: ${error instanceof Error ? error.message : String(error)}`;
      } finally {
        renderedNotes.dispose();
      }
    } finally {
      progressNotice.dispose();
    }

    this.pluginNoticeComponent.showNotice(message);
  }

  /**
   * Writes one attachment as a copy named by the pattern, without its note. A sidecar beside it - a
   * detached signature - goes along under the same new name, so the pair is never split.
   */
  private async exportRenamedCopy(file: TFile): Promise<void> {
    const settings = this.settingsProvider();
    const linkingNote = findLinkingNote(this.app, file.path);
    const fileName = applyNamePattern(
      settings.fileNamePattern,
      getFileNamingTokens(this.app, file, linkingNote && isNote(linkingNote) ? linkingNote : null),
      new Date()
    );
    const destination = await createExportDestination();
    const resolvedFile = await destination.resolveFile({
      app: this.app,
      bundleName: fileName,
      extension: file.extension,
      formatName: file.extension.toUpperCase(),
      settings
    });

    if (!resolvedFile) {
      return;
    }

    await resolvedFile.write(new Uint8Array(await this.app.vault.readBinary(file)));
    const sidecars = SIDECAR_EXTENSIONS
      .map((extension) => this.app.vault.getFileByPath(`${file.path}.${extension}`))
      .filter((sidecar) => sidecar !== null);

    for (const sidecar of sidecars) {
      await resolvedFile.writeSidecar(sidecar.extension, new Uint8Array(await this.app.vault.readBinary(sidecar)));
    }

    const sidecarClause = sidecars.length === 0 ? '' : `, with ${sidecars.map((sidecar) => sidecar.name).join(', ')}`;
    await showExportedNotice({
      afterExportAction: settings.afterExportAction,
      description: resolvedFile.description,
      message: `Exported ${file.name} to ${resolvedFile.description}${sidecarClause}`,
      opener: resolvedFile.opener,
      pluginNoticeComponent: this.pluginNoticeComponent
    });
  }

  private handleFileMenu(menu: Menu, abstractFile: TAbstractFile): void {
    if (abstractFile instanceof TFile && !isNote(abstractFile)) {
      menu.addItem((item) => {
        item
          .setTitle('Export a renamed copy')
          .setIcon('file-output')
          .onClick(() => {
            invokeAsyncSafely(() => this.exportRenamedCopy(abstractFile));
          });
      });
    }

    if (!this.canStartExportFrom(abstractFile)) {
      return;
    }

    this.addMenuItem(menu, [abstractFile]);
  }

  private handleFilesMenu(menu: Menu, abstractFiles: TAbstractFile[]): void {
    if (abstractFiles.every((abstractFile) => !this.canStartExportFrom(abstractFile))) {
      return;
    }

    this.addMenuItem(menu, abstractFiles);
  }

  /**
   * Adds a line to the export log of each note the user started the export from. A note reached through
   * a folder is never logged, so exporting a folder or the vault edits nothing. Runs after the export
   * is written, so the exported copy never carries the line it caused.
   */
  private async logExport(params: AdvancedMarkdownExportComponentLogExportParams): Promise<void> {
    if (!params.settings.shouldLogExports) {
      return;
    }

    const { choice } = params;
    const exportedPaths = new Set(choice.files.map((file) => file.path));
    const notes = params.roots.filter((root): root is TFile => root instanceof TFile && isNote(root) && exportedPaths.has(root.path));

    if (notes.length === 0) {
      return;
    }

    const line = buildExportLogLine({
      fileNames: choice.files.map((file) => file.name),
      formatDescription: getFormatDescription({ format: choice.format, shouldCreateZip: params.settings.shouldCreateZip }),
      now: new Date(),
      receiver: choice.receiver
    });

    for (const note of notes) {
      await this.app.vault.process(note, (content) => appendExportLogLine(content, line));
    }
  }

  private startExport(roots: TAbstractFile[]): void {
    invokeAsyncSafely(() => this.startExportAsync(roots));
  }

  private async startExportAsync(roots: TAbstractFile[]): Promise<void> {
    const settings = this.settingsProvider();
    const forest = new ExportForest({
      resolver: new DependencyResolver({
        app: this.app,
        settings
      }),
      roots,
      settings
    });
    const rootIds = forest.getRootIds();

    if (rootIds.length === 0) {
      this.pluginNoticeComponent.showNotice('There is nothing to export here.');
      return;
    }

    if (rootIds.length <= MAX_ROOTS_TO_AUTO_EXPAND) {
      for (const rootId of rootIds) {
        await forest.expand(rootId);
      }
    }

    const bundleName = getBundleName(this.app, roots);
    const choice = await showExportTreeModal({
      app: this.app,
      bundleName,
      fileNamePattern: settings.fileNamePattern,
      forest,
      initialFormat: resolveAvailableExportFormat(settings.exportFormat),
      initialLayout: settings.exportLayout,
      shouldLogExports: settings.shouldLogExports,
      shouldWriteContextReadme: settings.shouldWriteContextReadme
    });

    if (choice === null) {
      return;
    }

    const destination = await createExportDestination();

    if (choice.format !== ExportFormat.Markdown) {
      const isWritten = await this.exportDocument({
        bundleName,
        destination,
        fileName: applyNamePattern(settings.fileNamePattern, getRootNamingTokens(this.app, roots), new Date()),
        files: choice.files,
        format: choice.format,
        rootNote: getRootNote(roots),
        settings
      });

      if (isWritten) {
        await this.logExport({ choice, roots, settings });
      }

      return;
    }

    const resolvedTarget = await destination.resolveTarget({
      app: this.app,
      bundleName,
      settings
    });

    if (!resolvedTarget) {
      return;
    }

    const fileCount = choice.files.length;
    const abortController = new AbortController();
    const progressNotice = this.pluginNoticeComponent.showNoticeAfterDelay({
      abortController,
      content: `Writing ${formatCount(fileCount, 'file')}...`
    });
    let result: ExportBundleResult;

    try {
      result = await exportBundle({
        abortSignal: abortController.signal,
        app: this.app,
        extraFiles: buildExtraFiles({ bundleName, choice, forest, settings }),
        files: choice.files,
        onProgress: ({ processed, total }) => {
          progressNotice.setContent(`Writing ${String(processed)} of ${formatCount(total, 'file')}...`);
        },
        outputPaths: choice.outputPaths,
        settings,
        target: resolvedTarget.target
      });
    } finally {
      progressNotice.dispose();
    }

    if (result.isCancelled) {
      this.pluginNoticeComponent.showNotice(
        `Cancelled after writing ${String(result.writtenCount)} of ${formatCount(fileCount, 'file')} to ${resolvedTarget.description}. The files written so far are kept.`
      );
      return;
    }

    await showExportedNotice({
      afterExportAction: settings.afterExportAction,
      description: resolvedTarget.description,
      message: `Exported ${formatCount(fileCount, 'file')} to ${resolvedTarget.description}`,
      opener: resolvedTarget.opener,
      pluginNoticeComponent: this.pluginNoticeComponent
    });
    await this.logExport({ choice, roots, settings });
  }

  /**
   * Builds and writes the document from the rendered notes, unless the export was cancelled first.
   *
   * @returns The message reporting what happened, and whether the document was written.
   */
  private async writeDocument(params: AdvancedMarkdownExportComponentWriteDocumentParams): Promise<DocumentWriteOutcome> {
    const { formatName, noteCount, renderedNotes } = params;

    if (renderedNotes.isCancelled) {
      return {
        isWritten: false,
        message: `Cancelled after rendering ${String(renderedNotes.notes.length)} of ${formatCount(noteCount, 'note')}. No ${formatName} was written.`
      };
    }

    params.progressNotice.setContent(`Writing the ${formatName}...`);
    const { exportParams } = params;
    const data = exportParams.format === ExportFormat.Pdf
      ? await printPdf(renderedNotes.notes, exportParams)
      : await buildEpubFromNotes({
        app: this.app,
        metadata: resolveBookMetadata({
          app: this.app,
          fallbackTitle: exportParams.bundleName,
          rootNote: exportParams.rootNote
        }),
        modified: new Date(),
        notes: renderedNotes.notes
      });

    // The Cancel button stays up while the document is built, so a press then still writes nothing.
    if (params.abortSignal.aborted) {
      return { isWritten: false, message: `Cancelled. No ${formatName} was written.` };
    }

    await params.resolvedFile.write(data);

    if (renderedNotes.titleDisagreements.length > 0) {
      console.warn('Advanced Markdown Export: the title sources of these notes disagree', renderedNotes.titleDisagreements);
    }

    const disagreementClause = formatNoteTitleDisagreements(renderedNotes.titleDisagreements);
    return {
      isWritten: true,
      message: `Exported ${formatCount(noteCount, 'note')} to ${params.resolvedFile.description}${disagreementClause === '' ? '' : `. ${disagreementClause}`}`
    };
  }
}

/**
 * The context README, when the setting asks for one. It is named so it never takes a bundle file's place.
 */
function buildExtraFiles(params: BuildExtraFilesParams): ExtraExportFile[] {
  if (!params.settings.shouldWriteContextReadme) {
    return [];
  }

  const files = describeExportedFiles({
    files: params.choice.files,
    forest: params.forest,
    outputPaths: params.choice.outputPaths
  });

  return [{
    content: buildContextReadme({ bundleName: params.bundleName, files, now: new Date() }),
    path: pickReadmePath(files.map((file) => file.outputPath))
  }];
}

function formatCount(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}

/**
 * Names the bundle after what the user actually picked, so a single note or folder produces an obvious
 * name and a mixed multi-selection falls back to a neutral one. The vault root is named after the vault.
 */
function getBundleName(app: App, roots: readonly TAbstractFile[]): string {
  const [firstRoot] = roots;

  if (roots.length !== 1 || !firstRoot) {
    return 'Export';
  }

  if (firstRoot instanceof TFolder) {
    return firstRoot.isRoot() ? app.vault.getName() : firstRoot.name;
  }

  /*
   * The basename, not the trimmed path: the user picked a directory, so a note nested three folders
   * deep must still produce one bundle folder next to the others, not a chain of empty parents.
   */
  return basename(trimMarkdownExtension(firstRoot));
}

/**
 * The one note the export was started from. A folder or a selection has no single note to speak for it.
 */
function getRootNote(roots: readonly TAbstractFile[]): null | TFile {
  const [firstRoot] = roots;
  return roots.length === 1 && firstRoot instanceof TFile ? firstRoot : null;
}

/**
 * Prints through Electron, which only the desktop app has; a phone prints through its system print dialog
 * instead, in `exportPdfOnMobile`. The module is imported dynamically, so the mobile bundle never evaluates it.
 */
async function printPdf(notes: readonly RenderedNote[], params: AdvancedMarkdownExportComponentExportDocumentParams): Promise<Uint8Array> {
  const pdfModule = await import('./document-export/pdf-export.ts');
  return pdfModule.printNotesToPdf({
    notes,
    pageSize: params.settings.pdfPageSize,
    title: params.bundleName
  });
}
