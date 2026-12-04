import type { PromiseResolve } from '@mnaoumov/typescript-lib/async';
import type {
  App,
  ButtonComponent,
  TFile
} from 'obsidian';

import { isNote } from '@mnaoumov/obsidian-lib/file-system';
import { showModal } from '@mnaoumov/obsidian-lib/modals/modal';
import { prompt } from '@mnaoumov/obsidian-lib/modals/prompt';
import { invokeAsyncSafely } from '@mnaoumov/typescript-lib/async';
import { formatBytes } from '@mnaoumov/typescript-lib/bytes';
import { basename } from '@mnaoumov/typescript-lib/path';
import {
  Modal,
  setIcon,
  Setting
} from 'obsidian';

import type {
  ExportForest,
  NodeId
} from '../export-forest.ts';
import type {
  ExportPathPlan,
  NamingFile
} from '../export-naming.ts';
import type { ExportLayout } from '../plugin-settings.ts';

import { DependencyKind } from '../dependency-resolver.ts';
import {
  buildMessageText,
  describeExportedFiles,
  getFormatDescription,
  pickReadmePath
} from '../export-extras.ts';
import {
  getAvailableExportFormatOptions,
  getExportLayoutOptions,
  parseExportFormat,
  parseExportLayout
} from '../export-formats.ts';
import {
  getFileNamingTokens,
  planExportPaths,
  splitExportPath
} from '../export-naming.ts';
import { ExportFormat } from '../plugin-settings.ts';

/**
 * What the user accepted: the files, the format to write them in, and where each one lands.
 */
export interface ExportChoice {
  /**
   * The files to export, in tree order.
   */
  readonly files: TFile[];

  /**
   * The format to export them in.
   */
  readonly format: ExportFormat;

  /**
   * The path each file takes inside a Markdown bundle, keyed by vault path.
   */
  readonly outputPaths: ReadonlyMap<string, string>;

  /**
   * Who the export is for, as typed in the dialog, for the export log. Empty when nothing was typed.
   */
  readonly receiver: string;
}

/**
 * The parameters for {@link showExportTreeModal}.
 */
export interface ShowExportTreeModalParams {
  /**
   * An Obsidian app instance.
   */
  readonly app: App;

  /**
   * The bundle's name, for the message text.
   */
  readonly bundleName: string;

  /**
   * The pattern outgoing file names are made from.
   */
  readonly fileNamePattern: string;

  /**
   * The selection model the tree edits in place.
   */
  readonly forest: ExportForest;

  /**
   * The format the dropdown starts on. Must be one this platform can produce.
   */
  readonly initialFormat: ExportFormat;

  /**
   * The layout the dropdown starts on.
   */
  readonly initialLayout: ExportLayout;

  /**
   * Whether the export is logged in its note, which is when the dialog asks who it is for.
   */
  readonly shouldLogExports: boolean;

  /**
   * Whether a Markdown bundle carries a context README, which the message text then points at.
   */
  readonly shouldWriteContextReadme: boolean;
}

interface ExportTreeModalConstructorParams extends ShowExportTreeModalParams {
  readonly promiseResolve: PromiseResolve<ExportChoice | null>;
}

interface RenderedRow {
  readonly checkbox: HTMLInputElement;
  readonly childrenEl: HTMLElement;

  /**
   * The rows currently drawn beneath this one, so replacing a subtree can forget them rather than leaving
   * detached elements behind in the row index. Held as entries rather than ids so forgetting one never
   * has to look it up and handle a miss.
   */
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Rendering replaces the child rows when a subtree changes.
  childRows: [NodeId, RenderedRow][];
  /**
   * Shows where the file lands in the bundle, on a row that owns a file; `null` on any other row.
   */
  readonly outputEl: HTMLElement | null;

  readonly path: string;

  /**
   * The button that renames the outgoing file, on a row that owns a file; `null` on any other row.
   */
  readonly renameEl: HTMLElement | null;
  readonly selfEl: HTMLElement;
}

const FLASH_DURATION_IN_MILLISECONDS = 1500;
const COPY_BUTTON_TEXT = 'Copy message text';

const KIND_ICONS: Record<DependencyKind, string> = {
  [DependencyKind.Attachment]: 'paperclip',
  [DependencyKind.Note]: 'file-text',
  [DependencyKind.Unresolved]: 'file-question'
};

/**
 * The forest, drawn on Obsidian's own `tree-item` classes - `@mnaoumov/obsidian-lib` has no tree component,
 * so this is the one genuinely hand-built piece of UI in the plugin.
 */
class ExportTreeModal extends Modal {
  private readonly bundleName: string;
  private exportButton: ButtonComponent | null = null;
  private readonly fileNamePattern: string;
  private readonly forest: ExportForest;
  private format: ExportFormat;
  private hasAccepted = false;
  private layout: ExportLayout;
  private layoutSettingEl: HTMLElement | null = null;

  /**
   * The names the user typed for single files, without extension, keyed by vault path.
   */
  private readonly nameOverrides = new Map<string, string>();
  private plan: ExportPathPlan = new Map();
  private readonly promiseResolve: PromiseResolve<ExportChoice | null>;
  private receiver = '';
  private readonly rowsById = new Map<NodeId, RenderedRow>();
  private readonly shouldLogExports: boolean;
  private readonly shouldWriteContextReadme: boolean;
  private readonly summaryEl: HTMLElement;
  private readonly treeEl: HTMLElement;

  public constructor(params: ExportTreeModalConstructorParams) {
    super(params.app);
    this.bundleName = params.bundleName;
    this.fileNamePattern = params.fileNamePattern;
    this.forest = params.forest;
    this.format = params.initialFormat;
    this.layout = params.initialLayout;
    this.promiseResolve = params.promiseResolve;
    this.shouldLogExports = params.shouldLogExports;
    this.shouldWriteContextReadme = params.shouldWriteContextReadme;

    /*
     * Built here rather than in `onOpen` so they are never null: Obsidian's `Modal` has its `contentEl`
     * ready from construction, and a nullable field would put an unreachable guard on every read.
     */
    this.modalEl.addClass('advanced-markdown-export-tree-modal');
    this.summaryEl = this.contentEl.createDiv({ cls: 'advanced-markdown-export-summary' });
    this.renderToolbar();
    this.treeEl = this.contentEl.createDiv({ cls: 'advanced-markdown-export-tree' });
    this.renderLayout();
    this.renderReceiver();
    this.renderFooter();
  }

  public override onClose(): void {
    super.onClose();

    if (!this.hasAccepted) {
      this.promiseResolve(null);
      return;
    }

    this.promiseResolve({
      files: this.forest.getExportFiles(),
      format: this.format,
      outputPaths: toOutputPaths(this.computePlan()),
      receiver: this.receiver.trim()
    });
  }

  public override onOpen(): void {
    super.onOpen();
    this.setTitle('Export with dependencies');
    this.renderTree();
  }

  private accept(): void {
    this.hasAccepted = true;
    this.close();
  }

  /**
   * Where each checked file would land, read fresh off the forest, the layout and the typed names.
   */
  private computePlan(): ExportPathPlan {
    const files = this.forest.getExportFiles();
    const namingFiles = files.map((file): NamingFile => {
      const referrerPath = this.forest.getReferrerPath(file.path);
      const referrer = referrerPath === null ? null : this.app.vault.getFileByPath(referrerPath);
      const tokens = getFileNamingTokens(this.app, file, referrer && isNote(referrer) ? referrer : null);
      return {
        noteFileName: tokens.noteFileName,
        noteTitle: tokens.noteTitle,
        path: file.path
      };
    });

    return planExportPaths({
      files: namingFiles,
      layout: this.layout,
      now: new Date(),
      overrides: this.nameOverrides,
      pattern: this.fileNamePattern,
      rootFolderName: this.app.vault.getName()
    });
  }

  /**
   * Copies a short description of the export as it stands, to paste into the e-mail it travels with.
   * The button says it worked, since a copy is otherwise invisible.
   */
  private async copyMessageText(button: ButtonComponent): Promise<void> {
    const isBundle = this.format === ExportFormat.Markdown;
    const files = describeExportedFiles({
      files: this.forest.getExportFiles(),
      forest: this.forest,
      outputPaths: toOutputPaths(this.plan)
    });
    const text = buildMessageText({
      bundleName: this.bundleName,
      files,
      formatDescription: isBundle ? null : getFormatDescription({ format: this.format, shouldCreateZip: false }),
      now: new Date(),
      readmePath: isBundle && this.shouldWriteContextReadme ? pickReadmePath(files.map((file) => file.outputPath)) : null
    });

    await this.containerEl.win.navigator.clipboard.writeText(text);
    button.setButtonText('Copied');
    this.containerEl.win.setTimeout(() => {
      button.setButtonText(COPY_BUTTON_TEXT);
    }, FLASH_DURATION_IN_MILLISECONDS);
  }

  /**
   * Forgets a row and everything drawn beneath it, so the index never holds rows whose elements have been
   * thrown away.
   */
  private forgetRow(nodeId: NodeId, row: RenderedRow): void {
    for (const [childNodeId, childRow] of row.childRows) {
      this.forgetRow(childNodeId, childRow);
    }

    this.rowsById.delete(nodeId);
  }

  /**
   * Asks for the outgoing name of one file, without its extension, so the type and a sidecar's pairing
   * stay as they are. An empty answer puts the pattern's name back.
   */
  private async renameOutput(path: string): Promise<void> {
    const planned = this.plan.get(path);

    if (!planned) {
      return;
    }

    const name = await prompt({
      app: this.app,
      defaultValue: splitExportPath(planned.outputPath).stem,
      placeholder: 'Name without extension',
      title: `Export ${basename(path)} as`
    });

    if (name === null) {
      return;
    }

    if (name.trim() === '') {
      this.nameOverrides.delete(path);
    } else {
      this.nameOverrides.set(path, name);
    }

    this.syncState();
  }

  /**
   * Rebuilds one row's children in place. Rebuilding only the subtree that changed is what keeps a folder
   * root of a few thousand notes responsive when a single checkbox is ticked.
   */
  private renderChildren(row: RenderedRow, nodeId: NodeId): void {
    for (const [childNodeId, childRow] of row.childRows) {
      this.forgetRow(childNodeId, childRow);
    }

    row.childRows = [];
    row.childrenEl.empty();

    const node = this.forest.getNode(nodeId);
    row.childrenEl.toggleClass('is-collapsed', !node.isExpanded);

    if (!node.isExpanded) {
      return;
    }

    for (const childId of node.childIds) {
      row.childRows.push([childId, this.renderNode(row.childrenEl, childId)]);
    }
  }

  private renderFooter(): void {
    new Setting(this.contentEl)
      .setName('Format')
      .addDropdown((dropdown) => {
        dropdown.selectEl.addClass('advanced-markdown-export-format');
        dropdown
          .addOptions(Object.fromEntries(getAvailableExportFormatOptions()))
          .setValue(this.format)
          .onChange((value) => {
            this.format = parseExportFormat(value);
            this.syncState();
          });
      })
      .addButton((button) => {
        button
          .setButtonText(COPY_BUTTON_TEXT)
          .setTooltip('Copy a short description of this export, to paste into the message it travels with.')
          .onClick(() => {
            invokeAsyncSafely(() => this.copyMessageText(button));
          });
      })
      .addButton((button) => {
        this.exportButton = button;
        button
          .setButtonText('Export')
          .setCta()
          .onClick(() => {
            this.accept();
          });
      })
      .addButton((button) => {
        button
          .setButtonText('Cancel')
          .onClick(() => {
            this.close();
          });
      });
  }

  /**
   * The layout only shapes a Markdown bundle, so the row is hidden while EPUB or PDF is picked.
   */
  private renderLayout(): void {
    const setting = new Setting(this.contentEl)
      .setName('Layout')
      .setDesc('Where the files land inside the bundle.')
      .addDropdown((dropdown) => {
        dropdown.selectEl.addClass('advanced-markdown-export-layout');
        dropdown
          .addOptions(Object.fromEntries(getExportLayoutOptions()))
          .setValue(this.layout)
          .onChange((value) => {
            this.layout = parseExportLayout(value);
            this.syncState();
          });
      });
    this.layoutSettingEl = setting.settingEl;
  }

  private renderNode(parentEl: HTMLElement, nodeId: NodeId): RenderedRow {
    const node = this.forest.getNode(nodeId);
    const isOwner = this.forest.isOwner(nodeId);
    const isUnresolved = node.kind === DependencyKind.Unresolved;
    const itemEl = parentEl.createDiv({ cls: 'tree-item' });
    const selfEl = itemEl.createDiv({ cls: 'tree-item-self' });

    /*
     * Only an owning note can grow a subtree: a repeat's children live on its owner, and an attachment or
     * an unresolved link has nothing to walk.
     */
    const isExpandable = isOwner && node.kind === DependencyKind.Note;
    const twistyEl = selfEl.createDiv({ cls: isExpandable ? 'tree-item-icon collapse-icon' : 'advanced-markdown-export-twisty-placeholder' });

    if (isExpandable) {
      setIcon(twistyEl, 'right-triangle');
      twistyEl.toggleClass('is-collapsed', !node.isExpanded);
    }

    const checkbox = selfEl.createEl('input', {
      cls: 'advanced-markdown-export-checkbox',
      type: 'checkbox'
    });
    checkbox.checked = this.forest.isChecked(nodeId);

    /*
     * The invariant the whole selection model rests on: the FIRST occurrence of a file owns its live
     * checkbox and every later one - a cycle, a diamond, a folder member reached through a sibling -
     * mirrors it read-only. A checkbox that migrated between rows as the user toggled would be worse.
     */
    checkbox.disabled = !isOwner || isUnresolved;

    const iconEl = selfEl.createSpan({ cls: 'advanced-markdown-export-kind-icon' });
    setIcon(iconEl, KIND_ICONS[node.kind]);

    const innerEl = selfEl.createDiv({ cls: 'tree-item-inner' });
    innerEl.createSpan({
      cls: 'advanced-markdown-export-name',
      text: basename(node.path)
    });
    innerEl.createSpan({
      cls: 'advanced-markdown-export-path',
      text: node.path
    });

    // Only the row that owns a file says where it lands; a repeat would only say the same thing again.
    const isOwnsFile = isOwner && node.file !== null;
    const outputEl = isOwnsFile ? innerEl.createSpan({ cls: 'advanced-markdown-export-output-path' }) : null;

    if (node.isBacklink) {
      innerEl.createSpan({
        cls: 'advanced-markdown-export-backlink-badge',
        text: 'Links here'
      });
      selfEl.addClass('advanced-markdown-export-backlink');
      selfEl.setAttr('title', 'This note links to the row above it. Tick it to include it.');
    }

    let renameEl: HTMLElement | null = null;

    if (isOwnsFile) {
      renameEl = selfEl.createDiv({
        attr: { 'aria-label': 'Rename the exported copy' },
        cls: 'clickable-icon advanced-markdown-export-rename'
      });
      setIcon(renameEl, 'pencil');
      renameEl.addEventListener('click', () => {
        invokeAsyncSafely(() => this.renameOutput(node.path));
      });
    }

    if (node.file) {
      selfEl
        .createDiv({ cls: 'tree-item-flair-outer' })
        .createSpan({
          cls: 'tree-item-flair',
          text: formatBytes(node.file.stat.size)
        });
    }

    if (isUnresolved) {
      selfEl.addClass('advanced-markdown-export-unresolved');
      selfEl.setAttr('title', 'This link points at nothing, so there is no file to export.');
    }

    if (!isOwner) {
      selfEl.addClass('advanced-markdown-export-repeat');
      selfEl.setAttr('title', 'Already included above. Click to jump to the row that owns it.');
      selfEl.addEventListener('click', () => {
        this.revealOwner(node.ownerId);
      });
    }

    const childrenEl = itemEl.createDiv({ cls: 'tree-item-children' });
    const row: RenderedRow = {
      checkbox,
      childrenEl,
      childRows: [],
      outputEl,
      path: node.path,
      renameEl,
      selfEl
    };
    this.rowsById.set(nodeId, row);

    // Wired only now, so both handlers can close over the row rather than looking it up and handling a miss.
    checkbox.addEventListener('change', () => {
      invokeAsyncSafely(async () => {
        await this.forest.setChecked(nodeId, checkbox.checked);
        this.renderChildren(row, nodeId);
        this.syncState();
      });
    });

    if (isExpandable) {
      twistyEl.addEventListener('click', () => {
        invokeAsyncSafely(async () => {
          if (this.forest.getNode(nodeId).isExpanded) {
            this.forest.collapse(nodeId);
          } else {
            await this.forest.expand(nodeId);
          }

          twistyEl.toggleClass('is-collapsed', !this.forest.getNode(nodeId).isExpanded);
          this.renderChildren(row, nodeId);
          this.syncState();
        });
      });
    }

    this.renderChildren(row, nodeId);
    return row;
  }

  /**
   * Asks who the export is for, only when the export is logged in its note: the plugin cannot know it.
   */
  private renderReceiver(): void {
    if (!this.shouldLogExports) {
      return;
    }

    new Setting(this.contentEl)
      .setName('Sent to')
      .setDesc('Written into the export log of the note. Leave empty to log no one.')
      .addText((text) => {
        text.inputEl.addClass('advanced-markdown-export-receiver');
        text
          .setPlaceholder('Who the export is for')
          .onChange((value) => {
            this.receiver = value;
          });
      });
  }

  private renderToolbar(): void {
    new Setting(this.contentEl)
      .setName('Selection')
      .addButton((button) => {
        button.setButtonText('Expand all').onClick(() => {
          invokeAsyncSafely(async () => {
            await this.forest.expandAll();
            this.renderTree();
          });
        });
      })
      .addButton((button) => {
        button.setButtonText('Collapse all').onClick(() => {
          this.forest.collapseAll();
          this.renderTree();
        });
      })
      .addButton((button) => {
        button.setButtonText('Check attachments').onClick(() => {
          this.forest.checkAllAttachments();
          this.renderTree();
        });
      })
      .addButton((button) => {
        button.setButtonText('Invert').onClick(() => {
          this.forest.invert();
          this.renderTree();
        });
      })
      .addButton((button) => {
        button.setButtonText('Clear').onClick(() => {
          this.forest.clear();
          this.renderTree();
        });
      });
  }

  private renderTree(): void {
    this.treeEl.empty();
    this.rowsById.clear();

    for (const rootId of this.forest.getRootIds()) {
      this.renderNode(this.treeEl, rootId);
    }

    this.syncState();
  }

  /**
   * Takes the user to the row that actually owns a repeated file, and flashes it so the jump is visible.
   * The owner may not be on screen at all - it can sit inside a subtree the user has since collapsed -
   * in which case there is nowhere to jump to.
   */
  private revealOwner(ownerId: NodeId): void {
    const ownerRow = this.rowsById.get(ownerId);

    if (!ownerRow) {
      return;
    }

    ownerRow.selfEl.scrollIntoView({
      behavior: 'smooth',
      block: 'center'
    });
    ownerRow.selfEl.addClass('advanced-markdown-export-flash');
    window.setTimeout(() => {
      ownerRow.selfEl.removeClass('advanced-markdown-export-flash');
    }, FLASH_DURATION_IN_MILLISECONDS);
  }

  /**
   * Shows on one row where its file lands, when that is not its vault path, and marks a name clash. A
   * sidecar follows its pair, so it has nothing to rename.
   */
  private syncOutput(row: RenderedRow): void {
    if (!row.outputEl || !row.renameEl) {
      return;
    }

    const planned = this.plan.get(row.path);
    const isMoved = planned !== undefined && planned.outputPath !== row.path;
    row.outputEl.setText(isMoved ? `→ ${planned.outputPath}` : '');
    row.outputEl.toggle(isMoved);
    row.renameEl.toggle(planned?.sidecarOfPath === null);
    row.selfEl.toggleClass('advanced-markdown-export-clash', planned?.isClash ?? false);

    if (planned?.isClash) {
      row.outputEl.setAttr('title', 'Another file has the same name, so this one carries its folder names or a number.');
    } else if (planned?.sidecarOfPath) {
      row.outputEl.setAttr('title', `Named after ${planned.sidecarOfPath}, which it signs.`);
    } else {
      row.outputEl.removeAttribute('title');
    }
  }

  /**
   * Pushes the forest's state back onto every rendered row plus the summary, so a repeat always shows
   * what its owner shows.
   */
  private syncState(): void {
    const isBundle = this.format === ExportFormat.Markdown;
    this.plan = isBundle ? this.computePlan() : new Map();
    this.layoutSettingEl?.toggle(isBundle);

    for (const [nodeId, row] of this.rowsById) {
      row.checkbox.checked = this.forest.isChecked(nodeId);
      this.syncOutput(row);
    }

    const totals = this.forest.getTotals();
    this.summaryEl.setText(
      `${String(totals.fileCount)} ${totals.fileCount === 1 ? 'file' : 'files'} · ${formatBytes(totals.totalBytes)}`
    );

    // Nothing selected means nothing to export - there is no empty-bundle edge case to design for.
    this.exportButton?.setDisabled(totals.fileCount === 0);
  }
}

/**
 * Shows the export tree and waits for the user to accept or cancel it.
 *
 * The forest is edited in place; the resolved value is the export set read off it at the moment the user
 * accepted, so the caller never has to know that.
 *
 * @param params - The parameters for the modal.
 * @returns A {@link Promise} that resolves to the files and format to export, or to `null` when the user
 * cancelled.
 */
export async function showExportTreeModal(params: ShowExportTreeModalParams): Promise<ExportChoice | null> {
  return showModal<ExportChoice | null>((promiseResolve) =>
    new ExportTreeModal({
      ...params,
      promiseResolve
    })
  );
}

function toOutputPaths(plan: ExportPathPlan): Map<string, string> {
  return new Map([...plan].map(([path, planned]) => [path, planned.outputPath]));
}
