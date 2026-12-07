/**
 * @file
 *
 * Desktop integration suite for the export itself, against a live Obsidian.
 *
 * The unit tests stop at the two points where the flow waits for a human - the tree modal and the system
 * directory picker - and mock them. This suite mocks only the second: the OS-native directory dialog
 * cannot be automated, so `showOpenDialog` is shadowed to answer with a folder inside the temporary
 * vault, and everything else runs for real. The modal is opened from the file-explorer context menu, its
 * checkboxes are ticked through the DOM, and the bundle is then read back off disk through the vault
 * adapter.
 *
 * That makes this the test that the pieces fit together: the menu produces a forest, the forest drives
 * the tree, the tree drives the writer, the writer preserves vault-relative structure, and a link between
 * two exported notes still resolves in the bundle.
 *
 * Desktop-only: the directory picker exists only there, and the in-vault destination mobile uses is
 * covered by the unit tests.
 */

import type { MenuItem } from 'obsidian';

import {
  strFromU8,
  unzipSync
} from 'fflate';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  describe,
  expect,
  it
} from 'vitest';

const MENU_ITEM_TITLE = 'Export with dependencies';
const PLUGIN_ID = 'advanced-markdown-export';
const COMMAND_ID = `${PLUGIN_ID}:export-active-file`;
const TEST_TIMEOUT_IN_MILLISECONDS = 120_000;

/*
 * Under the transport's ~30s per-closure cap, not at it. The whole `evalInObsidian` callback is ONE
 * script, and the transport abandons a script at 30s, so what a closure may declare is the SUM of its
 * waits rather than any single ceiling. The export scenario waits four times, so the previous 20_000
 * apiece declared 80s of patience no script could be granted - and a wait that outlives the cap cannot
 * report what it was waiting for. It dies as a bare `script timeout`, naming neither the modal that never
 * opened nor the export that never finished, so all four messages below were unreachable by construction.
 *
 * This file's budget is four waits and no settles, shared by the one closure that waits at all; the entry
 * points scenario declares nothing. At 5000 apiece that is 20s, two thirds of the cap, leaving the rest
 * for the closure's own work. The extras case adds a fifth wait, for the log line written after the
 * export, which makes 25s, still under the cap. It stays at that size because the waits are genuinely short rather than
 * because the sum happens to fit: instrumented on a warm machine the whole closure ran in 184ms end to
 * end - fixture build 15ms, metadata cache 57ms, modal open 51ms, root expansion inside one poll tick,
 * export finished 56ms - so each ceiling is some ninety times the longest wait yet seen beneath it.
 * Tightening it further is how a suite this quick starts failing honestly on a cold machine.
 */
const WAIT_TIMEOUT_IN_MILLISECONDS = 5000;

/*
 * Under the transport's ~30s per-closure cap, not at it. The document scenario waits three times: the
 * metadata cache and the tree are as quick as above, but the third wait spans rendering two notes - each
 * held for the renderer's 500ms quiet period - and, for a PDF, the print window's layout delay and the
 * print itself. 8000 apiece is 24s, with the closure's own work in the rest.
 */
const DOCUMENT_WAIT_TIMEOUT_IN_MILLISECONDS = 8000;

/**
 * What the shadowed directory dialog answers with. Declared here rather than imported from
 * `obsidian-typings` so the callback stays self-contained when it is serialized into Obsidian.
 */
interface DirectoryDialogResult {
  readonly canceled: boolean;
  readonly filePaths: string[];
}

interface DocumentExportResult {
  readonly base64: string;
  readonly defaultPath: string;
  readonly openedPaths: string[];
}

interface EntryPointsResult {
  readonly commandRegistered: boolean;
  readonly fileMenuTitles: string[];
  readonly filesMenuTitles: string[];
  readonly folderMenuTitles: string[];
}

interface ExportResult {
  readonly copiedText: string;
  readonly exportedNoteContent: string;
  readonly exportedPaths: string[];
  readonly openedPaths: string[];
  readonly readmeContent: string;
  readonly rowPaths: string[];
  readonly sourceNoteContent: string;
}

interface ExportScenarioOptions {
  /**
   * The value to pick in the modal's Layout dropdown, or an empty string to keep the default.
   */
  readonly layout?: string;

  /**
   * Whether to turn on the README and the export log, type a receiver and copy the message text.
   */
  readonly shouldUseExtras?: boolean;
}

/**
 * The two extras settings, as the settings editor in the closure sees them.
 */
interface ExtrasSettings {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The settings editor turns the export log on and off.
  shouldLogExports: boolean;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The settings editor turns the README on and off.
  shouldWriteContextReadme: boolean;
}

/**
 * The settings component reduced to its one write path.
 */
interface ExtrasSettingsComponent {
  readonly editAndSave: (this: void, settingsEditor: (settings: ExtrasSettings) => void) => Promise<void>;
}

/**
 * The part of the save dialog's options the plugin passes and the shadow reads.
 */
interface SaveDialogOptions {
  readonly defaultPath?: string;
}

/**
 * What the shadowed save dialog answers with.
 */
interface SaveDialogResult {
  readonly canceled: boolean;
  readonly filePath: string;
}

/**
 * The plugin reduced to its settings seam. `pluginSettingsComponent` is `protected`, and driving the
 * settings tab would test Obsidian's settings UI rather than the export.
 */
interface SettingsEditablePlugin {
  readonly pluginSettingsComponent: ExtrasSettingsComponent;
}

describe('Export flow', () => {
  it('should offer the export from all three menu entry points and register the command', async () => {
    const result = await runEntryPointsScenario();

    expect(result.commandRegistered).toBe(true);
    expect(result.fileMenuTitles).toContain(MENU_ITEM_TITLE);
    expect(result.folderMenuTitles).toContain(MENU_ITEM_TITLE);
    expect(result.filesMenuTitles).toContain(MENU_ITEM_TITLE);
  }, TEST_TIMEOUT_IN_MILLISECONDS);

  it('should write the ticked files to the chosen directory, structure and links intact', async () => {
    const result = await runExportScenario();

    /*
     * The defaults the whole plugin is built around: the root and its attachment arrive checked, the
     * linked note arrives unchecked and waiting to be asked for.
     */
    expect(result.rowPaths).toEqual(['Example/A.md', 'Example/Attachments/A1.png', 'Example/B.md']);

    // Vault-relative paths are preserved beneath the bundle, which is what keeps the links resolving.
    expect(result.exportedPaths).toEqual(['Example/A.md', 'Example/Attachments/A1.png', 'Example/B.md']);

    // Both targets are in the bundle, so neither link needed rewriting.
    expect(result.exportedNoteContent).toContain('![[Example/Attachments/A1.png]]');
    expect(result.exportedNoteContent).toContain('[[Example/B.md]]');

    // After export defaults to Open, so the bundle folder was handed to the system file manager once.
    expect(result.openedPaths).toHaveLength(1);
    expect(result.openedPaths[0]).toMatch(/export-flow-bundle-[\d-]+[\\/]A$/);
  }, TEST_TIMEOUT_IN_MILLISECONDS);

  it('should write every file into one folder in the flat layout, its links following the files', async () => {
    const result = await runExportScenario({ layout: 'Flat' });

    expect(result.exportedPaths).toEqual(['A.md', 'A1.png', 'B.md']);
    expect(result.exportedNoteContent).toContain('![[A1.png]]');
    expect(result.exportedNoteContent).toContain('[[B]]');
  }, TEST_TIMEOUT_IN_MILLISECONDS);

  it('should write the README, copy the message text and log the export in the note', async () => {
    const result = await runExportScenario({ shouldUseExtras: true });

    expect(result.exportedPaths).toEqual(['Example/A.md', 'Example/Attachments/A1.png', 'Example/B.md', 'README.md']);
    expect(result.readmeContent).toContain('- [A](<Example/A.md>) - picked for export');
    expect(result.readmeContent).toContain('- [A1.png](<Example/Attachments/A1.png>) - included with [A](<Example/A.md>)');
    expect(result.copiedText).toMatch(/^Attached: A, 2 notes and 1 attachment \(/);
    expect(result.copiedText).toContain('README.md inside says what each file is.');

    // The log is written after the bundle, so the copy never carries it, and it names the receiver typed in the dialog.
    expect(result.exportedNoteContent).not.toContain('## Export log');
    expect(result.sourceNoteContent).toMatch(/\n## Export log\n\n- [\d -:]+: exported as a Markdown folder with 3 files \(A\.md, A1\.png, B\.md\), sent to Ann\n$/);
  }, TEST_TIMEOUT_IN_MILLISECONDS);

  it('should write an EPUB with a chapter per note, the image packed and the link between them kept', async () => {
    const result = await runDocumentExportScenario('Epub', 'epub');
    const entries = unzipSync(Buffer.from(result.base64, 'base64'));
    const chapterA = strFromU8(entries['OEBPS/text/note-1.xhtml'] ?? new Uint8Array());

    expect(result.defaultPath).toBe('A.epub');
    expect(Object.keys(entries)[0]).toBe('mimetype');
    expect(Object.keys(entries)).toEqual(expect.arrayContaining(['OEBPS/text/note-1.xhtml', 'OEBPS/text/note-2.xhtml', 'OEBPS/text/media/media-1.png']));
    expect(chapterA).toContain('src="media/media-1.png"');
    expect(chapterA).toContain('href="note-2.xhtml"');
    expect(chapterA).toContain('Alpha body');

    // Each title shows once: A's own heading says its file name, and B's own heading is its title.
    const chapterB = strFromU8(entries['OEBPS/text/note-2.xhtml'] ?? new Uint8Array());
    expect(chapterA.match(/<h1\b[^>]*>[^<]*/g)).toEqual([expect.stringMatching(/advanced-markdown-export-document-title.*>A$/)]);
    expect(chapterB.match(/<h1\b[^>]*>[^<]*/g)).toEqual([expect.stringMatching(/advanced-markdown-export-document-title.*>Beta$/)]);
  }, TEST_TIMEOUT_IN_MILLISECONDS);

  it('should print a PDF with each note starting on its own page', async () => {
    const result = await runDocumentExportScenario('Pdf', 'pdf');
    const pdf = Buffer.from(result.base64, 'base64').toString('latin1');

    expect(result.defaultPath).toBe('A.pdf');
    expect(result.openedPaths).toEqual([expect.stringMatching(/document-export-[\d-]+\.pdf$/)]);
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf.match(/\/Type\s*\/Page\b/g)?.length).toBe(2);
  }, TEST_TIMEOUT_IN_MILLISECONDS);
});

/**
 * Exports `A` and `B` as one document through the real menu, modal and renderer, with only the OS save
 * dialog shadowed, and hands the written file back as base64 so it can be taken apart in Node.
 */
async function runDocumentExportScenario(format: string, extension: string): Promise<DocumentExportResult> {
  const vaultPath = getTemporaryVault().path;

  return evalInObsidian({
    async callback({
      app,
      extension: fileExtension,
      format: formatValue,
      lib: { waitUntil },
      menuItemTitle,
      obsidianModule,
      timeoutInMilliseconds,
      vaultDirectoryPath
    }): Promise<DocumentExportResult> {
      const stamp = `${Date.now().toString()}-${Math.floor(performance.now()).toString()}`;
      const folderPath = `document-export-${stamp}`;
      const outputFileName = `document-export-${stamp}.${fileExtension}`;
      const dialog = window.electron.remote.dialog;
      const originalShowSaveDialog = dialog.showSaveDialog.bind(dialog);
      let defaultPath = '';
      const shell = window.electron.remote.shell;
      const originalOpenPath = shell.openPath.bind(shell);
      const openedPaths: string[] = [];
      // Shadowed so the default After export action is seen, not acted on: a test run must not launch a viewer.
      shell.openPath = (path: string): Promise<string> => {
        openedPaths.push(path);
        return Promise.resolve('');
      };
      // Assigned through `Object.assign` because the real method is overloaded, and this stand-in takes only the options form the plugin calls.
      Object.assign(dialog, {
        showSaveDialog: (options: SaveDialogOptions): Promise<SaveDialogResult> => {
          defaultPath = options.defaultPath ?? '';
          return Promise.resolve({ canceled: false, filePath: `${vaultDirectoryPath}/${outputFileName}` });
        }
      });

      try {
        await app.vault.createFolder(folderPath);
        await app.vault.createBinary(`${folderPath}/A1.png`, new Uint8Array([137, 80, 78, 71]).buffer);
        await app.vault.create(`${folderPath}/B.md`, '# Beta\n\nBeta body\n');
        const noteA = await app.vault.create(`${folderPath}/A.md`, `# A\n\nAlpha body\n\n![[${folderPath}/A1.png]]\n\n[[${folderPath}/B.md]]\n`);

        await waitUntil({
          message: 'the metadata cache never picked up the fixture note',
          predicate: () => (app.metadataCache.getFileCache(noteA)?.links?.length ?? 0) > 0,
          timeoutInMilliseconds
        });

        const menu = new obsidianModule.Menu();
        app.workspace.trigger('file-menu', menu, noteA, 'file-explorer-context-menu');
        menu.items.find((item): item is MenuItem => 'titleEl' in item && item.titleEl.textContent === menuItemTitle)?.callback?.();

        await waitUntil({
          message: 'the export tree never showed the linked note',
          predicate: () => document.querySelectorAll('.advanced-markdown-export-tree-modal .advanced-markdown-export-path').length === 3,
          timeoutInMilliseconds
        });

        const modalEl = document.querySelector('.advanced-markdown-export-tree-modal');
        const noteBCheckbox = [...(modalEl?.querySelectorAll('.tree-item-self') ?? [])]
          .find((selfEl) => selfEl.querySelector('.advanced-markdown-export-path')?.textContent === `${folderPath}/B.md`)
          ?.querySelector<HTMLInputElement>('.advanced-markdown-export-checkbox');
        if (noteBCheckbox) {
          noteBCheckbox.checked = true;
          noteBCheckbox.dispatchEvent(new Event('change'));
        }

        // Found by an option it offers, since the Layout dropdown sits above it.
        const formatSelect = [...(modalEl?.querySelectorAll('select') ?? [])]
          .find((select) => [...select.options].some((option) => option.value === formatValue));
        if (formatSelect) {
          formatSelect.value = formatValue;
          formatSelect.dispatchEvent(new Event('change'));
        }

        [...(modalEl?.querySelectorAll('button') ?? [])].find((button) => button.textContent === 'Export')?.click();

        await waitUntil({
          message: 'the document export never reported that it had finished',
          predicate: () => [...document.querySelectorAll('.notice')].some((noticeEl) => noticeEl.textContent.includes(outputFileName)),
          timeoutInMilliseconds
        });

        return {
          base64: obsidianModule.arrayBufferToBase64(await app.vault.adapter.readBinary(outputFileName)),
          defaultPath,
          openedPaths
        };
      } finally {
        dialog.showSaveDialog = originalShowSaveDialog;
        shell.openPath = originalOpenPath;

        for (const path of [folderPath, outputFileName]) {
          if (await app.vault.adapter.exists(path)) {
            await (path === folderPath ? app.vault.adapter.rmdir(path, true) : app.vault.adapter.remove(path));
          }
        }
      }
    },
    input: {
      extension,
      format,
      menuItemTitle: MENU_ITEM_TITLE,
      timeoutInMilliseconds: DOCUMENT_WAIT_TIMEOUT_IN_MILLISECONDS,
      vaultDirectoryPath: vaultPath
    },
    vaultPath
  });
}

async function runEntryPointsScenario(): Promise<EntryPointsResult> {
  return evalInObsidian({
    async callback({
      app,
      commandId,
      obsidianModule
    }): Promise<EntryPointsResult> {
      const stamp = `${Date.now().toString()}-${Math.floor(performance.now()).toString()}`;
      const folderPath = `export-flow-entry-${stamp}`;
      await app.vault.createFolder(folderPath);
      const noteA = await app.vault.create(`${folderPath}/A.md`, '# A\n');
      const noteB = await app.vault.create(`${folderPath}/B.md`, '# B\n');
      const folder = app.vault.getFolderByPath(folderPath);

      function menuItemTitles(trigger: (menu: InstanceType<typeof obsidianModule.Menu>) => void): string[] {
        const menu = new obsidianModule.Menu();
        trigger(menu);
        return menu.items
          .filter((item): item is MenuItem => 'titleEl' in item)
          .map((item) => item.titleEl.textContent);
      }

      const fileMenuTitles = menuItemTitles((menu) => {
        app.workspace.trigger('file-menu', menu, noteA, 'file-explorer-context-menu');
      });
      const folderMenuTitles = folder
        ? menuItemTitles((menu) => {
          app.workspace.trigger('file-menu', menu, folder, 'file-explorer-context-menu');
        })
        : [];
      const filesMenuTitles = menuItemTitles((menu) => {
        app.workspace.trigger('files-menu', menu, [noteA, noteB], 'file-explorer-context-menu');
      });

      if (folder) {
        await app.fileManager.trashFile(folder);
      }

      return {
        commandRegistered: Object.keys(app.commands.commands).includes(commandId),
        fileMenuTitles,
        filesMenuTitles,
        folderMenuTitles
      };
    },
    input: { commandId: COMMAND_ID },
    vaultPath: getTemporaryVault().path
  });
}

/**
 * Exports `A` with `B` ticked through the real menu and modal, and reads the bundle back.
 *
 * @param options - What to change from the defaults.
 * @returns What the tree showed and what landed on disk.
 */
async function runExportScenario(options: ExportScenarioOptions = {}): Promise<ExportResult> {
  const vaultPath = getTemporaryVault().path;

  return evalInObsidian({
    async callback({
      app,
      layoutValue,
      lib: { useInMemoryClipboard, waitUntil },
      menuItemTitle,
      obsidianModule,
      pluginId,
      shouldUseExtras,
      timeoutInMilliseconds,
      vaultDirectoryPath
    }): Promise<ExportResult> {
      const stamp = `${Date.now().toString()}-${Math.floor(performance.now()).toString()}`;
      const exportFolderName = `export-flow-bundle-${stamp}`;

      /*
       * The picker is pointed inside the vault purely so the bundle can be read back through the vault
       * adapter. The module under test neither knows nor cares that the directory is the vault's - it
       * writes through `node:fs` either way.
       */
      const dialog = window.electron.remote.dialog;
      const originalShowOpenDialog = dialog.showOpenDialog.bind(dialog);
      dialog.showOpenDialog = (): Promise<DirectoryDialogResult> =>
        Promise.resolve({
          canceled: false,
          filePaths: [`${vaultDirectoryPath}/${exportFolderName}`]
        });

      const shell = window.electron.remote.shell;
      const originalOpenPath = shell.openPath.bind(shell);
      const openedPaths: string[] = [];
      // Shadowed so the default After export action is seen, not acted on: a test run must not open a file manager.
      shell.openPath = (path: string): Promise<string> => {
        openedPaths.push(path);
        return Promise.resolve('');
      };

      const plugin: unknown = app.plugins.getPlugin(pluginId);
      const settingsComponent = (plugin as SettingsEditablePlugin).pluginSettingsComponent;
      const clipboard = useInMemoryClipboard();

      /*
       * Types who the export is for and copies the message text. The receiver is set through a dispatched
       * `input` event, as the other fields here are: the field is plain text the plugin only reads, so
       * nothing in the plugin can tell a trusted keystroke from it.
       */
      function useExtras(modalEl: Element | null): void {
        const receiverEl = modalEl?.querySelector<HTMLInputElement>('.advanced-markdown-export-receiver');
        if (receiverEl) {
          receiverEl.value = 'Ann';
          receiverEl.dispatchEvent(new Event('input'));
        }

        [...(modalEl?.querySelectorAll('button') ?? [])].find((button) => button.textContent === 'Copy message text')?.click();
      }

      async function isLogged(): Promise<boolean> {
        const content = await app.vault.adapter.read('Example/A.md');
        return content.includes('## Export log');
      }

      try {
        await settingsComponent.editAndSave((settings) => {
          settings.shouldLogExports = shouldUseExtras;
          settings.shouldWriteContextReadme = shouldUseExtras;
        });
        await app.vault.createFolder('Example');
        await app.vault.createFolder('Example/Attachments');
        await app.vault.createBinary('Example/Attachments/A1.png', new Uint8Array([1, 2, 3, 4]).buffer);
        await app.vault.create('Example/B.md', '# B\n');
        const noteA = await app.vault.create(
          'Example/A.md',
          '# A\n\n![[Example/Attachments/A1.png]]\n\n[[Example/B.md]]\n'
        );

        await waitUntil({
          message: 'the metadata cache never picked up the fixture note',
          predicate: () => (app.metadataCache.getFileCache(noteA)?.embeds?.length ?? 0) > 0,
          timeoutInMilliseconds
        });

        const menu = new obsidianModule.Menu();
        app.workspace.trigger('file-menu', menu, noteA, 'file-explorer-context-menu');
        const menuItem = menu.items.find((item): item is MenuItem => 'titleEl' in item && item.titleEl.textContent === menuItemTitle);
        menuItem?.callback?.();

        await waitUntil({
          message: 'the export tree modal never opened',
          predicate: () => document.querySelector('.advanced-markdown-export-tree-modal') !== null,
          timeoutInMilliseconds
        });

        const modalEl = document.querySelector('.advanced-markdown-export-tree-modal');

        function getRowPaths(): string[] {
          return [...(modalEl?.querySelectorAll('.advanced-markdown-export-path') ?? [])].map((el) => el.textContent);
        }

        // A single root is expanded on the way in, so its dependencies are on screen before anything is ticked.
        await waitUntil({
          message: 'the root note never expanded',
          predicate: () => getRowPaths().length === 3,
          timeoutInMilliseconds
        });

        const rowPaths = getRowPaths();

        function getCheckbox(path: string): HTMLInputElement | null {
          const selfEl = [...(modalEl?.querySelectorAll('.tree-item-self') ?? [])]
            .find((candidate) => candidate.querySelector('.advanced-markdown-export-path')?.textContent === path);
          return selfEl?.querySelector<HTMLInputElement>('.advanced-markdown-export-checkbox') ?? null;
        }

        // Ticking the linked note is the expand-on-tick gesture: it is what puts `B.md` in the bundle.
        const noteBCheckbox = getCheckbox('Example/B.md');
        if (noteBCheckbox) {
          noteBCheckbox.checked = true;
          noteBCheckbox.dispatchEvent(new Event('change'));
        }

        if (layoutValue) {
          const layoutSelect = [...(modalEl?.querySelectorAll('select') ?? [])]
            .find((select) => [...select.options].some((option) => option.value === layoutValue));
          if (layoutSelect) {
            layoutSelect.value = layoutValue;
            layoutSelect.dispatchEvent(new Event('change'));
          }
        }

        if (shouldUseExtras) {
          useExtras(modalEl);
        }

        const exportButton = [...(modalEl?.querySelectorAll('button') ?? [])]
          .find((button) => button.textContent === 'Export');
        exportButton?.click();

        const exportedNotePath = layoutValue ? `${exportFolderName}/A/A.md` : `${exportFolderName}/A/Example/A.md`;

        /*
         * The completion notice, not the first file to land. `exportBundle` writes the chosen files one
         * after another and the notice is shown only once it has resolved, so waiting on a single file
         * lets the listing below race the ones still being written. That is exactly how this test used to
         * lose `Example/B.md` - the last file of the three - on roughly one run in six. The notice must
         * also name this run's folder: the previous case's notice can still be on screen.
         */
        await waitUntil({
          message: 'the export never reported that it had finished',
          predicate: () => [...document.querySelectorAll('.notice')].some((noticeEl) => noticeEl.textContent.includes('Exported ') && noticeEl.textContent.includes(exportFolderName)),
          timeoutInMilliseconds
        });

        const exportedPaths: string[] = [];

        async function collectExported(relativePath: string): Promise<void> {
          const listing = await app.vault.adapter.list(`${exportFolderName}/A/${relativePath}`);
          for (const filePath of listing.files) {
            exportedPaths.push(filePath.slice(`${exportFolderName}/A/`.length));
          }
          for (const folderPath of listing.folders) {
            await collectExported(folderPath.slice(`${exportFolderName}/A/`.length));
          }
        }

        await collectExported('');
        exportedPaths.sort((left, right) => left.localeCompare(right));

        if (shouldUseExtras) {
          await waitUntil({
            message: 'the export was never logged in the note',
            predicate: isLogged,
            timeoutInMilliseconds
          });
        }

        return {
          copiedText: clipboard.writtenTexts.join('\n'),
          exportedNoteContent: await app.vault.adapter.read(exportedNotePath),
          exportedPaths,
          openedPaths,
          readmeContent: shouldUseExtras ? await app.vault.adapter.read(`${exportFolderName}/A/README.md`) : '',
          rowPaths,
          sourceNoteContent: await app.vault.adapter.read('Example/A.md')
        };
      } finally {
        dialog.showOpenDialog = originalShowOpenDialog;
        shell.openPath = originalOpenPath;
        clipboard.restore();
        await settingsComponent.editAndSave((settings) => {
          settings.shouldLogExports = false;
          settings.shouldWriteContextReadme = false;
        });

        for (const path of ['Example', exportFolderName]) {
          if (await app.vault.adapter.exists(path)) {
            await app.vault.adapter.rmdir(path, true);
          }
        }
      }
    },
    input: {
      layoutValue: options.layout ?? '',
      menuItemTitle: MENU_ITEM_TITLE,
      pluginId: PLUGIN_ID,
      shouldUseExtras: options.shouldUseExtras ?? false,
      timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
      vaultDirectoryPath: vaultPath
    },
    vaultPath
  });
}
