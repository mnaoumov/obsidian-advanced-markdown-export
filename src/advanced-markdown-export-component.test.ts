import type { CommandRegistrar } from '@mnaoumov/obsidian-lib/command-registrar';
import type {
  PluginNoticeComponent,
  PluginNoticeComponentDelayedNotice,
  PluginNoticeComponentShowNoticeAfterDelayParams
} from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type {
  FileMenuEventHandler,
  FilesMenuEventHandler,
  MenuEventRegistrar
} from '@mnaoumov/obsidian-lib/menu-event-registrar';
import type {
  Command,
  Menu as MenuOriginal,
  TAbstractFile as TAbstractFileOriginal
} from 'obsidian';

import { setTimeoutAsync } from '@mnaoumov/typescript-lib/async';
import {
  noop,
  noopAsync
} from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  App,
  Menu,
  Platform,
  TFile,
  TFolder
} from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { NativePrintToPdf } from './document-export/mobile-pdf-export.ts';
import type { RenderedNotes } from './document-export/note-renderer.ts';
import type {
  ExportDestination,
  ExportResultOpener,
  ResolvedExportTarget
} from './export-destination/export-destination.ts';
import type { ExportForest } from './export-forest.ts';
import type { ExportTarget } from './export-writer.ts';

import { AdvancedMarkdownExportComponent } from './advanced-markdown-export-component.ts';
import { buildEpubFromNotes } from './document-export/epub-export.ts';
import {
  getNativePrintToPdf,
  printNotesToPdfOnMobile
} from './document-export/mobile-pdf-export.ts';
import { renderNotes } from './document-export/note-renderer.ts';
import { printNotesToPdf } from './document-export/pdf-export.ts';
import { createExportDestination } from './export-destination/export-destination.ts';
import { EXPORTED_NOTICE_MESSAGE_CLASS } from './export-result-notice.ts';
import { showExportTreeModal } from './modals/export-tree-modal.ts';
import {
  AfterExportAction,
  ExportFormat,
  ExportLayout,
  PdfPageSize,
  PluginSettings
} from './plugin-settings.ts';

const MACROTASK_TURNS_TO_SETTLE_EXPORT = 3;
const MENU_ITEM_TITLE = 'Export with dependencies';

interface AcceptModalOptions {
  readonly format?: ExportFormat;
  readonly outputPaths?: ReadonlyMap<string, string>;
  readonly receiver?: string;
}

interface MockPlatform {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The phone tests switch the platform and switch it back.
  isDesktopApp: boolean;
}
const RENAMED_COPY_TITLE = 'Export a renamed copy';

/*
 * The modal and the destination are the two points where the flow waits for a human. Everything between
 * them - the forest, the resolver, the writer - stays real, so these tests exercise the actual wiring.
 */
vi.mock('./modals/export-tree-modal.ts', () => ({ showExportTreeModal: vi.fn() }));
vi.mock('./export-destination/export-destination.ts', () => ({ createExportDestination: vi.fn() }));

/*
 * The document formats are unit-tested in their own modules; here only the hand-off to them is checked.
 */
vi.mock('./document-export/note-renderer.ts', () => ({ renderNotes: vi.fn() }));
vi.mock('./document-export/epub-export.ts', () => ({
  buildEpubFromNotes: vi.fn(),
  getChapterFileName: (anchorId: string): string => `${anchorId}.xhtml`
}));
vi.mock('./document-export/pdf-export.ts', () => ({ printNotesToPdf: vi.fn() }));
vi.mock('./document-export/mobile-pdf-export.ts', () => ({
  getNativePrintToPdf: vi.fn(),
  printNotesToPdfOnMobile: vi.fn()
}));

describe('AdvancedMarkdownExportComponent', () => {
  let app: App;
  let commands: Command[];
  let fileMenuHandlers: FileMenuEventHandler[];
  let filesMenuHandlers: FilesMenuEventHandler[];
  let openMock: ExportResultOpener['open'];
  let opener: ExportResultOpener;
  let showInFolderMock: () => Promise<void>;
  let resolveFileMock: ExportDestination['resolveFile'];
  let resolveTargetMock: ExportDestination['resolveTarget'];
  let settings: PluginSettings;
  let progressAbortControllers: AbortController[];
  let progressContents: (DocumentFragment | string)[];
  let progressDisposeCount: number;
  let showNoticeMock: PluginNoticeComponent['showNotice'];
  let writtenFiles: Map<string, Uint8Array>;

  beforeEach(() => {
    vi.clearAllMocks();
    app = App.createConfigured__();
    commands = [];
    fileMenuHandlers = [];
    filesMenuHandlers = [];
    settings = new PluginSettings();
    progressAbortControllers = [];
    progressContents = [];
    progressDisposeCount = 0;
    showNoticeMock = vi.fn<PluginNoticeComponent['showNotice']>();
    writtenFiles = new Map<string, Uint8Array>();
    openMock = vi.fn<ExportResultOpener['open']>().mockResolvedValue();
    showInFolderMock = vi.fn<() => Promise<void>>().mockResolvedValue();
    opener = { open: openMock, showInFolder: showInFolderMock };

    // Cancelled by default, so a test that only cares about the roots stops right after the modal.
    vi.mocked(showExportTreeModal).mockResolvedValue(null);

    const target: ExportTarget = {
      finish: () => noopAsync(),
      writeFile: (relativePath, data) => {
        writtenFiles.set(relativePath, data);
        return noopAsync();
      }
    };
    resolveTargetMock = vi.fn<ExportDestination['resolveTarget']>().mockResolvedValue(
      {
        description: 'Bundle',
        opener,
        target
      } satisfies ResolvedExportTarget
    );
    resolveFileMock = vi.fn<ExportDestination['resolveFile']>().mockResolvedValue({
      description: 'Book',
      opener,
      write: (data) => {
        writtenFiles.set('Book', data);
        return noopAsync();
      },
      writeSidecar: (extension, data) => {
        writtenFiles.set(`Book.${extension}`, data);
        return noopAsync();
      }
    });
    vi.mocked(createExportDestination).mockResolvedValue({
      resolveFile: resolveFileMock,
      resolveTarget: resolveTargetMock
    });
  });

  function createComponent(): AdvancedMarkdownExportComponent {
    const component = new AdvancedMarkdownExportComponent({
      app: app.asOriginalType__(),
      commandRegistrar: strictProxy<CommandRegistrar>({
        addCommand: (command: Command) => {
          commands.push(command);
        }
      }),
      menuEventRegistrar: strictProxy<MenuEventRegistrar>({
        registerFileMenuEventHandler: (handler: FileMenuEventHandler) => {
          fileMenuHandlers.push(handler);
          return { dispose: vi.fn(), [Symbol.dispose]: vi.fn() };
        },
        registerFilesMenuEventHandler: (handler: FilesMenuEventHandler) => {
          filesMenuHandlers.push(handler);
          return { dispose: vi.fn(), [Symbol.dispose]: vi.fn() };
        }
      }),
      pluginNoticeComponent: strictProxy<PluginNoticeComponent>({
        showNotice: showNoticeMock,
        showNoticeAfterDelay: (params: PluginNoticeComponentShowNoticeAfterDelayParams): PluginNoticeComponentDelayedNotice => {
          if (params.abortController) {
            progressAbortControllers.push(params.abortController);
          }

          // The component passes plain text, so there is no provider to resolve.
          progressContents.push(castTo<string>(params.content));
          function dispose(): void {
            progressDisposeCount++;
          }

          return {
            dispose,
            setContent: (content: DocumentFragment | string): void => {
              progressContents.push(content);
            },
            [Symbol.dispose]: dispose
          };
        }
      }),
      settingsProvider: (): PluginSettings => settings
    });
    component.load();
    return component;
  }

  function createExampleFolder(): TAbstractFileOriginal {
    return castTo<TAbstractFileOriginal>(TFolder.create__(app.vault, 'Example').asOriginalType2__());
  }

  function createMenu(): Menu {
    return Menu.create2__();
  }

  function createNote(path: string): TAbstractFileOriginal {
    return castTo<TAbstractFileOriginal>(TFile.create__(app.vault, path).asOriginalType__());
  }

  /**
   * The entry points fire the export off with `invokeAsyncSafely`, so the test has to let the resulting
   * promise chain settle before asserting on it. Each `setTimeoutAsync` yields a full macrotask turn,
   * which drains every microtask queued behind it - counting individual `await`s would be guesswork.
   */
  async function flushExport(): Promise<void> {
    for (let index = 0; index < MACROTASK_TURNS_TO_SETTLE_EXPORT; index++) {
      await setTimeoutAsync();
    }
  }

  /*
   * The modal is mocked, so accepting means resolving with what the real one would have: the export set
   * read off the forest it was handed.
   */
  function acceptModal({ format = ExportFormat.Markdown, outputPaths = new Map<string, string>(), receiver = '' }: AcceptModalOptions = {}): void {
    vi.mocked(showExportTreeModal).mockImplementation((params) =>
      Promise.resolve({
        files: params.forest.getExportFiles(),
        format,
        outputPaths,
        receiver
      })
    );
  }

  async function readVaultFile(path: string): Promise<string> {
    return app.vault.adapter.read(path);
  }

  /**
   * The message of every notice shown, without the buttons a completion notice carries after it.
   */
  function getNoticeMessages(): string[] {
    return vi.mocked(showNoticeMock).mock.calls.map(([message]) =>
      typeof message === 'string'
        ? message
        : message.querySelector(`.${EXPORTED_NOTICE_MESSAGE_CLASS}`)?.textContent ?? message.textContent
    );
  }

  function getMenuItemTitles(menu: Menu): (DocumentFragment | string)[] {
    return menu.menuItems__.map((item) => item.title__);
  }

  /**
   * The root paths the export was actually started with, read off the forest the modal was handed.
   */
  function getStartedRootPaths(): string[] {
    const params = vi.mocked(showExportTreeModal).mock.calls[0]?.[0];

    if (!params) {
      return [];
    }

    const forest: ExportForest = params.forest;
    return forest.getRootIds().map((rootId) => forest.getNode(rootId).path);
  }

  it('should register both commands and both menu handlers', () => {
    createComponent();
    expect(commands.map((command) => command.id)).toEqual(['export-active-file', 'export-vault']);
    expect(fileMenuHandlers).toHaveLength(1);
    expect(filesMenuHandlers).toHaveLength(1);
  });

  /*
   * A folder root is not a convenience - it is how the forest is entered, so a folder must offer the
   * menu item exactly as a note does.
   */
  it('should offer the menu item for a note and for a folder alike', () => {
    createComponent();
    const noteMenu = createMenu();
    fileMenuHandlers[0]?.(castTo<MenuOriginal>(noteMenu), createNote('A.md'), 'file-explorer');
    expect(getMenuItemTitles(noteMenu)).toEqual([MENU_ITEM_TITLE]);

    const folderMenu = createMenu();
    fileMenuHandlers[0]?.(castTo<MenuOriginal>(folderMenu), createExampleFolder(), 'file-explorer');
    expect(getMenuItemTitles(folderMenu)).toEqual([MENU_ITEM_TITLE]);
  });

  /*
   * A bare attachment has no links to walk, so offering the command on one would promise a dependency
   * tree that could only ever hold the image itself.
   */
  it('should not offer the dependency export for a bare attachment, only a renamed copy', () => {
    createComponent();
    const menu = createMenu();
    fileMenuHandlers[0]?.(castTo<MenuOriginal>(menu), createNote('A1.png'), 'file-explorer');
    expect(getMenuItemTitles(menu)).toEqual([RENAMED_COPY_TITLE]);
  });

  describe('the renamed copy of one attachment', () => {
    async function exportCopyOf(path: string): Promise<void> {
      createComponent();
      const menu = createMenu();
      const file = app.vault.getFileByPath(path);
      fileMenuHandlers[0]?.(castTo<MenuOriginal>(menu), castTo<TAbstractFileOriginal>(file?.asOriginalType__()), 'file-explorer');
      menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
      await flushExport();
    }

    it('should name the copy by the pattern, after the note that links to it, and write its bytes', async () => {
      settings.fileNamePattern = '{{noteTitle}} - {{fileName}}';
      app.vault.createFolderSync__('Docs');
      await app.vault.createBinary('Docs/Scan.pdf', new Uint8Array([1, 2]).buffer);
      app.vault.createSync__('Passport.md', '---\ntitle: Passport renewal\n---\n![[Docs/Scan.pdf]]');
      await flushExport();

      await exportCopyOf('Docs/Scan.pdf');

      expect(vi.mocked(resolveFileMock).mock.calls[0]?.[0]).toMatchObject({ bundleName: 'Passport renewal - Scan', extension: 'pdf', formatName: 'PDF' });
      expect(writtenFiles.get('Book')).toEqual(new Uint8Array([1, 2]));
      expect(getNoticeMessages()).toContain('Exported Scan.pdf to Book');
    });

    it('should take its sidecar signature along under the same new name', async () => {
      await app.vault.createBinary('Scan.pdf', new Uint8Array([1]).buffer);
      await app.vault.createBinary('Scan.pdf.p7s', new Uint8Array([9]).buffer);

      await exportCopyOf('Scan.pdf');

      expect(vi.mocked(resolveFileMock).mock.calls[0]?.[0].bundleName).toBe('Scan');
      expect(writtenFiles.get('Book.p7s')).toEqual(new Uint8Array([9]));
      expect(getNoticeMessages()).toContain('Exported Scan.pdf to Book, with Scan.pdf.p7s');
    });

    it('should write nothing when the save dialog is cancelled', async () => {
      await app.vault.createBinary('Scan.pdf', new Uint8Array([1]).buffer);
      vi.mocked(resolveFileMock).mockResolvedValue(null);

      await exportCopyOf('Scan.pdf');

      expect(writtenFiles.size).toBe(0);
      expect(showNoticeMock).not.toHaveBeenCalled();
    });
  });

  it('should offer a single menu item for a multi-selection', () => {
    createComponent();
    const menu = createMenu();
    filesMenuHandlers[0]?.(
      castTo<MenuOriginal>(menu),
      [createNote('A.md'), createNote('B.md'), createExampleFolder()],
      'file-explorer'
    );
    expect(getMenuItemTitles(menu)).toEqual([MENU_ITEM_TITLE]);
  });

  it('should not offer the menu item for an empty multi-selection', () => {
    createComponent();
    const menu = createMenu();
    filesMenuHandlers[0]?.(castTo<MenuOriginal>(menu), [], 'file-explorer');
    expect(menu.menuItems__).toHaveLength(0);
  });

  it('should not offer the menu item for a multi-selection of nothing but attachments', () => {
    createComponent();
    const menu = createMenu();
    filesMenuHandlers[0]?.(
      castTo<MenuOriginal>(menu),
      [createNote('A1.png'), createNote('A2.png')],
      'file-explorer'
    );
    expect(menu.menuItems__).toHaveLength(0);
  });

  /*
   * The attachment gate is on the ENTRY POINT only: once a note makes the command available, an
   * attachment picked alongside it still travels as a root of its own.
   */
  it('should keep every selected file as a root, attachments included', async () => {
    createComponent();
    app.vault.createSync__('A.md', '# A');
    app.vault.createSync__('A1.png', 'a1');
    const menu = createMenu();
    filesMenuHandlers[0]?.(
      castTo<MenuOriginal>(menu),
      [createNote('A.md'), createNote('A1.png')],
      'file-explorer'
    );
    menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
    await flushExport();

    expect(getStartedRootPaths()).toEqual(['A.md', 'A1.png']);
  });

  it('should turn a folder root into its notes before the tree is shown', async () => {
    createComponent();
    app.vault.createFolderSync__('Example');
    app.vault.createSync__('Example/A.md', '# A');
    app.vault.createSync__('Example/B.md', '# B');
    const menu = createMenu();
    const folder = app.vault.getFolderByPath('Example');
    fileMenuHandlers[0]?.(
      castTo<MenuOriginal>(menu),
      castTo<TAbstractFileOriginal>(folder?.asOriginalType2__()),
      'file-explorer'
    );
    menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
    await flushExport();

    expect(getStartedRootPaths()).toEqual(['Example/A.md', 'Example/B.md']);
  });

  it('should say so rather than opening an empty tree when a folder holds no notes', async () => {
    createComponent();
    app.vault.createFolderSync__('Empty');
    const menu = createMenu();
    const folder = app.vault.getFolderByPath('Empty');
    fileMenuHandlers[0]?.(
      castTo<MenuOriginal>(menu),
      castTo<TAbstractFileOriginal>(folder?.asOriginalType2__()),
      'file-explorer'
    );
    menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
    await flushExport();

    expect(showExportTreeModal).not.toHaveBeenCalled();
    expect(showNoticeMock).toHaveBeenCalledWith('There is nothing to export here.');
  });

  describe('the export flow', () => {
    async function startExportOfA(): Promise<void> {
      createComponent();
      app.vault.createSync__('A.md', '# A');
      const menu = createMenu();
      fileMenuHandlers[0]?.(castTo<MenuOriginal>(menu), createNote('A.md'), 'file-explorer');
      menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
      await flushExport();
    }

    it('should write nothing when the tree is cancelled', async () => {
      await startExportOfA();

      expect(resolveTargetMock).not.toHaveBeenCalled();
      expect(writtenFiles.size).toBe(0);
      expect(showNoticeMock).not.toHaveBeenCalled();
    });

    it('should write the bundle and report where it went', async () => {
      acceptModal();
      await startExportOfA();

      expect([...writtenFiles.keys()]).toEqual(['A.md']);
      expect(getNoticeMessages()).toContain('Exported 1 file to Bundle');
    });

    it('should open the written bundle by default, as Obsidian opens a PDF it exported', async () => {
      acceptModal();
      await startExportOfA();

      expect(openMock).toHaveBeenCalledTimes(1);
      expect(showInFolderMock).not.toHaveBeenCalled();
    });

    it('should show the bundle in its folder, or leave it, as After export says', async () => {
      acceptModal();
      settings.afterExportAction = AfterExportAction.ShowInFolder;
      await startExportOfA();

      expect(showInFolderMock).toHaveBeenCalledTimes(1);
      expect(openMock).not.toHaveBeenCalled();

      vi.clearAllMocks();
      settings.afterExportAction = AfterExportAction.DoNothing;
      await startExportOfA();

      expect(openMock).not.toHaveBeenCalled();
      expect(showInFolderMock).not.toHaveBeenCalled();
    });

    it('should hand the modal the layout and the pattern, and write each file where the modal planned it', async () => {
      settings.exportLayout = ExportLayout.Flat;
      settings.fileNamePattern = '{{fileName}} copy';
      acceptModal({ outputPaths: new Map([['A.md', 'A copy.md']]) });
      await startExportOfA();

      expect(vi.mocked(showExportTreeModal).mock.calls[0]?.[0]).toMatchObject({ fileNamePattern: '{{fileName}} copy', initialLayout: ExportLayout.Flat });
      expect([...writtenFiles.keys()]).toEqual(['A copy.md']);
    });

    it('should name the bundle after a single note root, without its extension', async () => {
      acceptModal();
      await startExportOfA();

      const params = vi.mocked(resolveTargetMock).mock.calls[0]?.[0];
      expect(params?.bundleName).toBe('A');
    });

    /*
     * The user picked a directory to write into, so a note buried in folders still has to produce one
     * bundle folder there - not a chain of empty parents reproducing where it happened to live.
     */
    it('should name the bundle after a nested note without its folders', async () => {
      acceptModal();
      createComponent();
      app.vault.createFolderSync__('Example');
      app.vault.createSync__('Example/A.md', '# A');
      const menu = createMenu();
      fileMenuHandlers[0]?.(castTo<MenuOriginal>(menu), createNote('Example/A.md'), 'file-explorer');
      menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
      await flushExport();

      const params = vi.mocked(resolveTargetMock).mock.calls[0]?.[0];
      expect(params?.bundleName).toBe('A');
    });

    it('should name the bundle after a single folder root', async () => {
      acceptModal();
      createComponent();
      app.vault.createFolderSync__('Example');
      app.vault.createSync__('Example/A.md', '# A');
      const menu = createMenu();
      fileMenuHandlers[0]?.(
        castTo<MenuOriginal>(menu),
        castTo<TAbstractFileOriginal>(app.vault.getFolderByPath('Example')?.asOriginalType2__()),
        'file-explorer'
      );
      menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
      await flushExport();

      const params = vi.mocked(resolveTargetMock).mock.calls[0]?.[0];
      expect(params?.bundleName).toBe('Example');
    });

    /*
     * A multi-selection has no one name to take, so it falls back to a neutral one rather than picking a
     * member arbitrarily.
     */
    it('should fall back to a neutral bundle name for a multi-selection', async () => {
      acceptModal();
      createComponent();
      app.vault.createSync__('A.md', '# A');
      app.vault.createSync__('B.md', '# B');
      const menu = createMenu();
      filesMenuHandlers[0]?.(
        castTo<MenuOriginal>(menu),
        [createNote('A.md'), createNote('B.md')],
        'file-explorer'
      );
      menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
      await flushExport();

      const params = vi.mocked(resolveTargetMock).mock.calls[0]?.[0];
      expect(params?.bundleName).toBe('Export');
    });

    it('should write nothing when the destination is cancelled', async () => {
      acceptModal();
      vi.mocked(resolveTargetMock).mockResolvedValue(null);
      await startExportOfA();

      expect(writtenFiles.size).toBe(0);
      expect(showNoticeMock).not.toHaveBeenCalled();
    });

    it('should show the files written in a progress notice with a Cancel button, then take it down', async () => {
      acceptModal();
      await startExportOfA();

      expect(progressAbortControllers).toHaveLength(1);
      expect(progressContents).toEqual(['Writing 1 file...', 'Writing 1 of 1 file...']);
      expect(progressDisposeCount).toBeGreaterThan(0);
    });

    /*
     * Cancel is pressed while the first file is written, so the writer stops before the second one, and
     * the notice says what was kept. It must not say `Exported `, which the integration suites wait on.
     */
    it('should stop between files on Cancel, keep what was written and say so', async () => {
      acceptModal();
      const target: ExportTarget = {
        finish: () => noopAsync(),
        writeFile: (relativePath, data) => {
          writtenFiles.set(relativePath, data);
          progressAbortControllers[0]?.abort();
          return noopAsync();
        }
      };
      vi.mocked(resolveTargetMock).mockResolvedValue({ description: 'Bundle', opener, target });
      createComponent();
      app.vault.createSync__('A.md', '# A');
      app.vault.createSync__('B.md', '# B');
      const menu = createMenu();
      filesMenuHandlers[0]?.(castTo<MenuOriginal>(menu), [createNote('A.md'), createNote('B.md')], 'file-explorer');
      menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
      await flushExport();

      expect([...writtenFiles.keys()]).toEqual(['A.md']);
      expect(showNoticeMock).toHaveBeenCalledWith('Cancelled after writing 1 of 2 files to Bundle. The files written so far are kept.');
      expect(getNoticeMessages().some((message) => message.startsWith('Exported '))).toBe(false);
      expect(openMock).not.toHaveBeenCalled();
    });

    it('should hand the modal the bundle name and the README and log settings', async () => {
      settings.shouldLogExports = true;
      settings.shouldWriteContextReadme = true;
      await startExportOfA();

      expect(vi.mocked(showExportTreeModal).mock.calls[0]?.[0]).toMatchObject({ bundleName: 'A', shouldLogExports: true, shouldWriteContextReadme: true });
    });

    it('should write a README after the files when the setting asks for one', async () => {
      settings.shouldWriteContextReadme = true;
      acceptModal();
      await startExportOfA();

      expect([...writtenFiles.keys()]).toEqual(['A.md', 'README.md']);
      expect(new TextDecoder().decode(writtenFiles.get('README.md'))).toContain('- [A](<A.md>) - picked for export');
      expect(getNoticeMessages()).toContain('Exported 1 file to Bundle');
    });

    it('should log the export in the note after writing it, so the copy never carries the line', async () => {
      settings.shouldLogExports = true;
      settings.shouldCreateZip = true;
      acceptModal({ receiver: 'Ann' });
      await startExportOfA();

      expect(new TextDecoder().decode(writtenFiles.get('A.md'))).toBe('# A');
      expect(await readVaultFile('A.md')).toMatch(/^# A\n\n## Export log\n\n- \d{4}-\d\d-\d\d \d\d:\d\d: exported as a ZIP archive with 1 file \(A\.md\), sent to Ann\n$/);
    });

    it('should not log an export the user cancelled', async () => {
      settings.shouldLogExports = true;
      acceptModal();
      const target: ExportTarget = {
        finish: () => noopAsync(),
        writeFile: () => {
          progressAbortControllers[0]?.abort();
          return noopAsync();
        }
      };
      vi.mocked(resolveTargetMock).mockResolvedValue({ description: 'Bundle', opener, target });
      createComponent();
      app.vault.createSync__('A.md', '# A');
      app.vault.createSync__('B.md', '# B');
      const menu = createMenu();
      filesMenuHandlers[0]?.(castTo<MenuOriginal>(menu), [createNote('A.md'), createNote('B.md')], 'file-explorer');
      menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
      await flushExport();

      expect(await readVaultFile('A.md')).toBe('# A');
      expect(await readVaultFile('B.md')).toBe('# B');
    });

    it('should not log a folder export in the notes of the folder', async () => {
      settings.shouldLogExports = true;
      acceptModal();
      createComponent();
      app.vault.createFolderSync__('Example');
      app.vault.createSync__('Example/A.md', '# A');
      const menu = createMenu();
      fileMenuHandlers[0]?.(
        castTo<MenuOriginal>(menu),
        castTo<TAbstractFileOriginal>(app.vault.getFolderByPath('Example')?.asOriginalType2__()),
        'file-explorer'
      );
      menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
      await flushExport();

      expect(writtenFiles.has('Example/A.md')).toBe(true);
      expect(await readVaultFile('Example/A.md')).toBe('# A');
    });
  });

  describe('the active-note command', () => {
    it('should be unavailable when no note is open', () => {
      createComponent();
      app.workspace.getActiveFile = vi.fn().mockReturnValue(null);
      expect(commands[0]?.checkCallback?.(true)).toBe(false);
      expect(showExportTreeModal).not.toHaveBeenCalled();
    });

    it('should be available when a note is open, and only export once invoked', async () => {
      createComponent();
      app.vault.createSync__('A.md', '# A');
      const activeFile = createNote('A.md');
      app.workspace.getActiveFile = vi.fn().mockReturnValue(activeFile);

      expect(commands[0]?.checkCallback?.(true)).toBe(true);
      await flushExport();
      expect(showExportTreeModal).not.toHaveBeenCalled();

      expect(commands[0]?.checkCallback?.(false)).toBe(true);
      await flushExport();
      expect(getStartedRootPaths()).toEqual(['A.md']);
    });
  });

  describe('the whole-vault command', () => {
    it('should start the export at the vault root and name the bundle after the vault', async () => {
      acceptModal();
      createComponent();
      app.vault.createSync__('A.md', '# A');
      app.vault.createFolderSync__('Example');
      app.vault.createSync__('Example/B.md', '# B');

      commands[1]?.callback?.();
      await flushExport();

      expect(getStartedRootPaths()).toEqual(['A.md', 'Example/B.md']);
      expect(vi.mocked(resolveTargetMock).mock.calls[0]?.[0].bundleName).toBe(app.vault.getName());
    });
  });

  describe('the document formats', () => {
    let disposeMock: RenderedNotes['dispose'];

    beforeEach(() => {
      disposeMock = vi.fn();
      vi.mocked(renderNotes).mockResolvedValue({ dispose: disposeMock, isCancelled: false, notes: [], titleDisagreements: [] });
      vi.mocked(buildEpubFromNotes).mockResolvedValue(new Uint8Array([1]));
      vi.mocked(printNotesToPdf).mockResolvedValue(new Uint8Array([2]));
    });

    async function startExportOfA(content = '# A'): Promise<void> {
      createComponent();
      app.vault.createSync__('A.md', content);
      const menu = createMenu();
      fileMenuHandlers[0]?.(castTo<MenuOriginal>(menu), createNote('A.md'), 'file-explorer');
      menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
      await flushExport();
    }

    it('should start the modal on the configured format', async () => {
      settings.exportFormat = ExportFormat.Epub;
      await startExportOfA();

      expect(vi.mocked(showExportTreeModal).mock.calls[0]?.[0].initialFormat).toBe(ExportFormat.Epub);
    });

    it('should write an EPUB whose links point at chapter files', async () => {
      acceptModal({ format: ExportFormat.Epub });
      await startExportOfA();

      expect(vi.mocked(resolveFileMock).mock.calls[0]?.[0]).toMatchObject({ bundleName: 'A', extension: 'epub', formatName: 'EPUB' });
      expect(vi.mocked(renderNotes).mock.calls[0]?.[0].noteHrefResolver('note-1')).toBe('note-1.xhtml');
      expect(vi.mocked(buildEpubFromNotes).mock.calls[0]?.[0].metadata).toMatchObject({ authors: [], coverFile: null, title: 'A' });
      expect(writtenFiles.get('Book')).toEqual(new Uint8Array([1]));
      expect(disposeMock).toHaveBeenCalled();
      expect(progressContents).toEqual(['Rendering 1 note to EPUB...', 'Writing the EPUB...']);
      expect(getNoticeMessages()).toContain('Exported 1 note to Book');
      expect(openMock).toHaveBeenCalledTimes(1);
    });

    it('should name the notes whose titles disagree in the completion notice, and log them', async () => {
      acceptModal({ format: ExportFormat.Epub });
      const disagreement = { fileName: 'A', leadingHeading: 'B', path: 'A.md', titleProperty: null };
      vi.mocked(renderNotes).mockResolvedValue({ dispose: disposeMock, isCancelled: false, notes: [], titleDisagreements: [disagreement] });
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(noop);
      await startExportOfA();

      expect(getNoticeMessages()).toContain('Exported 1 note to Book. Titles disagree in 1 note: A.md (file name "A", heading "B").');
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('disagree'), [disagreement]);
    });

    it('should report each rendered note in the progress notice', async () => {
      acceptModal({ format: ExportFormat.Epub });
      vi.mocked(renderNotes).mockImplementation((params) => {
        params.onProgress?.({ processed: 1, total: 1 });
        return Promise.resolve({ dispose: disposeMock, isCancelled: false, notes: [], titleDisagreements: [] });
      });
      await startExportOfA();

      expect(vi.mocked(renderNotes).mock.calls[0]?.[0].abortSignal).toBe(progressAbortControllers[0]?.signal);
      expect(progressContents).toContain('Rendering 1 of 1 note to EPUB...');
    });

    it('should write no document when the rendering was cancelled, and say so', async () => {
      acceptModal({ format: ExportFormat.Epub });
      vi.mocked(renderNotes).mockResolvedValue({ dispose: disposeMock, isCancelled: true, notes: [], titleDisagreements: [] });
      await startExportOfA();

      expect(buildEpubFromNotes).not.toHaveBeenCalled();
      expect(writtenFiles.size).toBe(0);
      expect(disposeMock).toHaveBeenCalled();
      expect(showNoticeMock).toHaveBeenCalledWith('Cancelled after rendering 0 of 1 note. No EPUB was written.');
      expect(openMock).not.toHaveBeenCalled();
    });

    it('should write no document when Cancel is pressed while it is built', async () => {
      acceptModal({ format: ExportFormat.Pdf });
      vi.mocked(printNotesToPdf).mockImplementation(() => {
        progressAbortControllers[0]?.abort();
        return Promise.resolve(new Uint8Array([2]));
      });
      await startExportOfA();

      expect(writtenFiles.size).toBe(0);
      expect(showNoticeMock).toHaveBeenCalledWith('Cancelled. No PDF was written.');
    });

    it('should take the book metadata from the properties of the note the export started from', async () => {
      acceptModal({ format: ExportFormat.Epub });
      await startExportOfA('---\ntitle: The Book\nauthor: Ann\n---\n# A');

      expect(vi.mocked(buildEpubFromNotes).mock.calls[0]?.[0].metadata).toMatchObject({ authors: ['Ann'], title: 'The Book' });
    });

    it('should not take the book metadata from a note inside a folder root or a multi-selection', async () => {
      acceptModal({ format: ExportFormat.Epub });
      createComponent();
      app.vault.createFolderSync__('Example');
      app.vault.createSync__('Example/A.md', '---\ntitle: Ignored\n---\n# A');
      app.vault.createSync__('B.md', '---\ntitle: Ignored\n---\n# B');

      const folderMenu = createMenu();
      fileMenuHandlers[0]?.(
        castTo<MenuOriginal>(folderMenu),
        castTo<TAbstractFileOriginal>(app.vault.getFolderByPath('Example')?.asOriginalType2__()),
        'file-explorer'
      );
      folderMenu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
      await flushExport();

      const selectionMenu = createMenu();
      filesMenuHandlers[0]?.(castTo<MenuOriginal>(selectionMenu), [createNote('Example/A.md'), createNote('B.md')], 'file-explorer');
      selectionMenu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
      await flushExport();

      expect(vi.mocked(buildEpubFromNotes).mock.calls.map((call) => call[0].metadata.title)).toEqual(['Example', 'Export']);
    });

    it('should name the document file by the pattern, but keep the book title the root\'s name', async () => {
      acceptModal({ format: ExportFormat.Epub });
      settings.fileNamePattern = '{{fileName}} {{date:YYYY}}';
      await startExportOfA();

      expect(vi.mocked(resolveFileMock).mock.calls[0]?.[0].bundleName).toBe(`A ${String(new Date().getFullYear())}`);
      expect(vi.mocked(buildEpubFromNotes).mock.calls[0]?.[0].metadata.title).toBe('A');
    });

    it('should write a PDF on the configured page size, its links pointing inside the document', async () => {
      acceptModal({ format: ExportFormat.Pdf });
      settings.pdfPageSize = PdfPageSize.A4;
      await startExportOfA();

      expect(vi.mocked(resolveFileMock).mock.calls[0]?.[0]).toMatchObject({ extension: 'pdf', formatName: 'PDF' });
      expect(vi.mocked(renderNotes).mock.calls[0]?.[0].noteHrefResolver('note-1')).toBe('#note-1');
      expect(vi.mocked(printNotesToPdf).mock.calls[0]?.[0]).toMatchObject({ pageSize: 'A4', title: 'A' });
      expect(writtenFiles.get('Book')).toEqual(new Uint8Array([2]));
      expect(disposeMock).toHaveBeenCalled();
    });

    it('should log a written document in its note, and not one that was cancelled', async () => {
      settings.shouldLogExports = true;
      acceptModal({ format: ExportFormat.Epub });
      await startExportOfA();

      expect(await readVaultFile('A.md')).toContain('exported as an EPUB book with 1 file (A.md)\n');

      vi.mocked(renderNotes).mockResolvedValue({ dispose: disposeMock, isCancelled: true, notes: [], titleDisagreements: [] });
      app.vault.createSync__('B.md', '# B');
      const menu = createMenu();
      fileMenuHandlers[0]?.(castTo<MenuOriginal>(menu), createNote('B.md'), 'file-explorer');
      menu.menuItems__[0]?.onClick__?.(castTo<MouseEvent>({}));
      await flushExport();

      expect(await readVaultFile('B.md')).toBe('# B');
    });

    it('should say so when no note is checked', async () => {
      vi.mocked(showExportTreeModal).mockResolvedValue({ files: [], format: ExportFormat.Epub, outputPaths: new Map(), receiver: '' });
      await startExportOfA();

      expect(resolveFileMock).not.toHaveBeenCalled();
      expect(showNoticeMock).toHaveBeenCalledWith('Only notes can be exported to EPUB, and no note is checked.');
    });

    it('should render nothing when the save dialog is cancelled', async () => {
      acceptModal({ format: ExportFormat.Epub });
      vi.mocked(resolveFileMock).mockResolvedValue(null);
      await startExportOfA();

      expect(renderNotes).not.toHaveBeenCalled();
      expect(writtenFiles.size).toBe(0);
    });

    describe('PDF on a phone', () => {
      let nativePrintToPdf: NativePrintToPdf;

      beforeEach(() => {
        castTo<MockPlatform>(Platform).isDesktopApp = false;
        nativePrintToPdf = vi.fn<NativePrintToPdf>(() => noopAsync());
        vi.mocked(getNativePrintToPdf).mockReturnValue(nativePrintToPdf);
        vi.mocked(printNotesToPdfOnMobile).mockResolvedValue();
      });

      afterEach(() => {
        castTo<MockPlatform>(Platform).isDesktopApp = true;
      });

      it('should hand the rendered notes to the print dialog, ask for no destination and log nothing', async () => {
        settings.pdfPageSize = PdfPageSize.A5;
        settings.shouldLogExports = true;
        acceptModal({ format: ExportFormat.Pdf });
        await startExportOfA();

        expect(resolveFileMock).not.toHaveBeenCalled();
        expect(printNotesToPdf).not.toHaveBeenCalled();
        expect(vi.mocked(renderNotes).mock.calls[0]?.[0].noteHrefResolver('note-1')).toBe('#note-1');
        expect(vi.mocked(printNotesToPdfOnMobile).mock.calls[0]?.[0]).toMatchObject({ pageSize: 'A5', printToPdf: nativePrintToPdf, title: 'A' });
        expect(disposeMock).toHaveBeenCalled();
        expect(progressContents).toEqual(['Rendering 1 note to PDF...', 'Opening the print dialog...']);
        expect(showNoticeMock).toHaveBeenCalledWith('Sent 1 note to the print dialog. Save as PDF there keeps the file.');
        expect(await readVaultFile('A.md')).toBe('# A');
      });

      it('should name the notes whose titles disagree after the print dialog closes', async () => {
        acceptModal({ format: ExportFormat.Pdf });
        const disagreement = { fileName: 'A', leadingHeading: 'B', path: 'A.md', titleProperty: null };
        vi.mocked(renderNotes).mockResolvedValue({ dispose: disposeMock, isCancelled: false, notes: [], titleDisagreements: [disagreement] });
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(noop);
        await startExportOfA();

        expect(showNoticeMock).toHaveBeenCalledWith(
          'Sent 1 note to the print dialog. Save as PDF there keeps the file. Titles disagree in 1 note: A.md (file name "A", heading "B").'
        );
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('disagree'), [disagreement]);
      });

      it('should report each rendered note in the progress notice', async () => {
        acceptModal({ format: ExportFormat.Pdf });
        vi.mocked(renderNotes).mockImplementation((params) => {
          params.onProgress?.({ processed: 1, total: 1 });
          return Promise.resolve({ dispose: disposeMock, isCancelled: false, notes: [], titleDisagreements: [] });
        });
        await startExportOfA();

        expect(progressContents).toContain('Rendering 1 of 1 note to PDF...');
      });

      it('should say what failed when the native call rejects', async () => {
        acceptModal({ format: ExportFormat.Pdf });
        vi.mocked(printNotesToPdfOnMobile).mockRejectedValue(new Error('A PDF export is already in progress'));
        vi.spyOn(console, 'error').mockImplementation(noop);
        await startExportOfA();

        expect(disposeMock).toHaveBeenCalled();
        expect(showNoticeMock).toHaveBeenCalledWith('Could not print the PDF: A PDF export is already in progress');
      });

      it('should say what failed when the native call rejects with something other than an error', async () => {
        acceptModal({ format: ExportFormat.Pdf });
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- The native bridge can reject with a plain string.
        vi.mocked(printNotesToPdfOnMobile).mockReturnValue(Promise.reject('Printing is not available'));
        vi.spyOn(console, 'error').mockImplementation(noop);
        await startExportOfA();

        expect(showNoticeMock).toHaveBeenCalledWith('Could not print the PDF: Printing is not available');
      });

      it('should print nothing when the rendering was cancelled', async () => {
        acceptModal({ format: ExportFormat.Pdf });
        vi.mocked(renderNotes).mockResolvedValue({ dispose: disposeMock, isCancelled: true, notes: [], titleDisagreements: [] });
        await startExportOfA();

        expect(printNotesToPdfOnMobile).not.toHaveBeenCalled();
        expect(showNoticeMock).toHaveBeenCalledWith('Cancelled after rendering 0 of 1 note. No PDF was printed.');
      });

      it('should say which Obsidian it needs when the native call is missing', async () => {
        acceptModal({ format: ExportFormat.Pdf });
        vi.mocked(getNativePrintToPdf).mockReturnValue(null);
        await startExportOfA();

        expect(renderNotes).not.toHaveBeenCalled();
        expect(showNoticeMock).toHaveBeenCalledWith('PDF export on a phone needs Obsidian 1.15.0 or later.');
      });
    });
  });
});
