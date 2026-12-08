/**
 * @file
 *
 * Records the README's hero film: a note right-clicked in the Files pane, `Export with dependencies` chosen,
 * its pictures arriving ticked in the tree while its linked notes wait, one linked note ticked so its own
 * attachment comes along, and the bundle written with the completion notice on screen.
 *
 * It writes PNG frames and a manifest into `demo-films/export-note/` through `startFilm()`, and
 * `npm run capture:films` then encodes them into `images/films/` with `encode-demo-films`. The frames are
 * ignored by git; the GIF, the MP4 and the poster are committed.
 *
 * **The staged vault is not the demo vault's `Example/` graph**, which the store screenshots use. Its
 * attachments are 1x1 pixels, which is right for a fixture and says nothing in a moving picture, so the
 * film stages a trip note with three generated pictures a reader can see arrive in the tree.
 *
 * **The OS directory dialog is shadowed**, as `export-flow.desktop.integration.test.ts` does, to answer
 * with `<drive root>/Exports`: the notice prints the bundle's full path, and a temp folder would put this
 * machine's user name into a public film. The folder is removed afterwards when the run created it.
 * `shell.openPath` is shadowed too, so the default **After export** action is not carried out.
 *
 * **The film ends on the frame it began with**, so the GIF does not jump when it repeats: the last step
 * dismisses the notice and shoots the note again. `encode-demo-films --loop=fail` refuses the film
 * otherwise.
 *
 * Excluded from `npm run test:integration` by its file name, and routed by file to the
 * `capture-films:desktop` project in `scripts/vitest-config.ts`.
 */

import type { MenuItem } from 'obsidian';

import { startFilm } from '@mnaoumov/obsidian-dev-toolkit/demo-films/film-recorder';
import {
  existsSync,
  rmSync
} from 'node:fs';
import {
  join,
  parse
} from 'node:path';
import process from 'node:process';
import { setTimeout as sleepInNode } from 'node:timers/promises';
import {
  applyObsidianTheme,
  captureObsidianScreenshot,
  evalInObsidian,
  pollInObsidian,
  readPngDimensions
} from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import sharp from 'sharp';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

interface CollapsibleFileItem {
  readonly setCollapsed: (isCollapsed: boolean) => void;
}

interface DirectoryDialogResult {
  readonly canceled: boolean;
  readonly filePaths: string[];
}

/**
 * One row of the tree, reduced to what a caption can be checked against.
 */
interface TreeRow {
  readonly isChecked: boolean;
  readonly path: string;
}

/**
 * The README film shape: 1200x720 CSS pixels, shown at width 600.
 */
const WIDTH_IN_PIXELS = 1200;
const HEIGHT_IN_PIXELS = 720;

const FILMS_DIRECTORY = join(process.cwd(), 'demo-films');
const FILM_NAME = 'export-note';

const MENU_ITEM_TITLE = 'Export with dependencies';
const MENU_SELECTOR = '.menu';
const TREE_MODAL_SELECTOR = '.advanced-markdown-export-tree-modal';
const TREE_PATH_SELECTOR = '.advanced-markdown-export-path';

const NOTE_PATH = 'Trips/Lisbon.md';
const BUDGET_PATH = 'Trips/Budget.md';
const PACKING_LIST_PATH = 'Trips/Packing list.md';
const TRAM_PATH = 'Trips/Attachments/Tram.png';
const HARBOUR_PATH = 'Trips/Attachments/Harbour.png';
const RECEIPT_PATH = 'Trips/Attachments/Receipt.png';

const NOTE_CONTENT = `# Lisbon

Three days in May: the old town on foot, the river by tram.

![[Tram.png|320]]

![[Harbour.png|320]]

Costs are in [[Budget]], and what to bring is in [[Packing list]].
`;

/**
 * Where the shadowed directory dialog points: a short path with nothing personal in it.
 */
const EXPORTS_DIRECTORY = join(parse(process.cwd()).root, 'Exports');

/**
 * A render settle: a poll can say the state behind a frame has arrived, never that its pixels have.
 */
const SETTLE_DELAY_IN_MILLISECONDS = 900;

const WAIT_TIMEOUT_IN_MILLISECONDS = 60_000;

let didCreateExportsDirectory = false;

beforeAll(async () => {
  didCreateExportsDirectory = !existsSync(EXPORTS_DIRECTORY);

  const vault = getTemporaryVault();

  vault.populate({
    [BUDGET_PATH]: '# Budget\n\nTrain, three nights, food. The hotel receipt:\n\n![[Receipt.png|240]]\n',
    [HARBOUR_PATH]: await drawPicture('#2f6f8f', '#9fd3e6'),
    [NOTE_PATH]: NOTE_CONTENT,
    [PACKING_LIST_PATH]: '# Packing list\n\n- Walking shoes\n- Rain jacket\n',
    'Reading list.md': '# Reading list\n',
    [RECEIPT_PATH]: await drawPicture('#d8d2c4', '#f6f1e6'),
    [TRAM_PATH]: await drawPicture('#c9a227', '#f2dc8a'),
    'Trips/Rome.md': '# Rome\n'
  });
  await vault.syncToDevice();

  await applyObsidianTheme({ theme: 'dark', vaultPath: vaultPath() });

  await pollInObsidian({
    input: { notePath: NOTE_PATH },
    poll({ app, notePath }): boolean {
      const note = app.vault.getFileByPath(notePath);
      const cache = note ? app.metadataCache.getFileCache(note) : null;
      return (cache?.embeds?.length ?? 0) === 2 && (cache?.links?.length ?? 0) === 2 && app.workspace.getActiveFile()?.path === notePath;
    },
    async start({ app, lib: { useVaultConfig }, notePath }): Promise<void> {
      // The Files pane is where the export starts, so it is open; the right sidebar gives its room to the note.
      app.workspace.rightSplit.collapse();
      app.workspace.leftSplit.expand();
      // The note's own heading titles it, so the inline title would print the name twice.
      // The capture vault is thrown away after the run, so the override is never restored.
      await useVaultConfig({ values: { showInlineTitle: false } });
      app.updateInlineTitleDisplay();
      const fileExplorerLeaf = app.workspace.getLeavesOfType('file-explorer')[0];
      if (fileExplorerLeaf) {
        await app.workspace.revealLeaf(fileExplorerLeaf);
      }
      const note = app.vault.getFileByPath(notePath);
      if (note) {
        await app.workspace.getLeaf(false).openFile(note, { active: true, state: { mode: 'source' } });
      }
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the staged vault never reached the metadata cache',
    until: (isReady: boolean): boolean => isReady,
    vaultPath: vaultPath()
  });
});

afterAll(() => {
  if (didCreateExportsDirectory) {
    rmSync(EXPORTS_DIRECTORY, { force: true, recursive: true });
  }
});

describe('desktop demo film', () => {
  it('export-note - export a note with what it depends on', async () => {
    await resetToNote();

    const film = await startFilm({ filmsFolder: FILMS_DIRECTORY, name: FILM_NAME, theme: 'dark' });

    await film.shot(await shoot(), { caption: 'A note with pictures and linked notes', hold: 1.5 });

    await openNoteMenu();
    await film.shot(await shoot(), { caption: 'Right-click it: Export with dependencies', hold: 1.5 });

    const defaultRows = await openTree();
    expect(checkedPaths(defaultRows)).toStrictEqual([NOTE_PATH, TRAM_PATH, HARBOUR_PATH]);
    await film.shot(await shoot(), { caption: 'Pictures come ticked, linked notes wait', hold: 2 });

    const tickedRows = await tickRow(BUDGET_PATH);
    expect(checkedPaths(tickedRows)).toStrictEqual([NOTE_PATH, TRAM_PATH, HARBOUR_PATH, BUDGET_PATH, RECEIPT_PATH]);
    await film.shot(await shoot(), { caption: 'Tick a linked note: its receipt comes too', hold: 2 });

    await exportBundle();
    await film.shot(await shoot(), { caption: 'Exported, with every link still working', hold: 2 });

    await resetToNote();
    await film.shot(await shoot(), { caption: 'A note with pictures and linked notes', hold: 0.5 });

    const manifest = await film.finish();
    expect(manifest.frames).toHaveLength(6);
  });
});

function checkedPaths(rows: readonly TreeRow[]): string[] {
  return rows.filter((row) => row.isChecked).map((row) => row.path);
}

/**
 * A picture a reader can see in a 600-pixel-wide film: a sky over a ground, in two colors.
 *
 * @param groundColor - The lower band.
 * @param skyColor - The upper band.
 * @returns The PNG bytes.
 */
async function drawPicture(groundColor: string, skyColor: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">
  <rect width="640" height="360" fill="${skyColor}"/>
  <circle cx="500" cy="90" r="42" fill="#ffffff" fill-opacity="0.7"/>
  <path d="M0 250 L160 170 L300 230 L460 150 L640 240 L640 360 L0 360 Z" fill="${groundColor}"/>
</svg>`;
  return await sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * Presses `Export` with the directory dialog answering `<drive root>/Exports`, and waits for the completion
 * notice.
 */
async function exportBundle(): Promise<void> {
  await pollInObsidian({
    input: { exportsDirectory: EXPORTS_DIRECTORY, treeModalSelector: TREE_MODAL_SELECTOR },
    poll({ treeModalSelector }): boolean {
      return document.querySelector(treeModalSelector) === null
        && [...document.querySelectorAll('.notice')].some((noticeEl) => noticeEl.textContent.includes('Exported '));
    },
    start({ exportsDirectory, treeModalSelector }): void {
      const { dialog, shell } = window.electron.remote;
      const originalShowOpenDialog = dialog.showOpenDialog.bind(dialog);
      const originalOpenPath = shell.openPath.bind(shell);
      dialog.showOpenDialog = (): Promise<DirectoryDialogResult> => {
        dialog.showOpenDialog = originalShowOpenDialog;
        return Promise.resolve({ canceled: false, filePaths: [exportsDirectory] });
      };
      // The default After export action opens the bundle; a capture must not open a file manager.
      shell.openPath = (): Promise<string> => {
        shell.openPath = originalOpenPath;
        return Promise.resolve('');
      };

      const exportButton = [...(document.querySelector(treeModalSelector)?.querySelectorAll('button') ?? [])]
        .find((button) => button.textContent === 'Export');
      if (!exportButton) {
        throw new Error('The export tree has no Export button.');
      }
      exportButton.click();
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the export never reported that it had finished',
    until: (isDone: boolean): boolean => isDone,
    vaultPath: vaultPath()
  });
  await settle();
}

/**
 * Opens the Files pane menu of the note the way a right-click does, under the note's title, and highlights
 * its `Export with dependencies` item.
 */
async function openNoteMenu(): Promise<void> {
  await pollInObsidian({
    input: { menuItemTitle: MENU_ITEM_TITLE, menuSelector: MENU_SELECTOR, notePath: NOTE_PATH },
    poll({ menuItemTitle, menuSelector }): boolean {
      return [...document.querySelectorAll(`${menuSelector} .menu-item.selected`)].some((element) => element.textContent === menuItemTitle);
    },
    start({ app, menuItemTitle, notePath, obsidianModule }): void {
      const note = app.vault.getFileByPath(notePath);
      const title = document.querySelector<HTMLElement>(`.nav-file-title[data-path="${CSS.escape(notePath)}"]`);
      if (!note || !title) {
        throw new Error(`${notePath} is not in the Files pane.`);
      }
      const menu = new obsidianModule.Menu();
      app.workspace.trigger('file-menu', menu, note, 'file-explorer-context-menu');
      const rect = title.getBoundingClientRect();
      const HORIZONTAL_OFFSET_IN_PIXELS = 60;
      menu.showAtPosition({ x: rect.left + HORIZONTAL_OFFSET_IN_PIXELS, y: rect.bottom });
      const items = menu.items.filter((item): item is MenuItem => 'titleEl' in item);
      const index = menu.items.findIndex((item) => 'titleEl' in item && item.titleEl.textContent === menuItemTitle);
      // `select` is internal: the public typings leave it out.
      const select = Reflect.get(menu, 'select') as ((itemIndex: number) => void) | undefined;
      if (select) {
        select.call(menu, index);
      } else {
        items.find((item) => item.titleEl.textContent === menuItemTitle)?.dom.addClass('selected');
      }
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: `the Files pane menu never showed ${MENU_ITEM_TITLE}`,
    until: (isShown: boolean): boolean => isShown,
    vaultPath: vaultPath()
  });
  await settle();
}

/**
 * Clicks the highlighted menu item and waits for the tree to draw the note's direct dependencies.
 *
 * @returns The rows the modal is showing.
 */
async function openTree(): Promise<TreeRow[]> {
  await pollInObsidian({
    input: { menuItemTitle: MENU_ITEM_TITLE, menuSelector: MENU_SELECTOR, treeModalSelector: TREE_MODAL_SELECTOR, treePathSelector: TREE_PATH_SELECTOR },
    poll({ menuSelector, treeModalSelector, treePathSelector }): number {
      return document.querySelector(menuSelector) ? 0 : document.querySelector(treeModalSelector)?.querySelectorAll(treePathSelector).length ?? 0;
    },
    start({ menuItemTitle, menuSelector }): void {
      const item = [...document.querySelectorAll<HTMLElement>(`${menuSelector} .menu-item`)]
        .find((element) => element.textContent === menuItemTitle);
      if (!item) {
        throw new Error(`The menu has no ${menuItemTitle} item.`);
      }
      item.click();
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the export tree never drew the note and its dependencies',
    // The note, its two pictures and its two linked notes.
    until: (rowCount: number): boolean => rowCount === 5,
    vaultPath: vaultPath()
  });
  await evalInObsidian({
    callback(): void {
      // The modal focuses its first button on open, and a focus ring on Expand all reads as a click.
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    vaultPath: vaultPath()
  });
  await settle();
  return await readTreeRows();
}

async function readTreeRows(): Promise<TreeRow[]> {
  return await evalInObsidian({
    callback({ treeModalSelector, treePathSelector }): TreeRow[] {
      const modalEl = document.querySelector(treeModalSelector);
      if (!modalEl) {
        throw new Error('No export tree modal is open.');
      }
      return [...modalEl.querySelectorAll('.tree-item-self')].map((rowEl) => ({
        isChecked: rowEl.querySelector<HTMLInputElement>('.advanced-markdown-export-checkbox')?.checked ?? false,
        path: rowEl.querySelector(treePathSelector)?.textContent ?? ''
      }));
    },
    input: { treeModalSelector: TREE_MODAL_SELECTOR, treePathSelector: TREE_PATH_SELECTOR },
    vaultPath: vaultPath()
  });
}

/**
 * Dismisses every notice, menu and modal and puts the note back in focus, so the first and the last frame
 * show the same state.
 */
async function resetToNote(): Promise<void> {
  await pollInObsidian({
    input: { notePath: NOTE_PATH },
    poll({ app, notePath }): boolean {
      return document.querySelector('.notice, .menu, .modal-container') === null
        && document.querySelector(`.nav-file-title[data-path="${CSS.escape(notePath)}"]`) !== null
        && app.workspace.getActiveFile()?.path === notePath;
    },
    async start({ app, notePath }): Promise<void> {
      for (const noticeEl of document.querySelectorAll<HTMLElement>('.notice')) {
        noticeEl.click();
      }
      // The note's folder starts collapsed in the Files pane; the menu is opened under the note's own title.
      const fileExplorer = app.workspace.getLeavesOfType('file-explorer')[0]?.view;
      const fileItems = fileExplorer ? Reflect.get(fileExplorer, 'fileItems') as Record<string, CollapsibleFileItem | undefined> : {};
      fileItems[notePath.slice(0, notePath.lastIndexOf('/'))]?.setCollapsed(false);
      const note = app.vault.getFileByPath(notePath);
      if (!note) {
        return;
      }
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(note, { active: true, state: { mode: 'source' } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the note never came back alone on screen',
    until: (isReady: boolean): boolean => isReady,
    vaultPath: vaultPath()
  });
  await settle();
}

async function settle(): Promise<void> {
  await sleepInNode(SETTLE_DELAY_IN_MILLISECONDS);
}

async function shoot(): Promise<Uint8Array> {
  const bytes = await captureObsidianScreenshot({
    heightInPixels: HEIGHT_IN_PIXELS,
    vaultPath: vaultPath(),
    widthInPixels: WIDTH_IN_PIXELS
  });

  expect(readPngDimensions(bytes)).toStrictEqual({
    heightInPixels: HEIGHT_IN_PIXELS,
    widthInPixels: WIDTH_IN_PIXELS
  });

  return bytes;
}

/**
 * Ticks one row of the open tree and waits for it to expand into its own dependencies.
 *
 * @param path - The vault path of the row to tick.
 * @returns The rows the modal is showing afterwards.
 */
async function tickRow(path: string): Promise<TreeRow[]> {
  const rowCountBefore = await evalInObsidian({
    callback({ rowPath, treeModalSelector, treePathSelector }): number {
      const modalEl = document.querySelector(treeModalSelector);
      if (!modalEl) {
        throw new Error('No export tree modal is open.');
      }
      const countBefore = modalEl.querySelectorAll(treePathSelector).length;
      const selfEl = [...modalEl.querySelectorAll('.tree-item-self')]
        .find((candidate) => candidate.querySelector(treePathSelector)?.textContent === rowPath);
      const checkbox = selfEl?.querySelector<HTMLInputElement>('.advanced-markdown-export-checkbox');
      if (!checkbox) {
        throw new Error(`The tree has no live checkbox for ${rowPath}.`);
      }
      // As the screenshot suite drives the same checkbox: ticked by assignment, then the change announced.
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event('change'));
      return countBefore;
    },
    input: { rowPath: path, treeModalSelector: TREE_MODAL_SELECTOR, treePathSelector: TREE_PATH_SELECTOR },
    vaultPath: vaultPath()
  });

  await pollInObsidian({
    input: { treeModalSelector: TREE_MODAL_SELECTOR, treePathSelector: TREE_PATH_SELECTOR },
    poll({ treeModalSelector, treePathSelector }): number {
      return document.querySelector(treeModalSelector)?.querySelectorAll(treePathSelector).length ?? 0;
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: `${path} never expanded into its own dependencies`,
    until: (rowCount: number): boolean => rowCount > rowCountBefore,
    vaultPath: vaultPath()
  });
  await settle();
  return await readTreeRows();
}

function vaultPath(): string {
  return getTemporaryVault().path;
}
