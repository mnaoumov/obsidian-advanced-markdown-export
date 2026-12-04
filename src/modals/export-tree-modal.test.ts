import type {
  ButtonComponent as ButtonComponentOriginal,
  DropdownComponent as DropdownComponentOriginal,
  TAbstractFile as TAbstractFileOriginal
} from 'obsidian';

import { prompt } from '@mnaoumov/obsidian-lib/modals/prompt';
import { setTimeoutAsync } from '@mnaoumov/typescript-lib/async';
import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import {
  App,
  ButtonComponent,
  DropdownComponent,
  Modal,
  Setting
} from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { ExportChoice } from './export-tree-modal.ts';

import { DependencyResolver } from '../dependency-resolver.ts';
import { ExportForest } from '../export-forest.ts';
import {
  ExportFormat,
  ExportLayout,
  PluginSettings
} from '../plugin-settings.ts';
import { showExportTreeModal } from './export-tree-modal.ts';

// The rename prompt is the one other place the modal waits for a human.
vi.mock('@mnaoumov/obsidian-lib/modals/prompt', () => ({ prompt: vi.fn() }));

interface OpenedModal {
  readonly contentEl: HTMLElement;
  readonly promise: Promise<ExportChoice | null>;
}

interface OpenModalOptions {
  readonly fileNamePattern?: string;
  readonly initialLayout?: ExportLayout;
  readonly shouldLogExports?: boolean;
  readonly shouldWriteContextReadme?: boolean;
}

describe('showExportTreeModal', () => {
  let app: App;
  let capturedButtons: ButtonComponent[];
  let capturedDropdowns: DropdownComponent[];
  let originalAddButton: Setting['addButton'];
  let originalAddDropdown: Setting['addDropdown'];
  let originalOpen: () => void;
  let settings: PluginSettings;

  beforeEach(() => {
    type AddDropdownCallback = (dropdown: DropdownComponentOriginal) => unknown;
    type AddButtonCallback = (button: ButtonComponentOriginal) => unknown;
    vi.clearAllMocks();
    app = App.createConfigured__();
    settings = new PluginSettings();

    // Jsdom has no layout, so the jump-to-owner scroll would otherwise throw.
    Element.prototype.scrollIntoView = vi.fn();

    originalOpen = Modal.prototype.open;
    originalAddButton = Setting.prototype.addButton;
    capturedButtons = [];
    Setting.prototype.addButton = function addButton(this: Setting, callback: AddButtonCallback): Setting {
      return originalAddButton.call(this, (button: ButtonComponentOriginal) => {
        capturedButtons.push(ButtonComponent.fromOriginalType2__(button));
        return callback(button);
      });
    };
    originalAddDropdown = Setting.prototype.addDropdown;
    capturedDropdowns = [];
    Setting.prototype.addDropdown = function addDropdown(this: Setting, callback: AddDropdownCallback): Setting {
      return originalAddDropdown.call(this, (dropdown: DropdownComponentOriginal) => {
        capturedDropdowns.push(DropdownComponent.fromOriginalType3__(dropdown));
        return callback(dropdown);
      });
    };
  });

  afterEach(() => {
    Modal.prototype.open = originalOpen;
    Setting.prototype.addButton = originalAddButton;
    Setting.prototype.addDropdown = originalAddDropdown;
  });

  function createExampleGraph(): void {
    app.vault.createFolderSync__('Example');
    app.vault.createSync__('Example/A1.png', 'a1');
    app.vault.createSync__('Example/B3.png', 'b3');
    app.vault.createSync__('Example/A.md', '![[Example/A1.png]]\nSee [[B]].');
    app.vault.createSync__('Example/B.md', '![[Example/B3.png]]\nBack to [[A]].');
  }

  function createForest(rootPaths: string[]): ExportForest {
    return new ExportForest({
      resolver: new DependencyResolver({
        app: app.asOriginalType__(),
        settings
      }),
      roots: rootPaths.map((rootPath) => {
        const file = app.vault.getFileByPath(rootPath);

        if (!file) {
          throw new Error(`No such file: ${rootPath}`);
        }

        return castTo<TAbstractFileOriginal>(file.asOriginalType__());
      }),
      settings
    });
  }

  /**
   * The mock `Modal` auto-closes on a timer, so the modal's own element is captured as it opens and the
   * promise is deliberately left un-awaited - the test drives the DOM and only then settles it.
   */
  function openModal(forest: ExportForest, options: OpenModalOptions = {}): OpenedModal {
    let contentEl: HTMLElement | undefined;
    Modal.prototype.open = function open(this: Modal): void {
      contentEl = this.contentEl;
      originalOpen.call(this);
    };

    const promise = showExportTreeModal({
      app: app.asOriginalType__(),
      bundleName: 'Trip',
      fileNamePattern: options.fileNamePattern ?? '{{fileName}}',
      forest,
      initialFormat: ExportFormat.Markdown,
      initialLayout: options.initialLayout ?? ExportLayout.VaultStructure,
      shouldLogExports: options.shouldLogExports ?? false,
      shouldWriteContextReadme: options.shouldWriteContextReadme ?? false
    });

    if (!contentEl) {
      throw new Error('The modal did not open');
    }

    return {
      contentEl,
      promise
    };
  }

  /**
   * The mock `ButtonComponent` keeps its `onClick` handler to itself rather than binding a DOM listener,
   * so a plain `buttonEl.click()` is inert - the captured component has to be asked to fire.
   */
  function clickButton(text: string): void {
    const button = capturedButtons.find((candidate) => candidate.buttonEl.textContent === text);

    if (!button) {
      throw new Error(`No "${text}" button`);
    }

    button.simulateClick__();
  }

  /**
   * Finds a dropdown by an option it offers, since the layout and the format dropdowns are both captured.
   */
  function getDropdown(optionValue: string): DropdownComponent {
    const dropdown = capturedDropdowns.find((candidate) => [...candidate.selectEl.options].some((option) => option.value === optionValue));

    if (!dropdown) {
      throw new Error(`No dropdown offers ${optionValue}`);
    }

    return dropdown;
  }

  function getCheckboxes(contentEl: HTMLElement): HTMLInputElement[] {
    return [...contentEl.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  }

  function getRowPaths(contentEl: HTMLElement): string[] {
    return [...contentEl.querySelectorAll('.advanced-markdown-export-path')].map((el) => el.textContent);
  }

  function getSummary(contentEl: HTMLElement): string {
    return contentEl.querySelector('.advanced-markdown-export-summary')?.textContent ?? '';
  }

  /**
   * Sets the box and fires the `change` the modal listens for. jsdom's own click activation does not
   * produce one for an input built through Obsidian's `createEl`, and the handler is what is under test.
   */
  function tickCheckbox(checkbox: HTMLInputElement | undefined): void {
    if (!checkbox) {
      throw new Error('No such checkbox');
    }

    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));
  }

  async function settle(): Promise<void> {
    for (let index = 0; index < MACROTASK_TURNS_TO_SETTLE; index++) {
      await setTimeoutAsync();
    }
  }

  it('should draw a row per node, with its path and a running total', async () => {
    createExampleGraph();
    const forest = createForest(['Example/A.md']);
    await forest.expand(forest.getRootIds()[0] ?? '');
    const { contentEl, promise } = openModal(forest);

    expect(getRowPaths(contentEl)).toEqual([
      'Example/A.md',
      'Example/A1.png',
      'Example/B.md'
    ]);
    expect(getSummary(contentEl)).toContain('2 files');

    await promise;
  });

  it('should say "file" rather than "files" for a single one', async () => {
    createExampleGraph();
    const { contentEl, promise } = openModal(createForest(['Example/A.md']));

    expect(getSummary(contentEl)).toContain('1 file ');

    await promise;
  });

  /*
   * The invariant the selection model rests on: a repeat mirrors its owner and never becomes the live
   * checkbox.
   */
  it('should disable the checkbox on a repeat and on an unresolved link', async () => {
    createExampleGraph();
    app.vault.createSync__('C.md', 'See [[Missing]].');
    const forest = createForest(['Example/A.md']);
    const rootId = forest.getRootIds()[0] ?? '';
    await forest.expand(rootId);
    const bId = forest.getNode(rootId).childIds.find((id) => forest.getNode(id).path === 'Example/B.md') ?? '';
    await forest.expand(bId);

    const { contentEl, promise } = openModal(forest);
    const repeatEl = contentEl.querySelector('.advanced-markdown-export-repeat');
    expect(repeatEl).not.toBeNull();

    const repeatCheckbox = repeatEl?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(repeatCheckbox?.disabled).toBe(true);

    await promise;
  });

  it('should mark a backlink row with a badge, unchecked and enabled', async () => {
    settings.shouldOfferBacklinks = true;
    app.vault.createSync__('Hub.md', '# Hub');
    app.vault.createSync__('Spoke.md', 'See [[Hub]].');
    const forest = createForest(['Hub.md']);
    await forest.expand(forest.getRootIds()[0] ?? '');
    const { contentEl, promise } = openModal(forest);

    const backlinkEl = contentEl.querySelector('.advanced-markdown-export-backlink');
    expect(backlinkEl?.querySelector('.advanced-markdown-export-path')?.textContent).toBe('Spoke.md');
    expect(backlinkEl?.querySelector('.advanced-markdown-export-backlink-badge')?.textContent).toBe('Links here');
    expect(backlinkEl?.getAttribute('title')).toContain('links to the row above');

    const checkbox = backlinkEl?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox?.checked).toBe(false);
    expect(checkbox?.disabled).toBe(false);

    await promise;
  });

  it('should grey out an unresolved link and refuse to tick it', async () => {
    app.vault.createSync__('A.md', 'See [[Missing]].');
    const forest = createForest(['A.md']);
    await forest.expand(forest.getRootIds()[0] ?? '');
    const { contentEl, promise } = openModal(forest);

    const unresolvedEl = contentEl.querySelector('.advanced-markdown-export-unresolved');
    expect(unresolvedEl).not.toBeNull();
    expect(unresolvedEl?.getAttribute('title')).toContain('points at nothing');
    expect(unresolvedEl?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.disabled).toBe(true);

    await promise;
  });

  it('should stop flashing the owner once the flash has run its course', async () => {
    vi.useFakeTimers();

    try {
      createExampleGraph();
      const forest = createForest(['Example/A.md']);
      const rootId = forest.getRootIds()[0] ?? '';
      await forest.expand(rootId);
      const bId = forest.getNode(rootId).childIds.find((id) => forest.getNode(id).path === 'Example/B.md') ?? '';
      await forest.expand(bId);

      const { contentEl } = openModal(forest);
      castTo<HTMLElement>(contentEl.querySelector('.advanced-markdown-export-repeat')).click();

      const ownerEl = contentEl.querySelector('.tree-item-self');
      expect(ownerEl?.classList.contains('advanced-markdown-export-flash')).toBe(true);

      vi.advanceTimersByTime(FLASH_DURATION_IN_MILLISECONDS);

      expect(ownerEl?.classList.contains('advanced-markdown-export-flash')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  /*
   * A repeat's owner can sit inside a subtree the user has since collapsed, in which case there is
   * nothing on screen to jump to.
   */
  it('should do nothing when the owner of a repeat is not on screen', async () => {
    app.vault.createSync__('B.md', '# B');
    app.vault.createSync__('A.md', 'See [[B]].');
    app.vault.createSync__('D.md', 'Also see [[B]].');
    const forest = createForest(['A.md', 'D.md']);
    const [aRootId = '', dRootId = ''] = forest.getRootIds();
    await forest.expand(aRootId);
    await forest.expand(dRootId);
    forest.collapse(aRootId);

    const { contentEl, promise } = openModal(forest);
    castTo<HTMLElement>(contentEl.querySelector('.advanced-markdown-export-repeat')).click();

    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();

    await promise;
  });

  it('should jump to the owner when a repeat is clicked', async () => {
    createExampleGraph();
    const forest = createForest(['Example/A.md']);
    const rootId = forest.getRootIds()[0] ?? '';
    await forest.expand(rootId);
    const bId = forest.getNode(rootId).childIds.find((id) => forest.getNode(id).path === 'Example/B.md') ?? '';
    await forest.expand(bId);

    const { contentEl, promise } = openModal(forest);
    castTo<HTMLElement>(contentEl.querySelector('.advanced-markdown-export-repeat')).click();

    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();

    await promise;
  });

  it('should expand a note when its checkbox is ticked, and grow the tree', async () => {
    createExampleGraph();
    const forest = createForest(['Example/A.md']);
    await forest.expand(forest.getRootIds()[0] ?? '');
    const { contentEl, promise } = openModal(forest);

    const noteCheckbox = getCheckboxes(contentEl)[2];
    expect(noteCheckbox?.checked).toBe(false);

    tickCheckbox(noteCheckbox);
    await settle();

    expect(getRowPaths(contentEl)).toContain('Example/B3.png');
    expect(getSummary(contentEl)).toContain('4 files');

    await promise;
  });

  it('should collapse and re-expand a note from its twisty', async () => {
    createExampleGraph();
    const forest = createForest(['Example/A.md']);
    await forest.expand(forest.getRootIds()[0] ?? '');
    const { contentEl, promise } = openModal(forest);

    const twisty = contentEl.querySelector<HTMLElement>('.collapse-icon');
    twisty?.click();
    await settle();

    expect(getRowPaths(contentEl)).toEqual(['Example/A.md']);

    twisty?.click();
    await settle();

    expect(getRowPaths(contentEl)).toContain('Example/A1.png');

    await promise;
  });

  /*
   * Collapsing has to forget the whole subtree, not just its top row - otherwise the row index keeps
   * growing with rows whose elements were thrown away, and a later jump-to-owner would scroll to nothing.
   */
  it('should forget a whole nested subtree when it is collapsed', async () => {
    createExampleGraph();
    const forest = createForest(['Example/A.md']);
    const rootId = forest.getRootIds()[0] ?? '';
    await forest.expand(rootId);
    const bId = forest.getNode(rootId).childIds.find((id) => forest.getNode(id).path === 'Example/B.md') ?? '';
    await forest.expand(bId);

    const { contentEl, promise } = openModal(forest);
    expect(getRowPaths(contentEl)).toContain('Example/B3.png');

    contentEl.querySelector<HTMLElement>('.collapse-icon')?.click();
    await settle();

    expect(getRowPaths(contentEl)).toEqual(['Example/A.md']);

    // The owner of the repeat lived in the discarded subtree, so there is nothing left to jump to.
    await promise;
  });

  describe('the toolbar', () => {
    it('should clear every selection, disabling the export', async () => {
      createExampleGraph();
      const forest = createForest(['Example/A.md']);
      await forest.expand(forest.getRootIds()[0] ?? '');
      const { contentEl, promise } = openModal(forest);

      clickButton('Clear');

      expect(getSummary(contentEl)).toContain('0 files');
      expect(forest.getExportPaths()).toEqual([]);

      await promise;
    });

    it('should invert the selection', async () => {
      createExampleGraph();
      const forest = createForest(['Example/A.md']);
      await forest.expand(forest.getRootIds()[0] ?? '');
      const { promise } = openModal(forest);

      clickButton('Invert');

      expect(forest.getExportPaths()).toEqual(['Example/B.md']);

      await promise;
    });

    it('should check every attachment', async () => {
      settings.shouldCheckAttachmentsByDefault = false;
      createExampleGraph();
      const forest = createForest(['Example/A.md']);
      await forest.expand(forest.getRootIds()[0] ?? '');
      const { promise } = openModal(forest);

      clickButton('Check attachments');

      expect(forest.getExportPaths()).toContain('Example/A1.png');

      await promise;
    });

    it('should expand everything, then collapse it again', async () => {
      createExampleGraph();
      const forest = createForest(['Example/A.md']);
      const { contentEl, promise } = openModal(forest);

      clickButton('Expand all');
      await settle();

      expect(getRowPaths(contentEl)).toContain('Example/B3.png');

      clickButton('Collapse all');
      await settle();

      expect(getRowPaths(contentEl)).toEqual(['Example/A.md']);

      await promise;
    });
  });

  describe('the outgoing names', () => {
    function getRow(contentEl: HTMLElement, path: string): HTMLElement {
      const rowEl = [...contentEl.querySelectorAll<HTMLElement>('.tree-item-self')]
        .find((candidate) => candidate.querySelector('.advanced-markdown-export-path')?.textContent === path);

      if (!rowEl) {
        throw new Error(`No row for ${path}`);
      }

      return rowEl;
    }

    function getOutputEl(contentEl: HTMLElement, path: string): HTMLElement | null {
      return getRow(contentEl, path).querySelector<HTMLElement>('.advanced-markdown-export-output-path');
    }

    function getRenameEl(contentEl: HTMLElement, path: string): HTMLElement {
      return castTo<HTMLElement>(getRow(contentEl, path).querySelector('.advanced-markdown-export-rename'));
    }

    async function accept(promise: Promise<ExportChoice | null>): Promise<Map<string, string>> {
      clickButton('Export');
      const choice = await promise;
      return new Map(choice?.outputPaths);
    }

    it('should keep every vault path by default and show no outgoing path', async () => {
      createExampleGraph();
      const forest = createForest(['Example/A.md']);
      await forest.expand(forest.getRootIds()[0] ?? '');
      const { contentEl, promise } = openModal(forest);

      expect(getOutputEl(contentEl, 'Example/A1.png')?.style.display).toBe('none');
      expect(await accept(promise)).toEqual(new Map([['Example/A.md', 'Example/A.md'], ['Example/A1.png', 'Example/A1.png']]));
    });

    it('should show where each file lands once the layout is switched, and name an attachment after its note', async () => {
      app.vault.createFolderSync__('Example');
      app.vault.createSync__('Example/A1.png', 'a1');
      app.vault.createSync__('Example/A.md', '---\ntitle: Alpha\n---\n![[Example/A1.png]]');
      const forest = createForest(['Example/A.md']);
      await forest.expand(forest.getRootIds()[0] ?? '');
      const { contentEl, promise } = openModal(forest, { fileNamePattern: '{{noteTitle}} - {{fileName}}' });
      const layoutDropdown = getDropdown(ExportLayout.Flat);

      layoutDropdown.selectEl.value = ExportLayout.Flat;
      layoutDropdown.simulateChange__();

      expect(getOutputEl(contentEl, 'Example/A1.png')?.textContent).toBe('→ Alpha - A1.png');
      expect(await accept(promise)).toEqual(new Map([['Example/A.md', 'Alpha - A.md'], ['Example/A1.png', 'Alpha - A1.png']]));
    });

    it('should rename one file from its pencil, and put the pattern\'s name back for an empty answer', async () => {
      createExampleGraph();
      const forest = createForest(['Example/A.md']);
      await forest.expand(forest.getRootIds()[0] ?? '');
      const { contentEl, promise } = openModal(forest);

      vi.mocked(prompt).mockResolvedValueOnce('Picture');
      getRenameEl(contentEl, 'Example/A1.png').click();
      await settle();

      expect(vi.mocked(prompt).mock.calls[0]?.[0]).toMatchObject({ defaultValue: 'A1', title: 'Export A1.png as' });
      expect(getOutputEl(contentEl, 'Example/A1.png')?.textContent).toBe('→ Example/Picture.png');

      vi.mocked(prompt).mockResolvedValueOnce(null);
      getRenameEl(contentEl, 'Example/A1.png').click();
      await settle();

      expect(getOutputEl(contentEl, 'Example/A1.png')?.textContent).toBe('→ Example/Picture.png');

      vi.mocked(prompt).mockResolvedValueOnce(' ');
      getRenameEl(contentEl, 'Example/A1.png').click();
      await settle();

      expect(getOutputEl(contentEl, 'Example/A1.png')?.textContent).toBe('');
      await promise;
    });

    it('should ask nothing for a file that is not in the export', async () => {
      createExampleGraph();
      const forest = createForest(['Example/A.md']);
      await forest.expand(forest.getRootIds()[0] ?? '');
      const { contentEl, promise } = openModal(forest);

      getRenameEl(contentEl, 'Example/B.md').click();
      await settle();

      expect(getRenameEl(contentEl, 'Example/B.md').style.display).toBe('none');
      expect(prompt).not.toHaveBeenCalled();
      await promise;
    });

    it('should mark a name clash on both rows', async () => {
      app.vault.createFolderSync__('X');
      app.vault.createFolderSync__('Y');
      app.vault.createSync__('X/A.md', '# X');
      app.vault.createSync__('Y/A.md', '# Y');
      const { contentEl, promise } = openModal(createForest(['X/A.md', 'Y/A.md']), { initialLayout: ExportLayout.Flat });

      for (const path of ['X/A.md', 'Y/A.md']) {
        expect(getRow(contentEl, path).classList.contains('advanced-markdown-export-clash')).toBe(true);
        expect(getOutputEl(contentEl, path)?.getAttribute('title')).toContain('same name');
      }

      expect(await accept(promise)).toEqual(new Map([['X/A.md', 'X - A.md'], ['Y/A.md', 'Y - A.md']]));
    });

    it('should let a signature follow its pair rather than be renamed on its own', async () => {
      app.vault.createSync__('Scan.pdf', 'pdf');
      app.vault.createSync__('Scan.pdf.p7s', 'sig');
      const { contentEl, promise } = openModal(createForest(['Scan.pdf', 'Scan.pdf.p7s']), { fileNamePattern: 'Passport' });

      expect(getRenameEl(contentEl, 'Scan.pdf.p7s').style.display).toBe('none');
      expect(getOutputEl(contentEl, 'Scan.pdf.p7s')?.getAttribute('title')).toBe('Named after Scan.pdf, which it signs.');
      expect(await accept(promise)).toEqual(new Map([['Scan.pdf.p7s', 'Passport.pdf.p7s'], ['Scan.pdf', 'Passport.pdf']]));
    });

    it('should hide the layout and the outgoing names while a document format is picked', async () => {
      createExampleGraph();
      const { contentEl, promise } = openModal(createForest(['Example/A.md']), { initialLayout: ExportLayout.Flat });
      const layoutRowEl = getDropdown(ExportLayout.Flat).selectEl.closest<HTMLElement>('.setting-item');
      const formatDropdown = getDropdown(ExportFormat.Markdown);

      expect(getOutputEl(contentEl, 'Example/A.md')?.textContent).toBe('→ A.md');

      formatDropdown.selectEl.value = ExportFormat.Epub;
      formatDropdown.simulateChange__();

      expect(layoutRowEl?.style.display).toBe('none');
      expect(getOutputEl(contentEl, 'Example/A.md')?.style.display).toBe('none');
      expect(getOutputEl(contentEl, 'Example/A.md')?.hasAttribute('title')).toBe(false);
      await promise;
    });
  });

  describe('accepting and cancelling', () => {
    it('should resolve with the export set once Export is pressed', async () => {
      createExampleGraph();
      const { promise } = openModal(createForest(['Example/A.md']));

      clickButton('Export');

      const exported = await promise;
      expect(exported?.files.map((file) => file.path)).toEqual(['Example/A.md']);
      expect(exported?.format).toBe(ExportFormat.Markdown);
    });

    it('should resolve with the format picked in the dropdown', async () => {
      createExampleGraph();
      const { promise } = openModal(createForest(['Example/A.md']));
      const dropdown = getDropdown(ExportFormat.Markdown);

      expect(dropdown.selectEl.value).toBe(ExportFormat.Markdown);
      dropdown.selectEl.value = ExportFormat.Epub;
      dropdown.simulateChange__();
      clickButton('Export');

      const choice = await promise;
      expect(choice?.format).toBe(ExportFormat.Epub);
    });

    it('should resolve null when Cancel is pressed', async () => {
      createExampleGraph();
      const { promise } = openModal(createForest(['Example/A.md']));

      clickButton('Cancel');

      expect(await promise).toBeNull();
    });

    it('should resolve null when the modal is dismissed without a choice', async () => {
      createExampleGraph();
      const { promise } = openModal(createForest(['Example/A.md']));

      expect(await promise).toBeNull();
    });
  });

  describe('the export log receiver', () => {
    it('should not ask who the export is for while exports are not logged', async () => {
      createExampleGraph();
      const { contentEl, promise } = openModal(createForest(['Example/A.md']));

      expect(contentEl.querySelector('.advanced-markdown-export-receiver')).toBeNull();
      clickButton('Export');
      const choice = await promise;
      expect(choice?.receiver).toBe('');
    });

    it('should resolve with who the export is for, trimmed', async () => {
      createExampleGraph();
      const { contentEl, promise } = openModal(createForest(['Example/A.md']), { shouldLogExports: true });
      const inputEl = contentEl.querySelector<HTMLInputElement>('.advanced-markdown-export-receiver');

      if (!inputEl) {
        throw new Error('No receiver field');
      }

      inputEl.value = ' Ann ';
      inputEl.dispatchEvent(new Event('input'));
      clickButton('Export');

      const choice = await promise;
      expect(choice?.receiver).toBe('Ann');
    });
  });

  describe('copying the message text', () => {
    let writeText: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      writeText = vi.fn(async () => {
        await noopAsync();
      });
      Object.defineProperty(window.navigator, 'clipboard', {
        configurable: true,
        value: { writeText }
      });
    });

    it('should copy a description of the bundle, pointing at the README, and say so on the button', async () => {
      vi.useFakeTimers();

      try {
        createExampleGraph();
        const forest = createForest(['Example/A.md']);
        await forest.expand(forest.getRootIds()[0] ?? '');
        openModal(forest, { shouldWriteContextReadme: true });

        clickButton('Copy message text');
        await vi.advanceTimersByTimeAsync(0);

        const text = String(writeText.mock.calls[0]?.[0]);
        expect(text).toMatch(/^Attached: Trip, 1 note and 1 attachment \(/);
        expect(text).toContain('Notes:\n- A');
        expect(text).toContain('README.md inside says what each file is.');
        const button = capturedButtons.find((candidate) => candidate.buttonEl.textContent === 'Copied');
        expect(button).toBeDefined();

        await vi.advanceTimersByTimeAsync(FLASH_DURATION_IN_MILLISECONDS);
        expect(button?.buttonEl.textContent).toBe('Copy message text');
      } finally {
        vi.useRealTimers();
      }
    });

    it('should describe a book by its format, with no README line', async () => {
      createExampleGraph();
      const { promise } = openModal(createForest(['Example/A.md']), { shouldWriteContextReadme: true });
      const dropdown = getDropdown(ExportFormat.Markdown);
      dropdown.selectEl.value = ExportFormat.Epub;
      dropdown.simulateChange__();

      clickButton('Copy message text');
      await settle();

      const text = String(writeText.mock.calls[0]?.[0]);
      expect(text).toContain('Attached: Trip, an EPUB book of 1 note');
      expect(text).not.toContain('README');
      await promise;
    });

    it('should leave out the README line when no README is written', async () => {
      createExampleGraph();
      const { promise } = openModal(createForest(['Example/A.md']));

      clickButton('Copy message text');
      await settle();

      expect(String(writeText.mock.calls[0]?.[0])).not.toContain('README');
      await promise;
    });
  });
});

const FLASH_DURATION_IN_MILLISECONDS = 1500;
const MACROTASK_TURNS_TO_SETTLE = 3;
