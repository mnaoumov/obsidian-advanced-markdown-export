import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';

import { PluginNoticeMode } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import { invokeAsyncSafely } from '@mnaoumov/typescript-lib/async';
import { Platform } from 'obsidian';

import type { ExportResultOpener } from './export-destination/export-destination.ts';

import { AfterExportAction } from './plugin-settings.ts';

/**
 * The class of the notice's message, apart from its buttons, so a reader can take the message alone.
 */
export const EXPORTED_NOTICE_MESSAGE_CLASS = 'advanced-markdown-export-notice-message';

/**
 * The parameters for {@link showExportedNotice}.
 */
export interface ShowExportedNoticeParams {
  /**
   * What the **After export** setting says to do on its own.
   */
  readonly afterExportAction: AfterExportAction;

  /**
   * Where the result was written, for the message reporting a failed open.
   */
  readonly description: string;

  /**
   * The completion message.
   */
  readonly message: string;

  /**
   * Opens what was written.
   */
  readonly opener: ExportResultOpener;

  /**
   * Shows the notices.
   */
  readonly pluginNoticeComponent: PluginNoticeComponent;
}

interface RunOpenParams {
  readonly description: string;
  readonly open: () => Promise<void>;
  readonly pluginNoticeComponent: PluginNoticeComponent;
}

/**
 * The label of the button that shows the result in its folder, in the words the system uses: Finder on
 * macOS, the file explorer on a phone.
 *
 * @returns The label.
 */
export function getShowInFolderLabel(): string {
  if (Platform.isMacOS) {
    return 'Reveal in Finder';
  }

  return Platform.isMobile ? 'Show in file explorer' : 'Show in folder';
}

/**
 * Reports a written export with Open and Show in folder buttons, then does what **After export** says.
 *
 * The buttons are there whatever the setting, as a non-blocking offer: the notice goes away on its own,
 * and nothing waits for an answer. The setting's own action runs straight after the notice is up, as
 * Obsidian's **Export to PDF** opens what it wrote.
 *
 * @param params - The parameters.
 * @returns A {@link Promise} that resolves once the setting's action was handed over.
 */
export async function showExportedNotice(params: ShowExportedNoticeParams): Promise<void> {
  const { description, opener, pluginNoticeComponent } = params;

  const fragment = createFragment((fragmentEl) => {
    fragmentEl.createSpan({ cls: EXPORTED_NOTICE_MESSAGE_CLASS, text: params.message });
    const actionsEl = fragmentEl.createDiv({ cls: 'advanced-markdown-export-notice-actions' });
    addButton(actionsEl, 'Open', { description, open: opener.open, pluginNoticeComponent });

    if (opener.showInFolder) {
      addButton(actionsEl, getShowInFolderLabel(), { description, open: opener.showInFolder, pluginNoticeComponent });
    }
  });

  pluginNoticeComponent.showNotice(fragment);

  const open = pickAction(params.afterExportAction, opener);

  if (open) {
    await runOpen({ description, open, pluginNoticeComponent });
  }
}

function addButton(actionsEl: HTMLElement, text: string, params: RunOpenParams): void {
  const buttonEl = actionsEl.createEl('button', { text });
  buttonEl.addEventListener('click', () => {
    invokeAsyncSafely(() => runOpen(params));
  });
}

/**
 * The opener's action the setting names. Show in folder falls back to Open where the destination has no
 * folder view apart from the result itself.
 */
function pickAction(afterExportAction: AfterExportAction, opener: ExportResultOpener): (() => Promise<void>) | null {
  const actions: Record<AfterExportAction, (() => Promise<void>) | null> = {
    [AfterExportAction.DoNothing]: null,
    [AfterExportAction.Open]: opener.open,
    [AfterExportAction.ShowInFolder]: opener.showInFolder ?? opener.open
  };

  return actions[afterExportAction];
}

/**
 * Runs one open, and reports a failure in a notice of its own, so the completion notice stays up.
 */
async function runOpen(params: RunOpenParams): Promise<void> {
  try {
    await params.open();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    params.pluginNoticeComponent.showNotice(`Could not open ${params.description}: ${reason}`, { mode: PluginNoticeMode.Separate });
  }
}
