import type { TFile } from 'obsidian';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import {
  Platform,
  requireApiVersion
} from 'obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { RenderedNote } from './note-renderer.ts';

import {
  buildPrintDocumentHtml,
  getNativePrintToPdf,
  printNotesToPdfOnMobile
} from './mobile-pdf-export.ts';

interface MockAppPlugin {
  readonly printToPdf?: unknown;
}

interface MockCapacitor {
  readonly Plugins: MockCapacitorPlugins;
}

interface MockCapacitorPlugins {
  readonly App: MockAppPlugin;
}

interface MockIsMobileApp {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Each test selects the platform branch by changing this mock flag.
  isMobileApp: boolean;
}

interface PrintOptions {
  readonly html: string;
  readonly landscape: boolean;
  readonly marginsType: number;
  readonly pageSize: string;
  readonly title: string;
}

interface WindowWithCapacitor {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Test setup installs the Capacitor mock and teardown removes it.
  Capacitor: MockCapacitor | undefined;
}

vi.mock('obsidian', async (importOriginal) => ({
  ...(await importOriginal<typeof import('obsidian')>()),
  Platform: { isMobileApp: true },
  requireApiVersion: vi.fn()
}));

function createRenderedNote(text: string): RenderedNote {
  const element = createDiv({ cls: 'note', text });
  return {
    anchorId: `note-${text}`,
    element,
    file: castTo<TFile>({ path: `${text}.md` }),
    title: text
  };
}

function setIsMobileApp(isMobileApp: boolean): void {
  castTo<MockIsMobileApp>(Platform).isMobileApp = isMobileApp;
}

describe('getNativePrintToPdf', () => {
  let nativePrintToPdf: ReturnType<typeof vi.fn<(options: unknown) => Promise<void>>>;

  beforeEach(() => {
    setIsMobileApp(true);
    vi.mocked(requireApiVersion).mockReturnValue(true);
    nativePrintToPdf = vi.fn(() => noopAsync());
    castTo<WindowWithCapacitor>(window).Capacitor = { Plugins: { App: { printToPdf: nativePrintToPdf } } };
  });

  afterEach(() => {
    castTo<WindowWithCapacitor>(window).Capacitor = undefined;
  });

  it('should find the native call on a phone from 1.15.0, and call it on the App plugin', async () => {
    const printToPdf = getNativePrintToPdf();
    expect(printToPdf).not.toBeNull();
    expect(requireApiVersion).toHaveBeenCalledWith('1.15.0');

    await printToPdf?.({ baseUrl: 'base', html: '<p></p>', landscape: false, marginsType: 0, pageSize: 'A4', title: 'Doc' });
    expect(nativePrintToPdf).toHaveBeenCalledWith({ baseUrl: 'base', html: '<p></p>', landscape: false, marginsType: 0, pageSize: 'A4', title: 'Doc' });
    expect(nativePrintToPdf.mock.contexts[0]).toBe(castTo<WindowWithCapacitor>(window).Capacitor?.Plugins.App);
  });

  it('should find nothing on desktop', () => {
    setIsMobileApp(false);
    expect(getNativePrintToPdf()).toBeNull();
  });

  it('should find nothing on a phone older than 1.15.0', () => {
    vi.mocked(requireApiVersion).mockReturnValue(false);
    expect(getNativePrintToPdf()).toBeNull();
  });

  it('should find nothing when the App plugin has no printToPdf', () => {
    castTo<WindowWithCapacitor>(window).Capacitor = { Plugins: { App: {} } };
    expect(getNativePrintToPdf()).toBeNull();
    castTo<WindowWithCapacitor>(window).Capacitor = undefined;
    expect(getNativePrintToPdf()).toBeNull();
  });
});

describe('buildPrintDocumentHtml', () => {
  it('should refuse a document whose root does not copy as an element', () => {
    const sourceDocument = castTo<Document>({
      body: document.body,
      documentElement: { cloneNode: (): Node => document.createTextNode('') },
      head: document.head
    });

    expect(() => buildPrintDocumentHtml({ document: sourceDocument, printEl: createDiv() })).toThrow('Could not copy the document the PDF is printed from.');
  });

  it('should keep the head without its scripts, switch to the light theme and escape a closing style tag', () => {
    const sourceDocument = document.implementation.createHTMLDocument('Source');
    sourceDocument.head.append(sourceDocument.createElement('script'));
    const styleEl = sourceDocument.createElement('style');
    styleEl.textContent = '.a { content: "</style>"; }';
    sourceDocument.head.append(styleEl);
    sourceDocument.body.className = 'theme-dark mod-android';
    sourceDocument.body.append(sourceDocument.createElement('main'));
    const printEl = sourceDocument.createElement('div');
    printEl.className = 'print';
    printEl.textContent = 'Page';

    const html = buildPrintDocumentHtml({ document: sourceDocument, printEl });

    expect(html.startsWith('<!doctype html><html')).toBe(true);
    expect(html).not.toContain('<script');
    expect(html).toContain('<\\/style>');
    expect(html).toContain('<title>Source</title>');
    expect(html).toContain('<body class="mod-android theme-light"><div class="print">Page</div></body>');
    expect(html).not.toContain('<main');
    expect(sourceDocument.head.querySelector('script')).not.toBeNull();
    expect(sourceDocument.body.classList.contains('theme-dark')).toBe(true);
  });
});

describe('printNotesToPdfOnMobile', () => {
  it('should hand every note to the native call as one document, then remove its print host', async () => {
    vi.useFakeTimers();
    try {
      const notes = [createRenderedNote('First'), createRenderedNote('Second')];
      const printToPdf = vi.fn((_options: unknown) => noopAsync());

      const promise = printNotesToPdfOnMobile({ notes, pageSize: 'A5', printToPdf, title: 'My export' });
      expect(document.body.querySelector('.print')).not.toBeNull();
      await vi.runAllTimersAsync();
      await promise;

      expect(printToPdf).toHaveBeenCalledOnce();
      const options = castTo<PrintOptions>(printToPdf.mock.calls[0]?.[0]);
      expect(options.pageSize).toBe('A5');
      expect(options.title).toBe('My export');
      expect(options.landscape).toBe(false);
      expect(options.marginsType).toBe(0);
      expect(options.html).toMatch(/<div class="print theme-light" aria-hidden="true"><div class="note">First<\/div><div class="note">Second<\/div><\/div>/u);
      expect(document.body.querySelector('.print')).toBeNull();
      expect(notes[0]?.element.isConnected).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should remove its print host when the native call fails', async () => {
    vi.useFakeTimers();
    try {
      const printToPdf = vi.fn((_options: unknown) => Promise.reject(new Error('A PDF export is already in progress')));
      const promise = printNotesToPdfOnMobile({ notes: [createRenderedNote('Only')], pageSize: 'Letter', printToPdf, title: 'T' });
      const assertion = expect(promise).rejects.toThrow('A PDF export is already in progress');
      await vi.runAllTimersAsync();
      await assertion;
      expect(document.body.querySelector('.print')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
