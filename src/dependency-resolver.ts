import type {
  App,
  Reference,
  TFile
} from 'obsidian';

import { getCanvasReferences } from '@mnaoumov/obsidian-lib/canvas';
import {
  isCanvasFile,
  isNote
} from '@mnaoumov/obsidian-lib/file-system';
import {
  extractReferenceFile,
  splitSubpath
} from '@mnaoumov/obsidian-lib/link';
import {
  getCacheSafe,
  getReferences
} from '@mnaoumov/obsidian-lib/metadata-cache';
import { PathSettings } from '@mnaoumov/obsidian-lib/path-settings';
import { isCanvasFileNodeReference } from '@mnaoumov/obsidian-lib/reference';
import { getAllTags } from 'obsidian';

import type { ReadonlyPluginSettings } from './plugin-settings.ts';

/**
 * What a dependency is, which is what decides whether it arrives checked.
 */
export enum DependencyKind {
  /**
   * Anything that is not a note - an image, a PDF, an audio file. Usually part of the note that
   * references it, which is why these default to checked.
   */
  Attachment = 'Attachment',

  /**
   * A note. A separate document, which is why these default to unchecked - including one pulls in its own
   * dependencies too.
   */
  Note = 'Note',

  /**
   * A link that points at nothing. There is no file to export, so the tree greys it out.
   */
  Unresolved = 'Unresolved'
}

/**
 * One direct dependency of a file.
 */
export interface Dependency {
  /**
   * The file the link resolves to, or `null` when the link is unresolved.
   */
  readonly file: null | TFile;

  /**
   * Whether this dependency is a file that links TO the resolved one, rather than a file the resolved one
   * links to. A backlink never arrives checked.
   */
  readonly isBacklink: boolean;

  /**
   * Whether the link that produced this dependency was an embed rather than a plain link. Always `false`
   * for a backlink.
   */
  readonly isEmbed: boolean;

  /**
   * What kind of dependency this is.
   */
  readonly kind: DependencyKind;

  /**
   * The dependency's vault path, or - when unresolved - the link path that failed to resolve.
   */
  readonly path: string;

  /**
   * The `#heading` / `^block` part of the link, or an empty string when the link had none.
   */
  readonly subpath: string;
}

interface DependencyResolverConstructorParams {
  readonly app: App;
  readonly settings: ReadonlyPluginSettings;
}

interface ResolvedReference {
  readonly isEmbed: boolean;
  readonly reference: Reference;
}

/**
 * Resolves one file's **direct** dependencies, and nothing deeper.
 *
 * Deliberately holds no cache: memoization belongs to {@link ExportForest}, which is what makes its
 * lazy-expansion assertion - that this resolver is never called for a node the user has not opened -
 * meaningful rather than accidental.
 *
 * Every link is read through `@mnaoumov/obsidian-lib`, never through a regular expression over raw content.
 * That is what makes frontmatter links, code fences and canvas nodes work here when they do not work in
 * the plugins this one was written to replace.
 */
export class DependencyResolver {
  private readonly app: App;
  private ignoredFoldersMatcher: null | PathSettings = null;
  private ignoredFoldersMatcherSource: null | readonly string[] = null;
  private readonly settings: ReadonlyPluginSettings;

  public constructor(params: DependencyResolverConstructorParams) {
    this.app = params.app;
    this.settings = params.settings;
  }

  /**
   * Resolves the direct dependencies of a file.
   *
   * @param file - The file to resolve the dependencies of.
   * @returns The dependencies, in link order, de-duplicated by path with the first occurrence kept.
   */
  public async resolve(file: TFile): Promise<Dependency[]> {
    const resolvedReferences = await this.getResolvedReferences(file);
    const dependencies: Dependency[] = [];
    const seenPaths = new Set<string>();

    for (const { isEmbed, reference } of resolvedReferences) {
      const dependency = this.toDependency(file, reference, isEmbed);

      if (seenPaths.has(dependency.path)) {
        continue;
      }

      seenPaths.add(dependency.path);

      if (this.isIgnored(dependency)) {
        continue;
      }

      dependencies.push(dependency);
    }

    if (this.settings.shouldOfferBacklinks) {
      for (const dependency of this.getBacklinkDependencies(file)) {
        // A note that both links here and is linked from here is already offered, as the outgoing link.
        if (seenPaths.has(dependency.path)) {
          continue;
        }

        seenPaths.add(dependency.path);

        if (this.isIgnored(dependency)) {
          continue;
        }

        dependencies.push(dependency);
      }
    }

    return dependencies;
  }

  /**
   * The files that link to `file`, in the metadata cache's own order.
   *
   * Read from the public `resolvedLinks` graph rather than from the internal backlink index, so it needs no
   * private API and no other plugin. Walking the whole graph is linear in the vault's link count, which is
   * paid only when the user opens or ticks one row.
   */
  private getBacklinkDependencies(file: TFile): Dependency[] {
    const dependencies: Dependency[] = [];

    for (const [sourcePath, destinations] of Object.entries(this.app.metadataCache.resolvedLinks)) {
      // A self-link needs no guard: the note's own links have already offered it, so `resolve` drops it as seen.
      if (!Object.hasOwn(destinations, file.path)) {
        continue;
      }

      const sourceFile = this.app.vault.getFileByPath(sourcePath);

      if (!sourceFile) {
        continue;
      }

      dependencies.push({
        file: sourceFile,
        isBacklink: true,
        isEmbed: false,
        kind: this.toKind(sourceFile, false),
        path: sourceFile.path,
        subpath: ''
      });
    }

    return dependencies;
  }

  /**
   * The `PathSettings` built from `ignoredFolders`, rebuilt only when the setting's array is replaced.
   */
  private getIgnoredFoldersMatcher(): null | PathSettings {
    const ignoredFolders = this.settings.ignoredFolders;
    if (ignoredFolders.length === 0) {
      return null;
    }
    if (this.ignoredFoldersMatcherSource !== ignoredFolders || !this.ignoredFoldersMatcher) {
      this.ignoredFoldersMatcher = new PathSettings();
      this.ignoredFoldersMatcher.excludePaths = [...ignoredFolders];
      this.ignoredFoldersMatcherSource = ignoredFolders;
    }
    return this.ignoredFoldersMatcher;
  }

  private async getResolvedReferences(file: TFile): Promise<ResolvedReference[]> {
    if (isCanvasFile(file)) {
      /*
       * Obsidian does not index canvas links into the metadata cache, so the canvas JSON is read directly.
       * A file node displays its file inside the canvas, which is what makes it an embed; a link inside a
       * text node is an ordinary link.
       */
      const canvasReferences = await getCanvasReferences(this.app, file);
      return canvasReferences.map((reference) => ({
        isEmbed: isCanvasFileNodeReference(reference),
        reference
      }));
    }

    if (!isNote(file)) {
      // An attachment has no links to walk.
      return [];
    }

    const cache = await getCacheSafe(this.app, file);

    if (!cache) {
      return [];
    }

    const embeds = new Set<Reference>(cache.embeds);

    // `getReferences` pushes the very objects held by `cache.embeds`, so identity membership marks the embeds.
    return getReferences({ cache }).map((reference) => ({
      isEmbed: embeds.has(reference),
      reference
    }));
  }

  private isIgnored(dependency: Dependency): boolean {
    if (this.getIgnoredFoldersMatcher()?.isPathIgnored(dependency.path)) {
      return true;
    }

    if (this.settings.ignoredTags.length === 0 || !dependency.file) {
      return false;
    }

    const cache = this.app.metadataCache.getFileCache(dependency.file);
    const tags = cache ? getAllTags(cache) : null;
    return tags !== null && this.settings.ignoredTags.some((ignoredTag) => tags.includes(normalizeTag(ignoredTag)));
  }

  private toDependency(source: TFile, reference: Reference, isEmbed: boolean): Dependency {
    const { linkPath, subpath } = splitSubpath(reference.link);
    const file = extractReferenceFile({
      app: this.app,
      reference,
      sourcePathOrFile: source
    });

    return {
      file,
      isBacklink: false,
      isEmbed,
      kind: this.toKind(file, isEmbed),
      path: file?.path ?? linkPath,
      subpath
    };
  }

  private toKind(file: null | TFile, isEmbed: boolean): DependencyKind {
    if (!file) {
      return DependencyKind.Unresolved;
    }

    if (!isNote(file)) {
      return DependencyKind.Attachment;
    }

    /*
     * An embedded note reads as part of its host, which is the argument for letting it inherit the
     * attachment default rather than the linked-note one.
     */
    return isEmbed && this.settings.shouldTreatEmbedsAsAttachments ? DependencyKind.Attachment : DependencyKind.Note;
  }
}

function normalizeTag(tag: string): string {
  return tag.startsWith('#') ? tag : `#${tag}`;
}
