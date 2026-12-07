import type { PluginSettingsComponentBase } from '@mnaoumov/obsidian-lib/components/plugin-settings-component';
import type {
  App as AppOriginal,
  Plugin,
  SettingGroup
} from 'obsidian';
import type { MockInstance } from 'vitest';

import { PluginSettingsTabBase } from '@mnaoumov/obsidian-lib/plugin/plugin-settings-tab';
import { SettingEx } from '@mnaoumov/obsidian-lib/setting-ex';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettings } from './plugin-settings.ts';

import { PluginSettingsTab } from './plugin-settings-tab.ts';

interface BindOptionsExtension {
  readonly componentToPluginSettingsValueConverter?: (uiValue: string) => unknown;
  readonly onChanged?: (newValue: unknown, oldValue: unknown) => void;
  readonly pluginSettingsToComponentValueConverter?: (pluginSettingsValue: string) => unknown;
}

/**
 * Every settings key the tab is expected to expose. Kept as a list rather than one `it` per key so that
 * adding a setting without a row - or a row without a setting - fails loudly on the count assertion too.
 */
const EXPECTED_BOUND_KEYS: (keyof PluginSettings)[] = [
  'afterExportAction',
  'danglingLinkAction',
  'exportFormat',
  'exportLayout',
  'fileNamePattern',
  'ignoredFolders',
  'ignoredTags',
  'maxTraversalDepth',
  'noteTitleSource',
  'outputFolderPath',
  'pdfPageSize',
  'renderedCodeBlockLanguages',
  'shouldCheckAttachmentsByDefault',
  'shouldCheckLinkedNotesByDefault',
  'shouldCreateZip',
  'shouldIncludeSubfolders',
  'shouldLogExports',
  'shouldOfferBacklinks',
  'shouldRenderPluginCodeBlocks',
  'shouldTreatEmbedsAsAttachments',
  'shouldWriteContextReadme'
];

/**
 * The first tab built in a worker pays one-off setup in the settings-tab base and the mocked `App` - about
 * 30 ms more than any later build, idle. On a machine shared by five test runs on two processors that once
 * pushed `should create an instance` past vitest's 5 s default, a red gate that reads exactly like a
 * regression. So one tab is built up front, under a budget stated here, and each test times only its own work.
 */
const WARM_UP_TIMEOUT_IN_MILLISECONDS = 30_000;

describe('PluginSettingsTab', () => {
  let app: AppOriginal;
  let bindSpy: MockInstance<PluginSettingsTab['bind']>;

  beforeAll(() => {
    app = App.createConfigured__().asOriginalType__();
    createTab();
  }, WARM_UP_TIMEOUT_IN_MILLISECONDS);

  beforeEach(() => {
    vi.clearAllMocks();
    app = App.createConfigured__().asOriginalType__();

    // `PluginSettingsTabBase.bind` duck-types components via a strict-proxy property probe
    // that the real test-mocks components throw on, so neutralize only `bind`'s return value
    // while keeping the real base + real `SettingEx` + real rendered components. The stub also
    // drives the source-provided option callbacks (converters / onChanged) the way the real
    // `bind` would, so those closures stay exercised.
    bindSpy = vi.spyOn(PluginSettingsTabBase.prototype, 'bind').mockImplementation((params) => {
      const paramsExtension = castTo<BindOptionsExtension>(params);
      paramsExtension.onChanged?.(undefined, undefined);
      paramsExtension.componentToPluginSettingsValueConverter?.('test (converted)');
      paramsExtension.pluginSettingsToComponentValueConverter?.('test');
      return params.valueComponent;
    });
  });

  function createTab(): PluginSettingsTab {
    const plugin = strictProxy<Plugin>({
      app,
      manifest: { id: 'test-plugin' }
    });

    const pluginSettingsComponent = strictProxy<PluginSettingsComponentBase<PluginSettings>>({
      defaultSettings: castTo<PluginSettings>({}),
      on: castTo<PluginSettingsComponentBase<PluginSettings>['on']>(vi.fn(() => ({
        asyncEventSource: { offref: vi.fn() }
      }))),
      settings: castTo<PluginSettings>({}),
      settingsState: castTo<PluginSettingsComponentBase<PluginSettings>['settingsState']>({
        effectiveValues: {},
        inputValues: {},
        validationMessages: {}
      })
    });

    return new PluginSettingsTab({
      plugin,
      pluginSettingsComponent
    });
  }

  /**
   * Invokes every declared row's `render` callback the way Obsidian does when the tab is opened, so the
   * bindings are still exercised now that the rows are declarative.
   *
   * @param tab - The settings tab.
   */
  function callDisplay(tab: PluginSettingsTab): void {
    for (const definition of tab.getSettingDefinitions()) {
      if ('render' in definition) {
        definition.render(new SettingEx(tab.containerEl), castTo<SettingGroup>(null));
      }
    }
  }

  function getBoundKeys(): unknown[] {
    return bindSpy.mock.calls.map((call): unknown => call[0].propertyName);
  }

  it('should create an instance', () => {
    const tab = createTab();
    expect(tab).toBeInstanceOf(PluginSettingsTab);
  });

  it('should render setting elements in containerEl', () => {
    const tab = createTab();
    callDisplay(tab);
    expect(tab.containerEl.children.length).toBeGreaterThan(0);
  });

  it('should declare one row per setting', () => {
    const tab = createTab();
    expect(tab.getSettingDefinitions()).toHaveLength(EXPECTED_BOUND_KEYS.length);
  });

  it('should bind every setting exactly once', () => {
    const tab = createTab();
    callDisplay(tab);
    expect(getBoundKeys().sort()).toEqual([...EXPECTED_BOUND_KEYS].sort());
  });
});
