import {
  Platform,
  requireApiVersion
} from 'obsidian';

import type { RenderedNote } from './note-renderer.ts';

/**
 * The first mobile Obsidian whose native `App` plugin prints to PDF.
 */
const MOBILE_PDF_API_VERSION = '1.15.0';

/**
 * Lets the print host lay out its content before it is serialized. Obsidian's own mobile **Export to PDF**
 * waits the same 200 ms at the same point.
 */
const LAYOUT_DELAY_IN_MILLISECONDS = 200;

/**
 * Hands a whole HTML document to the system print dialog, where the user saves it as a PDF. It resolves
 * when the dialog closes, saved or cancelled alike.
 */
export type NativePrintToPdf = (options: NativePrintToPdfOptions) => Promise<void>;

/**
 * The parameters for {@link printNotesToPdfOnMobile}.
 */
export interface PrintNotesToPdfOnMobileParams {
  /**
   * The rendered notes, in page order. They are copied, not moved, so the caller still disposes of them.
   */
  readonly notes: readonly RenderedNote[];

  /**
   * A paper size the native call knows by name: `A3`, `A4`, `A5`, `Legal`, `Letter` or `Tabloid`.
   */
  readonly pageSize: string;

  /**
   * The native call. {@link getNativePrintToPdf} finds it.
   */
  readonly printToPdf: NativePrintToPdf;

  /**
   * The document's title, which the print dialog offers as the file name.
   */
  readonly title: string;
}

/**
 * The parameters for {@link buildPrintDocumentHtml}.
 */
interface BuildPrintDocumentHtmlParams {
  /**
   * The document whose head - the app's stylesheets, this plugin's among them - the PDF is styled by.
   */
  readonly document: Document;

  /**
   * The element holding the notes, already laid out.
   */
  readonly printEl: HTMLElement;
}

/**
 * The native plugins Capacitor registered, as far as the probe reads them.
 */
type CapacitorPluginsProbe = Readonly<Record<string, unknown>>;

/**
 * The Capacitor runtime global, as far as the probe reads it.
 */
// TODO: Replace with the obsidian-typings type once a release types `window.Capacitor`.
interface CapacitorProbe {
  readonly Plugins?: CapacitorPluginsProbe;
}

/**
 * Obsidian's native `App` plugin, as far as the probe reads it.
 */
interface NativeAppPluginProbe {
  readonly printToPdf?: unknown;
}

/**
 * The options of the native `App.printToPdf` call, as Obsidian's own mobile **Export to PDF** passes them.
 */
// TODO: Import this from obsidian-typings once a release types `window.Capacitor` and the `App` plugin's `printToPdf`.
interface NativePrintToPdfOptions {
  readonly baseUrl: string;
  readonly html: string;
  readonly landscape: boolean;
  readonly marginsType: number;
  readonly pageSize: string;
  readonly title: string;
}

/**
 * A runtime-absence probe of the Capacitor global: every member is optional, because an older mobile build,
 * or the desktop app, has none of them.
 */
interface WindowWithCapacitor {
  readonly Capacitor?: CapacitorProbe;
}

/**
 * Builds the standalone HTML document the native call prints, the way Obsidian's own mobile **Export to PDF**
 * builds it: the app's `<head>` without its scripts, an empty copy of `<body>` switched to the light theme,
 * and the print host inside it.
 *
 * @param params - The parameters.
 * @returns The document, `<!doctype html>` first.
 */
export function buildPrintDocumentHtml(params: BuildPrintDocumentHtmlParams): string {
  const { document: sourceDocument } = params;
  const htmlEl = sourceDocument.documentElement.cloneNode(false);
  const headEl = sourceDocument.head.cloneNode(true);
  const bodyEl = sourceDocument.body.cloneNode(false);

  if (!(htmlEl.instanceOf(Element)) || !(headEl.instanceOf(Element)) || !(bodyEl.instanceOf(Element))) {
    throw new TypeError('Could not copy the document the PDF is printed from.');
  }

  for (const scriptEl of headEl.querySelectorAll('script')) {
    scriptEl.remove();
  }

  bodyEl.classList.remove('theme-dark');
  bodyEl.classList.add('theme-light');
  bodyEl.append(params.printEl.cloneNode(true));
  htmlEl.append(headEl, bodyEl);

  /*
   * The document travels as a string, so a `</style` inside a stylesheet's text would end it early when the
   * native WebView parses it back. Obsidian escapes it the same way.
   */
  for (const styleEl of htmlEl.querySelectorAll('style')) {
    styleEl.textContent = styleEl.textContent.replaceAll(/<\/(?<tag>style)/giu, '<\\/$<tag>');
  }

  return `<!doctype html>${htmlEl.outerHTML}`;
}

/**
 * Finds the native call Obsidian's own mobile **Export to PDF** prints through.
 *
 * @returns The call, or `null` where it does not exist: the desktop app, or a mobile build older than
 * {@link MOBILE_PDF_API_VERSION}.
 */
export function getNativePrintToPdf(): NativePrintToPdf | null {
  if (!Platform.isMobileApp || !requireApiVersion(MOBILE_PDF_API_VERSION)) {
    return null;
  }

  const capacitorWindow: WindowWithCapacitor = window;
  const appPlugin = capacitorWindow.Capacitor?.Plugins?.['App'] as NativeAppPluginProbe | undefined;
  const printToPdf = appPlugin?.printToPdf;

  if (typeof printToPdf !== 'function') {
    return null;
  }

  return async (options) => {
    await (printToPdf as NativePrintToPdf).call(appPlugin, options);
  };
}

/**
 * Prints rendered notes into one PDF on a phone, through the system print dialog, where the user picks
 * **Save as PDF** and where it goes. The notes are copied into a hidden `div.print` in the light theme,
 * which Obsidian's print styles target, and the whole page is handed over as one HTML document.
 *
 * @param params - The parameters.
 */
export async function printNotesToPdfOnMobile(params: PrintNotesToPdfOnMobileParams): Promise<void> {
  // eslint-disable-next-line obsidian-dev-toolkit/prefer-active-window -- The app's stylesheets live in the main window, which Capacitor prints from.
  const sourceDocument = window.document;
  const printEl = sourceDocument.body.createDiv({ cls: 'print theme-light' });
  printEl.setAttribute('aria-hidden', 'true');

  try {
    for (const note of params.notes) {
      printEl.append(note.element.cloneNode(true));
    }

    await sleep(LAYOUT_DELAY_IN_MILLISECONDS);

    await params.printToPdf({
      baseUrl: sourceDocument.baseURI,
      html: buildPrintDocumentHtml({ document: sourceDocument, printEl }),
      landscape: false,
      marginsType: 0,
      pageSize: params.pageSize,
      title: params.title
    });
  } finally {
    printEl.remove();
  }
}
