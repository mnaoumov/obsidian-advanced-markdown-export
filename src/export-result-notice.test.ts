import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';

import { PluginNoticeMode } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import { setTimeoutAsync } from '@mnaoumov/typescript-lib/async';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { Platform } from 'obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { ExportResultOpener } from './export-destination/export-destination.ts';

import {
  EXPORTED_NOTICE_MESSAGE_CLASS,
  getShowInFolderLabel,
  showExportedNotice
} from './export-result-notice.ts';
import { AfterExportAction } from './plugin-settings.ts';

interface MockPlatform {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Each test selects the platform by changing this mock flag.
  isMacOS: boolean;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Each test selects the platform by changing this mock flag.
  isMobile: boolean;
}

vi.mock('obsidian', async (importOriginal) => ({
  ...(await importOriginal<typeof import('obsidian')>()),
  Platform: { isMacOS: false, isMobile: false }
}));

describe('showExportedNotice', () => {
  let openMock: ExportResultOpener['open'];
  let showInFolderMock: () => Promise<void>;
  let showNoticeMock: PluginNoticeComponent['showNotice'];

  beforeEach(() => {
    vi.clearAllMocks();
    setPlatform({ isMacOS: false, isMobile: false });
    openMock = vi.fn<ExportResultOpener['open']>().mockResolvedValue();
    showInFolderMock = vi.fn<() => Promise<void>>().mockResolvedValue();
    showNoticeMock = vi.fn<PluginNoticeComponent['showNotice']>();
  });

  function setPlatform(platform: MockPlatform): void {
    Object.assign(castTo<MockPlatform>(Platform), platform);
  }

  async function show(afterExportAction: AfterExportAction, opener?: Partial<ExportResultOpener>): Promise<DocumentFragment> {
    await showExportedNotice({
      afterExportAction,
      description: 'Out/A',
      message: 'Exported 1 file to Out/A',
      opener: { open: openMock, showInFolder: showInFolderMock, ...opener },
      pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice: showNoticeMock })
    });
    return castTo<DocumentFragment>(vi.mocked(showNoticeMock).mock.calls[0]?.[0]);
  }

  function getButtons(fragment: DocumentFragment): HTMLButtonElement[] {
    return [...fragment.querySelectorAll('button')];
  }

  it('should report the export with Open and Show in folder buttons', async () => {
    const fragment = await show(AfterExportAction.DoNothing);

    expect(fragment.querySelector(`.${EXPORTED_NOTICE_MESSAGE_CLASS}`)?.textContent).toBe('Exported 1 file to Out/A');
    expect(getButtons(fragment).map((button) => button.textContent)).toEqual(['Open', 'Show in folder']);
  });

  it('should open the result straight away by default', async () => {
    await show(AfterExportAction.Open);

    expect(openMock).toHaveBeenCalledTimes(1);
    expect(showInFolderMock).not.toHaveBeenCalled();
  });

  it('should show the result in its folder when the setting says so', async () => {
    await show(AfterExportAction.ShowInFolder);

    expect(showInFolderMock).toHaveBeenCalledTimes(1);
    expect(openMock).not.toHaveBeenCalled();
  });

  it('should only offer the buttons when the setting says to do nothing', async () => {
    await show(AfterExportAction.DoNothing);

    expect(openMock).not.toHaveBeenCalled();
    expect(showInFolderMock).not.toHaveBeenCalled();
  });

  it('should open with Open when the result has no folder view of its own, and offer only Open', async () => {
    const fragment = await show(AfterExportAction.ShowInFolder, { showInFolder: null });

    expect(openMock).toHaveBeenCalledTimes(1);
    expect(getButtons(fragment).map((button) => button.textContent)).toEqual(['Open']);
  });

  it('should run each button\'s action when it is pressed', async () => {
    const fragment = await show(AfterExportAction.DoNothing);
    const [openButton, showInFolderButton] = getButtons(fragment);

    openButton?.click();
    showInFolderButton?.click();
    await setTimeoutAsync();

    expect(openMock).toHaveBeenCalledTimes(1);
    expect(showInFolderMock).toHaveBeenCalledTimes(1);
  });

  it('should report a failed open in a notice of its own, leaving the completion notice up', async () => {
    vi.mocked(openMock).mockRejectedValue(new Error('No application is associated'));
    await show(AfterExportAction.Open);

    expect(showNoticeMock).toHaveBeenLastCalledWith('Could not open Out/A: No application is associated', { mode: PluginNoticeMode.Separate });
  });

  it('should report a failure that is not an Error by its text', async () => {
    vi.mocked(openMock).mockRejectedValue('denied');
    await show(AfterExportAction.Open);

    expect(showNoticeMock).toHaveBeenLastCalledWith('Could not open Out/A: denied', { mode: PluginNoticeMode.Separate });
  });
});

describe('getShowInFolderLabel', () => {
  it.each([
    { expected: 'Show in folder', platform: { isMacOS: false, isMobile: false } },
    { expected: 'Reveal in Finder', platform: { isMacOS: true, isMobile: false } },
    { expected: 'Show in file explorer', platform: { isMacOS: false, isMobile: true } }
  ])('should say $expected where the system calls it that', ({ expected, platform }) => {
    Object.assign(castTo<MockPlatform>(Platform), platform);

    expect(getShowInFolderLabel()).toBe(expected);
  });
});
