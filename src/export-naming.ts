import type {
  App,
  TAbstractFile,
  TFile
} from 'obsidian';

import {
  asFile,
  isNote
} from '@mnaoumov/obsidian-lib/file-system';
import { extractDefaultExportInterop } from '@mnaoumov/typescript-lib/object-utils';
import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';
import {
  moment as moment_,
  TFolder
} from 'obsidian';

import { ExportLayout } from './plugin-settings.ts';

const moment = extractDefaultExportInterop(moment_);

/**
 * The pattern that keeps every name as it is in the vault.
 */
export const DEFAULT_FILE_NAME_PATTERN = '{{fileName}}';

/**
 * A file named `<another exported file's name>.<one of these>` is that file's sidecar - a detached
 * signature - and takes its pair's new name, so renaming never splits the two.
 */
export const SIDECAR_EXTENSIONS: readonly string[] = ['asc', 'p7s', 'sig'];

/**
 * The tokens a pattern can use, besides `{{date:<format>}}`.
 */
export const NAME_PATTERN_TOKENS: readonly string[] = ['fileName', 'folderName', 'noteFileName', 'noteTitle'];

const DATE_TOKEN = 'date';
const DEFAULT_DATE_FORMAT = 'YYYY-MM-DD';
const FOLDER_SEPARATOR = ' - ';
const INVALID_FILE_NAME_CHARACTERS_REGEXP = /[\\/:*?"<>|]/gu;
const TOKEN_REGEXP = /\{\{[A-Za-z]+(?::[^}]*)?\}\}/gu;
const TOKEN_BRACES_LENGTH = 2;
const MIN_CLASH_SIZE = 2;
const TRAILING_DOTS_AND_SPACES_REGEXP = /[. ]+$/u;

/**
 * The output path of every exported file, keyed by vault path.
 */
export type ExportPathPlan = ReadonlyMap<string, PlannedExportPath>;

/**
 * The values a pattern's tokens are filled with.
 */
export interface NamePatternTokens {
  readonly fileName: string;
  readonly folderName: string;
  readonly noteFileName: string;
  readonly noteTitle: string;
}

/**
 * What one file contributes to its outgoing name.
 */
export interface NamingFile {
  /**
   * The file name, without extension, of the note the file belongs to: the file itself for a note, and
   * the note it was reached from for an attachment.
   */
  readonly noteFileName: string;

  /**
   * The `title` property of that note, or its file name when it has none.
   */
  readonly noteTitle: string;

  /**
   * The file's vault path.
   */
  readonly path: string;
}

/**
 * The parameters for {@link planExportPaths}.
 */
export interface PlanExportPathsParams {
  /**
   * The files to export, in tree order.
   */
  readonly files: readonly NamingFile[];

  /**
   * Where the files land.
   */
  readonly layout: ExportLayout;

  /**
   * The time `{{date}}` is filled with.
   */
  readonly now: Date;

  /**
   * The names the user typed for single files, without extension, keyed by vault path.
   */
  readonly overrides: ReadonlyMap<string, string>;

  /**
   * The naming pattern.
   */
  readonly pattern: string;

  /**
   * The name that stands for the vault root folder, which has no name of its own.
   */
  readonly rootFolderName: string;
}

/**
 * Where one file lands in the bundle.
 */
export interface PlannedExportPath {
  /**
   * Whether the file shares its name with another one in the same bundle folder, and so carries part of
   * its folder path or a number to tell the two apart.
   */
  readonly isClash: boolean;

  /**
   * The file's path inside the bundle.
   */
  readonly outputPath: string;

  /**
   * The vault path of the file this one is a sidecar of, or `null`. A sidecar is named after its pair and
   * cannot be renamed on its own.
   */
  readonly sidecarOfPath: null | string;
}

/**
 * The parts of an export path.
 */
export interface SplitExportPath {
  /**
   * The extension without its dot, or an empty string.
   */
  readonly extension: string;

  /**
   * The folder path, or an empty string at the top.
   */
  readonly folderPath: string;

  /**
   * The file name without its extension.
   */
  readonly stem: string;
}

interface MainEntry {
  readonly extension: string;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Clash resolution replaces the stem it writes.
  finalStem: string;
  readonly folderSegments: readonly string[];
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Clash resolution marks the entry.
  isClash: boolean;
  readonly outputFolder: string;
  readonly path: string;
  readonly stem: string;
}

interface ParsedToken {
  readonly format: string;
  readonly name: string;
}

/**
 * Fills a naming pattern.
 *
 * A token the pattern does not know stays as written, so a typo shows up in the name rather than
 * vanishing. Characters no file system accepts become `-`, and a pattern that fills to nothing falls back
 * on the file's own name.
 *
 * @param pattern - The pattern, such as `{{noteTitle}} - {{fileName}}`.
 * @param tokens - The values to fill it with.
 * @param now - The time `{{date}}` is filled with.
 * @returns The file name, without extension.
 */
export function applyNamePattern(pattern: string, tokens: NamePatternTokens, now: Date): string {
  let filled = '';
  let lastIndex = 0;

  for (const match of pattern.matchAll(TOKEN_REGEXP)) {
    const { format, name } = parseToken(match[0]);
    const value = name === DATE_TOKEN ? moment(now).format(format || DEFAULT_DATE_FORMAT) : getTokenValue(tokens, name) ?? match[0];
    filled += pattern.slice(lastIndex, match.index) + value;
    lastIndex = match.index + match[0].length;
  }

  filled += pattern.slice(lastIndex);

  return sanitizeFileName(filled) || sanitizeFileName(tokens.fileName);
}

/**
 * Finds a note that links to a file, for the `{{noteFileName}}` and `{{noteTitle}}` of a file exported on
 * its own.
 *
 * @param app - An Obsidian app instance.
 * @param path - The file's vault path.
 * @returns The first note linking to it, or `null`.
 */
export function findLinkingNote(app: App, path: string): null | TFile {
  for (const [sourcePath, links] of Object.entries(app.metadataCache.resolvedLinks)) {
    if (links[path] !== undefined) {
      return app.vault.getFileByPath(sourcePath);
    }
  }

  return null;
}

/**
 * Lists the tokens a pattern uses that are not known, for the settings validator.
 *
 * @param pattern - The pattern.
 * @returns The unknown token names, each once.
 */
export function findUnknownTokens(pattern: string): string[] {
  const unknown = new Set<string>();

  for (const match of pattern.matchAll(TOKEN_REGEXP)) {
    const { name } = parseToken(match[0]);

    if (name !== DATE_TOKEN && !NAME_PATTERN_TOKENS.includes(name)) {
      unknown.add(name);
    }
  }

  return [...unknown];
}

/**
 * The tokens of one vault file.
 *
 * @param app - An Obsidian app instance.
 * @param file - The file.
 * @param note - The note the file belongs to, or `null` when it belongs to none.
 * @returns The tokens.
 */
export function getFileNamingTokens(app: App, file: TFile, note: null | TFile): NamePatternTokens {
  const owner = isNote(file) ? file : note;
  return {
    fileName: file.basename,
    folderName: getFolderName(app, file),
    noteFileName: owner?.basename ?? file.basename,
    noteTitle: owner ? getNoteTitle(app, owner) : file.basename
  };
}

/**
 * The tokens an export root fills the name of a single output file with - an EPUB, a PDF. A note gives
 * its own; a folder gives its name everywhere a note would give its; a multi-selection has nothing to
 * give, so it is `Export` throughout.
 *
 * @param app - An Obsidian app instance.
 * @param roots - What the user picked.
 * @returns The tokens.
 */
export function getRootNamingTokens(app: App, roots: readonly TAbstractFile[]): NamePatternTokens {
  const [firstRoot] = roots;

  if (roots.length !== 1 || !firstRoot) {
    const neutralName = 'Export';
    return {
      fileName: neutralName,
      folderName: neutralName,
      noteFileName: neutralName,
      noteTitle: neutralName
    };
  }

  if (firstRoot instanceof TFolder) {
    const name = firstRoot.isRoot() ? app.vault.getName() : firstRoot.name;
    return {
      fileName: name,
      folderName: firstRoot.parent && !firstRoot.parent.isRoot() ? firstRoot.parent.name : app.vault.getName(),
      noteFileName: name,
      noteTitle: name
    };
  }

  return getFileNamingTokens(app, asFile(firstRoot), null);
}

/**
 * Whether a plan puts every file at its own vault path, so nothing moved and no link needs rewriting.
 *
 * @param plan - The plan.
 * @returns Whether every output path is the vault path.
 */
export function isIdentityPlan(plan: ExportPathPlan): boolean {
  return [...plan].every(([path, planned]) => planned.outputPath === path);
}

/**
 * Decides where each exported file lands in the bundle: the folder the layout gives it, the name the
 * pattern or the user gives it, and, when two names meet in one folder, the folder names or the number
 * that tell them apart. A sidecar takes its pair's new name.
 *
 * @param params - The parameters.
 * @returns The output path of every file.
 */
export function planExportPaths(params: PlanExportPathsParams): ExportPathPlan {
  const paths = new Set(params.files.map((file) => file.path));
  const commonFolderSegments = params.layout === ExportLayout.Trimmed ? getCommonFolderSegments(params.files.map((file) => file.path)) : [];
  const mainEntries: MainEntry[] = [];
  const sidecarPairs = new Map<string, string>();

  for (const file of params.files) {
    const split = splitExportPath(file.path);
    const pairPath = getSidecarPairPath(file.path, split.extension, paths);

    if (pairPath !== null) {
      sidecarPairs.set(file.path, pairPath);
      continue;
    }

    const folderSegments = split.folderPath === '' ? [] : split.folderPath.split('/');
    const override = params.overrides.get(file.path);
    const stem = override === undefined
      ? applyNamePattern(params.pattern, {
        fileName: split.stem,
        folderName: folderSegments.at(-1) ?? params.rootFolderName,
        noteFileName: file.noteFileName,
        noteTitle: file.noteTitle
      }, params.now)
      : sanitizeFileName(override) || split.stem;

    mainEntries.push({
      extension: split.extension,
      finalStem: stem,
      folderSegments: folderSegments.length === 0 ? [params.rootFolderName] : folderSegments,
      isClash: false,
      outputFolder: getOutputFolder(params.layout, folderSegments, commonFolderSegments),
      path: file.path,
      stem
    });
  }

  resolveClashes(mainEntries);

  const plan = new Map<string, PlannedExportPath>();

  for (const entry of mainEntries) {
    plan.set(entry.path, {
      isClash: entry.isClash,
      outputPath: joinOutputPath(entry.outputFolder, withExtension(entry.finalStem, entry.extension)),
      sidecarOfPath: null
    });
  }

  for (const file of params.files) {
    const pairPath = sidecarPairs.get(file.path);

    if (pairPath !== undefined) {
      plan.set(file.path, planSidecar(file.path, pairPath, sidecarPairs, plan));
    }
  }

  // Back into tree order, which is the order the writer and the modal read.
  return new Map(params.files.map((file) => [file.path, getPlanned(plan, file.path)]));
}

/**
 * Removes from a file name the characters no file system accepts, and the trailing dots and spaces
 * Windows drops.
 *
 * @param name - The name.
 * @returns The cleaned name, which may be empty.
 */
export function sanitizeFileName(name: string): string {
  return name.replaceAll(INVALID_FILE_NAME_CHARACTERS_REGEXP, '-').trim().replace(TRAILING_DOTS_AND_SPACES_REGEXP, '');
}

/**
 * Splits an export path into its folder, its name and its extension.
 *
 * @param path - A `/`-separated path.
 * @returns The parts.
 */
export function splitExportPath(path: string): SplitExportPath {
  const slashIndex = path.lastIndexOf('/');
  const name = path.slice(slashIndex + 1);
  const dotIndex = name.lastIndexOf('.');
  const hasExtension = dotIndex > 0;
  return {
    extension: hasExtension ? name.slice(dotIndex + 1) : '',
    folderPath: slashIndex === -1 ? '' : path.slice(0, slashIndex),
    stem: hasExtension ? name.slice(0, dotIndex) : name
  };
}

function getCommonFolderSegments(paths: readonly string[]): string[] {
  const folderSegmentLists = paths.map((path) => {
    const { folderPath } = splitExportPath(path);
    return folderPath === '' ? [] : folderPath.split('/');
  });
  const [first = []] = folderSegmentLists;
  let commonLength = first.length;

  for (const segments of folderSegmentLists) {
    let index = 0;

    while (index < commonLength && segments[index] === first[index]) {
      index++;
    }

    commonLength = index;
  }

  return first.slice(0, commonLength);
}

function getFolderName(app: App, file: TFile): string {
  const parent = file.parent;
  return parent && !parent.isRoot() ? parent.name : app.vault.getName();
}

function getNoteTitle(app: App, note: TFile): string {
  const title: unknown = app.metadataCache.getFileCache(note)?.frontmatter?.['title'];
  return typeof title === 'string' && title.trim() !== '' ? title.trim() : note.basename;
}

function getOutputFolder(layout: ExportLayout, folderSegments: readonly string[], commonFolderSegments: readonly string[]): string {
  switch (layout) {
    case ExportLayout.Flat: {
      return '';
    }
    case ExportLayout.Trimmed: {
      return folderSegments.slice(commonFolderSegments.length).join('/');
    }
    default: {
      return folderSegments.join('/');
    }
  }
}

function getPlanned(plan: ReadonlyMap<string, PlannedExportPath>, path: string): PlannedExportPath {
  return ensureNonNullable(plan.get(path), `No output path planned for ${path}`);
}

function getSidecarPairPath(path: string, extension: string, paths: ReadonlySet<string>): null | string {
  if (!SIDECAR_EXTENSIONS.includes(extension.toLowerCase())) {
    return null;
  }

  const pairPath = path.slice(0, -(extension.length + 1));
  return paths.has(pairPath) ? pairPath : null;
}

function getTokenValue(tokens: NamePatternTokens, name: string): null | string {
  switch (name) {
    case 'fileName': {
      return tokens.fileName;
    }
    case 'folderName': {
      return tokens.folderName;
    }
    case 'noteFileName': {
      return tokens.noteFileName;
    }
    case 'noteTitle': {
      return tokens.noteTitle;
    }
    default: {
      return null;
    }
  }
}

function joinOutputPath(folder: string, name: string): string {
  return folder === '' ? name : `${folder}/${name}`;
}

/**
 * Splits one `{{name}}` or `{{name:format}}` into its name and its format, which is empty when absent.
 */
function parseToken(token: string): ParsedToken {
  const inner = token.slice(TOKEN_BRACES_LENGTH, -TOKEN_BRACES_LENGTH);
  const colonIndex = inner.indexOf(':');
  return colonIndex === -1
    ? { format: '', name: inner }
    : { format: inner.slice(colonIndex + 1), name: inner.slice(0, colonIndex) };
}

function planSidecar(
  path: string,
  pairPath: string,
  sidecarPairs: ReadonlyMap<string, string>,
  plan: Map<string, PlannedExportPath>
): PlannedExportPath {
  const existing = plan.get(path);

  if (existing) {
    return existing;
  }

  const pairPairPath = sidecarPairs.get(pairPath);
  const pair = pairPairPath === undefined ? getPlanned(plan, pairPath) : planSidecar(pairPath, pairPairPath, sidecarPairs, plan);
  const planned: PlannedExportPath = {
    isClash: pair.isClash,
    outputPath: `${pair.outputPath}${path.slice(pairPath.length)}`,
    sidecarOfPath: pairPath
  };
  plan.set(path, planned);
  return planned;
}

/**
 * Tells apart the files that would land under one name in one folder, ignoring case as Windows and macOS
 * do. Every file of a clash gets its own folder names in front, nearest first, one level at a time; if the
 * whole path is not enough, a number is added.
 */
function resolveClashes(entries: readonly MainEntry[]): void {
  const groups = new Map<string, MainEntry[]>();

  for (const entry of entries) {
    const key = toKey(entry.outputFolder, entry.stem, entry.extension);
    const group = groups.get(key) ?? [];
    group.push(entry);
    groups.set(key, group);
  }

  const takenKeys = new Set(groups.keys());

  for (const group of groups.values()) {
    if (group.length < MIN_CLASH_SIZE) {
      continue;
    }

    for (const entry of group) {
      entry.isClash = true;
    }

    resolveClashGroup(group, takenKeys);
  }
}

function resolveClashGroup(group: readonly MainEntry[], takenKeys: Set<string>): void {
  const maxDepth = Math.max(...group.map((entry) => entry.folderSegments.length));

  for (let depth = 1; depth <= maxDepth; depth++) {
    const candidates = group.map((entry) => {
      const stem = `${entry.folderSegments.slice(-depth).join(FOLDER_SEPARATOR)}${FOLDER_SEPARATOR}${entry.stem}`;
      return { entry, key: toKey(entry.outputFolder, stem, entry.extension), stem };
    });
    const keys = candidates.map((candidate) => candidate.key);

    if (new Set(keys).size === keys.length && keys.every((key) => !takenKeys.has(key))) {
      for (const candidate of candidates) {
        candidate.entry.finalStem = candidate.stem;
        takenKeys.add(candidate.key);
      }

      return;
    }
  }

  for (const [index, entry] of group.entries()) {
    if (index === 0) {
      continue;
    }

    let suffixNumber = index + 1;

    while (takenKeys.has(toKey(entry.outputFolder, `${entry.stem} (${String(suffixNumber)})`, entry.extension))) {
      suffixNumber++;
    }

    entry.finalStem = `${entry.stem} (${String(suffixNumber)})`;
    takenKeys.add(toKey(entry.outputFolder, entry.finalStem, entry.extension));
  }
}

function toKey(folder: string, stem: string, extension: string): string {
  return joinOutputPath(folder, withExtension(stem, extension)).toLowerCase();
}

function withExtension(stem: string, extension: string): string {
  return extension === '' ? stem : `${stem}.${extension}`;
}
