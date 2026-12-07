/**
 * @file
 *
 * Mobile integration suite for the export itself, driven in Obsidian Mobile on a real Android emulator.
 *
 * It exists because of a defect that shipped in 1.0.0 and that no other suite could see: on a phone the
 * export did nothing at all. `mobile-export-destination.ts` statically imports the ZIP target, the ZIP
 * target imported bare `fflate`, and `fflate`'s `exports` map answers a `node` condition first - so the
 * bundle carried fflate's Node build, whose module body calls `createRequire` at load. The mobile chain
 * therefore threw the moment `createExportDestination` reached for it, `invokeAsyncSafely` swallowed the
 * rejection, and the dialog just closed with no destination prompt, no notice and no bundle.
 *
 * How the three existing suites all missed it is what this file is shaped around. The unit tests mock
 * `prompt`, so the real import chain never loads. The desktop suite takes the other branch. And the
 * Android smoke test only asserts that the plugin LOADS - which it always did, because the throw is in a
 * module imported lazily, on demand, at the moment of export. The gap was precisely that nothing
 * exercised the mobile export PATH on a mobile device.
 *
 * Both destinations are covered, because the fix was a change of which fflate build ships and only the
 * archive path actually calls into it: the folder case proves the chain LOADS, and the ZIP case proves
 * `zipSync` RUNS there. A green folder case over a compressor that throws is exactly the shape this suite
 * is here to refuse.
 *
 * Split across several short `evalInObsidian` / `pollInObsidian` calls because one call is one
 * `execute/sync`, which WebDriver caps at 30 seconds. So every wait happens in NODE, where no cap
 * applies: `pollInObsidian` kicks the work off in a short `start` closure, then polls a short `poll`
 * closure until the Node-side predicate accepts.
 *
 * Buttons are pressed through the harness's trusted `clickElement`. The one dispatched event is
 * `new Event('input')` after setting the prompt's `.value`, which tells the app about a change rather
 * than pretending to be a user - the shape `no-untrusted-input-events` exempts, as it does every
 * `*.android.integration.test.ts` by name, Android having no `window.electron` to reach through.
 */

import type { MenuItem } from 'obsidian';

import {
  strFromU8,
  unzipSync
} from 'fflate';
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import {
  evalInObsidian,
  pollInObsidian
} from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

/**
 * The registered plugins, reduced to Obsidian's native `App` plugin.
 */
// The PDF case swaps the App plugin for a recorder and back, so the registry stays writable.
type AndroidCapacitorPluginsProbe = Record<string, unknown>;

/**
 * The Capacitor runtime global on the device, reduced to its registered plugins.
 */
interface AndroidCapacitorProbe {
  readonly Plugins?: AndroidCapacitorPluginsProbe;
}

/**
 * The Capacitor global on the device, reduced to the native call a phone PDF goes through, plus the
 * recorder the PDF case stands in for it. Test-only: the shipped code has its own runtime-absence probe.
 */
interface AndroidCapacitorWindow {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The PDF case installs its recorder and removes it again.
  __advancedMarkdownExportPdfTest?: PdfRecorderState;
  readonly Capacitor?: AndroidCapacitorProbe;

  /**
   * Carried only so the device window is assignable to this view without a cast, which the closures
   * evaluated on the device cannot import.
   */
  readonly document: Document;
}

/**
 * Obsidian's native `App` plugin, reduced to the print call.
 */
interface AndroidNativeAppPluginProbe {
  readonly printToPdf?: unknown;
}

/**
 * A bundle written as a folder, as a test reads it back.
 */
interface BundleFolder {
  readonly noteContent: string;
  readonly paths: readonly string[];
}

/**
 * The settings this suite writes, as the editor closure sees them.
 */
interface EditableSettings {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The settings editor picks what happens after each export.
  afterExportAction: string;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The settings editor assigns the destination for each test.
  outputFolderPath: string;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The settings editor selects folder or ZIP output for each test.
  shouldCreateZip: boolean;
}

/**
 * The settings component reduced to its one write path.
 */
interface EditableSettingsComponent {
  readonly editAndSave: (this: void, settingsEditor: (settings: EditableSettings) => void) => Promise<void>;
}

/**
 * What the PDF case keeps on the device while its recorder stands in for the native call.
 */
interface PdfRecorderState {
  readonly calls: unknown[];
  readonly originalApp: AndroidNativeAppPluginProbe;
}

/**
 * What the export hands the native print call, as the recorder saw it.
 */
interface RecordedPrintOptions {
  readonly html: string;
  readonly pageSize: string;
  readonly title: string;
}

/**
 * The plugin reduced to the settings seam a test needs.
 *
 * `PluginBase.pluginSettingsComponent` is `protected` and there is no public setter for one setting, so
 * the cases reach the settings through this narrow view. The alternative - driving the settings tab on the
 * device to tick a checkbox - would test Obsidian's settings UI rather than the export.
 */
interface SettingsEditablePlugin {
  readonly pluginSettingsComponent: EditableSettingsComponent;
}

/**
 * What a case asks {@link setSettings} for. **After export** is left at Do nothing unless a case asks,
 * because its default, Open, would hand each result to another Android app and take Obsidian out of the
 * foreground for the cases after it.
 */
interface SettingsInput {
  readonly afterExportAction?: string;
  readonly outputFolderPath: string;
  readonly shouldCreateZip: boolean;
}

/**
 * The app's system hand-off, with the paths the shadow installed by {@link shadowOpenWithDefaultApp} saw.
 */
interface ShadowedOpenWithDefaultApp {
  readonly openedPaths?: string[];
}

/**
 * The app reduced to the hand-off the shadow replaces.
 */
interface WithOpenWithDefaultApp {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The shadow is installed and removed as an own property.
  openWithDefaultApp?: ((path: string) => void) & ShadowedOpenWithDefaultApp;
}

/**
 * The Format dropdown's value for an EPUB book, `ExportFormat.Epub`.
 */
const EPUB_FORMAT = 'Epub';

/**
 * The Format dropdown's value for a PDF document, `ExportFormat.Pdf`.
 */
const PDF_FORMAT = 'Pdf';
const MENU_ITEM_TITLE = 'Export with dependencies';
const PLUGIN_ID = 'advanced-markdown-export';

const TREE_MODAL_SELECTOR = '.advanced-markdown-export-tree-modal';
const TREE_PATH_SELECTOR = '.advanced-markdown-export-path';

/**
 * The destination prompt is `@mnaoumov/obsidian-lib`'s shared one, so its own class is generic; the plugin id
 * is on the same element because the library scopes every modal it opens to the plugin that opened it.
 */
const PROMPT_MODAL_SELECTOR = `.prompt-modal.${PLUGIN_ID}`;

const WAIT_TIMEOUT_IN_MILLISECONDS = 60_000;
const TEST_TIMEOUT_IN_MILLISECONDS = 300_000;

const EXAMPLE_DIRECTORY = join(process.cwd(), 'demo-vault', 'Example');
const ATTACHMENTS_DIRECTORY = join(EXAMPLE_DIRECTORY, 'Attachments');

const NOTE_A_PATH = 'Example/A.md';
const NOTE_B_PATH = 'Example/B.md';
const ATTACHMENT_A1_PATH = 'Example/Attachments/A1.png';
const ATTACHMENT_A2_PATH = 'Example/Attachments/A2.png';

/**
 * What a default export of `A` carries: the root note and its two embedded attachments, in the order the
 * tree owns them. The linked note `B` arrives unticked, which is what leaves the exported `A.md` holding
 * a link that points out of the bundle.
 */
const EXPECTED_BUNDLE_PATHS = [NOTE_A_PATH, ATTACHMENT_A1_PATH, ATTACHMENT_A2_PATH];

beforeAll(async () => {
  const vault = getTemporaryVault();

  /*
   * The demo vault's own worked example, read off disk rather than retyped - the same fixture the mobile
   * capture suite stages, for the same reason: the notes and the documentation cannot drift apart while
   * there is only one copy of them.
   */
  vault.populate({
    [ATTACHMENT_A1_PATH]: readFileSync(join(ATTACHMENTS_DIRECTORY, 'A1.png')),
    [ATTACHMENT_A2_PATH]: readFileSync(join(ATTACHMENTS_DIRECTORY, 'A2.png')),
    [NOTE_A_PATH]: readFileSync(join(EXAMPLE_DIRECTORY, 'A.md'), 'utf-8'),
    [NOTE_B_PATH]: readFileSync(join(EXAMPLE_DIRECTORY, 'B.md'), 'utf-8')
  });
  await vault.syncToDevice();

  await pollInObsidian({
    input: { noteAPath: NOTE_A_PATH },
    poll({ app, noteAPath }): boolean {
      const noteA = app.vault.getFileByPath(noteAPath);
      if (!noteA) {
        return false;
      }

      const cache = app.metadataCache.getFileCache(noteA);
      return (cache?.embeds?.length ?? 0) > 0 && (cache?.links?.length ?? 0) > 0;
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the fixture graph never reached the metadata cache',
    until: (isCached: boolean): boolean => isCached,
    vaultPath: vaultPath()
  });
}, TEST_TIMEOUT_IN_MILLISECONDS);

describe('Export flow on Android', () => {
  it('should ask where the bundle goes and write it into the vault', async () => {
    const bundleFolderPath = `export-mobile-${stamp()}`;

    try {
      await setSettings({ outputFolderPath: '', shouldCreateZip: false });
      await openExportTree();
      await pressExport();
      await waitForPrompt();
      await answerPrompt(bundleFolderPath);

      expect(await waitForExportDestination()).toBe(bundleFolderPath);

      const bundle = await readBundleFolder(bundleFolderPath);
      expect(bundle.paths).toStrictEqual(sorted(EXPECTED_BUNDLE_PATHS));

      /*
       * Both embeds resolve inside the bundle, so they are left verbatim. `B` was never ticked, and the
       * default dangling-link policy keeps a link pointing out of the bundle exactly as it was written.
       */
      expect(bundle.noteContent).toContain('![[Attachments/A1.png]]');
      expect(bundle.noteContent).toContain('[[B]]');
    } finally {
      await removeFromVault([bundleFolderPath]);
    }
  }, TEST_TIMEOUT_IN_MILLISECONDS);

  it('should write a single archive into the vault when ZIP is on', async () => {
    const bundleName = `export-mobile-zip-${stamp()}`;
    const archivePath = `${bundleName}.zip`;

    try {
      await setSettings({ afterExportAction: 'Open', outputFolderPath: '', shouldCreateZip: true });
      await shadowOpenWithDefaultApp();
      await openExportTree();
      await pressExport();
      await waitForPrompt();
      await answerPrompt(bundleName);

      expect(await waitForExportDestination()).toBe(archivePath);

      // After export says Open, so the archive was handed to the system once, as the vault path the app opens.
      expect(await restoreOpenWithDefaultApp()).toEqual([archivePath]);

      /*
       * Read the archive back and unzip it in NODE. This is the assertion that proves `zipSync` really
       * ran on the device: the folder case above stays green against a compressor that throws, because it
       * never reaches one.
       */
      const archive = unzipSync(await readVaultBinary(archivePath));
      expect(sorted(Object.keys(archive))).toStrictEqual(sorted(EXPECTED_BUNDLE_PATHS));
    } finally {
      await restoreOpenWithDefaultApp();
      await setSettings({ outputFolderPath: '', shouldCreateZip: false });
      await removeFromVault([archivePath]);
    }
  }, TEST_TIMEOUT_IN_MILLISECONDS);

  /*
   * The second, independent way the mobile export could do nothing at all. The two cases above answer the
   * destination prompt with a ROOT-LEVEL name, deliberately, so the archive's parent is the vault root and
   * always exists - which is why they exercise the compressor rather than this. Point **Output folder** at
   * a folder the vault has not got, and before the fix `Vault.createBinary` rejected on the missing
   * parent, `invokeAsyncSafely` ate the rejection, and the tree closed with no notice and no error: the
   * exact symptom of the fflate defect, from a different cause.
   *
   * It has to run here rather than in the unit suite: `obsidian-test-mocks`' `Vault.createBinary` writes
   * straight through its adapter with no parent check, so the rejection only happens on a device.
   */
  it('should create a configured output folder the vault has not got', async () => {
    const outputFolderPath = `export-mobile-missing-${stamp()}`;
    const bundleName = 'A';
    const archivePath = `${outputFolderPath}/${bundleName}.zip`;

    try {
      await setSettings({ outputFolderPath, shouldCreateZip: true });
      await openExportTree();
      await pressExport();

      /*
       * No prompt this time - a configured output folder is the branch that does not ask - so the notice
       * is the first thing to wait for, and its timing out IS this regression.
       */
      expect(await waitForExportDestination()).toBe(archivePath);

      const archive = unzipSync(await readVaultBinary(archivePath));
      expect(sorted(Object.keys(archive))).toStrictEqual(sorted(EXPECTED_BUNDLE_PATHS));
    } finally {
      await setSettings({ outputFolderPath: '', shouldCreateZip: false });
      await removeFromVault([outputFolderPath]);
    }
  }, TEST_TIMEOUT_IN_MILLISECONDS);

  /*
   * The EPUB path on a phone: `note-renderer.ts` and `epub-export.ts` loaded on the device, every note
   * rendered there, and the book written through `MobileExportDestination.resolveFile`. Nothing else runs
   * that chain on a mobile build - the desktop suite writes through `node:fs`, and the unit suite mocks the
   * renderer's host - so a module in it that throws as it loads on a phone would be the fflate defect over
   * again, with every other suite green.
   *
   * Into a configured output folder the vault has not got, so the single-file writer has to create its
   * parent too, as the ZIP sink does in the case above.
   */
  it('should write an EPUB book into a configured output folder', async () => {
    const outputFolderPath = `export-mobile-epub-${stamp()}`;
    const bookPath = `${outputFolderPath}/A.epub`;

    try {
      await setSettings({ outputFolderPath, shouldCreateZip: false });
      await openExportTree();
      await selectFormat(EPUB_FORMAT);
      await pressExport();

      expect(await waitForExportDestination()).toBe(bookPath);

      /*
       * Unzipped in NODE, so the book is proven a readable container rather than merely a file of the
       * right name: `mimetype` first, the one ticked note as a chapter, and both of its embedded images
       * packed beside it.
       */
      const book = unzipSync(await readVaultBinary(bookPath));
      expect(Object.keys(book)[0]).toBe('mimetype');
      expect(Object.keys(book)).toEqual(expect.arrayContaining([
        'OEBPS/content.opf',
        'OEBPS/text/note-1.xhtml',
        'OEBPS/text/media/media-1.png',
        'OEBPS/text/media/media-2.png'
      ]));

      const chapter = strFromU8(book['OEBPS/text/note-1.xhtml'] ?? new Uint8Array());
      expect(chapter).toContain('The root of the worked example.');
      expect(chapter).toContain('src="media/media-1.png"');
    } finally {
      await setSettings({ outputFolderPath: '', shouldCreateZip: false });
      await removeFromVault([outputFolderPath]);
    }
  }, TEST_TIMEOUT_IN_MILLISECONDS);

  /*
   * A phone prints PDF through the native call Obsidian's own mobile Export to PDF uses, which opens the
   * system print dialog. The case proves the call exists on the device as a function, then stands a
   * recorder in for it for the export, so the dialog - which no test could close reliably - never opens,
   * and reads back the one HTML document the export handed over.
   */
  it('should hand a PDF to the native print call as one light-theme document', async () => {
    await evalInObsidian({
      callback(): void {
        const capacitorWindow: AndroidCapacitorWindow = window;
        const plugins = capacitorWindow.Capacitor?.Plugins;
        const originalApp = plugins?.['App'] as AndroidNativeAppPluginProbe | undefined;
        if (!plugins || !originalApp || typeof originalApp.printToPdf !== 'function') {
          throw new Error('This Obsidian has no native App.printToPdf call.');
        }

        capacitorWindow.__advancedMarkdownExportPdfTest = { calls: [], originalApp };
        plugins['App'] = {
          printToPdf: (options: unknown): Promise<void> =>
            new Promise<void>((resolve) => {
              capacitorWindow.__advancedMarkdownExportPdfTest?.calls.push(options);
              resolve();
            })
        };
      },
      input: {},
      vaultPath: vaultPath()
    });

    try {
      await openExportTree();
      await selectFormat(PDF_FORMAT);
      await pressExport();

      const options = await pollInObsidian({
        input: {},
        poll(): null | RecordedPrintOptions {
          const capacitorWindow: AndroidCapacitorWindow = window;
          return (capacitorWindow.__advancedMarkdownExportPdfTest?.calls[0] as RecordedPrintOptions | undefined) ?? null;
        },
        timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
        timeoutMessage: 'the export never reached the native print call',
        until: (recorded: null | RecordedPrintOptions): recorded is RecordedPrintOptions => recorded !== null,
        vaultPath: vaultPath()
      });

      if (options === null) {
        throw new Error('the export never reached the native print call');
      }

      expect(options.title).toBe('A');
      expect(options.pageSize).toBe('Letter');
      expect(options.html.startsWith('<!doctype html>')).toBe(true);
      expect(options.html).toContain('class="print theme-light"');
      expect(options.html).toContain('The root of the worked example.');
      expect(options.html).not.toContain('<script');
    } finally {
      await evalInObsidian({
        callback(): void {
          const capacitorWindow: AndroidCapacitorWindow = window;
          const state = capacitorWindow.__advancedMarkdownExportPdfTest;
          if (state && capacitorWindow.Capacitor?.Plugins) {
            capacitorWindow.Capacitor.Plugins['App'] = state.originalApp;
          }

          delete capacitorWindow.__advancedMarkdownExportPdfTest;
        },
        input: {},
        vaultPath: vaultPath()
      });
    }
  }, TEST_TIMEOUT_IN_MILLISECONDS);
});

/**
 * Types a destination into the open prompt and accepts it.
 *
 * @param destinationPath - The vault-relative folder to export into.
 */
async function answerPrompt(destinationPath: string): Promise<void> {
  await pollInObsidian({
    input: { destinationPath, promptModalSelector: PROMPT_MODAL_SELECTOR },
    poll({ promptModalSelector }): boolean {
      return document.querySelector(promptModalSelector) === null;
    },
    async start({ destinationPath: path, lib: { clickElement }, promptModalSelector }): Promise<void> {
      const modalEl = document.querySelector(promptModalSelector);
      if (!modalEl) {
        throw new Error('The destination prompt is not open.');
      }

      const inputEl = modalEl.querySelector<HTMLInputElement>('input');
      if (!inputEl) {
        throw new Error('The destination prompt has no text box.');
      }

      /*
       * The modal tracks its value through the text component's own change handler, so setting `.value`
       * alone would be accepted as the untouched default. The notification is what it listens for.
       */
      inputEl.value = path;
      inputEl.dispatchEvent(new Event('input'));

      const okButtonEl = modalEl.querySelector<HTMLElement>('.ok-button');
      if (!okButtonEl) {
        throw new Error('The destination prompt has no OK button.');
      }

      await clickElement({ element: okButtonEl });
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the destination prompt never closed after OK',
    until: (isClosed: boolean): boolean => isClosed,
    vaultPath: vaultPath()
  });
}

/**
 * Dismisses any completion notice an earlier case left on screen, and waits for the last of them to go.
 *
 * `waitForExportDestination` reads the FIRST `Exported ` notice it finds, so a notice still up from the
 * previous case is read as this case's answer - which is a stale destination path, and the wrong failure
 * to have to diagnose. Clearing them is cheaper and surer than assuming Obsidian's auto-hide has run,
 * which is a race whose length depends on how fast the round trips before it happened to be.
 */
async function dismissNotices(): Promise<void> {
  await pollInObsidian({
    poll(): number {
      return document.querySelectorAll('.notice').length;
    },
    async start({ lib: { clickElement } }): Promise<void> {
      // A notice hides itself when clicked, which is the only dismissal an Obsidian notice offers.
      for (const noticeEl of document.querySelectorAll<HTMLElement>('.notice')) {
        await clickElement({ element: noticeEl });
      }
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'a notice left on screen by an earlier case never went away',
    until: (noticeCount: number): boolean => noticeCount === 0,
    vaultPath: vaultPath()
  });
}

/**
 * Opens the export tree on the fixture note from the file-explorer context menu, and waits for its rows.
 *
 * Anything left on screen by an earlier case is dismissed on the way in - a modal here, a notice in
 * `dismissNotices` - so one case cannot strand the next behind a dialog it knows nothing about, nor hand
 * it an answer that belongs to the case before.
 */
async function openExportTree(): Promise<void> {
  await pollInObsidian({
    poll(): number {
      return document.querySelectorAll('.modal-container').length;
    },
    async start({ lib: { pressKey } }): Promise<void> {
      await pressKey({ key: 'Escape' });
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'a modal was left open by an earlier case',
    until: (modalCount: number): boolean => modalCount === 0,
    vaultPath: vaultPath()
  });

  await dismissNotices();

  await pollInObsidian({
    input: {
      menuItemTitle: MENU_ITEM_TITLE,
      rootPath: NOTE_A_PATH,
      treeModalSelector: TREE_MODAL_SELECTOR,
      treePathSelector: TREE_PATH_SELECTOR
    },
    poll({ treeModalSelector, treePathSelector }): number {
      return document.querySelector(treeModalSelector)?.querySelectorAll(treePathSelector).length ?? 0;
    },
    start({ app, menuItemTitle, obsidianModule, rootPath }): void {
      const root = app.vault.getAbstractFileByPath(rootPath);
      if (!root) {
        throw new Error(`The vault has no ${rootPath}.`);
      }

      const menu = new obsidianModule.Menu();
      app.workspace.trigger('file-menu', menu, root, 'file-explorer-context-menu');
      const menuItem = menu.items.find((item): item is MenuItem => 'titleEl' in item && item.titleEl.textContent === menuItemTitle);
      if (!menuItem) {
        throw new Error(`The context menu on ${rootPath} does not offer ${menuItemTitle}.`);
      }

      menuItem.callback?.();
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the export tree never drew its rows',
    until: (rowCount: number): boolean => rowCount > 0,
    vaultPath: vaultPath()
  });
}

/**
 * Accepts the open export tree with its default ticks, and waits for it to close.
 */
async function pressExport(): Promise<void> {
  await pollInObsidian({
    input: { treeModalSelector: TREE_MODAL_SELECTOR },
    poll({ treeModalSelector }): boolean {
      return document.querySelector(treeModalSelector) === null;
    },
    async start({ lib: { clickElement }, treeModalSelector }): Promise<void> {
      const modalEl = document.querySelector(treeModalSelector);
      if (!modalEl) {
        throw new Error('No export tree modal is open.');
      }

      const exportButtonEl = [...modalEl.querySelectorAll('button')].find((button) => button.textContent === 'Export');
      if (!exportButtonEl) {
        throw new Error('The export tree has no Export button.');
      }

      await clickElement({ element: exportButtonEl });
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the export tree never closed after Export',
    until: (isClosed: boolean): boolean => isClosed,
    vaultPath: vaultPath()
  });
}

/**
 * Reads a bundle that was written as a folder inside the vault.
 *
 * @param bundleFolderPath - The bundle's own folder, vault-relative.
 * @returns The paths it holds relative to that folder, sorted, plus the exported note's content.
 */
async function readBundleFolder(bundleFolderPath: string): Promise<BundleFolder> {
  const bundle = await evalInObsidian({
    async callback({ app, bundleFolderPath: bundlePath, noteAPath }): Promise<BundleFolder> {
      const paths: string[] = [];

      async function collect(relativePath: string): Promise<void> {
        const listing = await app.vault.adapter.list(`${bundlePath}/${relativePath}`);
        for (const filePath of listing.files) {
          paths.push(filePath.slice(`${bundlePath}/`.length));
        }

        for (const folderPath of listing.folders) {
          await collect(folderPath.slice(`${bundlePath}/`.length));
        }
      }

      await collect('');

      return {
        noteContent: await app.vault.adapter.read(`${bundlePath}/${noteAPath}`),
        paths
      };
    },
    input: { bundleFolderPath, noteAPath: NOTE_A_PATH },
    vaultPath: vaultPath()
  });

  return {
    noteContent: bundle.noteContent,
    paths: sorted(bundle.paths)
  };
}

/**
 * Reads a binary file out of the vault on the device.
 *
 * Carried across the transport as base64 because `evalInObsidian` answers in JSON, which has no way to
 * hold an `ArrayBuffer`. Fine for an archive of a few hundred bytes; not a way to move a large file.
 *
 * @param path - The file's vault-relative path.
 * @returns Its bytes.
 */
async function readVaultBinary(path: string): Promise<Uint8Array> {
  const base64 = await evalInObsidian({
    async callback({ app, filePath }): Promise<string> {
      const file = app.vault.getFileByPath(filePath);
      if (!file) {
        throw new Error(`The vault has no ${filePath}.`);
      }

      const bytes = new Uint8Array(await app.vault.readBinary(file));
      let binary = '';
      for (const byte of bytes) {
        binary += String.fromCodePoint(byte);
      }

      return btoa(binary);
    },
    input: { filePath: path },
    vaultPath: vaultPath()
  });

  return new Uint8Array(Buffer.from(base64, 'base64'));
}

/**
 * Deletes what a case wrote, so the next run starts from the same vault.
 *
 * A path may name either a bundle folder or a single archive, so the entry's own kind decides which
 * removal it takes; a path that is already gone is skipped.
 *
 * @param paths - The vault-relative paths to remove.
 */
async function removeFromVault(paths: string[]): Promise<void> {
  await evalInObsidian({
    async callback({ app, paths: pathsToRemove }): Promise<void> {
      for (const path of pathsToRemove) {
        const stat = await app.vault.adapter.stat(path);
        if (!stat) {
          continue;
        }

        if (stat.type === 'folder') {
          await app.vault.adapter.rmdir(path, true);
        } else {
          await app.vault.adapter.remove(path);
        }
      }
    },
    input: { paths },
    vaultPath: vaultPath()
  });
}

/**
 * Removes the shadow {@link shadowOpenWithDefaultApp} installed, putting the app's own method back.
 *
 * @returns The paths the shadow was asked to open, or none when no shadow was installed.
 */
async function restoreOpenWithDefaultApp(): Promise<string[]> {
  return evalInObsidian({
    callback({ app }): string[] {
      const appWithShadow = app as WithOpenWithDefaultApp;
      if (!Object.hasOwn(appWithShadow, 'openWithDefaultApp')) {
        return [];
      }

      const openedPaths = appWithShadow.openWithDefaultApp?.openedPaths ?? [];
      Reflect.deleteProperty(appWithShadow, 'openWithDefaultApp');
      return openedPaths;
    },
    vaultPath: vaultPath()
  });
}

/**
 * Picks a format in the open export tree's Format dropdown, and waits for the dropdown to hold it.
 *
 * `change` is what the dropdown component listens for, so setting `.value` alone would leave the modal
 * exporting in the format it opened on.
 *
 * @param format - The format's dropdown value.
 */
async function selectFormat(format: string): Promise<void> {
  await pollInObsidian({
    input: { format, treeModalSelector: TREE_MODAL_SELECTOR },
    poll({ treeModalSelector }): string {
      return document.querySelector(treeModalSelector)?.querySelector<HTMLSelectElement>('select.advanced-markdown-export-format')?.value ?? '';
    },
    start({ format: formatValue, treeModalSelector }): void {
      const formatSelectEl = document.querySelector(treeModalSelector)?.querySelector<HTMLSelectElement>('select.advanced-markdown-export-format');
      if (!formatSelectEl) {
        throw new Error('The export tree has no Format dropdown.');
      }

      formatSelectEl.value = formatValue;
      formatSelectEl.dispatchEvent(new Event('change'));
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: `the Format dropdown never took ${format}`,
    until: (value: string): boolean => value === format,
    vaultPath: vaultPath()
  });
}

/**
 * Writes the two settings a case needs, through the plugin's own save path.
 *
 * @param settings - The values to write.
 */
async function setSettings(settings: SettingsInput): Promise<void> {
  await evalInObsidian({
    async callback({ app, pluginId, settings: newSettings }): Promise<void> {
      const plugin: unknown = app.plugins.getPlugin(pluginId);
      if (!plugin) {
        throw new Error(`The ${pluginId} plugin is not loaded.`);
      }

      await (plugin as SettingsEditablePlugin).pluginSettingsComponent.editAndSave((currentSettings) => {
        currentSettings.afterExportAction = newSettings.afterExportAction;
        currentSettings.outputFolderPath = newSettings.outputFolderPath;
        currentSettings.shouldCreateZip = newSettings.shouldCreateZip;
      });
    },
    input: { pluginId: PLUGIN_ID, settings: { afterExportAction: settings.afterExportAction ?? 'DoNothing', ...settings } },
    vaultPath: vaultPath()
  });
}

/**
 * Replaces the app's system hand-off with one that only records the path, so **After export** = Open is
 * seen without another Android app taking the foreground. It is an own property over the prototype's
 * method, so deleting it restores the original.
 */
async function shadowOpenWithDefaultApp(): Promise<void> {
  await evalInObsidian({
    callback({ app }): void {
      const openedPaths: string[] = [];
      (app as WithOpenWithDefaultApp).openWithDefaultApp = Object.assign((path: string): void => {
        openedPaths.push(path);
      }, { openedPaths });
    },
    vaultPath: vaultPath()
  });
}

/**
 * Sorts paths into a stable order, so an assertion never depends on a directory listing's.
 *
 * @param paths - The paths to sort.
 * @returns A sorted copy.
 */
function sorted(paths: readonly string[]): string[] {
  return [...paths].sort((left, right) => left.localeCompare(right));
}

/**
 * A run-unique suffix, so a case leaves behind no name the next run can collide with.
 *
 * @returns The suffix.
 */
function stamp(): string {
  return `${Date.now().toString()}-${Math.floor(performance.now()).toString()}`;
}

/**
 * The vault the harness staged for this run.
 *
 * @returns Its absolute path.
 */
function vaultPath(): string {
  return getTemporaryVault().path;
}

/**
 * Waits for the export's completion notice and reads back where it says the bundle landed.
 *
 * The notice, never the first file to appear: `exportBundle` writes the chosen files one after another
 * and the notice is shown only once that has resolved, so anything reading the bundle earlier races the
 * files still being written - the flake the desktop suite documents.
 *
 * @returns The destination the notice names.
 */
async function waitForExportDestination(): Promise<string> {
  const noticeText = await pollInObsidian({
    poll(): string {
      // The message alone: the completion notice carries its Open and Show in file explorer buttons after it.
      const messageEl = [...document.querySelectorAll('.notice .advanced-markdown-export-notice-message')]
        .find((candidate) => candidate.textContent.includes('Exported '));
      return messageEl?.textContent ?? '';
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the export never reported that it had finished',
    until: (text: string): boolean => text !== '',
    vaultPath: vaultPath()
  });

  // The last ` to ` rather than the first, so a destination containing those four characters survives.
  const separator = ' to ';
  return noticeText.slice(noticeText.lastIndexOf(separator) + separator.length);
}

/**
 * Waits for the destination prompt to open.
 *
 * This is the assertion the whole suite was written for. Before the fflate fix nothing happened here at
 * all: the tree closed, the mobile chain threw as its module body loaded, `invokeAsyncSafely` ate the
 * rejection, and no prompt ever opened - so this timing out IS that regression, and the message says so.
 */
async function waitForPrompt(): Promise<void> {
  await pollInObsidian({
    input: { promptModalSelector: PROMPT_MODAL_SELECTOR },
    poll({ promptModalSelector }): boolean {
      return document.querySelector(promptModalSelector) !== null;
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the destination prompt never opened - the mobile export chain threw before reaching it',
    until: (isOpen: boolean): boolean => isOpen,
    vaultPath: vaultPath()
  });
}
