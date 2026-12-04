import type { MaybeReturn } from '@mnaoumov/typescript-lib/type';
import type {
  App,
  Reference,
  TFile
} from 'obsidian';

import { isMarkdownFile } from '@mnaoumov/obsidian-lib/file-system';
import {
  editReferencesInContent,
  extractReferenceFile,
  splitSubpath
} from '@mnaoumov/obsidian-lib/link';
import {
  dirname,
  relative
} from '@mnaoumov/typescript-lib/path';

import type { ReadonlyPluginSettings } from './plugin-settings.ts';

import { renderPluginCodeBlocks } from './code-block-renderer.ts';
import { DanglingLinkAction } from './plugin-settings.ts';

/**
 * The parameters for {@link exportBundle}.
 */
export interface ExportBundleParams {
  /**
   * Stops the export between files once aborted. The files already written stay written.
   */
  readonly abortSignal?: AbortSignal;

  /**
   * An Obsidian app instance.
   */
  readonly app: App;

  /**
   * Files the plugin makes rather than copies, such as the context README. Written after the last vault
   * file, and only when the export was not cancelled, so they never describe a bundle that is missing
   * files.
   */
  readonly extraFiles?: readonly ExtraExportFile[];

  /**
   * The files to write, in the order the tree owns them.
   */
  readonly files: readonly TFile[];

  /**
   * Called after each file is written.
   */
  readonly onProgress?: ExportProgressListener;

  /**
   * Where each file lands inside the bundle, keyed by vault path. A file missing from it, or a missing
   * plan, keeps its vault path.
   */
  readonly outputPaths?: ReadonlyMap<string, string>;

  /**
   * The settings, read for the dangling-link policy.
   */
  readonly settings: ReadonlyPluginSettings;

  /**
   * Where the bundle is written.
   */
  readonly target: ExportTarget;
}

/**
 * What {@link exportBundle} did.
 */
export interface ExportBundleResult {
  /**
   * Whether the export was cancelled before its last file.
   */
  readonly isCancelled: boolean;

  /**
   * How many files were written.
   */
  readonly writtenCount: number;
}

/**
 * How far an export has got.
 */
export interface ExportProgress {
  /**
   * How many items are done.
   */
  readonly processed: number;

  /**
   * How many items there are.
   */
  readonly total: number;
}

/**
 * Hears how far an export has got.
 */
export type ExportProgressListener = (progress: ExportProgress) => void;

/**
 * Where a bundle goes. The one seam between "which bytes travel" and "where they land", so a folder, a
 * ZIP and an out-of-vault directory all reuse the same traversal and the same link rewriting.
 */
export interface ExportTarget {
  /**
   * Called once, after the last file. A ZIP target compresses here; a folder target has nothing to do.
   *
   * @returns A {@link Promise} that resolves when the bundle is complete.
   */
  readonly finish: () => Promise<void>;

  /**
   * Writes one file into the bundle.
   *
   * @param relativePath - The file's path inside the bundle: its vault path, unless a layout or a name
   * moved it.
   * @param data - The file's bytes.
   * @returns A {@link Promise} that resolves when the file is written.
   */
  readonly writeFile: (relativePath: string, data: Uint8Array) => Promise<void>;
}

/**
 * A file the plugin makes for the bundle, with no vault file behind it.
 */
export interface ExtraExportFile {
  /**
   * The file's text.
   */
  readonly content: string;

  /**
   * The file's path inside the bundle.
   */
  readonly path: string;
}

interface BuildMovedLinkParams {
  readonly reference: Reference;
  readonly sourceOutputPath: string;
  readonly targetFile: TFile;
  readonly targetOutputPath: string;
}

interface ConvertLinkParams {
  readonly app: App;
  readonly exportedPaths: ReadonlySet<string>;
  readonly file: TFile;

  /**
   * The output paths, or `null` when every file keeps its vault path.
   */
  readonly movedOutputPaths: null | ReadonlyMap<string, string>;
  readonly settings: ReadonlyPluginSettings;
}

const MARKDOWN_EXTENSION = '.md';
const WIKILINK_PREFIX = '[[';
const WIKILINK_SUFFIX = ']]';

/**
 * Writes the chosen files into a bundle, each at its planned output path.
 *
 * With no plan, or a plan that keeps every vault path, this is near-identity: a link between two
 * included files is still correct in the bundle without being touched at all. Once any file moves or is
 * renamed, every link to an included file is rewritten to point at where that file now is. Links
 * pointing OUT of the export need a decision either way, and that is the dangling-link setting.
 *
 * A note can also have its plugin code blocks (`Dataview`, `Tasks`) replaced by what they render, when the
 * setting asks for it.
 *
 * Link rewriting applies to markdown. Every other file - a canvas included - is copied byte for byte, so
 * a canvas whose node points at an excluded file keeps that node as it was, whatever the dangling-link
 * setting says.
 *
 * An abort is honoured between files. The bundle is still finished, so it holds every file written
 * before the abort: a folder keeps them, and a ZIP is written with them.
 *
 * @param params - The parameters for the export.
 * @returns A {@link Promise} that resolves with what was written once the bundle is complete.
 */
export async function exportBundle(params: ExportBundleParams): Promise<ExportBundleResult> {
  const {
    app,
    files,
    settings,
    target
  } = params;
  const exportedPaths = new Set<string>(files.map((file) => file.path));
  const outputPaths = params.outputPaths ?? new Map<string, string>();
  const isMoved = files.some((file) => (outputPaths.get(file.path) ?? file.path) !== file.path);
  let writtenCount = 0;
  let isCancelled = false;

  for (const file of files) {
    if (params.abortSignal?.aborted) {
      isCancelled = true;
      break;
    }

    const data = isMarkdownFile(file)
      ? new TextEncoder().encode(
        await rewriteLinks({
          app,
          exportedPaths,
          file,
          movedOutputPaths: isMoved ? outputPaths : null,
          settings
        })
      )
      : new Uint8Array(await app.vault.readBinary(file));

    await target.writeFile(outputPaths.get(file.path) ?? file.path, data);
    writtenCount++;
    params.onProgress?.({ processed: writtenCount, total: files.length });
  }

  if (!isCancelled) {
    for (const extraFile of params.extraFiles ?? []) {
      await target.writeFile(extraFile.path, new TextEncoder().encode(extraFile.content));
    }
  }

  await target.finish();
  return { isCancelled, writtenCount };
}

/**
 * Writes a link to a file at its new place in the bundle, in the link's own style.
 *
 * A wikilink takes the target's full path from the bundle root, as a vault-absolute link would, so it
 * resolves in a vault opened on the bundle whatever the names around it; a note drops its `.md` as
 * Obsidian writes it. A markdown link takes the path relative to the linking note, in angle brackets so a
 * space needs no escaping. The `#heading` or `^block`, the `!` of an embed and the link's own text are kept.
 */
function buildMovedLink(params: BuildMovedLinkParams): string {
  const { original } = params.reference;
  const isEmbed = original.startsWith('!');
  const embedPrefix = isEmbed ? '!' : '';
  const { subpath } = splitSubpath(params.reference.link);

  if (original.startsWith(WIKILINK_PREFIX, embedPrefix.length)) {
    // A note keeps its `.md` in the output path, since its extension never changes, so it can be cut off.
    const linkPath = isMarkdownFile(params.targetFile) ? params.targetOutputPath.slice(0, -MARKDOWN_EXTENSION.length) : params.targetOutputPath;
    const pipeIndex = original.indexOf('|');
    const alias = pipeIndex === -1 ? '' : original.slice(pipeIndex, -WIKILINK_SUFFIX.length);
    return `${embedPrefix}[[${linkPath}${subpath}${alias}]]`;
  }

  // The link's own text, read off what was written, so an empty text stays empty.
  const text = original.slice(embedPrefix.length + 1, original.indexOf(']('));
  const relativePath = relative(dirname(params.sourceOutputPath), params.targetOutputPath);
  return `${embedPrefix}[${text}](<${relativePath}${subpath}>)`;
}

/**
 * Decides what a single link becomes in the bundle. Returning nothing leaves it exactly as written.
 */
function convertLink(link: Reference, params: ConvertLinkParams): MaybeReturn<string> {
  const targetFile = extractReferenceFile({
    app: params.app,
    reference: link,
    sourcePathOrFile: params.file
  });

  // Nothing sensible to do for a link that resolved to nothing in the vault.
  if (!targetFile) {
    return;
  }

  if (params.exportedPaths.has(targetFile.path)) {
    // A link inside the bundle still resolves as written unless a file moved.
    if (!params.movedOutputPaths) {
      return;
    }

    return buildMovedLink({
      reference: link,
      sourceOutputPath: params.movedOutputPaths.get(params.file.path) ?? params.file.path,
      targetFile,
      targetOutputPath: params.movedOutputPaths.get(targetFile.path) ?? targetFile.path
    });
  }

  if (params.settings.danglingLinkAction === DanglingLinkAction.Remove) {
    return '';
  }

  if (params.settings.danglingLinkAction === DanglingLinkAction.ReplaceWithDisplayText) {
    return link.displayText ?? splitSubpath(link.link).linkPath;
  }
}

async function rewriteLinks(params: ConvertLinkParams): Promise<string> {
  let content = await params.app.vault.read(params.file);

  /*
   * Rendered before the links are rewritten, so a link inside the rendered output - a `Dataview` table of
   * notes - obeys the dangling-link setting like any link the note was written with.
   */
  if (params.settings.shouldRenderPluginCodeBlocks) {
    content = await renderPluginCodeBlocks({
      app: params.app,
      content,
      languages: params.settings.renderedCodeBlockLanguages,
      sourcePath: params.file.path
    });
  }

  return editReferencesInContent({
    app: params.app,
    content,
    referenceConverter: (link) => convertLink(link, params)
  });
}
