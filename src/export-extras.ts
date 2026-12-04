import type { TFile } from 'obsidian';

import { isMarkdownFile } from '@mnaoumov/obsidian-lib/file-system';
import { formatBytes } from '@mnaoumov/typescript-lib/bytes';
import { extractDefaultExportInterop } from '@mnaoumov/typescript-lib/object-utils';
import { basename } from '@mnaoumov/typescript-lib/path';
import { moment as moment_ } from 'obsidian';

import type { ExportForest } from './export-forest.ts';

import { ExportFormat } from './plugin-settings.ts';

const moment = extractDefaultExportInterop(moment_);

/**
 * The heading the export log lives under, at the end of a note.
 */
export const EXPORT_LOG_HEADING = '## Export log';

/**
 * How many names a message or a log line lists before it only counts the rest.
 */
export const MAX_LISTED_NAMES = 10;

const MARKDOWN_EXTENSION = '.md';
const README_STEM = 'README';
const README_EXTENSION = '.md';
const DATE_FORMAT = 'YYYY-MM-DD';
const DATE_TIME_FORMAT = 'YYYY-MM-DD HH:mm';
const SECTION_END_REGEXP = /^#{1,2}\s/;

/**
 * The parameters for {@link buildContextReadme}.
 */
export interface BuildContextReadmeParams {
  /**
   * The bundle's name, which titles the README.
   */
  readonly bundleName: string;

  /**
   * The exported files, in tree order.
   */
  readonly files: readonly ExportedFileInfo[];

  /**
   * When the export ran.
   */
  readonly now: Date;
}

/**
 * The parameters for {@link buildExportLogLine}.
 */
export interface BuildExportLogLineParams {
  /**
   * The names of the exported files, in tree order.
   */
  readonly fileNames: readonly string[];

  /**
   * What the export was written as, such as `a ZIP archive`.
   */
  readonly formatDescription: string;

  /**
   * When the export ran.
   */
  readonly now: Date;

  /**
   * Who the export is for, as the user typed it. Empty when they typed nothing.
   */
  readonly receiver: string;
}

/**
 * The parameters for {@link buildMessageText}.
 */
export interface BuildMessageTextParams {
  /**
   * The bundle's name.
   */
  readonly bundleName: string;

  /**
   * The exported files, in tree order.
   */
  readonly files: readonly ExportedFileInfo[];

  /**
   * What the export is written as, such as `an EPUB book`, or `null` for a Markdown bundle, which the
   * message describes by its files.
   */
  readonly formatDescription: null | string;

  /**
   * When the message was made.
   */
  readonly now: Date;

  /**
   * The README's path inside the bundle, or `null` when none is written.
   */
  readonly readmePath: null | string;
}

/**
 * The parameters for {@link describeExportedFiles}.
 */
export interface DescribeExportedFilesParams {
  /**
   * The files to export, in tree order.
   */
  readonly files: readonly TFile[];

  /**
   * The selection model the files were picked in, which knows the roots and what each file came with.
   */
  readonly forest: ExportForest;

  /**
   * The path each file takes inside the bundle, keyed by vault path. A file missing from it keeps its
   * vault path.
   */
  readonly outputPaths: ReadonlyMap<string, string>;
}

/**
 * One file of an export, as the context README and the message text describe it.
 */
export interface ExportedFileInfo {
  /**
   * Whether the file is a note rather than an attachment.
   */
  readonly isNote: boolean;

  /**
   * Whether the user picked the file for export directly, rather than it coming along with another file.
   */
  readonly isRoot: boolean;

  /**
   * The name the reader sees: a note without `.md`, any other file with its extension.
   */
  readonly name: string;

  /**
   * The file's path inside the bundle.
   */
  readonly outputPath: string;

  /**
   * The file's size in bytes.
   */
  readonly size: number;

  /**
   * The bundle path of the file this one came along with, or `null` for a file the user picked.
   */
  readonly withOutputPath: null | string;
}

/**
 * The parameters for {@link getFormatDescription}.
 */
export interface GetFormatDescriptionParams {
  /**
   * The format of the export.
   */
  readonly format: ExportFormat;

  /**
   * Whether a Markdown bundle is compressed into a ZIP archive.
   */
  readonly shouldCreateZip: boolean;
}

/**
 * Adds a line to a note's export log: under the {@link EXPORT_LOG_HEADING} heading, after its last line,
 * and starting the heading at the end of the note when the note has none yet.
 *
 * @param content - The note's content.
 * @param line - The log line, as {@link buildExportLogLine} makes it.
 * @returns The note's new content.
 */
export function appendExportLogLine(content: string, line: string): string {
  const lines = content.split('\n');
  const headingIndex = lines.findLastIndex((candidate) => candidate.trimEnd() === EXPORT_LOG_HEADING);

  if (headingIndex === -1) {
    const trimmed = content.trimEnd();
    const separator = trimmed === '' ? '' : '\n\n';
    return `${trimmed}${separator}${EXPORT_LOG_HEADING}\n\n${line}\n`;
  }

  let sectionEnd = lines.findIndex((candidate, index) => index > headingIndex && SECTION_END_REGEXP.test(candidate));

  if (sectionEnd === -1) {
    sectionEnd = lines.length;
  }

  let insertAt = sectionEnd;

  while (insertAt > headingIndex + 1 && lines[insertAt - 1]?.trim() === '') {
    insertAt--;
  }

  const isFirstLine = insertAt === headingIndex + 1;
  const inserted = isFirstLine ? ['', line] : [line];

  // A following heading keeps the blank line that set it apart.
  if (sectionEnd < lines.length) {
    inserted.push('');
  }

  const after = lines.slice(sectionEnd);
  const result = [...lines.slice(0, insertAt), ...inserted, ...after].join('\n');
  return sectionEnd < lines.length || result.endsWith('\n') ? result : `${result}\n`;
}

/**
 * Writes the README that says what each file of a bundle is, so a reader who opens the folder without
 * Obsidian can tell the notes from what came along with them.
 *
 * Every file is a relative markdown link, which resolves from the bundle's top, where the README lands.
 *
 * @param params - The parameters.
 * @returns The README's markdown.
 */
export function buildContextReadme(params: BuildContextReadmeParams): string {
  const notes = params.files.filter((file) => file.isNote);
  const attachments = params.files.filter((file) => !file.isNote);
  const nameByOutputPath = new Map(params.files.map((file) => [file.outputPath, file.name]));
  const lines = [
    `# ${params.bundleName}`,
    '',
    `Exported from Obsidian on ${moment(params.now).format(DATE_TIME_FORMAT)}. It holds ${describeCounts(notes.length, attachments.length)}.`
  ];

  const sections: [string, readonly ExportedFileInfo[]][] = [['Notes', notes], ['Attachments', attachments]];

  for (const [heading, files] of sections) {
    if (files.length === 0) {
      continue;
    }

    lines.push('', `## ${heading}`, '');

    for (const file of files) {
      lines.push(`- ${buildLink(file.name, file.outputPath)} - ${describeOrigin(file, nameByOutputPath)}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Writes the line an export adds to the log of the note it was started from.
 *
 * The file names are plain text, never links: a link in the log would be offered as a dependency the next
 * time the note is exported.
 *
 * @param params - The parameters.
 * @returns The log line, a markdown list item.
 */
export function buildExportLogLine(params: BuildExportLogLineParams): string {
  const receiver = params.receiver.trim();
  const receiverClause = receiver === '' ? '' : `, sent to ${receiver}`;
  return `- ${moment(params.now).format(DATE_TIME_FORMAT)}: exported as ${params.formatDescription} with ${formatCount(params.fileNames.length, 'file')} (${listNames(params.fileNames)})${receiverClause}`;
}

/**
 * Writes a short description of an export, to paste into the e-mail or message the export travels with.
 *
 * @param params - The parameters.
 * @returns The plain text.
 */
export function buildMessageText(params: BuildMessageTextParams): string {
  const notes = params.files.filter((file) => file.isNote);
  const attachmentCount = params.files.length - notes.length;
  const date = moment(params.now).format(DATE_FORMAT);
  const contents = params.formatDescription === null
    ? `${describeCounts(notes.length, attachmentCount)} (${formatBytes(params.files.reduce((total, file) => total + file.size, 0))})`
    : `${params.formatDescription} of ${formatCount(notes.length, 'note')}`;
  const lines = [`Attached: ${params.bundleName}, ${contents}, exported from Obsidian on ${date}.`];

  if (notes.length > 0) {
    lines.push('', 'Notes:');
    const listed = notes.slice(0, MAX_LISTED_NAMES);
    lines.push(...listed.map((note) => `- ${note.name}`));

    if (notes.length > listed.length) {
      lines.push(`- and ${String(notes.length - listed.length)} more`);
    }
  }

  if (params.readmePath !== null) {
    lines.push('', `${params.readmePath} inside says what each file is.`);
  }

  return lines.join('\n');
}

/**
 * Describes the files of an export as the README and the message text show them: under their names in
 * the bundle, each with the file it came along with.
 *
 * @param params - The parameters.
 * @returns One description per file, in the same order.
 */
export function describeExportedFiles(params: DescribeExportedFilesParams): ExportedFileInfo[] {
  const rootPaths = new Set(params.forest.getRootIds().map((rootId) => params.forest.getNode(rootId).path));
  const exportedPaths = new Set(params.files.map((file) => file.path));
  function toOutputPath(path: string): string {
    return params.outputPaths.get(path) ?? path;
  }

  return params.files.map((file): ExportedFileInfo => {
    const outputPath = toOutputPath(file.path);
    const isNote = isMarkdownFile(file);
    const referrerPath = params.forest.getReferrerPath(file.path);
    const outputName = basename(outputPath);
    return {
      isNote,
      isRoot: rootPaths.has(file.path),
      name: isNote ? outputName.slice(0, -MARKDOWN_EXTENSION.length) : outputName,
      outputPath,
      size: file.stat.size,
      withOutputPath: referrerPath !== null && exportedPaths.has(referrerPath) ? toOutputPath(referrerPath) : null
    };
  });
}

/**
 * Names what an export is written as, for the message text and the log line.
 *
 * @param params - The parameters.
 * @returns The description, such as `a ZIP archive`.
 */
export function getFormatDescription(params: GetFormatDescriptionParams): string {
  if (params.format === ExportFormat.Markdown) {
    return params.shouldCreateZip ? 'a ZIP archive' : 'a Markdown folder';
  }

  return params.format === ExportFormat.Epub ? 'an EPUB book' : 'a PDF document';
}

/**
 * Picks the README's name: `README.md`, unless the bundle already has a file of that name at its top, in
 * which case `README (export).md`, then `README (export 2).md` and on. Names are compared ignoring case,
 * as Windows and macOS compare them.
 *
 * @param outputPaths - The paths of the bundle's files.
 * @returns The README's path, at the bundle's top.
 */
export function pickReadmePath(outputPaths: Iterable<string>): string {
  const taken = new Set([...outputPaths].map((path) => path.toLowerCase()));
  const candidate = `${README_STEM}${README_EXTENSION}`;

  if (!taken.has(candidate.toLowerCase())) {
    return candidate;
  }

  for (let index = 1;; index++) {
    const suffix = index === 1 ? 'export' : `export ${String(index)}`;
    const numbered = `${README_STEM} (${suffix})${README_EXTENSION}`;

    if (!taken.has(numbered.toLowerCase())) {
      return numbered;
    }
  }
}

function buildLink(text: string, path: string): string {
  return `[${escapeLinkText(text)}](<${path}>)`;
}

function describeCounts(noteCount: number, attachmentCount: number): string {
  const parts = [formatCount(noteCount, 'note')];

  if (attachmentCount > 0) {
    parts.push(formatCount(attachmentCount, 'attachment'));
  }

  return parts.join(' and ');
}

function describeOrigin(file: ExportedFileInfo, nameByOutputPath: ReadonlyMap<string, string>): string {
  if (file.isRoot || file.withOutputPath === null) {
    return 'picked for export';
  }

  const withName = nameByOutputPath.get(file.withOutputPath) ?? file.withOutputPath;
  return `included with ${buildLink(withName, file.withOutputPath)}`;
}

function escapeLinkText(text: string): string {
  return text.replaceAll(/[[\]\\]/g, (character) => `\\${character}`);
}

function formatCount(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}

function listNames(names: readonly string[]): string {
  const listed = names.slice(0, MAX_LISTED_NAMES);
  const rest = names.length - listed.length;
  return rest > 0 ? `${listed.join(', ')} and ${String(rest)} more` : listed.join(', ');
}
